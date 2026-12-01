// Cozinha — receber pedidos na hora com alerta sonoro/vibração e atualizar status
// 100% compatível com qualquer celular/tablet (usa estado inicial do servidor + SSE + XHR)

var listEl = document.getElementById('list');
var soundBtn = document.getElementById('soundBtn');

var filter = 'active';
var soundOn = false;
var audioCtx = null;
var firstLoad = true;
var seenOrderIds = {};
var flashIds = {};
var currentOrders = [];

each(document.querySelectorAll('#tabs button'), function (b) {
  b.onclick = function () {
    each(document.querySelectorAll('#tabs button'), function (x) {
      x.className = '';
    });
    b.className = 'sel';
    filter = b.getAttribute('data-f');
    renderOrders(currentOrders);
  };
});

soundBtn.onclick = function () {
  soundOn = !soundOn;
  if (soundOn) {
    soundBtn.textContent = '🔔 Som: LIGADO';
    soundBtn.className = 'btn small green';
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (AC) {
        audioCtx = audioCtx || new AC();
        if (audioCtx.state === 'suspended' && audioCtx.resume) audioCtx.resume();
      }
    } catch (_) {}
    beep();
    toast('🔔 Alerta sonoro ativado!');
  } else {
    soundBtn.textContent = '🔕 Som: desligado';
    soundBtn.className = 'btn small ghost';
  }
};

function beep() {
  if (navigator.vibrate) {
    try { navigator.vibrate([300, 120, 300, 120, 400]); } catch (_) {}
  }
  if (!soundOn || !audioCtx) return;
  try {
    if (audioCtx.state === 'suspended' && audioCtx.resume) audioCtx.resume();
    var t = audioCtx.currentTime;
    // Campainha ALTA: 3 toques "ding-dong" em volume máximo (onda quadrada soa bem mais forte que a senoidal)
    var notes = [];
    for (var r = 0; r < 3; r++) {
      var base = r * 0.55;
      notes.push({ off: base, freq: 784 });
      notes.push({ off: base + 0.22, freq: 1046.5 });
    }
    each(notes, function (n) {
      var o = audioCtx.createOscillator();
      var g = audioCtx.createGain();
      o.type = 'square';
      o.frequency.value = n.freq;
      g.gain.setValueAtTime(0.001, t + n.off);
      g.gain.exponentialRampToValueAtTime(0.95, t + n.off + 0.02);
      g.gain.setValueAtTime(0.95, t + n.off + 0.16);
      g.gain.exponentialRampToValueAtTime(0.001, t + n.off + 0.3);
      o.connect(g);
      g.connect(audioCtx.destination);
      o.start(t + n.off);
      o.stop(t + n.off + 0.32);
    });
  } catch (_) {}
}

function notifyNewOrder(order) {
  if (!order || !order.id || seenOrderIds[order.id]) return;
  seenOrderIds[order.id] = true;
  flashIds[order.id] = true;
  beep();
  toast('🔔 Novo pedido' + (order.numero ? ' #' + pad2(order.numero) : '') + ' — ' + formatMesa(order.mesa) + '!');
}

var NEXT = {
  pendente: { label: '🔥 Iniciar preparo', status: 'em_preparo', cls: 'blue' },
  em_preparo: { label: '✅ Marcar PRONTO', status: 'pronto', cls: 'green' },
  pronto: { label: '🍽️ Entregue', status: 'entregue', cls: 'ghost' }
};

function renderOrders(orders) {
  if (!orders || Object.prototype.toString.call(orders) !== '[object Array]') return;
  currentOrders = orders;

  each(orders, function (o) {
    if (firstLoad) {
      seenOrderIds[o.id] = true;
    } else if (!seenOrderIds[o.id] && o.status === 'pendente') {
      notifyNewOrder(o);
    } else {
      seenOrderIds[o.id] = true;
    }
  });
  firstLoad = false;

  var cActive = 0, cPend = 0, cPrep = 0, cPronto = 0;
  each(orders, function (o) {
    if (o.status !== 'entregue' && o.status !== 'cancelado') cActive++;
    if (o.status === 'pendente') cPend++;
    if (o.status === 'em_preparo') cPrep++;
    if (o.status === 'pronto') cPronto++;
  });

  var labels = {
    active: 'Na fila (' + cActive + ')',
    pendente: 'Pendentes (' + cPend + ')',
    em_preparo: 'Em preparo (' + cPrep + ')',
    pronto: 'Prontos (' + cPronto + ')',
    all: 'Todos (' + orders.length + ')'
  };
  each(document.querySelectorAll('#tabs button'), function (b) {
    var key = b.getAttribute('data-f');
    if (labels[key]) b.textContent = labels[key];
  });

  var visible = [];
  each(orders, function (o) {
    if (filter === 'active') {
      if (o.status !== 'entregue' && o.status !== 'cancelado') visible.push(o);
    } else if (filter === 'all') {
      visible.push(o);
    } else if (o.status === filter) {
      visible.push(o);
    }
  });
  visible.sort(function (a, b) { return (a.createdAt || 0) - (b.createdAt || 0); });

  if (!visible.length) {
    listEl.innerHTML = '<div class="empty"><span class="big">👨‍🍳</span>Nenhum pedido nesta aba agora.<br><small>Aguardando novos pedidos do caixa…</small></div>';
    return;
  }

  var html = '<div class="kitchen-grid">';
  each(visible, function (o) {
    var next = NEXT[o.status];
    var isNew = !!flashIds[o.id];
    var itemsHtml = '';
    each(o.items || [], function (i) {
      itemsHtml += '<li><b>' + (i.qtd || 1) + '×</b> ' + esc(i.nome) +
        (i.obs ? '<span class="item-obs">' + esc(i.obs) + '</span>' : '') + '</li>';
    });
    var actionsHtml = '<div class="actions">' +
      (next ? '<button class="btn ' + next.cls + ' small" type="button" data-next="' + next.status + '" data-id="' + esc(o.id) + '">' + next.label + '</button>' : '') +
      ((o.status !== 'entregue' && o.status !== 'cancelado')
        ? '<button class="btn danger small" type="button" data-next="cancelado" data-id="' + esc(o.id) + '">Cancelar</button>'
        : '') +
      '</div>';

    html +=
      '<div class="order ' + esc(o.status) + (isNew ? ' new' : '') + '" data-id="' + esc(o.id) + '">' +
        '<div class="order-head">' +
          (o.numero ? '<span class="num">#' + pad2(o.numero) + '</span>' : '') +
          '<span class="mesa">' + esc(formatMesa(o.mesa)) + '</span>' +
          '<span class="badge ' + esc(o.status) + '">' + esc(STATUS_LABEL[o.status] || o.status) + '</span>' +
          '<span class="time">' + timeStr(o.createdAt) + ' · ' + elapsed(o.createdAt) + '</span>' +
        '</div>' +
        '<ul>' + itemsHtml + '</ul>' +
        (o.obs ? '<div class="obs-geral">📝 ' + esc(o.obs) + '</div>' : '') +
        actionsHtml +
      '</div>';
  });
  html += '</div>';

  listEl.innerHTML = html;
  flashIds = {};

  each(listEl.querySelectorAll('[data-next]'), function (b) {
    b.onclick = function () {
      var id = b.getAttribute('data-id');
      var st = b.getAttribute('data-next');
      b.disabled = true;
      api('/api/orders/' + id, {
        method: 'PATCH',
        body: JSON.stringify({ status: st })
      }, function (err, updated) {
        b.disabled = false;
        if (err) {
          toast('❌ ' + err.message);
          return;
        }
        if (updated) {
          each(currentOrders, function (x, idx) {
            if (x.id === updated.id) currentOrders[idx] = updated;
          });
          renderOrders(currentOrders);
        }
      });
    };
  });
}

// 1) Renderiza instantaneamente os pedidos que já vieram embutidos no HTML do servidor (0ms!)
if (window.__INITIAL_ORDERS__ && Object.prototype.toString.call(window.__INITIAL_ORDERS__) === '[object Array]') {
  renderOrders(window.__INITIAL_ORDERS__);
} else {
  renderOrders([]);
}

// 2) Liga o canal em tempo real (SSE traz os pedidos direto no pacote + XHR faz verificação contínua)
connectLive({
  onNewOrder: function (order) {
    notifyNewOrder(order);
    var exists = false;
    each(currentOrders, function (x) { if (x.id === order.id) exists = true; });
    if (!exists) {
      currentOrders.push(order);
      renderOrders(currentOrders);
    }
  },
  onOrders: renderOrders
});

setInterval(function () {
  if (currentOrders.length) renderOrders(currentOrders);
}, 20000);

function tickClock() {
  var d = new Date();
  document.getElementById('clock').textContent = '🕐 ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds());
}
tickClock();
setInterval(tickClock, 1000);
