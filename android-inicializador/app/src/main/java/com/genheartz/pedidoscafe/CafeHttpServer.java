package com.genheartz.pedidoscafe;

import android.content.Context;
import android.content.res.AssetManager;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.NetworkInterface;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.Date;
import java.util.Enumeration;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.ThreadFactory;

/**
 * Servidor HTTP local embutido no app, COMPATÍVEL com o server.js do projeto:
 * mesmas rotas, mesmos formatos JSON e mesmos eventos SSE
 * (init, connected, ping, orders, order:new, orders:changed, menu:changed).
 * Serve os arquivos de public/ baixados do GitHub (com cópia embutida no APK
 * como reserva) e aplica o mesmo SSR inicial (<!--SSR_LIST--> / <!--SSR_STATE-->).
 */
public class CafeHttpServer {

    private static final int MAX_BODY = 1000000;

    private final Context appContext;
    private final int port;
    private final File publicDir;
    private final OrderStore store;

    private volatile boolean running = false;
    private ServerSocket serverSocket;
    private ExecutorService executor;
    private Thread acceptThread;

    private final List<SseClient> sseClients = new CopyOnWriteArrayList<>();

    public CafeHttpServer(Context context, int port, File publicDir, File dataDir) {
        this.appContext = context.getApplicationContext();
        this.port = port;
        this.publicDir = publicDir;
        this.store = new OrderStore(dataDir);
    }

    public boolean isRunning() {
        return running;
    }

    public int getPort() {
        return port;
    }

    // -------------------------------------------------------------- lifecycle

    public synchronized void start() throws IOException {
        if (running) return;
        dataDirSetup();
        serverSocket = new ServerSocket(port);
        running = true;
        executor = Executors.newCachedThreadPool(new ThreadFactory() {
            @Override
            public Thread newThread(Runnable r) {
                Thread t = new Thread(r, "cafe-http");
                t.setDaemon(true);
                return t;
            }
        });
        acceptThread = new Thread(new Runnable() {
            @Override
            public void run() {
                acceptLoop();
            }
        }, "cafe-accept");
        acceptThread.setDaemon(true);
        acceptThread.start();
    }

    private void dataDirSetup() {
        // OrderStore já cria a pasta ao salvar; garante a pasta do projeto público.
        publicDir.getParentFile().mkdirs();
    }

    public synchronized void stop() {
        running = false;
        for (SseClient c : sseClients) c.closeQuietly();
        sseClients.clear();
        if (serverSocket != null) {
            try {
                serverSocket.close();
            } catch (IOException ignored) {
            }
            serverSocket = null;
        }
        if (executor != null) {
            executor.shutdownNow();
            executor = null;
        }
    }

    private void acceptLoop() {
        while (running) {
            final Socket socket;
            try {
                socket = serverSocket.accept();
            } catch (IOException e) {
                if (running) {
                    ServerManager.log("⚠️ Erro ao aceitar conexão: " + e.getMessage());
                }
                break;
            }
            try {
                socket.setTcpNoDelay(true);
                socket.setSoTimeout(30000);
            } catch (IOException ignored) {
            }
            executor.execute(new Runnable() {
                @Override
                public void run() {
                    handleClient(socket);
                }
            });
        }
    }

    // -------------------------------------------------------------- requisição

    private static class Request {
        String method = "GET";
        String path = "/";
        Map<String, String> query = new HashMap<>();
        Map<String, String> headers = new HashMap<>();
        byte[] body = new byte[0];
    }

    private void handleClient(Socket socket) {
        try {
            InputStream in = new BufferedInputStream(socket.getInputStream());
            OutputStream out = socket.getOutputStream();
            String headerText = readHeaders(in);
            if (headerText == null || headerText.trim().isEmpty()) return;
            Request req = parseRequest(headerText, in);
            if (req == null) return;
            dispatch(req, socket, out);
            out.flush();
        } catch (IOException e) {
            // Cliente desconectou no meio — normal em rede local.
        } catch (Exception e) {
            ServerManager.log("⚠️ Erro ao atender requisição: " + e.getMessage());
        } finally {
            try {
                socket.close();
            } catch (IOException ignored) {
            }
        }
    }

    private Request parseRequest(String headerText, InputStream in) throws IOException {
        String[] lines = headerText.split("\\r?\\n");
        if (lines.length == 0) return null;
        String[] first = lines[0].trim().split("\\s+");
        if (first.length < 2) return null;

        Request req = new Request();
        req.method = first[0].toUpperCase(Locale.US);
        String target = first[1];

        for (int i = 1; i < lines.length; i++) {
            int colon = lines[i].indexOf(':');
            if (colon > 0) {
                String name = lines[i].substring(0, colon).trim().toLowerCase(Locale.US);
                String value = lines[i].substring(colon + 1).trim();
                req.headers.put(name, value);
            }
        }

        String rawPath = target;
        String rawQuery = "";
        int q = target.indexOf('?');
        if (q >= 0) {
            rawPath = target.substring(0, q);
            rawQuery = target.substring(q + 1);
        }
        try {
            req.path = URLDecoder.decode(rawPath, "UTF-8");
        } catch (Exception e) {
            req.path = rawPath;
        }
        if (req.path == null || req.path.isEmpty()) req.path = "/";
        req.query = parseQuery(rawQuery);

        String transferEncoding = req.headers.get("transfer-encoding");
        if (transferEncoding != null && transferEncoding.toLowerCase(Locale.US).contains("chunked")) {
            req.body = readChunkedBody(in);
        } else {
            int len = 0;
            String cl = req.headers.get("content-length");
            if (cl != null) {
                try {
                    len = Integer.parseInt(cl);
                } catch (NumberFormatException ignored) {
                }
            }
            if (len < 0) len = 0;
            if (len > MAX_BODY) len = MAX_BODY;
            req.body = readExactly(in, len);
        }
        return req;
    }

    private Map<String, String> parseQuery(String rawQuery) {
        Map<String, String> map = new HashMap<>();
        if (rawQuery == null || rawQuery.isEmpty()) return map;
        String[] pairs = rawQuery.split("&");
        for (String pair : pairs) {
            int eq = pair.indexOf('=');
            try {
                if (eq >= 0) {
                    map.put(URLDecoder.decode(pair.substring(0, eq), "UTF-8"),
                            URLDecoder.decode(pair.substring(eq + 1), "UTF-8"));
                } else {
                    map.put(URLDecoder.decode(pair, "UTF-8"), "");
                }
            } catch (Exception ignored) {
            }
        }
        return map;
    }

    private String readHeaders(InputStream in) throws IOException {
        ByteArrayOutputStream buf = new ByteArrayOutputStream();
        int b;
        while ((b = in.read()) != -1) {
            buf.write(b);
            if (buf.size() > 65536) break;
            byte[] bytes = buf.toByteArray();
            int n = bytes.length;
            if (n >= 4 && bytes[n - 4] == '\r' && bytes[n - 3] == '\n' && bytes[n - 2] == '\r' && bytes[n - 1] == '\n') break;
            if (n >= 2 && bytes[n - 2] == '\n' && bytes[n - 1] == '\n') break;
        }
        if (buf.size() == 0) return null;
        return new String(buf.toByteArray(), StandardCharsets.ISO_8859_1);
    }

    private byte[] readExactly(InputStream in, int len) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        int remaining = len;
        while (remaining > 0) {
            int toRead = Math.min(buf.length, remaining);
            int n = in.read(buf, 0, toRead);
            if (n == -1) break;
            out.write(buf, 0, n);
            remaining -= n;
        }
        return out.toByteArray();
    }

    private String readLineRaw(InputStream in) throws IOException {
        ByteArrayOutputStream buf = new ByteArrayOutputStream();
        int b;
        while ((b = in.read()) != -1) {
            if (b == '\n') break;
            if (b != '\r') buf.write(b);
            if (buf.size() > 8192) break;
        }
        return new String(buf.toByteArray(), StandardCharsets.ISO_8859_1);
    }

    private byte[] readChunkedBody(InputStream in) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        while (true) {
            String sizeLine = readLineRaw(in);
            if (sizeLine.isEmpty()) continue;
            int semi = sizeLine.indexOf(';');
            if (semi >= 0) sizeLine = sizeLine.substring(0, semi);
            int size;
            try {
                size = Integer.parseInt(sizeLine.trim(), 16);
            } catch (NumberFormatException e) {
                break;
            }
            if (size == 0) {
                // trailers até a linha vazia
                while (true) {
                    String trailer = readLineRaw(in);
                    if (trailer.isEmpty()) break;
                }
                break;
            }
            byte[] chunk = readExactly(in, Math.min(size, MAX_BODY));
            out.write(chunk);
            // CRLF após o chunk
            readLineRaw(in);
            if (out.size() >= MAX_BODY) break;
        }
        return out.toByteArray();
    }

    private JSONObject parseJsonBody(Request req) throws Exception {
        if (req.body == null || req.body.length == 0) return new JSONObject();
        String text = new String(req.body, StandardCharsets.UTF_8).trim();
        if (text.isEmpty()) return new JSONObject();
        return new JSONObject(text);
    }

    // -------------------------------------------------------------- respostas

    private static String statusText(int code) {
        switch (code) {
            case 200: return "OK";
            case 201: return "Created";
            case 204: return "No Content";
            case 400: return "Bad Request";
            case 404: return "Not Found";
            case 405: return "Method Not Allowed";
            default: return "OK";
        }
    }

    private void sendBytes(OutputStream out, int code, String contentType, byte[] body,
                           String cacheControl, boolean headOnly) throws IOException {
        if (body == null) body = new byte[0];
        StringBuilder h = new StringBuilder();
        h.append("HTTP/1.1 ").append(code).append(" ").append(statusText(code)).append("\r\n");
        if (contentType != null) h.append("Content-Type: ").append(contentType).append("\r\n");
        h.append("Content-Length: ").append(body.length).append("\r\n");
        if (cacheControl != null) h.append("Cache-Control: ").append(cacheControl).append("\r\n");
        h.append("Access-Control-Allow-Origin: *\r\n");
        h.append("Access-Control-Allow-Methods: GET, POST, PUT, PATCH, DELETE, OPTIONS\r\n");
        h.append("Access-Control-Allow-Headers: Content-Type\r\n");
        h.append("Connection: close\r\n");
        h.append("\r\n");
        out.write(h.toString().getBytes(StandardCharsets.ISO_8859_1));
        if (!headOnly && body.length > 0) out.write(body);
        out.flush();
    }

    private void sendJson(OutputStream out, int code, Object json) throws IOException {
        byte[] body = json.toString().getBytes(StandardCharsets.UTF_8);
        sendBytes(out, code, "application/json; charset=utf-8", body, "no-store, no-cache, must-revalidate", false);
    }

    private void sendErrorJson(OutputStream out, int code, String message) throws IOException {
        JSONObject err = new JSONObject();
        try {
            err.put("error", message);
        } catch (Exception ignored) {
        }
        sendJson(out, code, err);
    }

    private void sendText(OutputStream out, int code, String contentType, String text, boolean headOnly) throws IOException {
        sendBytes(out, code, contentType, text.getBytes(StandardCharsets.UTF_8), "no-store", headOnly);
    }

    // -------------------------------------------------------------- roteamento

    private void dispatch(Request req, Socket socket, OutputStream out) throws Exception {
        String path = req.path;
        String method = req.method;

        if ("OPTIONS".equals(method)) {
            sendBytes(out, 204, null, new byte[0], null, false);
            return;
        }

        if ("/api/health".equals(path)) {
            JSONObject body = new JSONObject();
            body.put("ok", true);
            body.put("versao", "2.1.0");
            body.put("app", "Inicializador Android 1.0.1");
            body.put("pedidos", store.countOrders());
            body.put("ips", new JSONArray(detectLocalIPs()));
            sendJson(out, 200, body);
            return;
        }

        if ("/api/info".equals(path) && "GET".equals(method)) {
            List<String> ips = detectLocalIPs();
            JSONArray urls = new JSONArray();
            for (String ip : ips) {
                JSONObject u = new JSONObject();
                u.put("ip", ip);
                u.put("home", "http://" + ip + ":" + port);
                u.put("caixa", "http://" + ip + ":" + port + "/caixa");
                u.put("cozinha", "http://" + ip + ":" + port + "/cozinha");
                urls.put(u);
            }
            JSONObject body = new JSONObject();
            body.put("port", port);
            body.put("ips", new JSONArray(ips));
            body.put("urls", urls);
            sendJson(out, 200, body);
            return;
        }

        if ("/api/menu".equals(path)) {
            if ("GET".equals(method)) {
                sendJson(out, 200, new JSONArray(store.getMenu()));
                return;
            }
            if ("PUT".equals(method)) {
                JSONObject body;
                try {
                    body = parseJsonBody(req);
                } catch (Exception e) {
                    sendErrorJson(out, 400, "JSON inválido");
                    return;
                }
                JSONArray items = body.optJSONArray("items");
                if (items == null) {
                    sendErrorJson(out, 400, "Lista inválida");
                    return;
                }
                List<String> list = new ArrayList<>();
                for (int i = 0; i < items.length(); i++) {
                    String s = items.optString(i, "").trim();
                    if (!s.isEmpty()) list.add(s);
                }
                store.setMenu(list);
                broadcastEvent("menu:changed", new JSONArray(list));
                sendJson(out, 200, new JSONArray(list));
                return;
            }
        }

        if ("/api/events".equals(path) && "GET".equals(method)) {
            handleSse(socket, out);
            return;
        }

        if ("/api/orders".equals(path)) {
            if ("GET".equals(method)) {
                if ("active".equals(req.query.get("status"))) {
                    sendJson(out, 200, store.activeOrdersArray());
                } else {
                    sendJson(out, 200, store.sortedOrdersArray());
                }
                return;
            }
            if ("POST".equals(method)) {
                JSONObject body;
                try {
                    body = parseJsonBody(req);
                } catch (Exception e) {
                    sendErrorJson(out, 400, "JSON inválido");
                    return;
                }
                try {
                    JSONObject order = store.createOrder(body);
                    JSONArray items = order.optJSONArray("items");
                    ServerManager.log("🧾 Novo pedido #" + order.optInt("numero", 0)
                            + " (" + order.optString("mesa", "") + ") — "
                            + (items == null ? 0 : items.length()) + " item(ns)");
                    broadcastOrders(order);
                    sendJson(out, 201, order);
                } catch (IllegalArgumentException e) {
                    sendErrorJson(out, 400, e.getMessage());
                }
                return;
            }
            if ("DELETE".equals(method) && "1".equals(req.query.get("completed"))) {
                store.deleteCompleted();
                broadcastOrders(null);
                JSONObject body = new JSONObject();
                body.put("ok", true);
                body.put("restantes", store.countOrders());
                sendJson(out, 200, body);
                return;
            }
        }

        if (path.startsWith("/api/orders/")) {
            String id = path.substring("/api/orders/".length());
            if (id.matches("[\\w\\-]+")) {
                JSONObject existing = store.findById(id);
                if (existing == null) {
                    sendErrorJson(out, 404, "Pedido não encontrado.");
                    return;
                }
                if ("PATCH".equals(method)) {
                    JSONObject body;
                    try {
                        body = parseJsonBody(req);
                    } catch (Exception e) {
                        sendErrorJson(out, 400, "JSON inválido");
                        return;
                    }
                    JSONObject updated = store.patchStatus(id, body);
                    if (updated == null) {
                        sendErrorJson(out, 400, "Status inválido.");
                        return;
                    }
                    ServerManager.log("🔄 Pedido #" + updated.optInt("numero", 0)
                            + " (" + updated.optString("mesa", "") + ") -> " + updated.optString("status", ""));
                    broadcastOrders(null);
                    sendJson(out, 200, updated);
                    return;
                }
                if ("DELETE".equals(method)) {
                    store.deleteById(id);
                    broadcastOrders(null);
                    sendBytes(out, 204, null, new byte[0], null, false);
                    return;
                }
            }
        }

        if ("GET".equals(method) || "HEAD".equals(method)) {
            serveStatic(req, out);
            return;
        }

        sendText(out, 405, "text/plain; charset=utf-8", "Método não permitido", false);
    }

    // -------------------------------------------------------------- SSE

    private static class SseClient {
        final Socket socket;
        final OutputStream out;
        volatile boolean alive = true;

        SseClient(Socket socket, OutputStream out) {
            this.socket = socket;
            this.out = out;
        }

        synchronized void send(String message) throws IOException {
            if (!alive) throw new IOException("cliente fechado");
            out.write(message.getBytes(StandardCharsets.UTF_8));
            out.flush();
        }

        void closeQuietly() {
            alive = false;
            try {
                socket.close();
            } catch (IOException ignored) {
            }
        }
    }

    private void handleSse(Socket socket, OutputStream out) throws IOException {
        try {
            socket.setSoTimeout(0);
        } catch (IOException ignored) {
        }
        StringBuilder h = new StringBuilder();
        h.append("HTTP/1.1 200 OK\r\n");
        h.append("Content-Type: text/event-stream; charset=utf-8\r\n");
        h.append("Cache-Control: no-cache, no-transform\r\n");
        h.append("Connection: keep-alive\r\n");
        h.append("X-Accel-Buffering: no\r\n");
        h.append("Access-Control-Allow-Origin: *\r\n");
        h.append("\r\n");
        out.write(h.toString().getBytes(StandardCharsets.ISO_8859_1));
        out.flush();

        SseClient client = new SseClient(socket, out);
        JSONObject init = new JSONObject();
        try {
            init.put("orders", store.sortedOrdersArray());
            init.put("menu", new JSONArray(store.getMenu()));
        } catch (Exception ignored) {
        }
        client.send("event: init\ndata: " + init.toString() + "\n\n");
        client.send("event: connected\ndata: " + init.toString() + "\n\n");
        sseClients.add(client);
        ServerManager.log("🟢 Canal em tempo real ativo (" + safeRemote(socket) + ")");

        try {
            while (running && client.alive) {
                Thread.sleep(5000);
                client.send("event: ping\ndata: {}\n\n");
            }
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        } catch (IOException e) {
            // cliente desconectou
        } finally {
            sseClients.remove(client);
            client.closeQuietly();
        }
    }

    private String safeRemote(Socket socket) {
        try {
            InetAddress addr = socket.getInetAddress();
            return addr == null ? "?" : addr.getHostAddress();
        } catch (Exception e) {
            return "?";
        }
    }

    private void broadcastEvent(String type, Object payload) {
        String message = "event: " + type + "\ndata: " + payload.toString() + "\n\n";
        for (SseClient c : sseClients) {
            try {
                c.send(message);
            } catch (IOException e) {
                sseClients.remove(c);
                c.closeQuietly();
            }
        }
    }

    private void broadcastOrders(JSONObject newOrder) {
        try {
            JSONObject payload = new JSONObject();
            payload.put("orders", store.sortedOrdersArray());
            payload.put("newOrder", newOrder == null ? JSONObject.NULL : newOrder);
            broadcastEvent("orders", payload);
            if (newOrder != null) broadcastEvent("order:new", newOrder);
            broadcastEvent("orders:changed", store.sortedOrdersArray());
        } catch (Exception ignored) {
        }
    }

    // -------------------------------------------------------------- arquivos estáticos + SSR

    private void serveStatic(Request req, OutputStream out) throws IOException {
        String path = req.path;
        boolean headOnly = "HEAD".equals(req.method);

        if ("/favicon.ico".equals(path)) {
            sendBytes(out, 204, null, new byte[0], null, headOnly);
            return;
        }

        String asset = resolveAsset(path);
        byte[] bytes = readPublicFile(asset);
        if (bytes == null) {
            // tenta pelo nome-base (igual ao server.js)
            String base = asset;
            int slash = asset.lastIndexOf('/');
            if (slash >= 0) base = asset.substring(slash + 1);
            if (!base.equals(asset)) bytes = readPublicFile(base);
            if (bytes != null) asset = base;
        }
        if (bytes == null) {
            if ("index.html".equals(asset)) {
                sendText(out, 200, "text/html; charset=utf-8", fallbackHomeHtml(), headOnly);
            } else {
                sendText(out, 404, "text/plain; charset=utf-8", "Não encontrado", headOnly);
            }
            return;
        }

        String ext = extensionOf(asset);
        boolean binary = "png".equals(ext) || "jpg".equals(ext) || "jpeg".equals(ext) || "ico".equals(ext);
        if (!binary && ("caixa.html".equals(asset) || "cozinha.html".equals(asset))) {
            String html = new String(bytes, StandardCharsets.UTF_8);
            String role = "cozinha.html".equals(asset) ? "cozinha" : "caixa";
            html = injectSSR(html, role);
            bytes = html.getBytes(StandardCharsets.UTF_8);
        }
        String cache = binary ? "public, max-age=86400" : "no-store, no-cache, must-revalidate";
        // sendBytes usa cache fixo no-store para JSON; para estático chamamos direto:
        sendBytesWithCache(out, 200, mimeOf(ext), bytes, cache, headOnly);
    }

    private void sendBytesWithCache(OutputStream out, int code, String contentType, byte[] body,
                                    String cacheControl, boolean headOnly) throws IOException {
        if (body == null) body = new byte[0];
        StringBuilder h = new StringBuilder();
        h.append("HTTP/1.1 ").append(code).append(" ").append(statusText(code)).append("\r\n");
        if (contentType != null) h.append("Content-Type: ").append(contentType).append("\r\n");
        h.append("Content-Length: ").append(body.length).append("\r\n");
        if (cacheControl != null) h.append("Cache-Control: ").append(cacheControl).append("\r\n");
        h.append("Access-Control-Allow-Origin: *\r\n");
        h.append("Connection: close\r\n");
        h.append("\r\n");
        out.write(h.toString().getBytes(StandardCharsets.ISO_8859_1));
        if (!headOnly && body.length > 0) out.write(body);
        out.flush();
    }

    private String resolveAsset(String path) {
        String clean = path;
        while (clean.length() > 1 && clean.endsWith("/")) clean = clean.substring(0, clean.length() - 1);
        String lower = clean.toLowerCase(Locale.US);
        if (lower.equals("/") || lower.equals("/index") || lower.equals("/index.html")) return "index.html";
        if (lower.equals("/caixa") || lower.equals("/caixa.html")) return "caixa.html";
        if (lower.equals("/cozinha") || lower.equals("/cozinha.html")) return "cozinha.html";
        String rel = clean.startsWith("/") ? clean.substring(1) : clean;
        if (rel.contains("..")) {
            int slash = rel.lastIndexOf('/');
            return slash >= 0 ? rel.substring(slash + 1) : rel;
        }
        return rel;
    }

    private byte[] readPublicFile(String asset) {
        // 1) arquivo baixado do GitHub em projeto/public/
        try {
            File f = new File(publicDir, asset);
            String publicCanon = publicDir.getCanonicalPath();
            String fileCanon = f.getCanonicalPath();
            if ((fileCanon.startsWith(publicCanon + File.separator) || fileCanon.equals(publicCanon))
                    && f.isFile()) {
                return readAll(new FileInputStream(f));
            }
        } catch (Exception ignored) {
        }
        // 2) cópia embutida no APK (assets/public/) — funciona offline na 1ª vez
        try {
            AssetManager am = appContext.getAssets();
            return readAll(am.open("public/" + asset));
        } catch (Exception ignored) {
            return null;
        }
    }

    private static byte[] readAll(InputStream in) throws IOException {
        try {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[16384];
            int n;
            while ((n = in.read(buf)) != -1) out.write(buf, 0, n);
            return out.toByteArray();
        } finally {
            in.close();
        }
    }

    private static String extensionOf(String asset) {
        int dot = asset.lastIndexOf('.');
        if (dot < 0) return "html";
        String ext = asset.substring(dot + 1).toLowerCase(Locale.US);
        int slash = ext.indexOf('/');
        if (slash >= 0) ext = ext.substring(0, slash);
        return ext;
    }

    private static String mimeOf(String ext) {
        switch (ext) {
            case "html": return "text/html; charset=utf-8";
            case "css": return "text/css; charset=utf-8";
            case "js": return "text/javascript; charset=utf-8";
            case "json": return "application/json; charset=utf-8";
            case "png": return "image/png";
            case "jpg": case "jpeg": return "image/jpeg";
            case "svg": return "image/svg+xml";
            case "ico": return "image/x-icon";
            default: return "text/html; charset=utf-8";
        }
    }

    private String fallbackHomeHtml() {
        return "<!DOCTYPE html><html lang=\"pt-BR\"><head><meta charset=\"UTF-8\">"
                + "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">"
                + "<title>Pedidos Café</title><style>body{font-family:sans-serif;background:#faf6f0;color:#241b13;text-align:center;padding:40px 16px}"
                + "a{display:block;max-width:340px;margin:12px auto;padding:16px;border-radius:12px;background:#b84d18;color:#fff;text-decoration:none;font-weight:700;font-size:1.1rem}"
                + "a.sec{background:#18794e}</style></head><body><h1>☕ Pedidos Café</h1><p>Escolha a tela desejada:</p>"
                + "<a href=\"/caixa\">🧾 Abrir Caixa</a><a class=\"sec\" href=\"/cozinha\">👨‍🍳 Abrir Cozinha</a></body></html>";
    }

    // -------------------------------------------------------------- SSR (igual ao server.js)

    private String injectSSR(String html, String role) {
        String safeOrders = store.sortedOrdersArray().toString().replace("<", "\\u003c");
        String safeMenu = new JSONArray(store.getMenu()).toString().replace("<", "\\u003c");
        String stateScript = "<script>window.__INITIAL_ORDERS__=" + safeOrders
                + ";window.__INITIAL_MENU__=" + safeMenu + ";</script>";
        String out = html.replace("<!--SSR_LIST-->", renderSSRList(role));
        out = out.replace("<!--SSR_STATE-->", stateScript);
        return out;
    }

    private String renderSSRList(String role) {
        JSONArray sorted = store.sortedOrdersArray();
        List<JSONObject> all = new ArrayList<>();
        for (int i = 0; i < sorted.length(); i++) {
            JSONObject o = sorted.optJSONObject(i);
            if (o != null) all.add(o);
        }
        List<JSONObject> active = new ArrayList<>();
        List<JSONObject> done = new ArrayList<>();
        for (JSONObject o : all) {
            String st = o.optString("status", "");
            if (!"entregue".equals(st) && !"cancelado".equals(st)) active.add(o);
            else done.add(o);
        }
        List<JSONObject> list = new ArrayList<>();
        if ("cozinha".equals(role)) {
            list.addAll(active);
        } else {
            list.addAll(active);
            List<JSONObject> lastDone = done.subList(Math.max(0, done.size() - 6), done.size());
            Collections.reverse(lastDone);
            list.addAll(lastDone);
        }

        if (list.isEmpty()) {
            return "cozinha".equals(role)
                    ? "<div class=\"empty\"><span class=\"big\">👨‍🍳</span>Nenhum pedido nesta aba agora.<br><small>Aguardando novos pedidos do caixa…</small></div>"
                    : "<div class=\"empty\"><span class=\"big\">📭</span>Nenhum pedido registrado ainda.</div>";
        }

        StringBuilder cards = new StringBuilder();
        for (JSONObject o : list) cards.append(renderSsrCard(o, role));
        return "cozinha".equals(role)
                ? "<div class=\"kitchen-grid\">" + cards.toString() + "</div>"
                : cards.toString();
    }

    private String renderSsrCard(JSONObject o, String role) {
        long createdAt = o.optLong("createdAt", System.currentTimeMillis());
        String hhmm = new SimpleDateFormat("HH:mm", Locale.getDefault()).format(new Date(createdAt));
        String st = o.optString("status", "");
        StringBuilder items = new StringBuilder();
        JSONArray arr = o.optJSONArray("items");
        if (arr != null) {
            for (int i = 0; i < arr.length(); i++) {
                JSONObject it = arr.optJSONObject(i);
                if (it == null) continue;
                items.append("<li><b>").append(it.optInt("qtd", 1)).append("×</b> ")
                        .append(escHtml(it.optString("nome", "")));
                String obs = it.optString("obs", "");
                if (!obs.isEmpty()) items.append("<span class=\"item-obs\">").append(escHtml(obs)).append("</span>");
                items.append("</li>");
            }
        }
        String actions = "";
        if ("cozinha".equals(role)) {
            String label = null, nextStatus = null, cls = "";
            if ("pendente".equals(st)) { label = "🔥 Iniciar preparo"; nextStatus = "em_preparo"; cls = "blue"; }
            else if ("em_preparo".equals(st)) { label = "✅ Marcar PRONTO"; nextStatus = "pronto"; cls = "green"; }
            else if ("pronto".equals(st)) { label = "🍽️ Entregue"; nextStatus = "entregue"; cls = "ghost"; }
            StringBuilder sb = new StringBuilder("<div class=\"actions\">");
            if (label != null) {
                sb.append("<button class=\"btn ").append(cls).append(" small\" type=\"button\" data-next=\"")
                        .append(nextStatus).append("\" data-id=\"").append(escHtml(o.optString("id", "")))
                        .append("\">").append(label).append("</button>");
            }
            if (!"entregue".equals(st) && !"cancelado".equals(st)) {
                sb.append("<button class=\"btn danger small\" type=\"button\" data-next=\"cancelado\" data-id=\"")
                        .append(escHtml(o.optString("id", ""))).append("\">Cancelar</button>");
            }
            sb.append("</div>");
            actions = sb.toString();
        } else if (!"entregue".equals(st) && !"cancelado".equals(st)) {
            StringBuilder sb = new StringBuilder("<div class=\"actions\">");
            if ("pronto".equals(st)) {
                sb.append("<button class=\"btn green small\" type=\"button\" data-act=\"entregue\" data-id=\"")
                        .append(escHtml(o.optString("id", ""))).append("\">✓ Marcar como entregue</button>");
            }
            sb.append("<button class=\"btn danger small\" type=\"button\" data-act=\"cancelado\" data-id=\"")
                    .append(escHtml(o.optString("id", ""))).append("\">Cancelar</button></div>");
            actions = sb.toString();
        }

        String numHtml = o.optInt("numero", 0) > 0
                ? "<span class=\"num\">#" + pad2(o.optInt("numero", 0)) + "</span>" : "";
        String obsGeral = o.optString("obs", "");
        return "<div class=\"order " + escHtml(st) + "\" data-id=\"" + escHtml(o.optString("id", "")) + "\">"
                + "<div class=\"order-head\">" + numHtml
                + "<span class=\"mesa\">" + escHtml(formatMesa(o.optString("mesa", ""))) + "</span>"
                + "<span class=\"badge " + escHtml(st) + "\">" + escHtml(statusLabel(st)) + "</span>"
                + "<span class=\"time\">" + hhmm + "</span></div>"
                + "<ul>" + items.toString() + "</ul>"
                + (!obsGeral.isEmpty() ? "<div class=\"obs-geral\">📝 " + escHtml(obsGeral) + "</div>" : "")
                + actions + "</div>";
    }

    private static String statusLabel(String st) {
        if ("pendente".equals(st)) return "Pendente";
        if ("em_preparo".equals(st)) return "Em preparo";
        if ("pronto".equals(st)) return "Pronto!";
        if ("entregue".equals(st)) return "Entregue";
        if ("cancelado".equals(st)) return "Cancelado";
        return st;
    }

    private static String formatMesa(String mesa) {
        String t = mesa == null ? "" : mesa.trim();
        if (t.matches("\\d+")) return "Mesa " + t;
        return t;
    }

    private static String pad2(int n) {
        String s = String.valueOf(n);
        return s.length() < 2 ? "0" + s : s;
    }

    private static String escHtml(String s) {
        if (s == null) return "";
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            switch (c) {
                case '&': sb.append("&amp;"); break;
                case '<': sb.append("&lt;"); break;
                case '>': sb.append("&gt;"); break;
                case '"': sb.append("&quot;"); break;
                case '\'': sb.append("&#39;"); break;
                default: sb.append(c);
            }
        }
        return sb.toString();
    }

    // -------------------------------------------------------------- IPs da rede local

    public static List<String> detectLocalIPs() {
        List<String> found = new ArrayList<>();
        try {
            Enumeration<NetworkInterface> ifaces = NetworkInterface.getNetworkInterfaces();
            while (ifaces.hasMoreElements()) {
                NetworkInterface ni = ifaces.nextElement();
                if (!ni.isUp() || ni.isLoopback()) continue;
                Enumeration<InetAddress> addrs = ni.getInetAddresses();
                while (addrs.hasMoreElements()) {
                    InetAddress addr = addrs.nextElement();
                    if (!(addr instanceof Inet4Address)) continue;
                    String ip = addr.getHostAddress();
                    if (ip == null || ip.equals("127.0.0.1") || ip.equals("0.0.0.0")) continue;
                    if (!found.contains(ip)) found.add(ip);
                }
            }
        } catch (Exception ignored) {
        }
        Collections.sort(found, new Comparator<String>() {
            @Override
            public int compare(String a, String b) {
                return Integer.compare(ipPriority(a), ipPriority(b));
            }
        });
        return found;
    }

    public static String primaryLanIp() {
        for (String ip : detectLocalIPs()) {
            if (!ip.startsWith("169.254.")) return ip;
        }
        List<String> ips = detectLocalIPs();
        return ips.isEmpty() ? null : ips.get(0);
    }

    private static int ipPriority(String ip) {
        if (ip.startsWith("192.168.")) return 1;
        if (ip.startsWith("10.")) return 3;
        String[] parts = ip.split("\\.");
        if (parts.length == 4) {
            try {
                int a = Integer.parseInt(parts[0]);
                int b = Integer.parseInt(parts[1]);
                int c = Integer.parseInt(parts[2]);
                if (a == 172 && b >= 16 && b <= 31) return 2;
                if (a == 100 && b >= 64 && b <= 127) return 9;
                if (a == 169 && b == 254) return 10;
                if (a == 192 && b == 168) return 1;
                if (a == 10) return 3;
            } catch (NumberFormatException ignored) {
            }
        }
        return 5;
    }
}
