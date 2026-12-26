# 📱 Pedidos Café — App Inicializador (APK, sem Termux)

Um aplicativinho Android que faz tudo sozinho:

1. Você instala o APK **uma vez**;
2. abre o app e toca em **▶ INICIAR**;
3. ele **baixa o projeto direto do GitHub** (`Gen-Heartz/cozinha-balcao`, branch `main`);
4. **inicia um servidor local dentro do próprio celular** (sem Termux, sem Node, sem comandos);
5. **abre o projeto numa WebView** já na tela escolhida (Início, Caixa ou Cozinha);
6. mostra os endereços `http://IP-DO-CELULAR:3000/caixa` e `/cozinha` para os outros aparelhos abrirem no navegador, no mesmo Wi-Fi.

Os pedidos e o cardápio ficam salvos **dentro do app** (`data/orders.json` e `data/menu.json`, no mesmo formato do `server.js`). Atualizar o projeto pelo botão **“⬇ Atualizar do GitHub”** baixa a versão nova **sem apagar os pedidos**.

> Precisa de internet apenas no primeiro toque em INICIAR (para baixar do GitHub). Se não houver internet na primeira vez, o app usa a cópia do projeto que já vem embutida no APK.

---

## 👤 Para quem vai usar (não técnico)

1. Baixe `PedidosCafe-Inicializador.apk` da [Release](https://github.com/Gen-Heartz/cozinha-balcao/releases) (ou do artefato da aba **Actions** do GitHub).
2. Toque no arquivo para instalar. Se o Android reclamar de “origem desconhecida”, permita a instalação para o navegador/arquivos (é o comportamento normal para apps fora da Play Store).
3. Abra **Pedidos Café** → escolha a tela (Início, 🧾 Caixa ou 👨‍🍳 Cozinha) → **▶ INICIAR**.
4. Pronto: a tela abre sozinha. Nos outros celulares do Wi-Fi, abra o endereço mostrado (ex.: `http://192.168.1.50:3000/cozinha`).

Enquanto o servidor estiver rodando, fica uma notificação fixa “☕ Pedidos Café — servidor rodando”. É ela que mantém o servidor ativo com a tela em segundo plano. **Só fechar ou voltar da tela não desliga**: o app continua servindo os outros aparelhos de propósito. Para desligar de vez:

- na tela inicial do Inicializador: **⏹ Parar servidor** (para o servidor, mas deixa o app aberto), ou
- **🚪 Desligar servidor e fechar o app** (para tudo e sai), ou
- na notificação fixa: ação **Parar**.

---

## 🧩 Como funciona por dentro

```
MainActivity        Tela inicial: INICIAR / Atualizar / Parar / endereços / log
   │
   ├─ ProjectDownloader   Baixa o ZIP da branch main do GitHub, extrai com
   │                      proteção anti "zip slip" e troca a pasta projeto/
   │                      (fallback: cópia embutida em assets/public)
   ├─ PedidosService      Serviço em primeiro plano + notificação + WakeLock
   │     └─ ServerManager -> CafeHttpServer (porta 3000, 0.0.0.0)
   │            ├─ OrderStore      orders.json / menu.json persistidos
   │            ├─ APIs idênticas às do server.js (orders, menu, health, info, SSE)
   │            └─ Arquivos de public/ + SSR inicial igual ao server.js
   └─ WebViewActivity     Abre http://127.0.0.1:3000/<caixa|cozinha> em tela cheia
```

Por que um servidor reimplementado em Java dentro do APK, em vez de rodar o `server.js`?
Porque um APK comum não tem Node.js embutido. Embutir o runtime Node deixaria o app enorme e frágil. A reimplementação mantém **as mesmas rotas e formatos** que as telas (`public/*.js`) já usam — incluindo os eventos SSE (`init`, `connected`, `ping` a cada 5s, `orders`, `order:new`, `orders:changed`, `menu:changed`) e a deteção de desconexão da v2.1 — então Caixa e Cozinha funcionam igualzinho, inclusive servindo outros aparelhos pelo navegador.

Compatibilidade: Android 5.0+ (API 21+), Java 17 no build, nenhuma dependência externa no app (só framework Android: WebView + `org.json`).

---

## 🔨 Como compilar o APK

### Opção A — GitHub Actions (recomendado, sem instalar nada)
O workflow [`.github/workflows/build-apk.yml`](../.github/workflows/build-apk.yml) compila o APK:

- **Actions → Build APK Inicializador → Run workflow** (manual), ou
- automaticamente a cada push na `main` que altere `android-inicializador/` ou `public/`, ou
- ao criar uma tag `inicializador-v*` — aí o APK também é publicado como asset da **Release** (link direto, sem precisar de login).

O APK fica como artefato `PedidosCafe-Inicializador-APK` (**PedidosCafe-Inicializador.apk**, build *debug* assinado com a chave de debug do Android — instalável diretamente, ideal para uso interno na cafeteria).

### Opção B — Android Studio / gradle local
Pré-requisitos: JDK 17, Android SDK 34.
```bash
cd android-inicializador
mkdir -p app/src/main/assets/public && cp -r ../public/. app/src/main/assets/public/
gradle wrapper --gradle-version 8.7 --distribution-type bin   # uma vez, se não houver wrapper
./gradlew assembleDebug
# APK em: app/build/outputs/apk/debug/app-debug.apk
```

> A cópia em `app/src/main/assets/public/` é gerada no build (está no `.gitignore`) — a fonte oficial continua sendo a pasta `../public`.

---

## 🔄 Atualizar o projeto web depois que o APK existe

- Edite as telas normalmente em `../public/` e faça commit/push para a branch `main`.
- No celular, abra o Inicializador e toque em **⬇ Atualizar do GitHub**: ele baixa a `main` nova e reinicia o servidor com ela, mantendo pedidos/cardápio.
- Se as rotas da API mudarem no `server.js`, replique a mudança em `CafeHttpServer.java`/`OrderStore.java` e gere um novo APK.

## Versões
| App | Versão |
|---|---|
| Inicializador Android | 1.0.1 (`versionCode 2`) — botão “Desligar servidor e fechar o app” |
| Projeto web servido | branch `main` (servidor compatível com o `server.js` v2.1.0) |
