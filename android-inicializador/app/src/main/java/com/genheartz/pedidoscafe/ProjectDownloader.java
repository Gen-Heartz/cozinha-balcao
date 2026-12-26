package com.genheartz.pedidoscafe;

import android.content.Context;
import android.content.SharedPreferences;
import android.content.res.AssetManager;

import java.io.BufferedInputStream;
import java.io.BufferedOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

/**
 * Baixa o projeto mais novo do GitHub (ZIP da branch main), extrai com
 * proteção contra "zip slip" e troca a pasta do projeto.
 *
 * Estrutura interna (getFilesDir()):
 *   projeto/           <- código baixado do GitHub (pode ser substituído)
 *   data/orders.json   <- pedidos salvos (NUNCA substituído pelo download)
 *   data/menu.json     <- cardápio salvo (NUNCA substituído pelo download)
 *   download/          <- zip temporário (pode ser apagado)
 */
public class ProjectDownloader {

    public static final String REPO_OWNER = "Gen-Heartz";
    public static final String REPO_NAME = "cozinha-balcao";
    public static final String REPO_URL = "https://github.com/" + REPO_OWNER + "/" + REPO_NAME;
    public static final String ZIP_URL =
            "https://codeload.github.com/" + REPO_OWNER + "/" + REPO_NAME + "/zip/refs/heads/main";
    private static final String ZIP_URL_FALLBACK =
            "https://github.com/" + REPO_OWNER + "/" + REPO_NAME + "/archive/refs/heads/main.zip";

    private static final String PREFS = "inicializador";
    private static final String KEY_LAST_DOWNLOAD = "lastDownloadAt";
    private static final String KEY_LAST_SOURCE = "lastSource";

    public interface ProgressCallback {
        void onProgress(int percent, String message);
    }

    private final Context appContext;

    public ProjectDownloader(Context context) {
        this.appContext = context.getApplicationContext();
    }

    // ------------------------------------------------------------------ pastas

    public File projectRoot() {
        return new File(appContext.getFilesDir(), "projeto");
    }

    public File publicDir() {
        return new File(projectRoot(), "public");
    }

    public File dataDir() {
        return new File(appContext.getFilesDir(), "data");
    }

    public boolean hasProject() {
        return new File(publicDir(), "index.html").isFile();
    }

    public long getLastDownloadAt() {
        return prefs().getLong(KEY_LAST_DOWNLOAD, 0L);
    }

    public String getLastSource() {
        return prefs().getString(KEY_LAST_SOURCE, "");
    }

    public String describeProject() {
        if (!hasProject()) {
            return "Projeto: ainda não baixado neste aparelho (será baixado do GitHub ao iniciar).";
        }
        long at = getLastDownloadAt();
        String quando = at > 0
                ? new SimpleDateFormat("dd/MM/yyyy 'às' HH:mm", new Locale("pt", "BR")).format(new Date(at))
                : "data desconhecida";
        String fonte = getLastSource();
        if (fonte == null || fonte.isEmpty()) fonte = "GitHub";
        return "Projeto baixado (" + fonte + ") em " + quando + ".";
    }

    private SharedPreferences prefs() {
        return appContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    private void markDownloaded(String source) {
        prefs().edit()
                .putLong(KEY_LAST_DOWNLOAD, System.currentTimeMillis())
                .putString(KEY_LAST_SOURCE, source)
                .apply();
    }

    // ------------------------------------------------------------------ garantir projeto

    /**
     * Garante que exista um projeto utilizável.
     * Se forceDownload=false e já houver projeto baixado, não baixa de novo.
     * Se o download falhar e já houver projeto anterior, mantém o anterior.
     * Se falhar e não houver projeto, usa a cópia embutida no APK (assets).
     * Retorna uma descrição curta do que aconteceu (para o log).
     */
    public String ensureProject(boolean forceDownload, ProgressCallback cb) throws IOException {
        if (!forceDownload && hasProject()) {
            return "Projeto já baixado neste aparelho — usando a cópia local.";
        }
        try {
            downloadAndInstall(cb);
            markDownloaded("GitHub");
            return "✅ Projeto atualizado a partir do GitHub.";
        } catch (Exception e) {
            if (hasProject()) {
                return "⚠️ Não consegui baixar do GitHub (" + e.getMessage()
                        + ") — mantendo a versão já baixada neste aparelho.";
            }
            if (ensureBundledFallback()) {
                markDownloaded("cópia do app");
                return "⚠️ Sem acesso ao GitHub (" + e.getMessage()
                        + ") — usando a cópia do projeto embutida no aplicativo.";
            }
            throw new IOException("Não foi possível baixar o projeto do GitHub nem usar a cópia do app. "
                    + "Verifique a internet deste celular. Detalhe: " + e.getMessage(), e);
        }
    }

    // ------------------------------------------------------------------ download

    private void downloadAndInstall(ProgressCallback cb) throws IOException {
        File downloadDir = new File(appContext.getFilesDir(), "download");
        downloadDir.mkdirs();
        File zipFile = new File(downloadDir, "projeto.zip.tmp");

        downloadZip(ZIP_URL, zipFile, cb);
        if (!zipFile.isFile() || zipFile.length() == 0) {
            // Tenta a URL reserva (archive do github.com, que redireciona)
            downloadZip(ZIP_URL_FALLBACK, zipFile, cb);
        }
        if (!zipFile.isFile() || zipFile.length() == 0) {
            throw new IOException("O arquivo baixado veio vazio.");
        }

        File extractDir = new File(downloadDir, "extracted");
        deleteRecursively(extractDir);
        extractDir.mkdirs();
        unzip(zipFile, extractDir, cb);

        File extractedRoot = findProjectRoot(extractDir);
        if (extractedRoot == null || !new File(extractedRoot, "public/index.html").isFile()) {
            throw new IOException("O ZIP baixado não contém o projeto esperado (public/index.html).");
        }

        // Troca a pasta do projeto de uma vez (data/ fica de fora, intacta)
        File staging = new File(downloadDir, "projeto-novo");
        deleteRecursively(staging);
        copyRecursive(extractedRoot, staging);

        File old = new File(downloadDir, "projeto-antigo");
        deleteRecursively(old);
        File target = projectRoot();
        if (target.isDirectory()) target.renameTo(old);
        if (!staging.renameTo(target)) {
            throw new IOException("Não consegui instalar o projeto na memória do app.");
        }
        deleteRecursively(old);
        deleteRecursively(extractDir);
    }

    private void downloadZip(String urlStr, File dest, ProgressCallback cb) throws IOException {
        if (cb != null) cb.onProgress(2, "Conectando ao GitHub…");
        HttpURLConnection conn = (HttpURLConnection) new URL(urlStr).openConnection();
        conn.setInstanceFollowRedirects(true);
        conn.setConnectTimeout(20000);
        conn.setReadTimeout(60000);
        conn.setRequestProperty("User-Agent", "PedidosCafe-Inicializador/1.0 (Android)");
        conn.setRequestProperty("Accept", "application/zip, */*");
        try {
            int code = conn.getResponseCode();
            if (code < 200 || code >= 300) {
                throw new IOException("GitHub respondeu HTTP " + code);
            }
            long total = conn.getContentLength();
            InputStream in = new BufferedInputStream(conn.getInputStream());
            FileOutputStream out = new FileOutputStream(dest);
            try {
                byte[] buf = new byte[16384];
                long done = 0;
                int n;
                int lastPct = -1;
                while ((n = in.read(buf)) != -1) {
                    out.write(buf, 0, n);
                    done += n;
                    if (total > 0 && cb != null) {
                        int pct = (int) Math.min(90, Math.max(2, done * 90 / total));
                        if (pct != lastPct) {
                            lastPct = pct;
                            cb.onProgress(pct, "Baixando projeto do GitHub (" + pct + "%)…");
                        }
                    }
                }
                out.flush();
            } finally {
                out.close();
                in.close();
            }
        } finally {
            conn.disconnect();
        }
    }

    // ------------------------------------------------------------------ unzip / copiar

    private void unzip(File zipFile, File destDir, ProgressCallback cb) throws IOException {
        InputStream fis = new FileInputStream(zipFile);
        ZipInputStream zis = new ZipInputStream(new BufferedInputStream(fis));
        try {
            ZipEntry entry;
            String destCanon = destDir.getCanonicalPath();
            if (cb != null) cb.onProgress(92, "Extraindo o projeto…");
            while ((entry = zis.getNextEntry()) != null) {
                File outFile = new File(destDir, entry.getName());
                String outCanon = outFile.getCanonicalPath();
                if (!outCanon.startsWith(destCanon + File.separator) && !outCanon.equals(destCanon)) {
                    throw new IOException("Entrada insegura no ZIP: " + entry.getName());
                }
                if (entry.isDirectory()) {
                    outFile.mkdirs();
                } else {
                    outFile.getParentFile().mkdirs();
                    OutputStream out = new BufferedOutputStream(new FileOutputStream(outFile));
                    try {
                        byte[] buf = new byte[16384];
                        int n;
                        while ((n = zis.read(buf)) != -1) out.write(buf, 0, n);
                        out.flush();
                    } finally {
                        out.close();
                    }
                }
                zis.closeEntry();
            }
        } finally {
            zis.close();
            fis.close();
        }
        if (cb != null) cb.onProgress(97, "Instalando o projeto…");
    }

    private File findProjectRoot(File extractDir) {
        File[] children = extractDir.listFiles();
        if (children == null) return null;
        // O ZIP do GitHub tem uma pasta-raiz só: cozinha-balcao-main/
        for (File c : children) {
            if (c.isDirectory() && new File(c, "public/index.html").isFile()) return c;
        }
        for (File c : children) {
            if (c.isDirectory()) {
                File nested = findProjectRoot(c);
                if (nested != null) return nested;
            }
        }
        if (new File(extractDir, "public/index.html").isFile()) return extractDir;
        return null;
    }

    public static boolean deleteRecursively(File f) {
        if (f == null || !f.exists()) return true;
        boolean ok = true;
        if (f.isDirectory()) {
            File[] children = f.listFiles();
            if (children != null) {
                for (File c : children) ok = deleteRecursively(c) && ok;
            }
        }
        ok = f.delete() && ok;
        return ok;
    }

    private static void copyRecursive(File src, File dst) throws IOException {
        if (src.isDirectory()) {
            dst.mkdirs();
            File[] children = src.listFiles();
            if (children != null) {
                for (File c : children) copyRecursive(c, new File(dst, c.getName()));
            }
        } else {
            dst.getParentFile().mkdirs();
            InputStream in = new BufferedInputStream(new FileInputStream(src));
            OutputStream out = new BufferedOutputStream(new FileOutputStream(dst));
            try {
                byte[] buf = new byte[16384];
                int n;
                while ((n = in.read(buf)) != -1) out.write(buf, 0, n);
                out.flush();
            } finally {
                out.close();
                in.close();
            }
        }
    }

    // ------------------------------------------------------------------ cópia embutida (fallback offline)

    /** Copia para projeto/public a versão do projeto embutida no APK (assets/public). */
    public boolean ensureBundledFallback() {
        try {
            AssetManager am = appContext.getAssets();
            String[] names = am.list("public");
            if (names == null || names.length == 0) return false;
            File target = publicDir();
            if (!target.isDirectory()) target.mkdirs();
            boolean copied = copyAssetsRecursive(am, "public", target);
            if (copied && new File(target, "index.html").isFile()) {
                // Garante também um server.js informativo na raiz do projeto local
                return true;
            }
            return false;
        } catch (Exception e) {
            return false;
        }
    }

    private boolean copyAssetsRecursive(AssetManager am, String assetPath, File dstDir) throws IOException {
        String[] children = am.list(assetPath);
        if (children == null || children.length == 0) {
            // É um arquivo
            InputStream in = am.open(assetPath);
            OutputStream out = new BufferedOutputStream(new FileOutputStream(new File(dstDir.getParentFile(), dstDir.getName())));
            try {
                byte[] buf = new byte[16384];
                int n;
                while ((n = in.read(buf)) != -1) out.write(buf, 0, n);
                out.flush();
            } finally {
                out.close();
                in.close();
            }
            return true;
        }
        dstDir.mkdirs();
        boolean any = false;
        for (String child : children) {
            any = copyAssetsRecursive(am, assetPath + "/" + child, new File(dstDir, child)) || any;
        }
        return any;
    }
}
