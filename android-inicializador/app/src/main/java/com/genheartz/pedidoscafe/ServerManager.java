package com.genheartz.pedidoscafe;

import android.content.Context;

import java.io.IOException;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.List;
import java.util.Locale;

/**
 * Dono único do servidor dentro do processo: guarda o estado (parado/rodando),
 * o registro de mensagens para a tela e avisa quem estiver escutando.
 * A MainActivity escuta; o PedidosService é quem sobe/derruba o servidor.
 */
public class ServerManager {

    public static final int PORT = 3000;

    public interface StateListener {
        void onStateChanged(boolean running);
        void onLog(String line);
    }

    private static CafeHttpServer server;
    private static boolean running = false;
    private static final List<StateListener> listeners = new ArrayList<>();
    private static final List<String> logLines = new ArrayList<>();
    private static final int MAX_LOG = 200;
    private static final SimpleDateFormat TIME_FMT =
            new SimpleDateFormat("HH:mm:ss", Locale.getDefault());

    private ServerManager() {
    }

    public static synchronized void addListener(StateListener l) {
        if (l != null && !listeners.contains(l)) listeners.add(l);
    }

    public static synchronized void removeListener(StateListener l) {
        listeners.remove(l);
    }

    public static synchronized boolean isRunning() {
        return running;
    }

    public static synchronized CafeHttpServer getServer() {
        return server;
    }

    public static synchronized String getLogText() {
        StringBuilder sb = new StringBuilder();
        for (String line : logLines) sb.append(line).append("\n");
        return sb.toString();
    }

    public static void log(String message) {
        String line = "[" + TIME_FMT.format(new Date()) + "] " + message;
        List<StateListener> copy;
        synchronized (ServerManager.class) {
            logLines.add(line);
            while (logLines.size() > MAX_LOG) logLines.remove(0);
            copy = new ArrayList<>(listeners);
        }
        for (StateListener l : copy) {
            try {
                l.onLog(line);
            } catch (Exception ignored) {
            }
        }
    }

    private static void notifyState(boolean value) {
        List<StateListener> copy;
        synchronized (ServerManager.class) {
            copy = new ArrayList<>(listeners);
        }
        for (StateListener l : copy) {
            try {
                l.onStateChanged(value);
            } catch (Exception ignored) {
            }
        }
    }

    /** Sobe o servidor na porta 3000. Se já estiver rodando, não faz nada. */
    public static synchronized void startServer(Context context) throws IOException {
        if (running && server != null) return;
        Context appCtx = context.getApplicationContext();
        ProjectDownloader downloader = new ProjectDownloader(appCtx);
        server = new CafeHttpServer(appCtx, PORT, downloader.publicDir(), downloader.dataDir());
        server.start();
        running = true;
        log("🟢 Servidor rodando na porta " + PORT + " (http://127.0.0.1:" + PORT + ")");
        notifyState(true);
    }

    /** Derruba o servidor. */
    public static synchronized void stopServer() {
        if (server != null) {
            try {
                server.stop();
            } catch (Exception ignored) {
            }
            server = null;
        }
        if (running) {
            running = false;
            log("🔴 Servidor parado.");
            notifyState(false);
        }
    }
}
