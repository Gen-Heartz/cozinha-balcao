// Utilitários universais (100% compatível com qualquer navegador Android/iOS/Tablet, antigo ou novo)

var STATUS_LABEL = {
  pendente: 'Pendente',
  em_preparo: 'Em preparo',
  pronto: 'Pronto!',
  entregue: 'Entregue',
  cancelado: 'Cancelado'
};

function pad2(n) {
  var s = String(n);
  return s.length < 2 ? '0' + s : s;
}

function each(list, fn) {
  if (!list) return;
  for (var i = 0; i < list.length; i++) {
    fn(list[i], i);
  }
}

// Requisição HTTP universal via XMLHttpRequest (funciona em 100% dos navegadores)
function api(path, opts, cb) {
  if (typeof opts === 'function') {
    cb = opts;
    opts = {};
  }
  opts = opts || {};
  var method = (opts.method || 'GET').toUpperCase();
  var url = path;
  if (method === 'GET') {
    url += (url.indexOf('?') === -1 ? '?' : '&') + '_t=' + new Date().getTime();
  }

  var xhr = new XMLHttpRequest();
  xhr.open(method, url, true);
  xhr.timeout = opts.timeout || 8000;
  if (opts.body) {
    xhr.setRequestHeader('Content-Type', 'application/json; charset=UTF-8');
  }

  xhr.onreadystatechange = function () {
    if (xhr.readyState !== 4) return;
    if (xhr.status >= 200 && xhr.status < 300) {
      if (xhr.status === 204 || !xhr.responseText) {
        if (cb) cb(null, null);
        return;
      }
      try {
        var parsed = JSON.parse(xhr.responseText);
        if (cb) cb(null, parsed);
      } catch (e) {
        if (cb) cb(new Error('Resposta inválida do servidor'));
      }
    } else {
      var msg = xhr.status ? ('Erro ' + xhr.status) : 'Falha de conexão com o servidor';
      try {
        var errObj = JSON.parse(xhr.responseText);
        if (errObj && errObj.error) msg = errObj.error;
      } catch (_) {}
      if (cb) cb(new Error(msg));
    }
  };

  xhr.ontimeout = function () {
    if (cb) cb(new Error('Tempo esgotado ao conectar'));
  };

  xhr.onerror = function () {
    if (cb) cb(new Error('Sem conexão com o servidor'));
  };

  try {
    xhr.send(opts.body || null);
  } catch (e) {
    if (cb) cb(e);
  }
}

function toast(msg) {
  var el = document.querySelector('.toast');
  if (!el) {
    el = document.createElement('div');
    el.className = 'toast';
    document.body.appendChild(el);
  }
  el.textContent = msg;
  el.className = 'toast show';
  if (el._t) clearTimeout(el._t);
  el._t = setTimeout(function () {
    el.className = 'toast';
  }, 3200);
}

function esc(s) {
  if (s === null || s === undefined) return '';
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatMesa(mesa) {
  var m = String(mesa === null || mesa === undefined ? '' : mesa).replace(/^\s+|\s+$/g, '');
  if (/^\d+$/.test(m)) return 'Mesa ' + m;
  return m;
}

function elapsed(ts) {
  var s = Math.max(0, Math.floor((new Date().getTime() - Number(ts || 0)) / 1000));
  var m = Math.floor(s / 60);
  if (m < 1) return 'agora';
  if (m < 60) return m + ' min';
  var h = Math.floor(m / 60);
  return h + 'h ' + (m % 60) + 'm';
}

function timeStr(ts) {
  var d = new Date(Number(ts || 0));
  if (isNaN(d.getTime())) return '--:--';
  return pad2(d.getHours()) + ':' + pad2(d.getMinutes());
}

function copyText(txt) {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(txt).then(
      function () { toast('📋 Link copiado!'); },
      function () { fallbackCopy(txt); }
    );
  } else {
    fallbackCopy(txt);
  }
}

function fallbackCopy(txt) {
  var ta = document.createElement('textarea');
  ta.value = txt;
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  try {
    document.execCommand('copy');
    toast('📋 Link copiado!');
  } catch (_) {
    toast(txt);
  }
  if (ta.parentNode) ta.parentNode.removeChild(ta);
}

// ---------------------------------------------------------------------------
// Estado da conexão com o servidor (Cozinha e Caixa).
// Regra: NUNCA mostrar "Conectado" sem ter recebido resposta recente do
// servidor. Se o aparelho perder o Wi-Fi, o servidor for desligado ou a
// rede cair, o selo fica vermelho ("✕ Desconectado"), aparece a faixa
// vermelha no topo e o usuário é avisado com toast + vibração.
var _connOk = false;
var _connEverOk = false;
var _connHasFailed = false;
var _connOfflineShown = false;
var _lastOkAt = 0;
var _pollFails = 0;

function isConnected() {
  return _connOk;
}

function setConnStatus(ok) {
  var was = _connOk;
  _connOk = !!ok;
  if (ok) {
    _lastOkAt = Date.now();
    _pollFails = 0;
    _connHasFailed = false;
  }

  var badge = document.getElementById('conn');
  if (badge) {
    if (ok) {
      badge.textContent = '● Conectado';
      badge.className = 'conn';
    } else if (!_connEverOk && !_connHasFailed) {
      badge.textContent = '○ Conectando…';
      badge.className = 'conn off';
    } else {
      badge.textContent = '✕ Desconectado';
      badge.className = 'conn off';
    }
  }

  // Faixa vermelha só aparece com falha confirmada (não no "Conectando…" inicial).
  var showOffline = !ok && (_connEverOk || _connHasFailed);

  var banner = document.getElementById('offlineBanner');
  if (banner) {
    if (showOffline) {
      banner.hidden = false;
      banner.style.display = 'block';
    } else {
      banner.hidden = true;
      banner.style.display = 'none';
    }
  }

  if (document.body && document.body.classList) {
    if (showOffline) {
      document.body.classList.add('is-offline');
    } else {
      document.body.classList.remove('is-offline');
    }
  }

  if (was !== _connOk) {
    if (!_connOk && _connEverOk && !_connOfflineShown) {
      _connOfflineShown = true;
      toast('⚠️ Sem conexão com o servidor — verificando…');
      if (navigator.vibrate) {
        try { navigator.vibrate([120, 60, 120]); } catch (_) {}
      }
    } else if (_connOk && _connOfflineShown) {
      _connOfflineShown = false;
      toast('✅ Conexão restabelecida!');
    }
    if (_connOk) _connEverOk = true;
  } else if (_connOk) {
    _connEverOk = true;
  }
}

// Vigia contínuo: se ficar mais de 6s sem nenhuma resposta do servidor
// (poll + SSE), considera desconectado — mesmo que nenhum erro tenha
// chegado explicitamente (ex.: Wi-Fi caiu e o pedido ficou pendurado).
setInterval(function () {
  if (document.hidden) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    if (_connOk) setConnStatus(false);
    return;
  }
  if (_connOk && _lastOkAt && (Date.now() - _lastOkAt > 6000)) {
    setConnStatus(false);
  }
}, 1000);

// Eventos do navegador: Wi-Fi desligado / dados móveis desligados etc.
window.addEventListener('offline', function () {
  _connHasFailed = true;
  setConnStatus(false);
});
window.addEventListener('online', function () {
  // O connectLive() escuta este evento e faz um poll imediato.
  // Se ainda não houver connectLive, apenas marca como desconectado
  // até a primeira resposta (nunca assume conectado sozinho).
  if (!_connEverOk) setConnStatus(false);
});

// Estado inicial: nunca nasce "conectado". Só vira verde após a
// primeira resposta real do servidor (poll ou SSE).
(function _initConnState() {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    _connHasFailed = true;
  }
  setConnStatus(false);
})();

// ---------------------------------------------------------------------------
// Tela sempre ligada: impede o celular/tablet de apagar a tela enquanto a
// página da Cozinha ou do Caixa estiver aberta.
// 1º tenta a Wake Lock API (Chrome/Brave em https ou localhost);
// se não houver, usa um vídeo invisível em loop (funciona até em http e iOS antigo).
var _wakeLock = null;
var _noSleepVideo = null;
var _keepAwakeAvisado = false;

function _avisaTelaLigada() {
  if (_keepAwakeAvisado) return;
  _keepAwakeAvisado = true;
  toast('📱 Tela permanecerá sempre ligada');
}

function _tentaWakeLockAPI() {
  if (!(navigator.wakeLock && navigator.wakeLock.request)) return false;
  try {
    navigator.wakeLock.request('screen').then(function (s) {
      _wakeLock = s;
      _avisaTelaLigada();
    }, function () {
      _ligaVideoNoSleep();
    });
    return true;
  } catch (_) {
    return false;
  }
}

function _ligaVideoNoSleep() {
  if (_noSleepVideo || !document.body) return;
  try {
    var v = document.createElement('video');
    v.setAttribute('playsinline', '');
    v.setAttribute('muted', '');
    v.muted = true;
    v.loop = true;
    v.src = 'data:video/mp4;base64,AAAAIGZ0eXBpc29tAAACAGlzb21pc28yYXZjMW1wNDEAAANDbW9vdgAAAGxtdmhkAAAAAAAAAAAAAAAAAAAD6AAAD6AAAQAAAQAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgAAAm10cmFrAAAAXHRraGQAAAADAAAAAAAAAAAAAAABAAAAAAAAD6AAAAAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAABAAAAAQAAAAAAAkZWR0cwAAABxlbHN0AAAAAAAAAAEAAA+gAAAAAAABAAAAAAHlbWRpYQAAACBtZGhkAAAAAAAAAAAAAAAAAABAAAABAABVxAAAAAAALWhkbHIAAAAAAAAAAHZpZGUAAAAAAAAAAAAAAABWaWRlb0hhbmRsZXIAAAABkG1pbmYAAAAUdm1oZAAAAAEAAAAAAAAAAAAAACRkaW5mAAAAHGRyZWYAAAAAAAAAAQAAAAx1cmwgAAAAAQAAAVBzdGJsAAAAuHN0c2QAAAAAAAAAAQAAAKhhdmMxAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAABAAEABIAAAASAAAAAAAAAABFUxhdmM1OS4zNy4xMDAgbGlieDI2NAAAAAAAAAAAAAAAGP//AAAALmF2Y0MBQsAe/+EAFmdCwB7ZHsBEAAADAAQAAAMAEDxYuSABAAVoy4PLIAAAABBwYXNwAAAAAQAAAAEAAAAUYnRydAAAAAAAAAWOAAAFjgAAABhzdHRzAAAAAAAAAAEAAAAIAAAgAAAAABRzdHNzAAAAAAAAAAEAAAABAAAAHHN0c2MAAAAAAAAAAQAAAAEAAAAIAAAAAQAAADRzdHN6AAAAAAAAAAAAAAAIAAAChgAAAAoAAAAKAAAACQAAAAkAAAAJAAAACQAAAAkAAAAUc3RjbwAAAAAAAAABAAADcwAAAGJ1ZHRhAAAAWm1ldGEAAAAAAAAAIWhkbHIAAAAAAAAAAG1kaXJhcHBsAAAAAAAAAAAAAAAALWlsc3QAAAAlqXRvbwAAAB1kYXRhAAAAAQAAAABMYXZmNTkuMjcuMTAwAAAACGZyZWUAAALPbWRhdAAAAnAGBf//bNxF6b3m2Ui3lizYINkj7u94MjY0IC0gY29yZSAxNjQgcjMwOTUgYmFlZTQwMCAtIEguMjY0L01QRUctNCBBVkMgY29kZWMgLSBDb3B5bGVmdCAyMDAzLTIwMjIgLSBodHRwOi8vd3d3LnZpZGVvbGFuLm9yZy94MjY0Lmh0bWwgLSBvcHRpb25zOiBjYWJhYz0wIHJlZj0zIGRlYmxvY2s9MTowOjAgYW5hbHlzZT0weDE6MHgxMTEgbWU9aGV4IHN1Ym1lPTcgcHN5PTEgcHN5X3JkPTEuMDA6MC4wMCBtaXhlZF9yZWY9MSBtZV9yYW5nZT0xNiBjaHJvbWFfbWU9MSB0cmVsbGlzPTEgOHg4ZGN0PTAgY3FtPTAgZGVhZHpvbmU9MjEsMTEgZmFzdF9wc2tpcD0xIGNocm9tYV9xcF9vZmZzZXQ9LTIgdGhyZWFkcz0xIGxvb2thaGVhZF90aHJlYWRzPTEgc2xpY2VkX3RocmVhZHM9MCBucj0wIGRlY2ltYXRlPTEgaW50ZXJsYWNlZD0wIGJsdXJheV9jb21wYXQ9MCBjb25zdHJhaW5lZF9pbnRyYT0wIGJmcmFtZXM9MCB3ZWlnaHRwPTAga2V5aW50PTI1MCBrZXlpbnRfbWluPTIgc2NlbmVjdXQ9NDAgaW50cmFfcmVmcmVzaD0wIHJjX2xvb2thaGVhZD00MCByYz1jcmYgbWJ0cmVlPTEgY3JmPTIzLjAgcWNvbXA9MC42MCBxcG1pbj0wIHFwbWF4PTY5IHFwc3RlcD00IGlwX3JhdGlvPTEuNDAgYXE9MToxLjAwAIAAAAAOZYiEBX///w9FAAFC34AAAAAGQZo4CvqAAAAABkGaVAK+oAAAAAVBmmAV9QAAAAVBmoAU9QAAAAVBmqAU9QAAAAVBmsAU9QAAAAVBmuAS9Q==';
    v.style.position = 'fixed';
    v.style.left = '0';
    v.style.bottom = '0';
    v.style.width = '2px';
    v.style.height = '2px';
    v.style.opacity = '0.01';
    v.style.pointerEvents = 'none';
    document.body.appendChild(v);
    var p = v.play();
    if (p && p.then) {
      p.then(function () {
        _noSleepVideo = v;
        _avisaTelaLigada();
      }, function () {
        // Navegador exige um toque do usuário antes de tocar vídeo: tentamos de novo no 1º toque
        if (v.parentNode) v.parentNode.removeChild(v);
      });
    } else {
      _noSleepVideo = v;
      _avisaTelaLigada();
    }
  } catch (_) {}
}

function keepScreenAwake() {
  if (!_tentaWakeLockAPI()) _ligaVideoNoSleep();
}

if (document.readyState === 'complete' || document.readyState === 'interactive') {
  keepScreenAwake();
} else {
  document.addEventListener('DOMContentLoaded', keepScreenAwake);
}

// A Wake Lock é liberada quando a aba fica em segundo plano: readquire ao voltar
document.addEventListener('visibilitychange', function () {
  if (document.visibilityState === 'visible') keepScreenAwake();
});

// O vídeo de reserva só pode começar após o 1º toque na tela (regra dos navegadores)
function _gestoKeepAwake() {
  keepScreenAwake();
  if (_wakeLock || _noSleepVideo) {
    document.removeEventListener('touchstart', _gestoKeepAwake);
    document.removeEventListener('click', _gestoKeepAwake);
  }
}
document.addEventListener('touchstart', _gestoKeepAwake);
document.addEventListener('click', _gestoKeepAwake);

// Service worker: permite instalar o site como aplicativo (Android/iOS) e abrir mesmo offline.
// Só registra em contexto seguro (https ou localhost) — em http na rede local o navegador não permite.
if ('serviceWorker' in navigator && window.isSecureContext) {
  try {
    navigator.serviceWorker.register('/sw.js').then(null, function () {});
  } catch (_) {}
}

// Tempo real duplo: SSE (instantâneo, já traz os pedidos no próprio pacote!) + Polling XHR a cada 2.5s
// A conexão só é considerada OK quando chega resposta real (poll ou SSE).
// Qualquer falha no poll marca DESCONECTADO na hora — nunca mantém o verde.
function connectLive(handlers) {
  handlers = handlers || {};
  var es = null;
  var pollInFlight = false;

  function handlePayload(raw) {
    setConnStatus(true);
    try {
      var data = JSON.parse(raw);
      if (data && data.newOrder && handlers.onNewOrder) {
        handlers.onNewOrder(data.newOrder);
      }
      if (data && Object.prototype.toString.call(data.orders) === '[object Array]' && handlers.onOrders) {
        handlers.onOrders(data.orders);
      } else if (Object.prototype.toString.call(data) === '[object Array]' && handlers.onOrders) {
        handlers.onOrders(data);
      }
      if (data && Object.prototype.toString.call(data.menu) === '[object Array]' && handlers.onMenu) {
        handlers.onMenu(data.menu);
      }
    } catch (_) {}
  }

  function pollOnce() {
    if (pollInFlight) return;
    pollInFlight = true;
    api('/api/orders', { timeout: 4000 }, function (err, list) {
      pollInFlight = false;
      if (!err && Object.prototype.toString.call(list) === '[object Array]') {
        setConnStatus(true);
        if (handlers.onOrders) handlers.onOrders(list);
      } else {
        _pollFails++;
        _connHasFailed = true;
        // Falha no poll = sem contato com o servidor: mostra desconectado.
        setConnStatus(false);
        if (handlers.onConnChange) {
          try { handlers.onConnChange(false); } catch (_) {}
        }
      }
    });
  }

  if (typeof window.EventSource !== 'undefined') {
    try {
      es = new EventSource('/api/events');
      es.onopen = function () {
        setConnStatus(true);
      };
      es.addEventListener('init', function (e) { handlePayload(e.data); });
      es.addEventListener('orders', function (e) { handlePayload(e.data); });
      es.addEventListener('connected', function (e) {
        setConnStatus(true);
        if (e && e.data) handlePayload(e.data);
      });
      es.addEventListener('ping', function () {
        // Batimento do servidor: prova que o canal SSE está vivo.
        setConnStatus(true);
      });
      es.addEventListener('order:new', function (e) {
        setConnStatus(true);
        try {
          var o = JSON.parse(e.data);
          if (handlers.onNewOrder) handlers.onNewOrder(o);
        } catch (_) {}
        pollOnce();
      });
      es.addEventListener('orders:changed', function (e) { handlePayload(e.data); });
      es.addEventListener('menu:changed', function (e) {
        try {
          var m = JSON.parse(e.data);
          if (handlers.onMenu) handlers.onMenu(m);
        } catch (_) {}
      });
      es.onerror = function () {
        // SSE caiu: verifica na hora via XHR. Se o XHR também falhar,
        // o pollOnce marca DESCONECTADO (e o vigia de 6s garante o resto).
        pollOnce();
      };

      var closeStream = function () {
        if (es) {
          try { es.close(); } catch (_) {}
          es = null;
        }
      };
      window.addEventListener('pagehide', closeStream);
      window.addEventListener('beforeunload', closeStream);
    } catch (_) {}
  }

  // Poll inicial + verificação contínua a cada 2.5s (garante 100% que os pedidos sempre aparecem)
  pollOnce();
  setInterval(pollOnce, 2500);

  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible') pollOnce();
  });

  window.addEventListener('online', function () {
    pollOnce();
  });
  window.addEventListener('offline', function () {
    _connHasFailed = true;
    setConnStatus(false);
  });
}
