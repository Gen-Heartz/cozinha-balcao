# ☕ Pedidos Café — Caixa ↔ Cozinha (Rede Local / Termux)

Sistema leve em **Node.js puro (zero dependências)** para comunicação instantânea entre o **Caixa** e a **Cozinha** de um café, lanchonete ou restaurante usando apenas celulares/tablets na mesma rede Wi-Fi (ou roteador Wi-Fi do próprio celular).

---

## 🛠️ O que foi corrigido na v2.0 (Termux / Android 11+)

1. **Fim do erro `"Não encontrado"`**: todas as páginas (`index.html`, `caixa.html`, `cozinha.html`, CSS e JS) agora também vêm **embutidas dentro do próprio `server.js`**. Mesmo que apenas `server.js` e `package.json` estejam na pasta `~/projetos/Café-Pedidos` (sem a pasta `public/`), tudo abre normalmente!
2. **Fim do erro `Cannot bind netlink socket: Permission denied`**: a partir do Android 11+, o sistema bloqueia o comando `ip addr show wlan0` no Termux sem root. Agora o próprio `server.js` **descobre e mostra o IP do Wi-Fi automaticamente** quando você roda `npm start` (e também exibe os links prontos para copiar na tela inicial).
3. **Sem precisar parar o servidor com `Ctrl+C`**: como o IP já aparece direto no `npm start`, você mantém o servidor rodando o tempo todo.

---

## 📱 Jeito mais fácil: app Inicializador (APK, sem Termux)

[`android-inicializador/`](android-inicializador/README.md) é um aplicativo Android que elimina o Termux e os comandos:

1. Instale o APK `PedidosCafe-Inicializador.apk` (baixável na aba **Releases** do GitHub ou como artefato do workflow **Build APK Inicializador** em Actions — ele é compilado automaticamente pelo GitHub Actions).
2. Abra o app e toque em **▶ INICIAR**: ele baixa a versão mais nova deste projeto direto do GitHub, inicia o servidor **dentro do próprio celular** e abre a tela (Início, Caixa ou Cozinha) numa WebView.
3. Para os outros aparelhos, o app mostra os endereços `http://IP:3000/caixa` e `http://IP:3000/cozinha` no mesmo Wi-Fi. Os pedidos ficam salvos no aparelho, mesmo ao atualizar o projeto pelo botão **“Atualizar do GitHub”**.

Detalhes, arquitetura e como compilar: [`android-inicializador/README.md`](android-inicializador/README.md).

---

## 🚀 Como rodar no Termux

Dentro da sua pasta (ex.: `~/projetos/Café-Pedidos`), basta atualizar o arquivo **`server.js`** e rodar:

```bash
cd ~/projetos/Café-Pedidos
npm start
```

O terminal vai mostrar algo assim:

```text
======================================================
  ☕ Pedidos Café — SERVIDOR RODANDO!
======================================================
  📱 NESTE CELULAR (navegador Chrome/Firefox):
     Início  : http://localhost:3000
     Caixa   : http://localhost:3000/caixa
     Cozinha : http://localhost:3000/cozinha

  📡 NO OUTRO CELULAR / TABLET (no mesmo Wi-Fi):
     Caixa   : http://192.168.1.50:3000/caixa
     Cozinha : http://192.168.1.50:3000/cozinha

  ⚠️  IMPORTANTE: NÃO aperte Ctrl+C!
     Mantenha o Termux aberto rodando este servidor.
======================================================
```

---

## 📲 Instalar como aplicativo (Android e iOS)

O sistema agora é um **PWA**: cada tela pode virar um "aplicativo" com ícone próprio na tela inicial, abrindo em tela cheia (sem a barra do navegador).

- **Android (Chrome):** abra a tela desejada (ex.: `http://IP:3000/cozinha`) → menu **⋮** → **"Adicionar à tela inicial"** (ou "Instalar app").
- **iPhone/iPad (Safari):** abra a tela desejada → botão **Compartilhar** (quadrado com seta) → **"Adicionar à Tela de Início"**.

Instalando a partir de `/cozinha` o app abre direto na Cozinha; a partir de `/caixa`, direto no Caixa — cada um com seu nome e ícone.

### ❗ "Só aparece a opção de atalho, não de app" — como resolver

Em `http://` (sem https), Chrome e Brave **ignoram o manifesto e o service worker** por segurança, então só oferecem o atalho simples (que abre com a barra do navegador). Há dois jeitos de destravar o app de verdade (tela cheia, sem barra):

**Opção A — rápida, configurando cada celular (sem mexer no servidor):**

1. No celular, abra `chrome://flags` (no Brave: `brave://flags`);
2. Pesquise por **"Insecure origins treated as secure"**;
3. Mude para **Enabled** e, na caixa de texto, digite o endereço do servidor, ex.: `http://192.168.1.50:3000`;
4. Toque em **Relaunch** para reiniciar o navegador;
5. Abra de novo `http://192.168.1.50:3000/cozinha` → menu ⋮ → agora aparece **"Instalar app"** / "Adicionar à tela inicial" com tela cheia.

> Se o IP do servidor mudar, é preciso atualizar o endereço na flag.

**Opção B — definitiva, ativando HTTPS no servidor (recomendada):**

1. No Termux (uma vez): `pkg install openssl-tool`
2. Na pasta do projeto: `bash tools/gerar-certificado.sh`
3. Reinicie o servidor (`npm start`) — ele passa a rodar **também em `https://IP:3443`**;
4. Em cada celular, **apenas na 1ª vez**, instale o certificado local:
   - Baixe-o abrindo `http://IP:3000/ca.crt`;
   - **Android:** Configurações → Segurança → Criptografia e credenciais → Instalar certificado → **Certificado de CA** → escolha o arquivo baixado;
   - **iPhone:** abra o arquivo baixado → Ajustes → Perfil baixado → Instalar → depois Ajustes → Geral → Sobre → Confiança de certificados → **ativar**;
5. Abra `https://IP:3443/cozinha` (ou `/caixa`) → menu ⋮ → **"Instalar app"**. Com https o service worker também funciona (cache offline das telas).

> Se o IP do Wi-Fi mudar, rode `bash tools/gerar-certificado.sh` de novo e reinicie — **os celulares não precisam reinstalar nada** (a autoridade local instalada continua valendo).

> **Nota sobre o Chrome:** como o servidor está numa rede local, o Chrome não consegue gerar o "pacote" oficial do app via Google, então ele cria o ícone diretamente — mas o resultado é o mesmo: abre em **tela cheia, sem barra de navegador**, como aplicativo. No Brave a instalação é direta.

### 🔊 Som da cozinha

O alerta de novo pedido na cozinha agora toca **3 toques "ding-dong" em volume máximo** (bem mais alto que antes) + vibração longa. Lembre-se de tocar em **"🔔 Ativar som de novos pedidos"** uma vez após abrir a tela (exigência dos navegadores) e deixar o volume de mídia do aparelho no máximo.

### 📴 Tela sempre ligada

As telas da **Cozinha** e do **Caixa** agora impedem automaticamente que o celular/tablet apague a tela:

- Em **https** (ou com a flag da Opção A): usa a *Wake Lock API* do navegador — ativa sozinha ao abrir a página e reativa ao voltar para a aba;
- Em **http** comum ou navegadores antigos: usa um vídeo invisível em loop, ativado no **primeiro toque na tela** (regra dos navegadores).

Quando ativar, aparece o aviso *"📱 Tela permanecerá sempre ligada"*. Dica extra: se o aparelho fica sempre na tomada, você também pode ativar **Opções do desenvolvedor → Permanecer ativo** no Android.

### ✏️ Se editar os arquivos da pasta `public/`

Os arquivos web continuam embutidos no `server.js`. Depois de editar qualquer arquivo em `public/` (incluindo ícones), rode:

```bash
npm run build
```

Isso regenera os blocos `EMBEDDED_FILES` e `EMBEDDED_BINARY` do `server.js` automaticamente.

---

## ⚠️ Checklist importante para funcionar de primeira

1. **NÃO aperte `Ctrl+C` (`^C`) no Termux** depois do `npm start`! Quando você aperta `Ctrl+C`, o servidor desliga e o navegador não encontra mais a página.
   - Se precisar digitar outro comando no Termux sem desligar o servidor, deslize o dedo da **borda esquerda da tela para a direita** e toque em **New Session** (nova aba).
2. **Digite sempre `http://` (sem o `s`)** no navegador:
   - No celular que está hospedando (Celular A): `http://localhost:3000/caixa` (ou `http://127.0.0.1:3000/caixa`)
   - No celular da cozinha (Celular B): `http://IP-MOSTRADO:3000/cozinha` (ex.: `http://192.168.1.50:3000/cozinha`)
3. **Mesma rede Wi-Fi (ou Roteador do Celular A)**:
   - Os dois aparelhos precisam estar no mesmo Wi-Fi **OU** você pode ligar o **Roteador Wi-Fi (Hotspot)** do Celular A e conectar o Celular B nele (funciona mesmo sem internet!).
   - Se o Wi-Fi local não tiver internet, desligue os **Dados Móveis (4G/5G)** nos celulares ou aceite o aviso do Android *"Manter conexão Wi-Fi"*, para o celular não tentar buscar o IP pela operadora.
4. **Como ver o IP manualmente no Android (se precisar)**:
   - Vá em **Configurações do Android → Wi-Fi → toque na rede conectada → Endereço IP**.
   - Nunca precisa usar `ip addr` no Termux.
