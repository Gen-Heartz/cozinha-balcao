package com.genheartz.pedidoscafe;

import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.text.method.ScrollingMovementMethod;
import android.view.View;
import android.widget.Button;
import android.widget.ProgressBar;
import android.widget.RadioGroup;
import android.widget.TextView;
import android.widget.Toast;

import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Tela inicial do Inicializador:
 *  [INICIAR] -> baixa o projeto do GitHub, sobe o servidor local e abre a WebView.
 *  [Atualizar do GitHub] -> baixa de novo (pedidos salvos são mantidos).
 */
public class MainActivity extends Activity {

    private TextView txtStatus;
    private TextView txtLan;
    private TextView txtProjectInfo;
    private TextView txtLog;
    private ProgressBar progressBar;
    private Button btnStart;
    private Button btnUpdate;
    private Button btnStop;
    private Button btnExit;
    private Button btnOpen;
    private Button btnCopy;

    private String selectedPath = "/";
    private boolean busy = false;
    private volatile boolean activityAlive = false;

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private ExecutorService executor;
    private ProjectDownloader downloader;

    private final ServerManager.StateListener serverListener = new ServerManager.StateListener() {
        @Override
        public void onStateChanged(final boolean running) {
            mainHandler.post(new Runnable() {
                @Override
                public void run() {
                    refreshUi();
                }
            });
        }

        @Override
        public void onLog(final String line) {
            mainHandler.post(new Runnable() {
                @Override
                public void run() {
                    refreshLog();
                }
            });
        }
    };

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_main);
        activityAlive = true;
        executor = Executors.newSingleThreadExecutor();
        downloader = new ProjectDownloader(this);

        txtStatus = findViewById(R.id.txtStatus);
        txtLan = findViewById(R.id.txtLan);
        txtProjectInfo = findViewById(R.id.txtProjectInfo);
        txtLog = findViewById(R.id.txtLog);
        progressBar = findViewById(R.id.progressBar);
        btnStart = findViewById(R.id.btnStart);
        btnUpdate = findViewById(R.id.btnUpdate);
        btnStop = findViewById(R.id.btnStop);
        btnExit = findViewById(R.id.btnExit);
        btnOpen = findViewById(R.id.btnOpen);
        btnCopy = findViewById(R.id.btnCopy);
        txtLog.setMovementMethod(new ScrollingMovementMethod());

        RadioGroup rgTela = findViewById(R.id.rgTela);
        ((android.widget.RadioButton) findViewById(R.id.optInicio)).setChecked(true);
        rgTela.setOnCheckedChangeListener(new RadioGroup.OnCheckedChangeListener() {
            @Override
            public void onCheckedChanged(RadioGroup group, int checkedId) {
                if (checkedId == R.id.optCaixa) selectedPath = "/caixa";
                else if (checkedId == R.id.optCozinha) selectedPath = "/cozinha";
                else selectedPath = "/";
            }
        });

        btnStart.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                onStartClicked(false, true);
            }
        });
        btnUpdate.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                onStartClicked(true, false);
            }
        });
        btnStop.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                stopService(new Intent(MainActivity.this, PedidosService.class));
                ServerManager.log("⏹ Servidor parado pelo usuário.");
                refreshUi();
            }
        });
        btnExit.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                // Desliga DE VEZ: para o serviço (o onDestroy dele derruba o
                // servidor e some a notificação) e fecha o app.
                // Só voltar/fechar a tela NÃO faz isso, porque o serviço em
                // primeiro plano continua rodando de propósito.
                ServerManager.log("🚪 Desligando servidor e fechando o app…");
                stopService(new Intent(MainActivity.this, PedidosService.class));
                finishAffinity();
            }
        });
        btnOpen.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                if (ServerManager.isRunning()) {
                    openWebView();
                } else {
                    toast("Toque em INICIAR primeiro.");
                }
            }
        });
        btnCopy.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                copyLanLinks();
            }
        });
        findViewById(R.id.btnGithub).setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(ProjectDownloader.REPO_URL)));
            }
        });

        ServerManager.addListener(serverListener);
        refreshUi();
        refreshLog();
    }

    @Override
    protected void onResume() {
        super.onResume();
        activityAlive = true;
        refreshUi();
    }

    @Override
    protected void onDestroy() {
        activityAlive = false;
        ServerManager.removeListener(serverListener);
        if (executor != null) executor.shutdownNow();
        super.onDestroy();
    }

    // ------------------------------------------------------------------ fluxo principal

    private void onStartClicked(final boolean forceDownload, final boolean openAfter) {
        if (busy) return;
        if (ServerManager.isRunning() && !forceDownload) {
            if (openAfter) openWebView();
            return;
        }

        busy = true;
        refreshUi();
        showProgress(true, 2, forceDownload ? "Atualizando do GitHub…" : "Baixando projeto do GitHub…");

        final boolean wasRunning = ServerManager.isRunning();
        if (wasRunning) {
            stopService(new Intent(this, PedidosService.class));
        }

        executor.execute(new Runnable() {
            @Override
            public void run() {
                String resultMessage;
                try {
                    if (wasRunning) {
                        // espera o serviço derrubar o servidor antes de trocar os arquivos
                        for (int i = 0; i < 30 && ServerManager.isRunning(); i++) {
                            try {
                                Thread.sleep(100);
                            } catch (InterruptedException ignored) {
                                Thread.currentThread().interrupt();
                                break;
                            }
                        }
                    }
                    resultMessage = downloader.ensureProject(forceDownload,
                            new ProjectDownloader.ProgressCallback() {
                                @Override
                                public void onProgress(final int percent, final String message) {
                                    if (!activityAlive) return;
                                    mainHandler.post(new Runnable() {
                                        @Override
                                        public void run() {
                                            if (activityAlive) showProgress(true, percent, message);
                                        }
                                    });
                                }
                            });
                } catch (Exception e) {
                    resultMessage = null;
                    final String error = e.getMessage();
                    ServerManager.log("❌ " + error);
                    runOnUi(new Runnable() {
                        @Override
                        public void run() {
                            busy = false;
                            showProgress(false, 0, "");
                            refreshUi();
                            toast("❌ " + error);
                        }
                    });
                    return;
                }

                final String msg = resultMessage;
                ServerManager.log(msg);

                // Sobe o servidor (serviço em primeiro plano)
                Intent serviceIntent = new Intent(MainActivity.this, PedidosService.class);
                if (Build.VERSION.SDK_INT >= 26) {
                    startForegroundService(serviceIntent);
                } else {
                    startService(serviceIntent);
                }

                // Espera a porta abrir (o serviço sobe o servidor no onStartCommand)
                boolean up = false;
                for (int i = 0; i < 50 && !up; i++) {
                    up = ServerManager.isRunning();
                    if (!up) {
                        try {
                            Thread.sleep(100);
                        } catch (InterruptedException ignored) {
                            Thread.currentThread().interrupt();
                            break;
                        }
                    }
                }

                final boolean started = up;
                runOnUi(new Runnable() {
                    @Override
                    public void run() {
                        busy = false;
                        showProgress(false, 0, "");
                        refreshUi();
                        if (!started) {
                            toast("❌ O servidor não iniciou. Tente de novo.");
                        } else if (openAfter) {
                            openWebView();
                        }
                    }
                });
            }
        });
    }

    private void runOnUi(Runnable r) {
        if (activityAlive) mainHandler.post(r);
    }

    private void openWebView() {
        Intent intent = new Intent(this, WebViewActivity.class);
        intent.putExtra(WebViewActivity.EXTRA_PATH, selectedPath);
        startActivity(intent);
    }

    // ------------------------------------------------------------------ UI

    private void showProgress(boolean show, int percent, String message) {
        progressBar.setVisibility(show ? View.VISIBLE : View.GONE);
        if (show) {
            progressBar.setProgress(Math.max(0, Math.min(100, percent)));
            txtStatus.setText(message);
        }
    }

    private void refreshUi() {
        if (txtStatus == null) return;
        boolean running = ServerManager.isRunning();

        if (!busy) {
            txtStatus.setText(running
                    ? "🟢 Servidor rodando — http://127.0.0.1:" + ServerManager.PORT
                    : "🔴 Servidor parado");
        }
        btnStart.setText(running ? "📱 Abrir tela no aparelho" : "▶  INICIAR");
        btnStop.setEnabled(running && !busy);
        btnExit.setEnabled(!busy);
        btnOpen.setEnabled(running && !busy);
        btnStart.setEnabled(!busy);
        btnUpdate.setEnabled(!busy);

        String ip = CafeHttpServer.primaryLanIp();
        if (!running) {
            txtLan.setText(ip != null
                    ? "Depois de iniciar, abra nos outros aparelhos:\n"
                    + "🧾 Caixa:   http://" + ip + ":" + ServerManager.PORT + "/caixa\n"
                    + "👨‍🍳 Cozinha: http://" + ip + ":" + ServerManager.PORT + "/cozinha"
                    : "Conecte este celular ao Wi-Fi e toque em INICIAR.");
        } else if (ip != null) {
            txtLan.setText("🧾 Caixa:   http://" + ip + ":" + ServerManager.PORT + "/caixa\n"
                    + "👨‍🍳 Cozinha: http://" + ip + ":" + ServerManager.PORT + "/cozinha");
        } else {
            txtLan.setText("Servidor rodando só neste aparelho (sem Wi-Fi detectado).");
        }

        txtProjectInfo.setText(downloader.describeProject());
    }

    private void refreshLog() {
        if (txtLog == null) return;
        txtLog.setText(ServerManager.getLogText());
        // rola para o fim
        txtLog.post(new Runnable() {
            @Override
            public void run() {
                int lines = txtLog.getLineCount();
                if (lines > 0) {
                    int y = txtLog.getLineHeight() * lines;
                    txtLog.scrollTo(0, Math.max(0, y - txtLog.getHeight()));
                }
            }
        });
    }

    private void copyLanLinks() {
        String ip = CafeHttpServer.primaryLanIp();
        if (ip == null) {
            toast("Nenhum endereço de rede detectado (conecte ao Wi-Fi).");
            return;
        }
        String text = "Pedidos Café\n"
                + "Caixa: http://" + ip + ":" + ServerManager.PORT + "/caixa\n"
                + "Cozinha: http://" + ip + ":" + ServerManager.PORT + "/cozinha";
        ClipboardManager clipboard = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
        if (clipboard != null) {
            clipboard.setPrimaryClip(ClipData.newPlainText("Pedidos Café", text));
            toast("📋 Endereços copiados!");
        }
    }

    private void toast(String message) {
        Toast.makeText(this, message, Toast.LENGTH_LONG).show();
    }

    // Usado só para deixar explícito que a lista lida (caso seja usada no futuro)
    @SuppressWarnings("unused")
    private List<String> lanIps() {
        return CafeHttpServer.detectLocalIPs();
    }
}
