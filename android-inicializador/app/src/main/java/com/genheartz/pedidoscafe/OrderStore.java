package com.genheartz.pedidoscafe;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.List;
import java.util.Random;

/**
 * Pedidos e cardápio salvos em data/orders.json e data/menu.json,
 * no MESMO formato que o server.js (Node/Termux) usa — assim trocar
 * de um para o outro não perde nada.
 */
public class OrderStore {

    public static final String[] DEFAULT_MENU = {
            "Café expresso", "Café com leite", "Cappuccino", "Suco natural",
            "Água", "Refrigerante", "Pão na chapa", "Misto quente",
            "Pão de queijo", "Coxinha", "Fatia de bolo", "Prato feito",
            "Porção", "Sobremesa"
    };

    public static final String[] VALID_STATUS = {
            "pendente", "em_preparo", "pronto", "entregue", "cancelado"
    };

    private final File ordersFile;
    private final File menuFile;

    private final List<JSONObject> orders = new ArrayList<>();
    private final List<String> menuItems = new ArrayList<>();
    private int nextOrderNumber = 1;
    private final Random random = new Random();

    public OrderStore(File dataDir) {
        this.ordersFile = new File(dataDir, "orders.json");
        this.menuFile = new File(dataDir, "menu.json");
        load();
    }

    // ------------------------------------------------------------------ load

    private void load() {
        synchronized (this) {
            orders.clear();
            nextOrderNumber = 1;
            try {
                if (ordersFile.isFile()) {
                    String text = readTextFile(ordersFile);
                    JSONArray arr = new JSONArray(text);
                    int maxNum = 0;
                    for (int i = 0; i < arr.length(); i++) {
                        JSONObject o = arr.getJSONObject(i);
                        orders.add(o);
                        int n = o.optInt("numero", 0);
                        if (n > maxNum) maxNum = n;
                    }
                    nextOrderNumber = maxNum + 1;
                }
            } catch (Exception e) {
                ServerManager.log("⚠️ Aviso ao ler pedidos salvos: " + e.getMessage());
                orders.clear();
            }

            menuItems.clear();
            Collections.addAll(menuItems, DEFAULT_MENU);
            try {
                if (menuFile.isFile()) {
                    String text = readTextFile(menuFile);
                    JSONArray arr = new JSONArray(text);
                    if (arr.length() > 0) {
                        menuItems.clear();
                        for (int i = 0; i < arr.length(); i++) menuItems.add(arr.getString(i));
                    }
                }
            } catch (Exception ignored) {
            }
        }
    }

    // ------------------------------------------------------------------ save

    private void saveOrdersLocked() {
        try {
            ordersFile.getParentFile().mkdirs();
            JSONArray arr = sortedOrdersArrayLocked();
            writeAtomic(ordersFile, arr.toString(2).getBytes(StandardCharsets.UTF_8));
        } catch (Exception e) {
            ServerManager.log("⚠️ Aviso ao salvar pedidos: " + e.getMessage());
        }
    }

    private void saveMenuLocked() {
        try {
            menuFile.getParentFile().mkdirs();
            JSONArray arr = new JSONArray(menuItems);
            writeAtomic(menuFile, arr.toString(2).getBytes(StandardCharsets.UTF_8));
        } catch (Exception e) {
            ServerManager.log("⚠️ Aviso ao salvar cardápio: " + e.getMessage());
        }
    }

    private static void writeAtomic(File target, byte[] bytes) throws IOException {
        File tmp = new File(target.getParentFile(), target.getName() + ".tmp");
        FileOutputStream fos = new FileOutputStream(tmp);
        try {
            fos.write(bytes);
            fos.flush();
        } finally {
            fos.close();
        }
        if (!tmp.renameTo(target)) {
            // renameTo falha em alguns sistemas de arquivos: apaga e tenta de novo
            target.delete();
            tmp.renameTo(target);
        }
    }

    private static String readTextFile(File f) throws IOException {
        InputStream in = new FileInputStream(f);
        try {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) != -1) out.write(buf, 0, n);
            return new String(out.toByteArray(), StandardCharsets.UTF_8);
        } finally {
            in.close();
        }
    }

    // ---------------------------------------------------------------- queries

    public synchronized JSONArray sortedOrdersArray() {
        return sortedOrdersArrayLocked();
    }

    private JSONArray sortedOrdersArrayLocked() {
        List<JSONObject> copy = new ArrayList<>(orders);
        Collections.sort(copy, new Comparator<JSONObject>() {
            @Override
            public int compare(JSONObject a, JSONObject b) {
                long ta = a.optLong("createdAt", 0);
                long tb = b.optLong("createdAt", 0);
                return Long.compare(ta, tb);
            }
        });
        return new JSONArray(new ArrayList<Object>(copy));
    }

    public synchronized JSONArray activeOrdersArray() {
        JSONArray all = sortedOrdersArrayLocked();
        JSONArray out = new JSONArray();
        for (int i = 0; i < all.length(); i++) {
            JSONObject o = all.optJSONObject(i);
            if (o == null) continue;
            String st = o.optString("status", "");
            if (!"entregue".equals(st) && !"cancelado".equals(st)) out.put(o);
        }
        return out;
    }

    public synchronized List<String> getMenu() {
        return new ArrayList<>(menuItems);
    }

    public synchronized int countOrders() {
        return orders.size();
    }

    // ---------------------------------------------------------------- mutações

    /** Cria um pedido. Lança IllegalArgumentException com a mensagem para o usuário em caso de erro. */
    public synchronized JSONObject createOrder(JSONObject body) throws JSONException {
        String mesa = body.optString("mesa", "").trim();
        JSONArray rawItems = body.optJSONArray("items");
        List<JSONObject> items = new ArrayList<>();
        if (rawItems != null) {
            for (int i = 0; i < rawItems.length(); i++) {
                JSONObject it = rawItems.optJSONObject(i);
                if (it == null) continue;
                String nome = it.optString("nome", "").trim();
                if (nome.isEmpty()) continue;
                int qtd = it.optInt("qtd", 1);
                if (qtd < 1) qtd = 1;
                JSONObject item = new JSONObject();
                item.put("nome", nome);
                item.put("qtd", qtd);
                item.put("obs", it.optString("obs", "").trim());
                items.add(item);
            }
        }
        if (mesa.isEmpty()) throw new IllegalArgumentException("Informe a mesa, balcão ou cliente.");
        if (items.isEmpty()) throw new IllegalArgumentException("Adicione pelo menos 1 item.");

        long now = System.currentTimeMillis();
        JSONObject order = new JSONObject();
        order.put("id", uid());
        order.put("numero", nextOrderNumber++);
        order.put("mesa", mesa);
        order.put("items", new JSONArray(items));
        order.put("obs", body.optString("obs", "").trim());
        order.put("status", "pendente");
        order.put("createdAt", now);
        order.put("updatedAt", now);
        orders.add(order);
        saveOrdersLocked();
        return order;
    }

    /** Atualiza o status. Retorna o pedido atualizado, ou null se o status for inválido / não existir. */
    public synchronized JSONObject patchStatus(String id, JSONObject body) throws JSONException {
        String status = body.optString("status", "");
        boolean valid = false;
        for (String v : VALID_STATUS) if (v.equals(status)) valid = true;
        if (!valid) return null;
        for (JSONObject o : orders) {
            if (id.equals(o.optString("id", ""))) {
                o.put("status", status);
                o.put("updatedAt", System.currentTimeMillis());
                saveOrdersLocked();
                return o;
            }
        }
        return null;
    }

    public synchronized JSONObject findById(String id) {
        for (JSONObject o : orders) {
            if (id.equals(o.optString("id", ""))) return o;
        }
        return null;
    }

    public synchronized boolean deleteById(String id) {
        for (int i = 0; i < orders.size(); i++) {
            if (id.equals(orders.get(i).optString("id", ""))) {
                orders.remove(i);
                saveOrdersLocked();
                return true;
            }
        }
        return false;
    }

    /** Remove entregues/cancelados (botão "Limpar finalizados"). */
    public synchronized int deleteCompleted() {
        int before = orders.size();
        List<JSONObject> keep = new ArrayList<>();
        for (JSONObject o : orders) {
            String st = o.optString("status", "");
            if (!"entregue".equals(st) && !"cancelado".equals(st)) keep.add(o);
        }
        orders.clear();
        orders.addAll(keep);
        saveOrdersLocked();
        return before - orders.size();
    }

    public synchronized void setMenu(List<String> items) {
        menuItems.clear();
        menuItems.addAll(items);
        saveMenuLocked();
    }

    private String uid() {
        return Long.toString(System.currentTimeMillis(), 36)
                + Long.toString(Math.abs(random.nextLong() % 100000000L), 36);
    }
}
