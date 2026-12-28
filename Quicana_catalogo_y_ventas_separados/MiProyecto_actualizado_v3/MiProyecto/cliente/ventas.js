/* Venta de productos terminados — tienda (cliente)
   Cuadrícula + visor vertical estilo TikTok (desliza arriba/abajo = otro producto,
   izquierda/derecha = otro ángulo) + panel de reserva con control de stock.
   Depende de stock.js (EMQ) y de WHATSAPP_NUMBER / observeReveals de app.js. */
(function () {
  'use strict';
  if (!window.EMQ) return;
  const { esc, money } = window.EMQ;
  const $ = (id) => document.getElementById(id);

  const grid = $('salesGrid'), filtersBox = $('salesFilters'), strip = $('stockStrip'), emptyMsg = $('salesEmpty');
  const viewer = $('tkViewer'), feed = $('tkFeed');
  const panel = $('salePanel'), backdrop = $('saleBackdrop');

  let filter = 'todos';
  let feedProds = [];      // productos que muestra el visor (mismo orden que la cuadrícula)
  let feedSig = '';
  let activeIdx = 0;
  let reservingId = null;
  let lastFocus = null;
  let firstPaint = true;

  /* ---------- utilidades ---------- */
  const visible = () => EMQ.enVenta().filter((p) => p.activo && Array.isArray(p.fotos) && p.fotos.length);
  const shownList = () => visible().filter((p) => filter === 'todos' || (p.categoria || 'Otros') === filter);
  const thumb = (m) => (m.type === 'video' ? (m.poster || '') : m.src);
  const absUrl = (u) => { try { return /^(data:|blob:|https?:)/.test(u) ? String(u) : new URL(u, document.baseURI).href; } catch (e) { return String(u); } };
  const cssUrl = (u) => 'url("' + absUrl(u).replace(/["\\\n\r]/g, encodeURIComponent) + '")';
  const chipClass = (inf) => (inf.estado === 'agotado' ? 'stk-out' : inf.estado === 'ultimas' ? 'stk-low' : 'stk-ok');
  const priceText = (p) => (p.precio === null || p.precio === undefined || p.precio === '' ? 'Consultar precio' : money(p.precio));
  const waNumber = () => (typeof WHATSAPP_NUMBER !== 'undefined' ? WHATSAPP_NUMBER : '51944774182');
  const resumenHtml = (rows) => rows.map(([k, x]) => `<div><span>${esc(k)}</span><b>${esc(x)}</b></div>`).join('');
  const waLink = (msg) => `https://wa.me/${waNumber()}?text=${encodeURIComponent(msg)}`;

  let toastT;
  function toast(msg) {
    const t = $('saleToast'); t.textContent = msg; t.classList.add('show');
    clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 2400);
  }
  const lockScroll = () => { document.body.style.overflow = 'hidden'; };
  const unlockScroll = () => { if (viewer.hidden && panel.hidden) document.body.style.overflow = ''; };

  /* ---------- cuadrícula ---------- */
  function renderGrid() {
    const all = visible();
    const vs = EMQ.ventas();
    const cats = [...new Set(all.map((p) => p.categoria || 'Otros'))];
    if (filter !== 'todos' && !cats.includes(filter)) filter = 'todos';

    filtersBox.hidden = cats.length < 2;
    filtersBox.innerHTML = ['todos', ...cats].map((c) =>
      `<button type="button" class="filter-btn${c === filter ? ' active' : ''}" data-cat="${esc(c)}">${c === 'todos' ? 'Todos' : esc(c)}</button>`).join('');

    const shown = shownList();
    emptyMsg.hidden = all.length > 0;
    grid.hidden = all.length === 0;

    grid.innerHTML = shown.map((p, i) => {
      const inf = EMQ.info(p, vs);
      const n = p.fotos.length;
      return `
        <button type="button" class="sale-card${firstPaint ? ' reveal' : ''}${inf.estado === 'agotado' ? ' is-out' : ''}" data-id="${esc(p.id)}" style="transition-delay:${(i % 4) * 60}ms" aria-label="Ver ${esc(p.nombre)}, ${esc(inf.etiqueta)}">
          <img src="${esc(thumb(p.fotos[0]))}" alt="${esc(p.nombre)}" loading="lazy">
          <span class="sale-cat">${esc(p.categoria || 'Otros')}</span>
          <span class="sale-photos" title="${n} ${n === 1 ? 'foto' : 'fotos'}"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="7" width="14" height="14" rx="2"/><path d="M7 3h12a2 2 0 0 1 2 2v12"/></svg>${n}</span>
          <span class="sale-body">
            <span class="stk ${chipClass(inf)}">${esc(inf.etiqueta)}</span>
            <span class="sale-name">${esc(p.nombre)}</span>
            <span class="sale-price">${esc(priceText(p))}</span>
            <span class="sale-dots" aria-hidden="true">${p.fotos.slice(0, 8).map((_, k) => `<i${k === 0 ? ' class="on"' : ''}></i>`).join('')}</span>
          </span>
        </button>`;
    }).join('');
    if (firstPaint && typeof observeReveals === 'function') observeReveals(grid);
    firstPaint = false;

    const units = all.reduce((n, p) => n + EMQ.info(p, vs).disponible, 0);
    const agot = all.filter((p) => EMQ.info(p, vs).estado === 'agotado').length;
    strip.innerHTML = all.length
      ? `<span><b>${all.length}</b> ${all.length === 1 ? 'producto' : 'productos'}</span><span><b>${units}</b> ${units === 1 ? 'unidad disponible' : 'unidades disponibles'}</span>${agot ? `<span class="strip-out"><b>${agot}</b> agotado${agot === 1 ? '' : 's'}</span>` : ''}`
      : '';
  }

  filtersBox.addEventListener('click', (e) => {
    const b = e.target.closest('[data-cat]'); if (!b) return;
    filter = b.dataset.cat; renderGrid();
  });
  grid.addEventListener('click', (e) => {
    const c = e.target.closest('.sale-card'); if (c) openViewer(c.dataset.id);
  });

  /* ---------- visor TikTok ---------- */
  const IC = {
    wa: '<svg viewBox="0 0 24 24"><path d="M20.5 3.5A11.8 11.8 0 0 0 12 0C5.4 0 0 5.4 0 12c0 2.1.5 4.2 1.6 6L0 24l6.2-1.6c1.8 1 3.8 1.5 5.8 1.5 6.6 0 12-5.4 12-12 0-3.2-1.2-6.2-3.5-8.4zM12 21.8c-1.8 0-3.6-.5-5.1-1.4l-.4-.2-3.7 1 1-3.6-.2-.4A9.8 9.8 0 0 1 2.2 12c0-5.4 4.4-9.8 9.8-9.8 2.6 0 5.1 1 6.9 2.9a9.7 9.7 0 0 1 2.9 6.9c0 5.4-4.4 9.8-9.8 9.8zm5.4-7.3c-.3-.1-1.7-.9-2-.9-.3-.1-.5-.1-.7.1-.2.3-.8 1-.9 1.2-.2.2-.3.2-.6.1-.3-.1-1.3-.5-2.4-1.5-.9-.8-1.5-1.8-1.7-2.1-.2-.3 0-.5.1-.6.1-.1.3-.3.4-.5.1-.2.2-.3.3-.5.1-.2 0-.4 0-.5-.1-.1-.7-1.6-.9-2.2-.2-.6-.5-.5-.7-.5h-.6c-.2 0-.5.1-.8.4-.3.3-1 1-1 2.4s1 2.8 1.2 3c.1.2 2 3.1 4.9 4.3.7.3 1.2.5 1.6.6.7.2 1.3.2 1.8.1.5-.1 1.7-.7 1.9-1.4.2-.7.2-1.3.2-1.4-.1-.1-.3-.2-.6-.3z"/></svg>',
    share: '<svg viewBox="0 0 24 24"><path d="M4 12v7a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-7M16 6l-4-4-4 4M12 2v14"/></svg>',
    prev: '<svg viewBox="0 0 24 24"><path d="m15 5-7 7 7 7"/></svg>',
    next: '<svg viewBox="0 0 24 24"><path d="m9 5 7 7-7 7"/></svg>'
  };

  function overlayHtml(p, inf) {
    const out = inf.estado === 'agotado';
    const waMsg = out
      ? `Hola Estructuras Metálicas Quicaña, quisiera saber cuándo tendrán disponible: ${p.nombre}.`
      : `Hola Estructuras Metálicas Quicaña, tengo una consulta sobre: ${p.nombre}.`;
    return `
      <div class="tk-rail">
        <div class="tk-stock ${chipClass(inf)}" title="Unidades disponibles"><b>${inf.disponible}</b><span>disp.</span></div>
        <a class="tk-rbtn wa" href="${esc(waLink(waMsg))}" target="_blank" rel="noopener"><i>${IC.wa}</i><span>Consultar</span></a>
        <button type="button" class="tk-rbtn" data-act="share"><i>${IC.share}</i><span>Compartir</span></button>
      </div>
      <div class="tk-caption">
        <div class="tk-info">
          <div class="tk-tags"><span class="tk-cat">${esc(p.categoria || 'Otros')}</span><span class="stk ${chipClass(inf)}">${esc(inf.etiqueta)}</span></div>
          <h3 class="tk-name">${esc(p.nombre)}</h3>
          <div class="tk-price">${esc(priceText(p))}</div>
          ${p.descripcion ? `<p class="tk-desc">${esc(p.descripcion)}</p>` : ''}
          ${p.medidas ? `<p class="tk-meta">Medidas: ${esc(p.medidas)}</p>` : ''}
          <p class="tk-meta tk-stockline">En taller: <b>${inf.stock}</b> · Reservadas: <b>${inf.reservado}</b> · Disponibles: <b>${inf.disponible}</b></p>
        </div>
        ${out
          ? `<a class="btn btn-outline tk-cta" href="${esc(waLink(waMsg))}" target="_blank" rel="noopener">${inf.reservado > 0 ? 'Todo reservado · Avísame si se libera' : 'Agotado · Preguntar por WhatsApp'}</a>`
          : `<button type="button" class="btn btn-primary tk-cta" data-act="reserve">Reservar este producto</button>`}
      </div>`;
  }

  function slideHtml(p, m, i) {
    const bg = thumb(m);
    const media = m.type === 'video'
      ? `<video src="${esc(m.src)}" poster="${esc(m.poster || '')}" muted loop playsinline preload="metadata"></video>`
      : `<img src="${esc(m.src)}" alt="${esc(p.nombre)}, ángulo ${i + 1}" draggable="false"${i === 0 ? '' : ' loading="lazy"'}>`;
    return `<div class="tk-slide"${bg ? ` style="--bg:${esc(cssUrl(bg))}"` : ''}>${media}</div>`;
  }

  function itemHtml(p, vs) {
    const n = p.fotos.length, inf = EMQ.info(p, vs);
    return `
      <article class="tk-item" data-id="${esc(p.id)}">
        <div class="tk-card">
          <div class="tk-track" tabindex="0" aria-label="Fotos de ${esc(p.nombre)}">${p.fotos.map((m, i) => slideHtml(p, m, i)).join('')}</div>
          ${n > 1 ? `
            <div class="tk-bars">${p.fotos.map((_, i) => `<button type="button" class="tk-bar${i === 0 ? ' on' : ''}" data-go="${i}" aria-label="Ver foto ${i + 1} de ${n}"><i></i></button>`).join('')}</div>
            <span class="tk-count">1 / ${n}</span>
            <button type="button" class="tk-arrow prev" data-dir="-1" aria-label="Foto anterior">${IC.prev}</button>
            <button type="button" class="tk-arrow next" data-dir="1" aria-label="Foto siguiente">${IC.next}</button>
            <div class="tk-hint" aria-hidden="true">&larr; Desliza para ver más ángulos &rarr;</div>` : ''}
          <div class="tk-overlay">${overlayHtml(p, inf)}</div>
        </div>
      </article>`;
  }

  const signature = (list) => list.map((p) => p.id + ':' + p.fotos.map((f) => (f.src || '').length).join('.')).join('|');

  function buildFeed(list) {
    const vs = EMQ.ventas();
    feedProds = list; feedSig = signature(list);
    feed.innerHTML = list.map((p) => itemHtml(p, vs)).join('');
  }

  function refreshOverlays() {
    const vs = EMQ.ventas(), byId = Object.fromEntries(EMQ.productos().map((p) => [p.id, p]));
    feed.querySelectorAll('.tk-item').forEach((it) => {
      const p = byId[it.dataset.id]; if (!p) return;
      it.querySelector('.tk-overlay').innerHTML = overlayHtml(p, EMQ.info(p, vs));
    });
  }

  function trackIndex(tr) { return Math.round(tr.scrollLeft / (tr.clientWidth || 1)); }

  function updateBars(tr) {
    const it = tr.closest('.tk-item'), i = trackIndex(tr);
    it.querySelectorAll('.tk-bar').forEach((b, k) => { b.classList.toggle('on', k === i); b.classList.toggle('done', k < i); });
    const c = it.querySelector('.tk-count');
    if (c) c.textContent = `${i + 1} / ${tr.children.length}`;
    const h = it.querySelector('.tk-hint'); if (h && i > 0) h.remove();
  }

  function syncMedia() {
    feed.querySelectorAll('.tk-item').forEach((it, ii) => {
      const tr = it.querySelector('.tk-track'), ci = trackIndex(tr);
      tr.querySelectorAll('.tk-slide').forEach((sl, si) => {
        const v = sl.querySelector('video'); if (!v) return;
        if (!viewer.hidden && ii === activeIdx && si === ci) { const pr = v.play(); if (pr && pr.catch) pr.catch(() => {}); } else v.pause();
      });
    });
  }

  let raf = 0;
  feed.addEventListener('scroll', (e) => {
    const t = e.target;
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      if (t === feed) { activeIdx = Math.max(0, Math.min(feedProds.length - 1, Math.round(feed.scrollTop / (feed.clientHeight || 1)))); }
      else if (t.classList && t.classList.contains('tk-track')) updateBars(t);
      syncMedia();
    });
  }, true);

  function goPhoto(item, dir, abs) {
    const tr = item.querySelector('.tk-track'), n = tr.children.length;
    const next = abs !== undefined ? abs : Math.max(0, Math.min(n - 1, trackIndex(tr) + dir));
    tr.scrollTo({ left: next * tr.clientWidth, behavior: 'smooth' });
  }
  function goProduct(dir) {
    const i = Math.max(0, Math.min(feedProds.length - 1, activeIdx + dir));
    feed.scrollTo({ top: i * feed.clientHeight, behavior: 'smooth' });
  }

  function openViewer(id) {
    const list = shownList();
    const idx = list.findIndex((p) => p.id === id);
    if (idx < 0) return;
    lastFocus = document.activeElement;
    buildFeed(list);
    viewer.hidden = false; lockScroll();
    activeIdx = idx;
    feed.style.scrollBehavior = 'auto';
    feed.scrollTop = idx * feed.clientHeight;
    feed.style.scrollBehavior = '';
    $('tkClose').focus();
    syncMedia();
  }
  function closeViewer() {
    viewer.hidden = true; feed.innerHTML = ''; feedProds = []; feedSig = '';
    unlockScroll();
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }

  feed.addEventListener('click', (e) => {
    const item = e.target.closest('.tk-item'); if (!item) return;
    const go = e.target.closest('[data-go]');
    if (go) return goPhoto(item, 0, Number(go.dataset.go));
    const ar = e.target.closest('[data-dir]');
    if (ar) return goPhoto(item, Number(ar.dataset.dir));
    if (e.target.closest('[data-act="reserve"]')) return openPanel(item.dataset.id);
    if (e.target.closest('[data-act="share"]')) return share(item.dataset.id);
    // tocar el borde de la foto (como en TikTok) cambia de ángulo
    if (e.target.closest('.tk-track') && !e.target.closest('video')) {
      const r = item.querySelector('.tk-track').getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width;
      if (x < 0.25) goPhoto(item, -1); else if (x > 0.75) goPhoto(item, 1);
    }
  });
  $('tkClose').addEventListener('click', closeViewer);
  $('tkUp').addEventListener('click', () => goProduct(-1));
  $('tkDown').addEventListener('click', () => goProduct(1));

  async function share(id) {
    const p = EMQ.productos().find((x) => x.id === id); if (!p) return;
    const url = location.href.split('#')[0] + '#producto=' + encodeURIComponent(id);
    try {
      if (navigator.share) { await navigator.share({ title: p.nombre, text: `${p.nombre} · Estructuras Metálicas Quicaña`, url }); return; }
    } catch (e) { if (e && e.name === 'AbortError') return; }
    try { await navigator.clipboard.writeText(url); toast('Enlace copiado'); } catch (e) { toast('No se pudo copiar el enlace'); }
  }

  /* ---------- panel de reserva ---------- */
  const qty = $('svQty');
  const svForm = $('saleForm');

  function currentProduct() { return EMQ.productos().find((p) => p.id === reservingId); }

  function paintPanelProduct() {
    const p = currentProduct(); if (!p) return;
    const inf = EMQ.info(p, EMQ.ventas());
    $('saleProduct').innerHTML = `
      <img src="${esc(thumb(p.fotos[0] || {}))}" alt="">
      <div>
        <strong>${esc(p.nombre)}</strong>
        <span class="sp-price">${esc(priceText(p))}</span>
        <span class="stk ${chipClass(inf)}">${esc(inf.etiqueta)}</span>
        <span class="sp-stock">En taller ${inf.stock} · Reservadas ${inf.reservado} · <b>Disponibles ${inf.disponible}</b></span>
      </div>`;
    qty.max = String(Math.max(1, inf.disponible));
    if (Number(qty.value) > inf.disponible) qty.value = String(Math.max(1, inf.disponible));
    paintTotal();
  }
  /* Widgets de entrega y pago (compartidos con el formulario de trabajos a medida) */
  const svEnt = Checkout.entrega($('svEntrega'), 'sv', { required: true, onChange: () => paintTotal() });
  const svPay = Checkout.pago($('svPago'), 'sv', { cashLabel: 'Pagar al recoger', onChange: () => paintTotal() });
window.addEventListener('emq-cloud-ready', () => { svEnt.refresh(); svPay.refresh(); paintTotal(); });

  function paintTotal() {
    const p = currentProduct(); if (!p) return;
    const q = parseInt(qty.value, 10) || 0, e = svEnt.values();
    const t = EMQ.totalVenta({ precioUnit: p.precio, cantidad: q, entrega: e.tipo, costoEntrega: e.costo });
    const tot = EMQ.totalTexto({ precioUnit: p.precio, cantidad: q, entrega: e.tipo, costoEntrega: e.costo });
    $('svTotal').textContent = t.sub !== null && q > 0 ? 'Producto: ' + money(t.sub) : 'Precio por confirmar';
    const entTxt = !t.dom ? 'Sin costo' : t.costo === null ? 'Por confirmar' : money(t.costo);
    $('svSum').innerHTML = `
      <div class="sum-row"><span>${q} × ${esc(p.nombre)}</span><b>${t.sub !== null ? esc(money(t.sub)) : 'Por confirmar'}</b></div>
      <div class="sum-row"><span>${esc(e.tipo)}</span><b>${esc(entTxt)}</b></div>
      <div class="sum-row total"><span>Total a pagar</span><b>${esc(tot)}</b></div>`;
    svPay.setMonto(t.total !== null ? 'Monto a pagar: ' + money(t.total) : '');
  }

  function openPanel(id) {
    const p = EMQ.productos().find((x) => x.id === id); if (!p) return;
    if (EMQ.info(p, EMQ.ventas()).disponible < 1) { toast('Este producto ya no tiene unidades disponibles'); return; }
    reservingId = id;
    lastFocus = document.activeElement;
    qty.value = '1'; svEnt.reset(); svPay.reset();
    ['svErrQty', 'svErrName', 'svErrPhone'].forEach((k) => $(k).classList.remove('visible'));
    $('svError').hidden = true;
    paintPanelProduct();
    backdrop.hidden = false; panel.hidden = false; lockScroll();
    requestAnimationFrame(() => { backdrop.classList.add('open'); panel.classList.add('open'); });
    $('svName').focus({ preventScroll: true });
  }
  function closePanel() {
    backdrop.classList.remove('open'); panel.classList.remove('open');
    setTimeout(() => { if (!panel.classList.contains('open')) { panel.hidden = true; backdrop.hidden = true; unlockScroll(); } }, 260);
    reservingId = null;
    if (lastFocus && lastFocus.focus && document.contains(lastFocus)) lastFocus.focus();
  }
  $('saleClose').addEventListener('click', closePanel);
  backdrop.addEventListener('click', closePanel);

  $('qtyMinus').addEventListener('click', () => { qty.value = String(Math.max(1, (parseInt(qty.value, 10) || 1) - 1)); paintTotal(); });
  $('qtyPlus').addEventListener('click', () => { qty.value = String(Math.min(parseInt(qty.max, 10) || 1, (parseInt(qty.value, 10) || 0) + 1)); paintTotal(); });
  qty.addEventListener('input', paintTotal);

  svForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const p = currentProduct(); if (!p) return;
    const name = $('svName').value.trim(), phone = $('svPhone').value.trim(), digits = phone.replace(/\D/g, '');
    const q = Number(qty.value);
    let ok = true;
    const flag = (id, bad, msg) => { const el = $(id); if (msg) el.textContent = msg; el.classList.toggle('visible', bad); if (bad) ok = false; };
    flag('svErrName', !name);
    flag('svErrPhone', digits.length < 7 || digits.length > 15);
    flag('svErrQty', !Number.isInteger(q) || q < 1, 'Indica una cantidad de 1 o más.');
    $('svError').hidden = true;
    if (svEnt.validate($('svAddress').value)) ok = false;
    if (!ok) { const bad = panel.querySelector('.error-msg.visible'); if (bad) bad.scrollIntoView({ block: 'center', behavior: 'smooth' }); return; }

    const ent = svEnt.values(), pg = svPay.values();
    let comprobante = '';
    try { comprobante = await svPay.comprobante(); } catch (err) { $('svError').textContent = 'No se pudo leer la captura del pago. Prueba con otra imagen o envíala por WhatsApp.'; $('svError').hidden = false; return; }

    const saleData = {
      id: EMQ.uid('v'), fecha: new Date().toISOString(),
      productoId: p.id, productoNombre: p.nombre, cantidad: q, precioUnit: p.precio,
      cliente: name, telefono: phone, direccion: $('svAddress').value.trim(),
      entrega: ent.tipo, fechaEntrega: ent.fecha, franja: ent.franja, costoEntrega: ent.costo,
      pago: pg.texto, metodoId: pg.metodoId, metodoNombre: pg.metodoNombre, adelanto: pg.adelanto, comprobante,
      pagado: false, estado: 'Pendiente', notas: '', descontado: false,
      historial: [{ fecha: new Date().toISOString(), accion: 'Creada', detalle: 'Reserva hecha por el cliente', por: 'cliente' }]
    };
    let res;
    try {
      if (window.EMQCloud && EMQCloud.configured) {
        res = await EMQCloud.createSaleReservation(saleData);
        if (res && res.ok && res.venta) {
          const cached = EMQ.ventas();
          if (!cached.some(x => x.id === res.venta.id)) { cached.push(res.venta); EMQ.saveVentas(cached); }
          try { localStorage.setItem('emq_cloud_notify', String(Date.now())); } catch (e) { /* la venta ya está en la nube */ }
        }
      } else {
        res = EMQ.crearVenta(saleData);
      }
    } catch (err) {
      res = { ok: false, error: err.message || 'No se pudo conectar con Supabase. Inténtalo nuevamente.' };
    }
    if (!res || !res.ok) {
      $('svError').textContent = res && res.error ? res.error : 'No se pudo registrar la reserva.'; $('svError').hidden = false;
      renderGrid(); paintPanelProduct(); if (!viewer.hidden) refreshOverlays();
      return;
    }
    const v = res.venta;
    const total = EMQ.totalTexto(v);
    const cuando = new Date(v.fecha).toLocaleString('es-PE', { dateStyle: 'medium', timeStyle: 'short' });
    const quedia = EMQ.fmtFecha(v.fechaEntrega, true) + (v.franja ? ' · ' + v.franja : '');
    const msg =
      `Hola *ESTRUCTURAS METÁLICAS QUICAÑA*, quiero reservar un producto terminado:\n` +
      `*Código:* ${v.codigo}\n*Reservado:* ${cuando}\n*Producto:* ${v.productoNombre}\n*Cantidad:* ${v.cantidad}\n*Total:* ${total}\n` +
      `*Cliente:* ${v.cliente}\n*Celular:* ${v.telefono}\n*Dirección:* ${v.direccion || 'No especificada'}\n` +
      `*${v.entrega}:* ${quedia}\n*Pago:* ${v.pago}${v.comprobante ? ' (captura adjunta en mi reserva; la envío por aquí)' : ''}`;
    EMQ.recordarMia(v.codigo);
    $('saleConfirmCode').textContent = v.codigo;
    $('saleConfirmWhat').textContent = `${v.cantidad} × ${v.productoNombre}`;
    $('saleConfirmSummary').innerHTML = resumenHtml([['Reservado el', cuando], [v.entrega, quedia], ['Total', total], ['Pago', v.pago]]);
    $('saleWaBtn').href = waLink(msg);
    svForm.reset(); svEnt.reset(); svPay.reset();
    closePanel();
    $('saleConfirm').classList.add('open');
    renderGrid(); if (!viewer.hidden) refreshOverlays();
  });
  $('saleConfirmClose').addEventListener('click', () => $('saleConfirm').classList.remove('open'));

  /* ---------- teclado ---------- */
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if ($('saleConfirm').classList.contains('open')) return $('saleConfirm').classList.remove('open');
      if (!panel.hidden) return closePanel();
      if (!viewer.hidden) return closeViewer();
      return;
    }
    if (viewer.hidden || !panel.hidden) return;
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName)) return;
    const item = feed.querySelectorAll('.tk-item')[activeIdx];
    if (e.key === 'ArrowLeft' && item) { e.preventDefault(); goPhoto(item, -1); }
    else if (e.key === 'ArrowRight' && item) { e.preventDefault(); goPhoto(item, 1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); goProduct(-1); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); goProduct(1); }
  });

  /* ---------- sincronización con el panel del dueño ---------- */
  function refresh() {
    renderGrid();
    if (reservingId) {
      const p = currentProduct();
      if (!p || !p.activo || EMQ.info(p, EMQ.ventas()).disponible < 1) { closePanel(); toast('Este producto ya no tiene unidades disponibles'); }
      else paintPanelProduct();
    }
    if (!viewer.hidden) {
      const curId = feedProds[activeIdx] && feedProds[activeIdx].id;
      const list = shownList();
      if (!list.length) return closeViewer();
      if (signature(list) !== feedSig) {
        buildFeed(list);
        activeIdx = Math.max(0, list.findIndex((p) => p.id === curId));
        feed.style.scrollBehavior = 'auto'; feed.scrollTop = activeIdx * feed.clientHeight; feed.style.scrollBehavior = '';
      } else refreshOverlays();
      syncMedia();
    }
  }
  EMQ.onChange(refresh);
  window.addEventListener('emq-cloud-ready', refresh);

  /* ---------- enlace directo #producto=ID ---------- */
  function openFromHash() {
    const m = /^#producto=(.+)$/.exec(location.hash);
    if (!m) return;
    const id = decodeURIComponent(m[1]);
    if (visible().some((p) => p.id === id)) { filter = 'todos'; renderGrid(); if (viewer.hidden) openViewer(id); }
  }
  window.addEventListener('hashchange', openFromHash);

  renderGrid();
  openFromHash();
})();
