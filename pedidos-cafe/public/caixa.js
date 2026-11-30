// Caixa — anotar pedidos, editar atalhos e acompanhar status (100% compatível com qualquer navegador)

var DEFAULT_MENU = [
  'Café expresso', 'Café com leite', 'Cappuccino', 'Suco natural',
  'Água', 'Refrigerante', 'Pão na chapa', 'Misto quente',
  'Pão de queijo', 'Coxinha', 'Fatia de bolo', 'Prato feito',
  'Porção', 'Sobremesa'
];

var QUICK_SPOTS = ['Balcão', 'Viagem'];
for (var mIdx = 1; mIdx <= 18; mIdx++) QUICK_SPOTS.push(String(mIdx));

var mesaInput = document.getElementById('mesa');
var itemsEl = document.getElementById('items');
var listEl = document.getElementById('list');
var chipsEl = document.getElementById('chips');
var editMenuBtn = document.getElementById('editMenuBtn');
var menuEditor = document.getElementById('menuEditor');
var newMenuInput = document.getElementById('newMenuInput');

var menuItems = (window.__INITIAL_MENU__ && window.__INITIAL_MENU__.length)
  ? window.__INITIAL_MENU__.slice()
  : DEFAULT_MENU.slice();
var editingMenu = false;
var firstOrdersLoad = true;
var seenReadyIds = {};
var currentOrders = [];

// Botões rápidos de mesa / balcão
var mesasEl = document.getElementById('mesas');
each(QUICK_SPOTS, function (spot) {
  var b = document.createElement('button');
  b.type = 'button';
  b.textContent = spot;
  b.onclick = function () {
    mesaInput.value = spot;
    syncMesaSel();
  };
  mesasEl.appendChild(b);
});

function syncMesaSel() {
  var val = mesaInput.value.replace(/^\s+|\s+$/g, '').toLowerCase();
  each(mesasEl.children, function (b) {
    var bVal = b.textContent.replace(/^\s+|\s+$/g, '').toLowerCase();
    b.className = (bVal === val) ? 'sel' : '';
  });
}
mesaInput.addEventListener('input', syncMesaSel);

// Cardápio rápido
function renderChips() {
  chipsEl.innerHTML = '';
  each(menuItems, function (nome, idx) {
    var b = document.createElement('button');
    b.type = 'button';
    if (editingMenu) {
      b.className = 'del-chip';
      b.textContent = '✕ ' + nome;
      b.onclick = function () {
        menuItems.splice(idx, 1);
        saveMenu();
      };
    } else {
      b.textContent = '＋ ' + nome;
      b.onclick = function () { quickAddItem(nome); };
    }
    chipsEl.appendChild(b);
  });
}

function saveMenu() {
  renderChips();
  api('/api/menu', { method: 'PUT', body: JSON.stringify({ items: menuItems }) }, function (err) {
    if (err) toast('⚠️ ' + err.message);
  });
}

editMenuBtn.onclick = function () {
  editingMenu = !editingMenu;
  editMenuBtn.textContent = editingMenu ? '✓ Concluir edição' : '✏️ Editar atalhos';
  menuEditor.style.display = editingMenu ? 'block' : 'none';
  renderChips();
};

document.getElementById('addMenuBtn').onclick = function () {
  var val = newMenuInput.value.replace(/^\s+|\s+$/g, '');
  if (!val) return;
  if (menuItems.indexOf(val) === -1) {
    menuItems.push(val);
    newMenuInput.value = '';
    saveMenu();
    toast('✅ Atalho adicionado!');
  }
};

newMenuInput.addEventListener('keydown', function (e) {
  if (e.key === 'Enter' || e.keyCode === 13) {
    e.preventDefault();
    document.getElementById('addMenuBtn').click();
  }
});

function quickAddItem(nome) {
  var rows = itemsEl.querySelectorAll('.item-row');
  var existing = null;
  var emptyRow = null;
  each(rows, function (r) {
    var nVal = r.querySelector('.nome').value.replace(/^\s+|\s+$/g, '');
    var oVal = r.querySelector('.obs').value.replace(/^\s+|\s+$/g, '');
    if (!existing && nVal.toLowerCase() === nome.toLowerCase() && !oVal) {
      existing = r;
    }
    if (!emptyRow && !nVal && !oVal) {
      emptyRow = r;
    }
  });

  if (existing) {
    var qtdEl = existing.querySelector('.qty span');
    qtdEl.textContent = String((parseInt(qtdEl.textContent, 10) || 1) + 1);
    toast('＋1 ' + nome);
    return;
  }
  if (emptyRow) {
    emptyRow.querySelector('.nome').value = nome;
    emptyRow.querySelector('.qty span').textContent = '1';
    return;
  }
  addItem(nome, 1, '', false);
}

function addItem(nome, qtd, obs, shouldFocus) {
  nome = nome || '';
  qtd = qtd || 1;
  obs = obs || '';
  var row = document.createElement('div');
  row.className = 'item-row';
  row.innerHTML =
    '<input class="nome" type="text" placeholder="Nome do prato / bebida" value="' + esc(nome) + '" autocomplete="off">' +
    '<div class="qty"><button type="button" class="minus">−</button><span>' + qtd + '</span><button type="button" class="plus">＋</button></div>' +
    '<button type="button" class="rm" title="Remover">✕</button>' +
    '<input class="obs" type="text" placeholder="Obs. deste item (ex.: sem açúcar, bem passado)" value="' + esc(obs) + '" autocomplete="off">';
  var qtdEl = row.querySelector('.qty span');
  row.querySelector('.minus').onclick = function () {
    qtdEl.textContent = String(Math.max(1, (parseInt(qtdEl.textContent, 10) || 1) - 1));
  };
  row.querySelector('.plus').onclick = function () {
    qtdEl.textContent = String((parseInt(qtdEl.textContent, 10) || 1) + 1);
  };
  row.querySelector('.rm').onclick = function () {
    if (row.parentNode) row.parentNode.removeChild(row);
    if (!itemsEl.querySelector('.item-row')) addItem('', 1, '', false);
  };
  itemsEl.appendChild(row);
  if (shouldFocus) row.querySelector('.nome').focus();
}

document.getElementById('addItem').onclick = function () { addItem('', 1, '', true); };
addItem('', 1, '', false);

function collectItems() {
  var out = [];
  each(itemsEl.querySelectorAll('.item-row'), function (r) {
    var nome = r.querySelector('.nome').value.replace(/^\s+|\s+$/g, '');
    if (!nome) return;
    out.push({
      nome: nome,
      qtd: Math.max(1, parseInt(r.querySelector('.qty span').textContent, 10) || 1),
      obs: r.querySelector('.obs').value.replace(/^\s+|\s+$/g, '')
    });
  });
  return out;
}

document.getElementById('send').onclick = function () {
  var mesa = mesaInput.value.replace(/^\s+|\s+$/g, '');
  var items = collectItems();
  if (!mesa) {
    mesaInput.focus();
    toast('⚠️ Informe a mesa, balcão ou nome do cliente.');
    return;
  }
  if (!items.length) {
    toast('⚠️ Adicione pelo menos 1 item ao pedido.');
    return;
  }
  var btn = document.getElementById('send');
  btn.disabled = true;
  api('/api/orders', {
    method: 'POST',
    body: JSON.stringify({
      mesa: mesa,
      items: items,
      obs: document.getElementById('obs').value.replace(/^\s+|\s+$/g, '')
    })
  }, function (err, created) {
    btn.disabled = false;
    if (err) {
      toast('❌ ' + err.message);
      return;
    }
    toast('✅ Pedido #' + (created && created.numero ? created.numero : '') + ' enviado para a cozinha!');
    mesaInput.value = '';
    syncMesaSel();
    itemsEl.innerHTML = '';
    document.getElementById('obs').value = '';
    addItem('', 1, '', false);
    if (created && created.id) {
      var exists = false;
      each(currentOrders, function (x) { if (x.id === created.id) exists = true; });
      if (!exists) {
        currentOrders.push(created);
        renderOrders(currentOrders);
      }
    }
  });
};

document.getElementById('clearDoneBtn').onclick = function () {
  api('/api/orders?completed=1', { method: 'DELETE' }, function (err) {
    if (err) {
      toast('❌ ' + err.message);
      return;
    }
    toast('🧹 Pedidos finalizados limpos.');
  });
};

function renderOrders(orders) {
  if (!orders) return;
  currentOrders = orders;

  each(orders, function (o) {
    if (o.status === 'pronto') {
      if (!firstOrdersLoad && !seenReadyIds[o.id]) {
        toast('🍽️ Pedido PRONTO — ' + formatMesa(o.mesa) + '!');
        if (navigator.vibrate) {
          try { navigator.vibrate([150, 80, 150]); } catch (_) {}
        }
      }
      seenReadyIds[o.id] = true;
    }
  });
  firstOrdersLoad = false;

  var active = [];
  var done = [];
  each(orders, function (o) {
    if (o.status !== 'entregue' && o.status !== 'cancelado') active.push(o);
    else done.push(o);
  });
  done = done.slice(-6).reverse();
  var all = active.concat(done);

  if (!all.length) {
    listEl.innerHTML = '<div class="empty"><span class="big">📭</span>Nenhum pedido registrado ainda.</div>';
    return;
  }

  var html = '';
  each(all, function (o) {
    var itemsHtml = '';
    each(o.items || [], function (i) {
      itemsHtml += '<li><b>' + (i.qtd || 1) + '×</b> ' + esc(i.nome) +
        (i.obs ? '<span class="item-obs">' + esc(i.obs) + '</span>' : '') + '</li>';
    });
    var actionsHtml = '';
    if (o.status !== 'entregue' && o.status !== 'cancelado') {
      actionsHtml = '<div class="actions">' +
        (o.status === 'pronto' ? '<button class="btn green small" type="button" data-act="entregue" data-id="' + esc(o.id) + '">✓ Marcar como entregue</button>' : '') +
        '<button class="btn danger small" type="button" data-act="cancelado" data-id="' + esc(o.id) + '">Cancelar</button>' +
        '</div>';
    }
    html +=
      '<div class="order ' + esc(o.status) + '">' +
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

  listEl.innerHTML = html;

  each(listEl.querySelectorAll('[data-act]'), function (b) {
    b.onclick = function () {
      var id = b.getAttribute('data-id');
      var st = b.getAttribute('data-act');
      api('/api/orders/' + id, {
        method: 'PATCH',
        body: JSON.stringify({ status: st })
      }, function (err) {
        if (err) toast('❌ ' + err.message);
      });
    };
  });
}

renderChips();
api('/api/menu', function (err, remote) {
  if (!err && remote && remote.length) {
    menuItems = remote;
    renderChips();
  }
});

if (window.__INITIAL_ORDERS__ && Object.prototype.toString.call(window.__INITIAL_ORDERS__) === '[object Array]') {
  renderOrders(window.__INITIAL_ORDERS__);
}

connectLive({
  onOrders: renderOrders,
  onMenu: function (m) {
    if (m && m.length) {
      menuItems = m;
      renderChips();
    }
  }
});

setInterval(function () {
  if (currentOrders.length) renderOrders(currentOrders);
}, 20000);
