// ============================================================================
// Pedidos Café v2.1 — Servidor Caixa <-> Cozinha (Rede Local / Termux)
// Zero dependências externas. Renderização híbrida (SSR + SSE + XHR ES5)
// para funcionar em 100% dos celulares/tablets novos ou antigos.
// ============================================================================

const http = require("http");
const fs = require("fs");
const path = require("path");
const dgram = require("dgram");
const os = require("os");
const { execFile } = require("child_process");
const { URL } = require("url");

const PORT = parseInt(process.env.PORT, 10) || 3000;
const HOST = "0.0.0.0";
const PUBLIC_DIR = path.join(__dirname, "public");
const DATA_DIR = path.join(__dirname, "data");
const ORDERS_FILE = path.join(DATA_DIR, "orders.json");
const MENU_FILE = path.join(DATA_DIR, "menu.json");

const DEFAULT_MENU = [
  "Café expresso", "Café com leite", "Cappuccino", "Suco natural",
  "Água", "Refrigerante", "Pão na chapa", "Misto quente",
  "Pão de queijo", "Coxinha", "Fatia de bolo", "Prato feito",
  "Porção", "Sobremesa"
];

const STATUS_LABEL = {
  pendente: "Pendente",
  em_preparo: "Em preparo",
  pronto: "Pronto!",
  entregue: "Entregue",
  cancelado: "Cancelado"
};

// ---------- Arquivos web embutidos (fonte principal garantida) ----------
const EMBEDDED_FILES = {
  "index.html": "<!DOCTYPE html>\n<html lang=\"pt-BR\">\n<head>\n<meta charset=\"UTF-8\">\n<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n<title>Pedidos Café — Caixa e Cozinha</title>\n<link rel=\"stylesheet\" href=\"/style.css\">\n<style>\n  .hero { text-align: center; padding: 34px 16px 10px; }\n  .hero .cup { font-size: 3.4rem; line-height: 1; }\n  .hero h1 { margin: 10px 0 6px; font-size: 1.7rem; }\n  .hero p { color: var(--muted); margin: 0; }\n  .wrap { max-width: 560px; margin: 18px auto 32px; padding: 0 16px; display: grid; gap: 14px; }\n  .choice {\n    text-decoration: none;\n    color: var(--ink);\n    background: var(--card);\n    border: 1.5px solid var(--border);\n    border-radius: 16px;\n    padding: 20px;\n    box-shadow: var(--shadow);\n    display: flex;\n    align-items: center;\n    gap: 16px;\n  }\n  .choice:active { transform: scale(0.98); }\n  .choice .icon { font-size: 2.3rem; }\n  .choice h2 { margin: 0 0 4px; font-size: 1.2rem; }\n  .choice p { margin: 0; color: var(--muted); font-size: 0.92rem; }\n</style>\n</head>\n<body>\n  <div class=\"hero\">\n    <div class=\"cup\">☕</div>\n    <h1>Pedidos Café</h1>\n    <p>Escolha a função deste aparelho:</p>\n  </div>\n\n  <div class=\"wrap\">\n    <a class=\"choice\" href=\"/caixa\">\n      <div class=\"icon\">🧾</div>\n      <div>\n        <h2>Caixa / Atendimento</h2>\n        <p>Anotar pedidos das mesas ou balcão e enviar para a cozinha.</p>\n      </div>\n    </a>\n\n    <a class=\"choice\" href=\"/cozinha\">\n      <div class=\"icon\">👨‍🍳</div>\n      <div>\n        <h2>Cozinha</h2>\n        <p>Receber pedidos na hora com aviso sonoro e marcar como pronto.</p>\n      </div>\n    </a>\n\n    <div class=\"lan-box\" id=\"lanBox\">\n      <strong>📡 Acesso em outros aparelhos no mesmo Wi-Fi:</strong>\n      <div id=\"lanLinks\" style=\"margin-top:6px; color:var(--muted);\">Detectando IP da rede local…</div>\n    </div>\n  </div>\n\n  <script src=\"/common.js\"></script>\n  <script>\n    (function () {\n      var box = document.getElementById('lanLinks');\n      api('/api/info', function (err, info) {\n        if (err || !info) {\n          box.textContent = 'Servidor ativo.';\n          return;\n        }\n        var ips = (info && info.ips && info.ips.length) ? info.ips : [];\n        var port = info.port || 3000;\n        if (!ips.length) {\n          box.innerHTML = 'Conecte o celular ao Wi-Fi e abra no outro aparelho usando <b>http://IP-DESTE-CELULAR:' + port + '/cozinha</b>.';\n          return;\n        }\n        var ip = ips[0];\n        var urlCozinha = 'http://' + ip + ':' + port + '/cozinha';\n        var urlCaixa = 'http://' + ip + ':' + port + '/caixa';\n        box.innerHTML =\n          '<div style=\"margin-top:4px; color:var(--ink);\">Digite no navegador do outro celular (use <b>http://</b>):</div>' +\n          '<div class=\"lan-row\"><div><small style=\"color:var(--muted);display:block\">Cozinha:</small><code>' + esc(urlCozinha) + '</code></div>' +\n          '<button class=\"btn ghost small\" type=\"button\" data-copy=\"' + esc(urlCozinha) + '\">Copiar</button></div>' +\n          '<div class=\"lan-row\"><div><small style=\"color:var(--muted);display:block\">Caixa:</small><code>' + esc(urlCaixa) + '</code></div>' +\n          '<button class=\"btn ghost small\" type=\"button\" data-copy=\"' + esc(urlCaixa) + '\">Copiar</button></div>' +\n          (ips.length > 1 ? '<div style=\"margin-top:8px;font-size:0.8rem;color:var(--muted);\">Outros IPs detectados: ' + esc(ips.slice(1).join(', ')) + '</div>' : '');\n        each(box.querySelectorAll('[data-copy]'), function (b) {\n          b.onclick = function () { copyText(b.getAttribute('data-copy')); };\n        });\n      });\n    })();\n  </script>\n</body>\n</html>\n",
  "caixa.html": "<!DOCTYPE html>\n<html lang=\"pt-BR\">\n<head>\n<meta charset=\"UTF-8\">\n<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n<title>Caixa — Novo Pedido</title>\n<link rel=\"stylesheet\" href=\"/style.css\">\n</head>\n<body>\n<header class=\"top\">\n  <a class=\"back\" href=\"/\">← Início</a>\n  <h1>🧾 Caixa</h1>\n  <span class=\"conn\" id=\"conn\">● Ativo</span>\n</header>\n\n<main>\n  <section class=\"card\">\n    <h2>Novo pedido</h2>\n\n    <label for=\"mesa\">Mesa / Balcão / Cliente</label>\n    <input id=\"mesa\" type=\"text\" placeholder=\"Ex.: 5, Balcão, Viagem ou nome do cliente\" autocomplete=\"off\">\n    <div class=\"mesas\" id=\"mesas\"></div>\n\n    <div style=\"display:flex; align-items:center; justify-content:space-between; margin-top:14px;\">\n      <label style=\"margin:0;\">Cardápio rápido — toque para adicionar</label>\n      <button class=\"btn ghost small\" id=\"editMenuBtn\" type=\"button\" style=\"padding:4px 10px; min-height:30px; font-size:0.8rem;\">✏️ Editar atalhos</button>\n    </div>\n    <div class=\"chips\" id=\"chips\"></div>\n    <div id=\"menuEditor\" style=\"display:none; margin-top:8px;\">\n      <div style=\"display:flex; gap:8px;\">\n        <input id=\"newMenuInput\" type=\"text\" placeholder=\"Novo item no atalho (ex.: X-Bacon)\" autocomplete=\"off\">\n        <button class=\"btn small\" id=\"addMenuBtn\" type=\"button\">＋ Salvar</button>\n      </div>\n      <small style=\"color:var(--muted); display:block; margin-top:4px;\">Toque num item vermelho acima para removê-lo dos atalhos.</small>\n    </div>\n\n    <label>Itens do pedido</label>\n    <div id=\"items\"></div>\n    <button class=\"btn ghost block\" id=\"addItem\" type=\"button\" style=\"margin-top:8px;\">＋ Digitar outro prato / bebida</button>\n\n    <label for=\"obs\">Observação geral do pedido (opcional)</label>\n    <textarea id=\"obs\" rows=\"2\" placeholder=\"Ex.: trazer tudo junto, para viagem, guardanapo extra…\"></textarea>\n\n    <div style=\"height:14px\"></div>\n    <button class=\"btn block\" id=\"send\" type=\"button\">📤 Enviar pedido para a Cozinha</button>\n  </section>\n\n  <section class=\"card\">\n    <div style=\"display:flex; align-items:center; justify-content:space-between; gap:8px; margin-bottom:10px; flex-wrap:wrap;\">\n      <h2 style=\"margin:0;\">Pedidos em andamento</h2>\n      <button class=\"btn ghost small\" id=\"clearDoneBtn\" type=\"button\">🧹 Limpar finalizados</button>\n    </div>\n    <div id=\"list\"><!--SSR_LIST--></div>\n  </section>\n</main>\n\n<!--SSR_STATE-->\n<script src=\"/common.js\"></script>\n<script src=\"/caixa.js\"></script>\n</body>\n</html>\n",
  "cozinha.html": "<!DOCTYPE html>\n<html lang=\"pt-BR\">\n<head>\n<meta charset=\"UTF-8\">\n<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n<title>Cozinha — Pedidos em Tempo Real</title>\n<link rel=\"stylesheet\" href=\"/style.css\">\n</head>\n<body>\n<header class=\"top\">\n  <a class=\"back\" href=\"/\">← Início</a>\n  <h1>👨‍🍳 Cozinha</h1>\n  <span class=\"conn\" id=\"conn\">● Ativo</span>\n</header>\n\n<main>\n  <div style=\"display:flex; gap:10px; align-items:center; justify-content:space-between; margin-bottom:12px; flex-wrap:wrap;\">\n    <button class=\"btn small\" id=\"soundBtn\" type=\"button\">🔔 Ativar som de novos pedidos</button>\n    <span style=\"color:var(--muted); font-size:0.9rem; font-weight:700;\" id=\"clock\"></span>\n  </div>\n\n  <div class=\"tabs\" id=\"tabs\">\n    <button data-f=\"active\" class=\"sel\" type=\"button\">Na fila</button>\n    <button data-f=\"pendente\" type=\"button\">Pendentes</button>\n    <button data-f=\"em_preparo\" type=\"button\">Em preparo</button>\n    <button data-f=\"pronto\" type=\"button\">Prontos</button>\n    <button data-f=\"all\" type=\"button\">Todos</button>\n  </div>\n\n  <div id=\"list\"><!--SSR_LIST--></div>\n</main>\n\n<!--SSR_STATE-->\n<script src=\"/common.js\"></script>\n<script src=\"/cozinha.js\"></script>\n</body>\n</html>\n",
  "style.css": ":root {\n  --bg: #faf6f0;\n  --card: #ffffff;\n  --ink: #241b13;\n  --muted: #7b6b5c;\n  --accent: #b84d18;\n  --accent-dark: #8f390e;\n  --green: #18794e;\n  --amber: #b45309;\n  --blue: #1d4ed8;\n  --red: #b91c1c;\n  --border: #e6dacb;\n  --radius: 14px;\n  --shadow: 0 2px 12px rgba(36, 27, 19, 0.08);\n}\n\n* {\n  box-sizing: border-box;\n  -webkit-tap-highlight-color: transparent;\n}\n\nbody {\n  margin: 0;\n  font-family: -apple-system, BlinkMacSystemFont, \"Segoe UI\", Roboto, Helvetica, Arial, sans-serif;\n  background: var(--bg);\n  color: var(--ink);\n  min-height: 100vh;\n}\n\nheader.top {\n  position: sticky;\n  top: 0;\n  z-index: 20;\n  background: var(--ink);\n  color: #fff;\n  padding: 12px 16px;\n  display: flex;\n  align-items: center;\n  gap: 12px;\n  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.18);\n}\n\nheader.top h1 {\n  font-size: 1.12rem;\n  margin: 0;\n  flex: 1;\n}\n\nheader.top a.back {\n  color: #fff;\n  text-decoration: none;\n  font-size: 0.88rem;\n  opacity: 0.9;\n  padding: 6px 10px;\n  border-radius: 8px;\n  background: rgba(255, 255, 255, 0.12);\n}\n\nmain {\n  max-width: 920px;\n  margin: 0 auto;\n  padding: 16px;\n}\n\n.card {\n  background: var(--card);\n  border: 1px solid var(--border);\n  border-radius: var(--radius);\n  box-shadow: var(--shadow);\n  padding: 16px;\n  margin-bottom: 16px;\n}\n\nh2 {\n  margin: 0 0 12px;\n  font-size: 1.08rem;\n}\n\nlabel {\n  display: block;\n  font-size: 0.84rem;\n  font-weight: 700;\n  color: var(--muted);\n  margin: 12px 0 6px;\n}\n\ninput, textarea, select {\n  width: 100%;\n  padding: 11px 12px;\n  font-size: 1rem;\n  font-family: inherit;\n  border: 1.5px solid var(--border);\n  border-radius: 10px;\n  background: #fff;\n  color: var(--ink);\n}\n\ninput:focus, textarea:focus {\n  outline: none;\n  border-color: var(--accent);\n}\n\nbutton {\n  font-family: inherit;\n  cursor: pointer;\n}\n\n.btn {\n  display: inline-flex;\n  align-items: center;\n  justify-content: center;\n  gap: 8px;\n  border: none;\n  border-radius: 10px;\n  padding: 12px 18px;\n  font-size: 1rem;\n  font-weight: 700;\n  background: var(--accent);\n  color: #fff;\n  min-height: 46px;\n  transition: transform 0.08s, opacity 0.15s;\n}\n\n.btn:active {\n  transform: scale(0.98);\n}\n\n.btn.block { width: 100%; }\n.btn.green { background: var(--green); }\n.btn.blue { background: var(--blue); }\n.btn.ghost { background: #f2ebe1; color: var(--ink); }\n.btn.danger { background: #fde8e8; color: var(--red); }\n.btn.small { padding: 7px 12px; min-height: 38px; font-size: 0.86rem; }\n.btn:disabled { opacity: 0.5; cursor: not-allowed; }\n\n/* Botões rápidos de mesa / local */\n.mesas {\n  display: flex;\n  flex-wrap: wrap;\n  gap: 7px;\n  margin-top: 8px;\n}\n\n.mesas button {\n  min-width: 46px;\n  height: 42px;\n  padding: 0 10px;\n  border-radius: 10px;\n  border: 1.5px solid var(--border);\n  background: #fff;\n  color: var(--ink);\n  font-size: 0.96rem;\n  font-weight: 700;\n}\n\n.mesas button.sel {\n  background: var(--accent);\n  border-color: var(--accent);\n  color: #fff;\n}\n\n/* Menu rápido */\n.chips {\n  display: flex;\n  flex-wrap: wrap;\n  gap: 8px;\n  margin: 6px 0 4px;\n}\n\n.chips button {\n  border: 1.5px solid var(--border);\n  background: #fff8ef;\n  color: var(--ink);\n  border-radius: 999px;\n  padding: 8px 14px;\n  font-size: 0.9rem;\n  font-weight: 600;\n}\n\n.chips button:active {\n  background: var(--accent);\n  border-color: var(--accent);\n  color: #fff;\n}\n\n.chips button.del-chip {\n  background: #fde8e8;\n  border-color: #f8b4b4;\n  color: var(--red);\n}\n\n/* Itens do pedido */\n.item-row {\n  display: grid;\n  grid-template-columns: 1fr 98px 36px;\n  gap: 8px;\n  padding: 10px 0;\n  border-bottom: 1px dashed var(--border);\n  align-items: center;\n}\n\n.item-row input {\n  padding: 9px 10px;\n}\n\n.item-row .obs {\n  grid-column: 1 / -1;\n  font-size: 0.9rem;\n  background: #fdfaf6;\n}\n\n.qty {\n  display: flex;\n  align-items: center;\n  gap: 4px;\n  justify-content: center;\n}\n\n.qty button {\n  width: 32px;\n  height: 36px;\n  border-radius: 8px;\n  border: 1.5px solid var(--border);\n  background: #fff;\n  color: var(--ink);\n  font-weight: 800;\n  font-size: 1.1rem;\n}\n\n.qty span {\n  min-width: 26px;\n  text-align: center;\n  font-weight: 800;\n}\n\n.rm {\n  width: 36px;\n  height: 36px;\n  border-radius: 8px;\n  border: none;\n  background: #fde8e8;\n  color: var(--red);\n  font-size: 1rem;\n  font-weight: 700;\n}\n\n/* Cartões de pedidos */\n.order {\n  border: 1.5px solid var(--border);\n  border-left-width: 6px;\n  border-radius: 12px;\n  padding: 13px 14px;\n  margin-bottom: 12px;\n  background: #fff;\n}\n\n.order.pendente { border-left-color: var(--amber); }\n.order.em_preparo { border-left-color: var(--blue); }\n.order.pronto { border-left-color: var(--green); background: #f4fdf7; }\n.order.entregue { opacity: 0.58; border-left-color: #bbb; }\n.order.cancelado { opacity: 0.5; border-left-color: var(--red); }\n\n.order-head {\n  display: flex;\n  align-items: center;\n  gap: 8px;\n  flex-wrap: wrap;\n}\n\n.order-head .num {\n  font-size: 0.88rem;\n  font-weight: 800;\n  background: #f2ebe1;\n  color: var(--ink);\n  padding: 3px 8px;\n  border-radius: 6px;\n}\n\n.order-head .mesa {\n  font-size: 1.35rem;\n  font-weight: 800;\n}\n\n.order-head .time {\n  color: var(--muted);\n  font-size: 0.84rem;\n  margin-left: auto;\n}\n\n.badge {\n  font-size: 0.72rem;\n  font-weight: 800;\n  text-transform: uppercase;\n  letter-spacing: 0.04em;\n  padding: 4px 9px;\n  border-radius: 999px;\n}\n\n.badge.pendente { background: #fef3c7; color: var(--amber); }\n.badge.em_preparo { background: #dbeafe; color: var(--blue); }\n.badge.pronto { background: #dcfce7; color: var(--green); }\n.badge.entregue { background: #e5e7eb; color: #555; }\n.badge.cancelado { background: #fee2e2; color: var(--red); }\n\n.order ul {\n  margin: 10px 0 4px;\n  padding-left: 20px;\n}\n\n.order li {\n  margin: 5px 0;\n  font-size: 1.02rem;\n}\n\n.order .item-obs {\n  display: inline-block;\n  color: #9a3412;\n  background: #ffedd5;\n  border-radius: 6px;\n  padding: 1px 6px;\n  font-size: 0.84rem;\n  font-weight: 600;\n  margin-left: 4px;\n}\n\n.order .obs-geral {\n  background: #fff8ef;\n  border: 1px solid #f3dec2;\n  border-radius: 8px;\n  padding: 8px 10px;\n  font-size: 0.92rem;\n  margin-top: 8px;\n}\n\n.order .actions {\n  display: flex;\n  gap: 8px;\n  margin-top: 12px;\n  flex-wrap: wrap;\n}\n\n@keyframes flashNew {\n  0% { background: #fde68a; transform: scale(1.01); }\n  100% { background: #fff; transform: scale(1); }\n}\n\n.order.new {\n  animation: flashNew 1.8s ease-out;\n}\n\n.empty {\n  text-align: center;\n  color: var(--muted);\n  padding: 28px 10px;\n}\n\n.empty .big {\n  font-size: 2.4rem;\n  display: block;\n  margin-bottom: 6px;\n}\n\n.tabs {\n  display: flex;\n  gap: 8px;\n  margin-bottom: 14px;\n  flex-wrap: wrap;\n}\n\n.tabs button {\n  border: 1.5px solid var(--border);\n  background: #fff;\n  color: var(--ink);\n  border-radius: 999px;\n  padding: 8px 15px;\n  font-weight: 700;\n  font-size: 0.88rem;\n}\n\n.tabs button.sel {\n  background: var(--ink);\n  color: #fff;\n  border-color: var(--ink);\n}\n\n.toast {\n  position: fixed;\n  left: 50%;\n  bottom: 22px;\n  transform: translateX(-50%);\n  background: var(--ink);\n  color: #fff;\n  padding: 12px 20px;\n  border-radius: 999px;\n  font-weight: 700;\n  font-size: 0.94rem;\n  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.25);\n  opacity: 0;\n  pointer-events: none;\n  transition: opacity 0.25s;\n  z-index: 60;\n  max-width: 92vw;\n  text-align: center;\n}\n\n.toast.show {\n  opacity: 1;\n}\n\n.conn {\n  font-size: 0.78rem;\n  font-weight: 700;\n  padding: 5px 10px;\n  border-radius: 999px;\n  background: rgba(34, 197, 94, 0.24);\n  color: #bbf7d0;\n}\n\n.conn.off {\n  background: var(--red);\n  color: #fff;\n}\n\n/* Caixa de endereços da rede local */\n.lan-box {\n  background: #fff8ef;\n  border: 1.5px solid #edd8be;\n  border-radius: 12px;\n  padding: 14px;\n  font-size: 0.9rem;\n}\n\n.lan-row {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  gap: 8px;\n  background: #fff;\n  border: 1px solid var(--border);\n  border-radius: 8px;\n  padding: 8px 10px;\n  margin-top: 8px;\n  word-break: break-all;\n}\n\n.lan-row code {\n  font-size: 0.9rem;\n  font-weight: 700;\n  color: var(--accent-dark);\n}\n\n@media (min-width: 700px) {\n  .kitchen-grid {\n    display: grid;\n    grid-template-columns: 1fr 1fr;\n    gap: 14px;\n  }\n}\n",
  "common.js": "// Utilitários universais (100% compatível com qualquer navegador Android/iOS/Tablet, antigo ou novo)\n\nvar STATUS_LABEL = {\n  pendente: 'Pendente',\n  em_preparo: 'Em preparo',\n  pronto: 'Pronto!',\n  entregue: 'Entregue',\n  cancelado: 'Cancelado'\n};\n\nfunction pad2(n) {\n  var s = String(n);\n  return s.length < 2 ? '0' + s : s;\n}\n\nfunction each(list, fn) {\n  if (!list) return;\n  for (var i = 0; i < list.length; i++) {\n    fn(list[i], i);\n  }\n}\n\n// Requisição HTTP universal via XMLHttpRequest (funciona em 100% dos navegadores)\nfunction api(path, opts, cb) {\n  if (typeof opts === 'function') {\n    cb = opts;\n    opts = {};\n  }\n  opts = opts || {};\n  var method = (opts.method || 'GET').toUpperCase();\n  var url = path;\n  if (method === 'GET') {\n    url += (url.indexOf('?') === -1 ? '?' : '&') + '_t=' + new Date().getTime();\n  }\n\n  var xhr = new XMLHttpRequest();\n  xhr.open(method, url, true);\n  xhr.timeout = 8000;\n  if (opts.body) {\n    xhr.setRequestHeader('Content-Type', 'application/json; charset=UTF-8');\n  }\n\n  xhr.onreadystatechange = function () {\n    if (xhr.readyState !== 4) return;\n    if (xhr.status >= 200 && xhr.status < 300) {\n      if (xhr.status === 204 || !xhr.responseText) {\n        if (cb) cb(null, null);\n        return;\n      }\n      try {\n        var parsed = JSON.parse(xhr.responseText);\n        if (cb) cb(null, parsed);\n      } catch (e) {\n        if (cb) cb(new Error('Resposta inválida do servidor'));\n      }\n    } else {\n      var msg = xhr.status ? ('Erro ' + xhr.status) : 'Falha de conexão com o servidor';\n      try {\n        var errObj = JSON.parse(xhr.responseText);\n        if (errObj && errObj.error) msg = errObj.error;\n      } catch (_) {}\n      if (cb) cb(new Error(msg));\n    }\n  };\n\n  xhr.ontimeout = function () {\n    if (cb) cb(new Error('Tempo esgotado ao conectar'));\n  };\n\n  xhr.onerror = function () {\n    if (cb) cb(new Error('Sem conexão com o servidor'));\n  };\n\n  try {\n    xhr.send(opts.body || null);\n  } catch (e) {\n    if (cb) cb(e);\n  }\n}\n\nfunction toast(msg) {\n  var el = document.querySelector('.toast');\n  if (!el) {\n    el = document.createElement('div');\n    el.className = 'toast';\n    document.body.appendChild(el);\n  }\n  el.textContent = msg;\n  el.className = 'toast show';\n  if (el._t) clearTimeout(el._t);\n  el._t = setTimeout(function () {\n    el.className = 'toast';\n  }, 3200);\n}\n\nfunction esc(s) {\n  if (s === null || s === undefined) return '';\n  return String(s)\n    .replace(/&/g, '&amp;')\n    .replace(/</g, '&lt;')\n    .replace(/>/g, '&gt;')\n    .replace(/\"/g, '&quot;')\n    .replace(/'/g, '&#39;');\n}\n\nfunction formatMesa(mesa) {\n  var m = String(mesa === null || mesa === undefined ? '' : mesa).replace(/^\\s+|\\s+$/g, '');\n  if (/^\\d+$/.test(m)) return 'Mesa ' + m;\n  return m;\n}\n\nfunction elapsed(ts) {\n  var s = Math.max(0, Math.floor((new Date().getTime() - Number(ts || 0)) / 1000));\n  var m = Math.floor(s / 60);\n  if (m < 1) return 'agora';\n  if (m < 60) return m + ' min';\n  var h = Math.floor(m / 60);\n  return h + 'h ' + (m % 60) + 'm';\n}\n\nfunction timeStr(ts) {\n  var d = new Date(Number(ts || 0));\n  if (isNaN(d.getTime())) return '--:--';\n  return pad2(d.getHours()) + ':' + pad2(d.getMinutes());\n}\n\nfunction copyText(txt) {\n  if (navigator.clipboard && navigator.clipboard.writeText) {\n    navigator.clipboard.writeText(txt).then(\n      function () { toast('📋 Link copiado!'); },\n      function () { fallbackCopy(txt); }\n    );\n  } else {\n    fallbackCopy(txt);\n  }\n}\n\nfunction fallbackCopy(txt) {\n  var ta = document.createElement('textarea');\n  ta.value = txt;\n  ta.style.position = 'fixed';\n  ta.style.opacity = '0';\n  document.body.appendChild(ta);\n  ta.select();\n  try {\n    document.execCommand('copy');\n    toast('📋 Link copiado!');\n  } catch (_) {\n    toast(txt);\n  }\n  if (ta.parentNode) ta.parentNode.removeChild(ta);\n}\n\nfunction setConnStatus(ok) {\n  var badge = document.getElementById('conn');\n  if (!badge) return;\n  if (ok) {\n    badge.textContent = '● Conectado';\n    badge.className = 'conn';\n  } else {\n    badge.textContent = '○ Reconectando…';\n    badge.className = 'conn off';\n  }\n}\n\n// Tempo real duplo: SSE (instantâneo, já traz os pedidos no próprio pacote!) + Polling XHR a cada 2.5s\nfunction connectLive(handlers) {\n  handlers = handlers || {};\n  var es = null;\n\n  function handlePayload(raw) {\n    setConnStatus(true);\n    try {\n      var data = JSON.parse(raw);\n      if (data && data.newOrder && handlers.onNewOrder) {\n        handlers.onNewOrder(data.newOrder);\n      }\n      if (data && Object.prototype.toString.call(data.orders) === '[object Array]' && handlers.onOrders) {\n        handlers.onOrders(data.orders);\n      } else if (Object.prototype.toString.call(data) === '[object Array]' && handlers.onOrders) {\n        handlers.onOrders(data);\n      }\n      if (data && Object.prototype.toString.call(data.menu) === '[object Array]' && handlers.onMenu) {\n        handlers.onMenu(data.menu);\n      }\n    } catch (_) {}\n  }\n\n  function pollOnce() {\n    api('/api/orders', function (err, list) {\n      if (!err && Object.prototype.toString.call(list) === '[object Array]') {\n        setConnStatus(true);\n        if (handlers.onOrders) handlers.onOrders(list);\n      }\n    });\n  }\n\n  if (typeof window.EventSource !== 'undefined') {\n    try {\n      es = new EventSource('/api/events');\n      es.addEventListener('init', function (e) { handlePayload(e.data); });\n      es.addEventListener('orders', function (e) { handlePayload(e.data); });\n      es.addEventListener('connected', function (e) {\n        setConnStatus(true);\n        if (e && e.data) handlePayload(e.data);\n      });\n      es.addEventListener('order:new', function (e) {\n        setConnStatus(true);\n        try {\n          var o = JSON.parse(e.data);\n          if (handlers.onNewOrder) handlers.onNewOrder(o);\n        } catch (_) {}\n        pollOnce();\n      });\n      es.addEventListener('orders:changed', function (e) { handlePayload(e.data); });\n      es.addEventListener('menu:changed', function (e) {\n        try {\n          var m = JSON.parse(e.data);\n          if (handlers.onMenu) handlers.onMenu(m);\n        } catch (_) {}\n      });\n      es.onerror = function () {\n        // Faz poll imediato via XHR mesmo se o SSE oscilar\n        pollOnce();\n      };\n\n      var closeStream = function () {\n        if (es) {\n          try { es.close(); } catch (_) {}\n          es = null;\n        }\n      };\n      window.addEventListener('pagehide', closeStream);\n      window.addEventListener('beforeunload', closeStream);\n    } catch (_) {}\n  }\n\n  // Poll inicial + verificação contínua a cada 2.5s (garante 100% que os pedidos sempre aparecem)\n  pollOnce();\n  setInterval(pollOnce, 2500);\n\n  document.addEventListener('visibilitychange', function () {\n    if (document.visibilityState === 'visible') pollOnce();\n  });\n}\n",
  "caixa.js": "// Caixa — anotar pedidos, editar atalhos e acompanhar status (100% compatível com qualquer navegador)\n\nvar DEFAULT_MENU = [\n  'Café expresso', 'Café com leite', 'Cappuccino', 'Suco natural',\n  'Água', 'Refrigerante', 'Pão na chapa', 'Misto quente',\n  'Pão de queijo', 'Coxinha', 'Fatia de bolo', 'Prato feito',\n  'Porção', 'Sobremesa'\n];\n\nvar QUICK_SPOTS = ['Balcão', 'Viagem'];\nfor (var mIdx = 1; mIdx <= 18; mIdx++) QUICK_SPOTS.push(String(mIdx));\n\nvar mesaInput = document.getElementById('mesa');\nvar itemsEl = document.getElementById('items');\nvar listEl = document.getElementById('list');\nvar chipsEl = document.getElementById('chips');\nvar editMenuBtn = document.getElementById('editMenuBtn');\nvar menuEditor = document.getElementById('menuEditor');\nvar newMenuInput = document.getElementById('newMenuInput');\n\nvar menuItems = (window.__INITIAL_MENU__ && window.__INITIAL_MENU__.length)\n  ? window.__INITIAL_MENU__.slice()\n  : DEFAULT_MENU.slice();\nvar editingMenu = false;\nvar firstOrdersLoad = true;\nvar seenReadyIds = {};\nvar currentOrders = [];\n\n// Botões rápidos de mesa / balcão\nvar mesasEl = document.getElementById('mesas');\neach(QUICK_SPOTS, function (spot) {\n  var b = document.createElement('button');\n  b.type = 'button';\n  b.textContent = spot;\n  b.onclick = function () {\n    mesaInput.value = spot;\n    syncMesaSel();\n  };\n  mesasEl.appendChild(b);\n});\n\nfunction syncMesaSel() {\n  var val = mesaInput.value.replace(/^\\s+|\\s+$/g, '').toLowerCase();\n  each(mesasEl.children, function (b) {\n    var bVal = b.textContent.replace(/^\\s+|\\s+$/g, '').toLowerCase();\n    b.className = (bVal === val) ? 'sel' : '';\n  });\n}\nmesaInput.addEventListener('input', syncMesaSel);\n\n// Cardápio rápido\nfunction renderChips() {\n  chipsEl.innerHTML = '';\n  each(menuItems, function (nome, idx) {\n    var b = document.createElement('button');\n    b.type = 'button';\n    if (editingMenu) {\n      b.className = 'del-chip';\n      b.textContent = '✕ ' + nome;\n      b.onclick = function () {\n        menuItems.splice(idx, 1);\n        saveMenu();\n      };\n    } else {\n      b.textContent = '＋ ' + nome;\n      b.onclick = function () { quickAddItem(nome); };\n    }\n    chipsEl.appendChild(b);\n  });\n}\n\nfunction saveMenu() {\n  renderChips();\n  api('/api/menu', { method: 'PUT', body: JSON.stringify({ items: menuItems }) }, function (err) {\n    if (err) toast('⚠️ ' + err.message);\n  });\n}\n\neditMenuBtn.onclick = function () {\n  editingMenu = !editingMenu;\n  editMenuBtn.textContent = editingMenu ? '✓ Concluir edição' : '✏️ Editar atalhos';\n  menuEditor.style.display = editingMenu ? 'block' : 'none';\n  renderChips();\n};\n\ndocument.getElementById('addMenuBtn').onclick = function () {\n  var val = newMenuInput.value.replace(/^\\s+|\\s+$/g, '');\n  if (!val) return;\n  if (menuItems.indexOf(val) === -1) {\n    menuItems.push(val);\n    newMenuInput.value = '';\n    saveMenu();\n    toast('✅ Atalho adicionado!');\n  }\n};\n\nnewMenuInput.addEventListener('keydown', function (e) {\n  if (e.key === 'Enter' || e.keyCode === 13) {\n    e.preventDefault();\n    document.getElementById('addMenuBtn').click();\n  }\n});\n\nfunction quickAddItem(nome) {\n  var rows = itemsEl.querySelectorAll('.item-row');\n  var existing = null;\n  var emptyRow = null;\n  each(rows, function (r) {\n    var nVal = r.querySelector('.nome').value.replace(/^\\s+|\\s+$/g, '');\n    var oVal = r.querySelector('.obs').value.replace(/^\\s+|\\s+$/g, '');\n    if (!existing && nVal.toLowerCase() === nome.toLowerCase() && !oVal) {\n      existing = r;\n    }\n    if (!emptyRow && !nVal && !oVal) {\n      emptyRow = r;\n    }\n  });\n\n  if (existing) {\n    var qtdEl = existing.querySelector('.qty span');\n    qtdEl.textContent = String((parseInt(qtdEl.textContent, 10) || 1) + 1);\n    toast('＋1 ' + nome);\n    return;\n  }\n  if (emptyRow) {\n    emptyRow.querySelector('.nome').value = nome;\n    emptyRow.querySelector('.qty span').textContent = '1';\n    return;\n  }\n  addItem(nome, 1, '', false);\n}\n\nfunction addItem(nome, qtd, obs, shouldFocus) {\n  nome = nome || '';\n  qtd = qtd || 1;\n  obs = obs || '';\n  var row = document.createElement('div');\n  row.className = 'item-row';\n  row.innerHTML =\n    '<input class=\"nome\" type=\"text\" placeholder=\"Nome do prato / bebida\" value=\"' + esc(nome) + '\" autocomplete=\"off\">' +\n    '<div class=\"qty\"><button type=\"button\" class=\"minus\">−</button><span>' + qtd + '</span><button type=\"button\" class=\"plus\">＋</button></div>' +\n    '<button type=\"button\" class=\"rm\" title=\"Remover\">✕</button>' +\n    '<input class=\"obs\" type=\"text\" placeholder=\"Obs. deste item (ex.: sem açúcar, bem passado)\" value=\"' + esc(obs) + '\" autocomplete=\"off\">';\n  var qtdEl = row.querySelector('.qty span');\n  row.querySelector('.minus').onclick = function () {\n    qtdEl.textContent = String(Math.max(1, (parseInt(qtdEl.textContent, 10) || 1) - 1));\n  };\n  row.querySelector('.plus').onclick = function () {\n    qtdEl.textContent = String((parseInt(qtdEl.textContent, 10) || 1) + 1);\n  };\n  row.querySelector('.rm').onclick = function () {\n    if (row.parentNode) row.parentNode.removeChild(row);\n    if (!itemsEl.querySelector('.item-row')) addItem('', 1, '', false);\n  };\n  itemsEl.appendChild(row);\n  if (shouldFocus) row.querySelector('.nome').focus();\n}\n\ndocument.getElementById('addItem').onclick = function () { addItem('', 1, '', true); };\naddItem('', 1, '', false);\n\nfunction collectItems() {\n  var out = [];\n  each(itemsEl.querySelectorAll('.item-row'), function (r) {\n    var nome = r.querySelector('.nome').value.replace(/^\\s+|\\s+$/g, '');\n    if (!nome) return;\n    out.push({\n      nome: nome,\n      qtd: Math.max(1, parseInt(r.querySelector('.qty span').textContent, 10) || 1),\n      obs: r.querySelector('.obs').value.replace(/^\\s+|\\s+$/g, '')\n    });\n  });\n  return out;\n}\n\ndocument.getElementById('send').onclick = function () {\n  var mesa = mesaInput.value.replace(/^\\s+|\\s+$/g, '');\n  var items = collectItems();\n  if (!mesa) {\n    mesaInput.focus();\n    toast('⚠️ Informe a mesa, balcão ou nome do cliente.');\n    return;\n  }\n  if (!items.length) {\n    toast('⚠️ Adicione pelo menos 1 item ao pedido.');\n    return;\n  }\n  var btn = document.getElementById('send');\n  btn.disabled = true;\n  api('/api/orders', {\n    method: 'POST',\n    body: JSON.stringify({\n      mesa: mesa,\n      items: items,\n      obs: document.getElementById('obs').value.replace(/^\\s+|\\s+$/g, '')\n    })\n  }, function (err, created) {\n    btn.disabled = false;\n    if (err) {\n      toast('❌ ' + err.message);\n      return;\n    }\n    toast('✅ Pedido #' + (created && created.numero ? created.numero : '') + ' enviado para a cozinha!');\n    mesaInput.value = '';\n    syncMesaSel();\n    itemsEl.innerHTML = '';\n    document.getElementById('obs').value = '';\n    addItem('', 1, '', false);\n    if (created && created.id) {\n      var exists = false;\n      each(currentOrders, function (x) { if (x.id === created.id) exists = true; });\n      if (!exists) {\n        currentOrders.push(created);\n        renderOrders(currentOrders);\n      }\n    }\n  });\n};\n\ndocument.getElementById('clearDoneBtn').onclick = function () {\n  api('/api/orders?completed=1', { method: 'DELETE' }, function (err) {\n    if (err) {\n      toast('❌ ' + err.message);\n      return;\n    }\n    toast('🧹 Pedidos finalizados limpos.');\n  });\n};\n\nfunction renderOrders(orders) {\n  if (!orders) return;\n  currentOrders = orders;\n\n  each(orders, function (o) {\n    if (o.status === 'pronto') {\n      if (!firstOrdersLoad && !seenReadyIds[o.id]) {\n        toast('🍽️ Pedido PRONTO — ' + formatMesa(o.mesa) + '!');\n        if (navigator.vibrate) {\n          try { navigator.vibrate([150, 80, 150]); } catch (_) {}\n        }\n      }\n      seenReadyIds[o.id] = true;\n    }\n  });\n  firstOrdersLoad = false;\n\n  var active = [];\n  var done = [];\n  each(orders, function (o) {\n    if (o.status !== 'entregue' && o.status !== 'cancelado') active.push(o);\n    else done.push(o);\n  });\n  done = done.slice(-6).reverse();\n  var all = active.concat(done);\n\n  if (!all.length) {\n    listEl.innerHTML = '<div class=\"empty\"><span class=\"big\">📭</span>Nenhum pedido registrado ainda.</div>';\n    return;\n  }\n\n  var html = '';\n  each(all, function (o) {\n    var itemsHtml = '';\n    each(o.items || [], function (i) {\n      itemsHtml += '<li><b>' + (i.qtd || 1) + '×</b> ' + esc(i.nome) +\n        (i.obs ? '<span class=\"item-obs\">' + esc(i.obs) + '</span>' : '') + '</li>';\n    });\n    var actionsHtml = '';\n    if (o.status !== 'entregue' && o.status !== 'cancelado') {\n      actionsHtml = '<div class=\"actions\">' +\n        (o.status === 'pronto' ? '<button class=\"btn green small\" type=\"button\" data-act=\"entregue\" data-id=\"' + esc(o.id) + '\">✓ Marcar como entregue</button>' : '') +\n        '<button class=\"btn danger small\" type=\"button\" data-act=\"cancelado\" data-id=\"' + esc(o.id) + '\">Cancelar</button>' +\n        '</div>';\n    }\n    html +=\n      '<div class=\"order ' + esc(o.status) + '\">' +\n        '<div class=\"order-head\">' +\n          (o.numero ? '<span class=\"num\">#' + pad2(o.numero) + '</span>' : '') +\n          '<span class=\"mesa\">' + esc(formatMesa(o.mesa)) + '</span>' +\n          '<span class=\"badge ' + esc(o.status) + '\">' + esc(STATUS_LABEL[o.status] || o.status) + '</span>' +\n          '<span class=\"time\">' + timeStr(o.createdAt) + ' · ' + elapsed(o.createdAt) + '</span>' +\n        '</div>' +\n        '<ul>' + itemsHtml + '</ul>' +\n        (o.obs ? '<div class=\"obs-geral\">📝 ' + esc(o.obs) + '</div>' : '') +\n        actionsHtml +\n      '</div>';\n  });\n\n  listEl.innerHTML = html;\n\n  each(listEl.querySelectorAll('[data-act]'), function (b) {\n    b.onclick = function () {\n      var id = b.getAttribute('data-id');\n      var st = b.getAttribute('data-act');\n      api('/api/orders/' + id, {\n        method: 'PATCH',\n        body: JSON.stringify({ status: st })\n      }, function (err) {\n        if (err) toast('❌ ' + err.message);\n      });\n    };\n  });\n}\n\nrenderChips();\napi('/api/menu', function (err, remote) {\n  if (!err && remote && remote.length) {\n    menuItems = remote;\n    renderChips();\n  }\n});\n\nif (window.__INITIAL_ORDERS__ && Object.prototype.toString.call(window.__INITIAL_ORDERS__) === '[object Array]') {\n  renderOrders(window.__INITIAL_ORDERS__);\n}\n\nconnectLive({\n  onOrders: renderOrders,\n  onMenu: function (m) {\n    if (m && m.length) {\n      menuItems = m;\n      renderChips();\n    }\n  }\n});\n\nsetInterval(function () {\n  if (currentOrders.length) renderOrders(currentOrders);\n}, 20000);\n",
  "cozinha.js": "// Cozinha — receber pedidos na hora com alerta sonoro/vibração e atualizar status\n// 100% compatível com qualquer celular/tablet (usa estado inicial do servidor + SSE + XHR)\n\nvar listEl = document.getElementById('list');\nvar soundBtn = document.getElementById('soundBtn');\n\nvar filter = 'active';\nvar soundOn = false;\nvar audioCtx = null;\nvar firstLoad = true;\nvar seenOrderIds = {};\nvar flashIds = {};\nvar currentOrders = [];\n\neach(document.querySelectorAll('#tabs button'), function (b) {\n  b.onclick = function () {\n    each(document.querySelectorAll('#tabs button'), function (x) {\n      x.className = '';\n    });\n    b.className = 'sel';\n    filter = b.getAttribute('data-f');\n    renderOrders(currentOrders);\n  };\n});\n\nsoundBtn.onclick = function () {\n  soundOn = !soundOn;\n  if (soundOn) {\n    soundBtn.textContent = '🔔 Som: LIGADO';\n    soundBtn.className = 'btn small green';\n    try {\n      var AC = window.AudioContext || window.webkitAudioContext;\n      if (AC) {\n        audioCtx = audioCtx || new AC();\n        if (audioCtx.state === 'suspended' && audioCtx.resume) audioCtx.resume();\n      }\n    } catch (_) {}\n    beep();\n    toast('🔔 Alerta sonoro ativado!');\n  } else {\n    soundBtn.textContent = '🔕 Som: desligado';\n    soundBtn.className = 'btn small ghost';\n  }\n};\n\nfunction beep() {\n  if (navigator.vibrate) {\n    try { navigator.vibrate([220, 100, 220]); } catch (_) {}\n  }\n  if (!soundOn || !audioCtx) return;\n  try {\n    if (audioCtx.state === 'suspended' && audioCtx.resume) audioCtx.resume();\n    var t = audioCtx.currentTime;\n    var notes = [{ off: 0, freq: 784 }, { off: 0.18, freq: 1046.5 }];\n    each(notes, function (n) {\n      var o = audioCtx.createOscillator();\n      var g = audioCtx.createGain();\n      o.type = 'sine';\n      o.frequency.value = n.freq;\n      g.gain.setValueAtTime(0.3, t + n.off);\n      g.gain.exponentialRampToValueAtTime(0.001, t + n.off + 0.22);\n      o.connect(g);\n      g.connect(audioCtx.destination);\n      o.start(t + n.off);\n      o.stop(t + n.off + 0.24);\n    });\n  } catch (_) {}\n}\n\nfunction notifyNewOrder(order) {\n  if (!order || !order.id || seenOrderIds[order.id]) return;\n  seenOrderIds[order.id] = true;\n  flashIds[order.id] = true;\n  beep();\n  toast('🔔 Novo pedido' + (order.numero ? ' #' + pad2(order.numero) : '') + ' — ' + formatMesa(order.mesa) + '!');\n}\n\nvar NEXT = {\n  pendente: { label: '🔥 Iniciar preparo', status: 'em_preparo', cls: 'blue' },\n  em_preparo: { label: '✅ Marcar PRONTO', status: 'pronto', cls: 'green' },\n  pronto: { label: '🍽️ Entregue', status: 'entregue', cls: 'ghost' }\n};\n\nfunction renderOrders(orders) {\n  if (!orders || Object.prototype.toString.call(orders) !== '[object Array]') return;\n  currentOrders = orders;\n\n  each(orders, function (o) {\n    if (firstLoad) {\n      seenOrderIds[o.id] = true;\n    } else if (!seenOrderIds[o.id] && o.status === 'pendente') {\n      notifyNewOrder(o);\n    } else {\n      seenOrderIds[o.id] = true;\n    }\n  });\n  firstLoad = false;\n\n  var cActive = 0, cPend = 0, cPrep = 0, cPronto = 0;\n  each(orders, function (o) {\n    if (o.status !== 'entregue' && o.status !== 'cancelado') cActive++;\n    if (o.status === 'pendente') cPend++;\n    if (o.status === 'em_preparo') cPrep++;\n    if (o.status === 'pronto') cPronto++;\n  });\n\n  var labels = {\n    active: 'Na fila (' + cActive + ')',\n    pendente: 'Pendentes (' + cPend + ')',\n    em_preparo: 'Em preparo (' + cPrep + ')',\n    pronto: 'Prontos (' + cPronto + ')',\n    all: 'Todos (' + orders.length + ')'\n  };\n  each(document.querySelectorAll('#tabs button'), function (b) {\n    var key = b.getAttribute('data-f');\n    if (labels[key]) b.textContent = labels[key];\n  });\n\n  var visible = [];\n  each(orders, function (o) {\n    if (filter === 'active') {\n      if (o.status !== 'entregue' && o.status !== 'cancelado') visible.push(o);\n    } else if (filter === 'all') {\n      visible.push(o);\n    } else if (o.status === filter) {\n      visible.push(o);\n    }\n  });\n  visible.sort(function (a, b) { return (a.createdAt || 0) - (b.createdAt || 0); });\n\n  if (!visible.length) {\n    listEl.innerHTML = '<div class=\"empty\"><span class=\"big\">👨‍🍳</span>Nenhum pedido nesta aba agora.<br><small>Aguardando novos pedidos do caixa…</small></div>';\n    return;\n  }\n\n  var html = '<div class=\"kitchen-grid\">';\n  each(visible, function (o) {\n    var next = NEXT[o.status];\n    var isNew = !!flashIds[o.id];\n    var itemsHtml = '';\n    each(o.items || [], function (i) {\n      itemsHtml += '<li><b>' + (i.qtd || 1) + '×</b> ' + esc(i.nome) +\n        (i.obs ? '<span class=\"item-obs\">' + esc(i.obs) + '</span>' : '') + '</li>';\n    });\n    var actionsHtml = '<div class=\"actions\">' +\n      (next ? '<button class=\"btn ' + next.cls + ' small\" type=\"button\" data-next=\"' + next.status + '\" data-id=\"' + esc(o.id) + '\">' + next.label + '</button>' : '') +\n      ((o.status !== 'entregue' && o.status !== 'cancelado')\n        ? '<button class=\"btn danger small\" type=\"button\" data-next=\"cancelado\" data-id=\"' + esc(o.id) + '\">Cancelar</button>'\n        : '') +\n      '</div>';\n\n    html +=\n      '<div class=\"order ' + esc(o.status) + (isNew ? ' new' : '') + '\" data-id=\"' + esc(o.id) + '\">' +\n        '<div class=\"order-head\">' +\n          (o.numero ? '<span class=\"num\">#' + pad2(o.numero) + '</span>' : '') +\n          '<span class=\"mesa\">' + esc(formatMesa(o.mesa)) + '</span>' +\n          '<span class=\"badge ' + esc(o.status) + '\">' + esc(STATUS_LABEL[o.status] || o.status) + '</span>' +\n          '<span class=\"time\">' + timeStr(o.createdAt) + ' · ' + elapsed(o.createdAt) + '</span>' +\n        '</div>' +\n        '<ul>' + itemsHtml + '</ul>' +\n        (o.obs ? '<div class=\"obs-geral\">📝 ' + esc(o.obs) + '</div>' : '') +\n        actionsHtml +\n      '</div>';\n  });\n  html += '</div>';\n\n  listEl.innerHTML = html;\n  flashIds = {};\n\n  each(listEl.querySelectorAll('[data-next]'), function (b) {\n    b.onclick = function () {\n      var id = b.getAttribute('data-id');\n      var st = b.getAttribute('data-next');\n      b.disabled = true;\n      api('/api/orders/' + id, {\n        method: 'PATCH',\n        body: JSON.stringify({ status: st })\n      }, function (err, updated) {\n        b.disabled = false;\n        if (err) {\n          toast('❌ ' + err.message);\n          return;\n        }\n        if (updated) {\n          each(currentOrders, function (x, idx) {\n            if (x.id === updated.id) currentOrders[idx] = updated;\n          });\n          renderOrders(currentOrders);\n        }\n      });\n    };\n  });\n}\n\n// 1) Renderiza instantaneamente os pedidos que já vieram embutidos no HTML do servidor (0ms!)\nif (window.__INITIAL_ORDERS__ && Object.prototype.toString.call(window.__INITIAL_ORDERS__) === '[object Array]') {\n  renderOrders(window.__INITIAL_ORDERS__);\n} else {\n  renderOrders([]);\n}\n\n// 2) Liga o canal em tempo real (SSE traz os pedidos direto no pacote + XHR faz verificação contínua)\nconnectLive({\n  onNewOrder: function (order) {\n    notifyNewOrder(order);\n    var exists = false;\n    each(currentOrders, function (x) { if (x.id === order.id) exists = true; });\n    if (!exists) {\n      currentOrders.push(order);\n      renderOrders(currentOrders);\n    }\n  },\n  onOrders: renderOrders\n});\n\nsetInterval(function () {\n  if (currentOrders.length) renderOrders(currentOrders);\n}, 20000);\n\nfunction tickClock() {\n  var d = new Date();\n  document.getElementById('clock').textContent = '🕐 ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds());\n}\ntickClock();\nsetInterval(tickClock, 1000);\n"
};

// ---------- Estado & Persistência ----------
let orders = [];
let nextOrderNumber = 1;
let menuItems = [...DEFAULT_MENU];
let detectedIPs = [];

function ensureDataDir() {
  try { fs.mkdirSync(DATA_DIR, { recursive: true }); } catch (_) {}
}

function loadData() {
  try {
    if (fs.existsSync(ORDERS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(ORDERS_FILE, "utf8"));
      if (Array.isArray(parsed)) {
        orders = parsed;
        const maxNum = orders.reduce((m, o) => Math.max(m, Number(o.numero) || 0), 0);
        nextOrderNumber = maxNum + 1;
      }
    }
  } catch (e) {
    console.error("Aviso ao ler pedidos salvos:", e.message);
    orders = [];
  }

  try {
    if (fs.existsSync(MENU_FILE)) {
      const parsedMenu = JSON.parse(fs.readFileSync(MENU_FILE, "utf8"));
      if (Array.isArray(parsedMenu) && parsedMenu.length) {
        menuItems = parsedMenu;
      }
    }
  } catch (_) {}
}

function saveOrders() {
  try {
    ensureDataDir();
    fs.writeFileSync(ORDERS_FILE, JSON.stringify(orders, null, 2));
  } catch (e) {
    console.error("Aviso ao salvar pedidos:", e.message);
  }
}

function saveMenu() {
  try {
    ensureDataDir();
    fs.writeFileSync(MENU_FILE, JSON.stringify(menuItems, null, 2));
  } catch (e) {
    console.error("Aviso ao salvar cardápio:", e.message);
  }
}

// ---------- Renderização inicial no servidor (SSR) ----------
// Garante que os pedidos já cheguem desenhados no HTML imediatamente!
function escHtml(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function pad2(n) {
  const s = String(n);
  return s.length < 2 ? "0" + s : s;
}

function formatMesa(m) {
  const t = String(m ?? "").trim();
  return /^\d+$/.test(t) ? "Mesa " + t : t;
}

function renderSSRList(role) {
  const sorted = [...orders].sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
  const active = sorted.filter(o => o.status !== "entregue" && o.status !== "cancelado");
  const list = role === "cozinha"
    ? active
    : [...active, ...sorted.filter(o => o.status === "entregue" || o.status === "cancelado").slice(-6).reverse()];

  if (!list.length) {
    return role === "cozinha"
      ? "<div class=\"empty\"><span class=\"big\">👨‍🍳</span>Nenhum pedido nesta aba agora.<br><small>Aguardando novos pedidos do caixa…</small></div>"
      : "<div class=\"empty\"><span class=\"big\">📭</span>Nenhum pedido registrado ainda.</div>";
  }

  const cards = list.map(o => {
    const d = new Date(Number(o.createdAt || Date.now()));
    const hhmm = pad2(d.getHours()) + ":" + pad2(d.getMinutes());
    const itemsHtml = (o.items || []).map(i =>
      `<li><b>${i.qtd || 1}×</b> ${escHtml(i.nome)}${i.obs ? `<span class="item-obs">${escHtml(i.obs)}</span>` : ""}</li>`
    ).join("");
    let actions = "";
    if (role === "cozinha") {
      const nextMap = {
        pendente: { label: "🔥 Iniciar preparo", status: "em_preparo", cls: "blue" },
        em_preparo: { label: "✅ Marcar PRONTO", status: "pronto", cls: "green" },
        pronto: { label: "🍽️ Entregue", status: "entregue", cls: "ghost" }
      };
      const nx = nextMap[o.status];
      actions = `<div class="actions">` +
        (nx ? `<button class="btn ${nx.cls} small" type="button" data-next="${nx.status}" data-id="${escHtml(o.id)}">${nx.label}</button>` : "") +
        (o.status !== "entregue" && o.status !== "cancelado" ? `<button class="btn danger small" type="button" data-next="cancelado" data-id="${escHtml(o.id)}">Cancelar</button>` : "") +
        `</div>`;
    } else if (o.status !== "entregue" && o.status !== "cancelado") {
      actions = `<div class="actions">` +
        (o.status === "pronto" ? `<button class="btn green small" type="button" data-act="entregue" data-id="${escHtml(o.id)}">✓ Marcar como entregue</button>` : "") +
        `<button class="btn danger small" type="button" data-act="cancelado" data-id="${escHtml(o.id)}">Cancelar</button></div>`;
    }
    return `<div class="order ${escHtml(o.status)}" data-id="${escHtml(o.id)}">` +
      `<div class="order-head">` +
      (o.numero ? `<span class="num">#${pad2(o.numero)}</span>` : "") +
      `<span class="mesa">${escHtml(formatMesa(o.mesa))}</span>` +
      `<span class="badge ${escHtml(o.status)}">${escHtml(STATUS_LABEL[o.status] || o.status)}</span>` +
      `<span class="time">${hhmm}</span>` +
      `</div><ul>${itemsHtml}</ul>` +
      (o.obs ? `<div class="obs-geral">📝 ${escHtml(o.obs)}</div>` : "") +
      actions + `</div>`;
  }).join("");

  return role === "cozinha" ? `<div class="kitchen-grid">${cards}</div>` : cards;
}

function injectSSR(html, role) {
  const sorted = [...orders].sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
  const safeOrders = JSON.stringify(sorted).replace(/</g, "\\u003c");
  const safeMenu = JSON.stringify(menuItems).replace(/</g, "\\u003c");
  const stateScript = `<script>window.__INITIAL_ORDERS__=${safeOrders};window.__INITIAL_MENU__=${safeMenu};</script>`;
  return html
    .replace("<!--SSR_LIST-->", () => renderSSRList(role))
    .replace("<!--SSR_STATE-->", () => stateScript);
}

// ---------- Detecção automática de IP local (Android 11+ / Termux sem netlink) ----------
function ipPriority(ip) {
  if (/^192\.168\./.test(ip)) return 1;
  if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(ip)) return 2;
  if (/^10\./.test(ip)) return 3;
  if (/^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(ip)) return 9;
  if (/^169\.254\./.test(ip)) return 10;
  return 5;
}

function isUsableIPv4(ip) {
  return typeof ip === "string" && /^\d+\.\d+\.\d+\.\d+$/.test(ip) && ip !== "127.0.0.1" && ip !== "0.0.0.0";
}

async function detectLocalIPs() {
  const found = new Set();
  try {
    const nets = os.networkInterfaces();
    for (const list of Object.values(nets || {})) {
      for (const info of list || []) {
        const fam = info.family === "IPv4" || info.family === 4;
        if (fam && !info.internal && isUsableIPv4(info.address)) found.add(info.address);
      }
    }
  } catch (_) {}

  const targets = [];
  for (let i = 0; i < 256; i++) targets.push("192.168." + i + ".254");
  for (let i = 0; i < 10; i++) targets.push("10.0." + i + ".1");
  targets.push("10.0.0.1", "172.20.10.1", "172.16.0.1", "8.8.8.8", "1.1.1.1");

  for (const target of targets) {
    await new Promise(resolve => {
      const sock = dgram.createSocket("udp4");
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        try { sock.close(); } catch (_) {}
        resolve();
      };
      sock.once("error", finish);
      try {
        sock.connect(80, target, () => {
          try {
            const addr = sock.address().address;
            if (isUsableIPv4(addr)) found.add(addr);
          } catch (_) {}
          finish();
        });
      } catch (_) {
        finish();
      }
    });
  }

  const sorted = [...found].sort((a, b) => ipPriority(a) - ipPriority(b));
  const lanOnly = sorted.filter(ip => ipPriority(ip) <= 3);
  detectedIPs = lanOnly.length ? lanOnly : sorted;
  return detectedIPs;
}

function rememberSocketIP(req) {
  try {
    let local = req.socket && req.socket.localAddress;
    if (!local) return;
    local = local.replace(/^::ffff:/, "");
    if (isUsableIPv4(local) && !detectedIPs.includes(local)) detectedIPs.unshift(local);
  } catch (_) {}
}

// ---------- SSE (Tempo Real com payload completo dos pedidos!) ----------
const clients = new Set();

function sortedOrders() {
  return [...orders].sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
}

function broadcast(type, payload) {
  const msg = "event: " + type + "\ndata: " + JSON.stringify(payload) + "\n\n";
  for (const res of clients) {
    try { res.write(msg); } catch (_) { clients.delete(res); }
  }
}

function broadcastOrders(newOrder) {
  const list = sortedOrders();
  broadcast("orders", { orders: list, newOrder: newOrder || null });
  if (newOrder) broadcast("order:new", newOrder);
  broadcast("orders:changed", list);
}

// ---------- Utilitários HTTP ----------
function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store, no-cache, must-revalidate",
    "Pragma": "no-cache",
    "Access-Control-Allow-Origin": "*",
    "Content-Length": Buffer.byteLength(body)
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = "";
    req.on("data", chunk => {
      data += chunk;
      if (data.length > 1e6) req.destroy();
    });
    req.on("end", () => {
      if (!data) return resolve({});
      try { resolve(JSON.parse(data)); } catch (e) { reject(e); }
    });
    req.on("error", reject);
  });
}

function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

function nowLog() {
  return new Date().toLocaleTimeString("pt-BR", { hour12: false });
}

function cleanIP(raw) {
  return String(raw || "").replace(/^::ffff:/, "") || "local";
}

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon"
};

function resolveAsset(pathname) {
  const clean = pathname.replace(/\/+$/, "") || "/";
  const lower = clean.toLowerCase();
  if (lower === "/" || lower === "/index" || lower === "/index.html") return "index.html";
  if (lower === "/caixa" || lower === "/caixa.html") return "caixa.html";
  if (lower === "/cozinha" || lower === "/cozinha.html") return "cozinha.html";

  const base = path.basename(clean);
  if (Object.prototype.hasOwnProperty.call(EMBEDDED_FILES, base)) return base;
  return clean.replace(/^\/+/, "");
}

function sendTextAsset(res, contentType, text) {
  const buf = Buffer.from(text, "utf8");
  res.writeHead(200, {
    "Content-Type": contentType,
    "Cache-Control": "no-store, no-cache, must-revalidate",
    "Content-Length": buf.length
  });
  res.end(buf);
}

function serveStatic(req, res, pathname) {
  if (pathname === "/favicon.ico") {
    res.writeHead(204);
    return res.end();
  }

  const asset = resolveAsset(pathname);
  const safe = path.normalize(asset).replace(/^(\.\.[\/\\])+/, "");
  const ext = path.extname(safe).toLowerCase();
  const contentType = MIME[ext] || "text/html; charset=utf-8";

  // Usa sempre a versão atualizada embutida (a menos que EXTERNAL_PUBLIC=1 seja definido),
  // evitando conflito com arquivos antigos esquecidos na pasta do celular!
  if (process.env.EXTERNAL_PUBLIC !== "1" && Object.prototype.hasOwnProperty.call(EMBEDDED_FILES, safe)) {
    let content = EMBEDDED_FILES[safe];
    if (safe === "cozinha.html") content = injectSSR(content, "cozinha");
    else if (safe === "caixa.html") content = injectSSR(content, "caixa");
    return sendTextAsset(res, contentType, content);
  }

  const inPublic = path.join(PUBLIC_DIR, safe);
  if (inPublic.startsWith(PUBLIC_DIR) && fs.existsSync(inPublic) && fs.statSync(inPublic).isFile()) {
    let content = fs.readFileSync(inPublic, "utf8");
    if (safe === "cozinha.html") content = injectSSR(content, "cozinha");
    else if (safe === "caixa.html") content = injectSSR(content, "caixa");
    return sendTextAsset(res, contentType, content);
  }

  if (Object.prototype.hasOwnProperty.call(EMBEDDED_FILES, safe)) {
    return sendTextAsset(res, contentType, EMBEDDED_FILES[safe]);
  }

  return sendTextAsset(res, "text/html; charset=utf-8",
    "<!DOCTYPE html><html lang=\"pt-BR\"><head><meta charset=\"UTF-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">" +
    "<title>Pedidos Café</title><style>body{font-family:sans-serif;background:#faf6f0;color:#241b13;text-align:center;padding:40px 16px}" +
    "a{display:block;max-width:340px;margin:12px auto;padding:16px;border-radius:12px;background:#b84d18;color:#fff;text-decoration:none;font-weight:700;font-size:1.1rem}" +
    "a.sec{background:#18794e}</style></head><body><h1>☕ Pedidos Café</h1><p>Escolha a tela desejada:</p>" +
    "<a href=\"/caixa\">🧾 Abrir Caixa</a><a class=\"sec\" href=\"/cozinha\">👨‍🍳 Abrir Cozinha</a></body></html>"
  );
}

// ---------- Servidor HTTP ----------
const server = http.createServer(async (req, res) => {
  rememberSocketIP(req);

  let parsed;
  try {
    parsed = new URL(req.url || "/", "http://localhost");
  } catch (_) {
    parsed = new URL("/", "http://localhost");
  }
  const pathname = parsed.pathname;
  const method = (req.method || "GET").toUpperCase();

  if (method === "OPTIONS") {
    res.writeHead(204, {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type"
    });
    return res.end();
  }

  if (method === "GET" && ["/", "/caixa", "/cozinha"].includes(pathname.toLowerCase().replace(/\/+$/, "") || "/")) {
    console.log(`[${nowLog()}] 📱 Acesso em "${pathname}" vindo de ${cleanIP(req.socket.remoteAddress)}`);
  }

  // --- API ---
  if (pathname === "/api/health") {
    return sendJson(res, 200, { ok: true, versao: "2.1.0", pedidos: orders.length, ips: detectedIPs });
  }

  if (pathname === "/api/info" && method === "GET") {
    return sendJson(res, 200, {
      port: PORT,
      ips: detectedIPs,
      urls: detectedIPs.map(ip => ({
        ip,
        home: `http://${ip}:${PORT}`,
        caixa: `http://${ip}:${PORT}/caixa`,
        cozinha: `http://${ip}:${PORT}/cozinha`
      }))
    });
  }

  if (pathname === "/api/menu") {
    if (method === "GET") return sendJson(res, 200, menuItems);
    if (method === "PUT") {
      let body;
      try { body = await readBody(req); } catch (_) { return sendJson(res, 400, { error: "JSON inválido" }); }
      if (Array.isArray(body.items)) {
        menuItems = body.items.map(x => String(x || "").trim()).filter(Boolean);
        saveMenu();
        broadcast("menu:changed", menuItems);
        return sendJson(res, 200, menuItems);
      }
      return sendJson(res, 400, { error: "Lista inválida" });
    }
  }

  if (pathname === "/api/events" && method === "GET") {
    if (req.socket && req.socket.setNoDelay) req.socket.setNoDelay(true);
    res.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      "Connection": "keep-alive",
      "X-Accel-Buffering": "no",
      "Access-Control-Allow-Origin": "*"
    });
    // Envia todos os pedidos atuais logo na conexão SSE!
    const initPayload = JSON.stringify({ orders: sortedOrders(), menu: menuItems });
    res.write(`event: init\ndata: ${initPayload}\n\nevent: connected\ndata: ${initPayload}\n\n`);
    clients.add(res);
    console.log(`[${nowLog()}] 🟢 Canal em tempo real ativo (${cleanIP(req.socket.remoteAddress)})`);
    const ping = setInterval(() => {
      try { res.write(": ping\n\n"); } catch (_) {}
    }, 15000);
    req.on("close", () => {
      clearInterval(ping);
      clients.delete(res);
    });
    return;
  }

  if (pathname === "/api/orders" && method === "GET") {
    const filter = parsed.searchParams.get("status");
    let list = sortedOrders();
    if (filter === "active") {
      list = list.filter(o => o.status !== "entregue" && o.status !== "cancelado");
    }
    return sendJson(res, 200, list);
  }

  if (pathname === "/api/orders" && method === "POST") {
    let body;
    try { body = await readBody(req); } catch (_) { return sendJson(res, 400, { error: "JSON inválido" }); }
    const mesa = String(body.mesa ?? "").trim();
    const items = Array.isArray(body.items)
      ? body.items.map(i => ({
          nome: String(i.nome ?? "").trim(),
          qtd: Math.max(1, parseInt(i.qtd, 10) || 1),
          obs: String(i.obs ?? "").trim()
        })).filter(i => i.nome)
      : [];

    if (!mesa) return sendJson(res, 400, { error: "Informe a mesa, balcão ou cliente." });
    if (!items.length) return sendJson(res, 400, { error: "Adicione pelo menos 1 item." });

    const order = {
      id: uid(),
      numero: nextOrderNumber++,
      mesa,
      items,
      obs: String(body.obs ?? "").trim(),
      status: "pendente",
      createdAt: Date.now(),
      updatedAt: Date.now()
    };
    orders.push(order);
    saveOrders();
    console.log(`[${nowLog()}] 🧾 Novo pedido #${order.numero} (${mesa}) — ${items.length} item(ns)`);
    broadcastOrders(order);
    return sendJson(res, 201, order);
  }

  if (pathname === "/api/orders" && method === "DELETE") {
    if (parsed.searchParams.get("completed") === "1") {
      orders = orders.filter(o => o.status !== "entregue" && o.status !== "cancelado");
      saveOrders();
      broadcastOrders(null);
      return sendJson(res, 200, { ok: true, restantes: orders.length });
    }
  }

  const match = pathname.match(/^\/api\/orders\/([\w-]+)$/);
  if (match) {
    const id = match[1];
    const order = orders.find(o => o.id === id);
    if (!order) return sendJson(res, 404, { error: "Pedido não encontrado." });

    if (method === "PATCH") {
      let body;
      try { body = await readBody(req); } catch (_) { return sendJson(res, 400, { error: "JSON inválido" }); }
      const valid = ["pendente", "em_preparo", "pronto", "entregue", "cancelado"];
      if (body.status && valid.includes(body.status)) {
        order.status = body.status;
        order.updatedAt = Date.now();
        saveOrders();
        console.log(`[${nowLog()}] 🔄 Pedido #${order.numero || order.id} (${order.mesa}) -> ${order.status}`);
        broadcastOrders(null);
        return sendJson(res, 200, order);
      }
      return sendJson(res, 400, { error: "Status inválido." });
    }

    if (method === "DELETE") {
      orders = orders.filter(o => o.id !== id);
      saveOrders();
      broadcastOrders(null);
      res.writeHead(204);
      return res.end();
    }
  }

  if (method === "GET" || method === "HEAD") {
    return serveStatic(req, res, pathname);
  }

  res.writeHead(405);
  res.end("Método não permitido");
});

// ---------- Inicialização ----------
loadData();

try {
  const child = execFile("termux-wake-lock", [], () => {});
  child.on("error", () => {});
} catch (_) {}

server.on("error", err => {
  if (err && err.code === "EADDRINUSE") {
    console.error(`\n❌ A porta ${PORT} já está ocupada por outra instância!`);
    console.error(`   Feche o outro processo com: pkill -f "node server.js"\n   ou rode em outra porta: PORT=3001 npm start\n`);
    process.exit(1);
  }
  console.error("Erro no servidor:", err);
});

detectLocalIPs().then(ips => {
  server.listen(PORT, HOST, () => {
    console.log("======================================================");
    console.log("  ☕ Pedidos Café v2.1 — SERVIDOR RODANDO!");
    console.log("======================================================");
    console.log("  📱 NESTE CELULAR (navegador Chrome/Firefox):");
    console.log(`     Início  : http://localhost:${PORT}`);
    console.log(`     Caixa   : http://localhost:${PORT}/caixa`);
    console.log(`     Cozinha : http://localhost:${PORT}/cozinha`);
    console.log("");
    if (ips.length) {
      console.log("  📡 NO OUTRO CELULAR / TABLET (no mesmo Wi-Fi):");
      ips.forEach(ip => {
        console.log(`     Caixa   : http://${ip}:${PORT}/caixa`);
        console.log(`     Cozinha : http://${ip}:${PORT}/cozinha`);
      });
    } else {
      console.log("  📡 NO OUTRO CELULAR / TABLET (no mesmo Wi-Fi):");
      console.log("     Veja o IP em Configurações do Android -> Wi-Fi");
      console.log(`     e abra: http://SEU_IP:${PORT}/cozinha`);
    }
    console.log("");
    console.log("  ⚠️  IMPORTANTE: NÃO aperte Ctrl+C!");
    console.log("     Mantenha o Termux aberto rodando este servidor.");
    console.log("======================================================");
  });
});
