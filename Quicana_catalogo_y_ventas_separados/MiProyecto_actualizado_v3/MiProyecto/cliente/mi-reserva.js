/* «Mi reserva»: el cliente consulta su reserva (de trabajo a medida o de producto terminado),
   la POSTERGA a otro día/horario o la CANCELA. Se busca por código + celular, o desde la lista
   de reservas hechas en este mismo dispositivo.
   Reglas (agenda.js → permisosCliente): solo se puede cancelar/postergar mientras la reserva está
   Pendiente (trabajos) o Pendiente/Confirmada (ventas); después se coordina por WhatsApp.
   Depende de stock.js, agenda.js y checkout.js. */
(function () {
  'use strict';
  const { esc, money } = window.EMQ;
  const $ = (id) => document.getElementById(id);
  const panel = $('minePanel'), backdrop = $('mineBackdrop'), body = $('mineBody');
  if (!panel) return;

  let current = null;       // {kind, id}
  let lastFocus = null;
  let postEnt = null;       // widget de fecha al postergar

  const fullDate = (iso) => new Date(iso).toLocaleString('es-PE', { dateStyle: 'medium', timeStyle: 'short' });
  const waNum = () => (typeof WHATSAPP_NUMBER !== 'undefined' ? WHATSAPP_NUMBER : '51944774182');
  const wa = (t) => `https://wa.me/${waNum()}?text=${encodeURIComponent(t)}`;
  const estadoClase = (e) => (/Cancel/.test(e) ? 'st-bad' : /Entreg|Listo/.test(e) ? 'st-ok' : /Confirm|proceso/.test(e) ? 'st-info' : 'st-warn');
  const pagoTxt = (r) => (r.metodoNombre ? 'Adelanto con ' + r.metodoNombre : r.pago === 'adelanto' ? 'Adelanto' : r.pago === 'cotizacion' ? 'Cotización por WhatsApp' : (r.pago || '—'));
  const cuandoTxt = (x) => (x.fecha ? EMQ.fmtFecha(x.fecha, true) + (x.franja ? ' · ' + x.franja : '') : 'Por definir con el taller');

  function cloudView(match) {
    if (!match || !match.rec) return null;
    const kind = match.kind, r = match.rec;
    const titulo = kind === 'venta'
      ? `${r.cantidad} × ${r.productoNombre}`
      : ((r.productos || []).join(', ') || (r.personalizado ? 'Trabajo personalizado' : '—'));
    return {
      kind, id: r.id, codigo: r.codigo, cliente: r.cliente, telefono: r.telefono,
      titulo, fecha: r.fechaEntrega || '', franja: r.franja || '', tipoEntrega: r.entrega || '',
      estado: r.estado, cerrada: kind === 'venta' ? ['Entregada', 'Cancelada'].includes(r.estado) : ['Entregado', 'Cancelado'].includes(r.estado), rec: r
    };
  }
  function cacheCloudRecord(x) {
    if (!x || !x.rec) return;
    if (x.kind === 'venta') {
      const rows = EMQ.ventas().filter(r => r.id !== x.id); rows.push(x.rec); EMQ.saveVentas(rows);
    } else {
      const rows = EMQ.reservas().filter(r => r.id !== x.id); rows.push(x.rec); EMQ.saveReservas(rows);
    }
    if (window.EMQCloud && EMQCloud.configured) {
      try { localStorage.setItem('emq_cloud_notify', String(Date.now())); } catch (e) { /* la actualización ya está en Supabase */ }
    }
  }
  async function mutateCloud(x, action, details) {
    const result = await EMQCloud.updateMyReservation(x.codigo, x.rec.telefono, action, details);
    if (!result || !result.ok || !result.rec) return { ok: false, error: result && result.error ? result.error : 'No se pudo actualizar la reserva.' };
    const updated = cloudView({ kind: result.kind || x.kind, rec: result.rec });
    cacheCloudRecord(updated);
    return { ok: true, view: updated };
  }

  /* ---------- abrir / cerrar ---------- */
  function open() {
    lastFocus = document.activeElement;
    backdrop.hidden = false; panel.hidden = false; document.body.style.overflow = 'hidden';
    requestAnimationFrame(() => { backdrop.classList.add('open'); panel.classList.add('open'); });
  }
  function close() {
    backdrop.classList.remove('open'); panel.classList.remove('open');
    setTimeout(() => {
      if (!panel.classList.contains('open')) {
        panel.hidden = true; backdrop.hidden = true;
        const v = $('tkViewer'), s = $('salePanel');
        if ((!v || v.hidden) && (!s || s.hidden)) document.body.style.overflow = '';
      }
    }, 260);
    current = null;
    if (lastFocus && lastFocus.focus && document.contains(lastFocus)) lastFocus.focus();
  }
  $('mineClose').addEventListener('click', close);
  backdrop.addEventListener('click', close);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !panel.hidden) { e.stopImmediatePropagation(); close(); } }, true);

  /* ---------- búsqueda ---------- */
  function vistaBuscar(error) {
    current = null;
    const mias = EMQ.misCodigos().map((c) => EMQ.buscarPorCodigo(c)).filter(Boolean);
    body.innerHTML = `
      <p class="mine-intro">Consulta tu reserva, cámbiale el día de recojo o entrega, o cancélala.</p>
      <form id="mineForm" novalidate>
        <div class="form-group"><label for="mineCode">Código de reserva</label>
          <input type="text" id="mineCode" class="form-control" placeholder="Ej: VTA-0001 o EMQ-0001" autocapitalize="characters" autocomplete="off"></div>
        <div class="form-group"><label for="minePhone">Celular con el que reservaste</label>
          <input type="tel" id="minePhone" class="form-control" placeholder="Ej: 984123456" autocomplete="tel"></div>
        <p class="sale-error" id="mineErr" role="alert"${error ? '' : ' hidden'}>${esc(error || '')}</p>
        <button type="submit" class="btn btn-primary btn-submit">Buscar mi reserva</button>
      </form>
      ${mias.length ? `<h3 class="step-title" style="margin-top:26px"><span>★</span>Reservas hechas desde este dispositivo</h3>
        <div class="mine-list">${mias.map((x) => `
          <button type="button" class="mine-item" data-code="${esc(x.codigo)}">
            <b>${esc(x.codigo)}</b><span>${esc(x.titulo)}</span>
            <em class="st-pill ${estadoClase(x.estado)}">${esc(x.estado)}</em>
            <small>${x.fecha ? esc(EMQ.fmtFecha(x.fecha)) : 'Sin fecha de entrega'}</small>
          </button>`).join('')}</div>` : ''}`;
    $('mineForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const code = $('mineCode').value, phone = $('minePhone').value;
      const submit = $('mineForm').querySelector('button[type="submit"]');
      submit.disabled = true;
      try {
        let x = null;
        if (window.EMQCloud && EMQCloud.configured) {
          const match = await EMQCloud.lookupReservation(code, phone);
          x = cloudView(match);
          if (x) cacheCloudRecord(x);
        } else {
          x = EMQ.buscarReserva(code, phone);
        }
        if (!x) {
          $('mineErr').textContent = 'No encontramos una reserva con ese código y celular. Revisa los datos o escríbenos por WhatsApp.';
          $('mineErr').hidden = false;
          return;
        }
        vistaDetalle(x);
      } catch (err) {
        $('mineErr').textContent = err.message || 'No se pudo consultar la reserva en este momento.';
        $('mineErr').hidden = false;
      } finally { submit.disabled = false; }
    });
    body.querySelectorAll('.mine-item').forEach((b) => b.addEventListener('click', () => vistaDetalle(EMQ.buscarPorCodigo(b.dataset.code))));
  }

  /* ---------- detalle ---------- */
  function vistaDetalle(x, aviso) {
    if (!x) return vistaBuscar();
    // volver a leer, por si cambió desde otra pestaña o desde el panel del dueño
    x = EMQ.buscarPorId(x.kind, x.id) || x;
    current = { kind: x.kind, id: x.id };
    const r = x.rec, perm = EMQ.permisosCliente(x.kind, x.estado);
    const productDetails = x.kind !== 'venta' && Array.isArray(r.productosDetalle)
      ? r.productosDetalle.filter(p => p && p.nombre)
      : [];
    const filas = [
      ['Reservado el', fullDate(r.fecha)],
      ...(x.kind === 'venta' || !productDetails.length ? [[x.kind === 'venta' ? 'Producto' : 'Pedido', x.titulo]] : []),
      [x.tipoEntrega || 'Recojo o entrega', cuandoTxt(x)]
    ];
    const productDetailsHtml = productDetails.length ? `
      <section class="mine-products" aria-label="Productos de la reserva">
        <h3 class="mine-products-title">Productos seleccionados</h3>
        <div class="mine-products-list">
          ${productDetails.map(p => `
            <div class="mine-product">
              <img src="${esc(p.imagen || '')}" alt="${esc(p.nombre)}" loading="lazy">
              <span>${esc(p.nombre)}</span>
            </div>
          `).join('')}
        </div>
      </section>` : '';
    if (x.kind === 'venta') filas.push(['Total', EMQ.totalTexto(r)]);
    else if (x.tipoEntrega === 'Entrega a domicilio') filas.push(['Entrega a domicilio', r.costoEntrega === null || r.costoEntrega === undefined ? 'Costo adicional por confirmar' : '+ ' + money(r.costoEntrega)]);
    filas.push(['Pago', pagoTxt(r)]);
    const hist = (r.historial || []).slice().reverse();
    const contacto = wa(`Hola Estructuras Metálicas Quicaña, consulto por mi reserva ${x.codigo}.`);

    body.innerHTML = `
      <button type="button" class="mine-back" id="mineBack">&larr; Otra reserva</button>
      <div class="mine-head"><div class="confirm-code" style="margin:0">${esc(x.codigo)}</div><span class="st-pill ${estadoClase(x.estado)}">${esc(x.estado)}</span></div>
      ${aviso ? `<p class="mine-ok" role="status">${esc(aviso)}</p>` : ''}
      ${productDetailsHtml}
      <dl class="mine-dl">${filas.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
      <div class="mine-actions" id="mineActions">
        ${perm.postergar ? '<button type="button" class="btn btn-primary" id="minePost">Postergar (cambiar el día)</button>' : ''}
        ${perm.cancelar ? '<button type="button" class="btn btn-outline mine-cancel" id="mineCancel">Cancelar mi reserva</button>' : ''}
        ${!perm.cancelar && !x.cerrada ? `<p class="mine-note">Tu reserva ya está en proceso con el taller, por eso los cambios se coordinan por WhatsApp.</p>` : ''}
        ${x.cerrada ? `<p class="mine-note">${/Cancel/.test(x.estado) ? 'Esta reserva fue cancelada.' : 'Esta reserva ya fue entregada.'}</p>` : ''}
        ${!perm.postergar || x.cerrada ? '' : ''}
        <a class="btn btn-whatsapp" href="${esc(contacto)}" target="_blank" rel="noopener">Hablar con el taller</a>
      </div>
      <div id="mineSub"></div>
      ${hist.length ? `<h3 class="step-title" style="margin-top:24px"><span>⟲</span>Historial</h3>
        <ul class="mine-hist">${hist.map((h) => `<li><b>${esc(h.accion)}</b> <small>${esc(fullDate(h.fecha))} · ${h.por === 'cliente' ? 'tú' : 'taller'}</small><span>${esc(h.detalle)}</span></li>`).join('')}</ul>` : ''}`;

    $('mineBack').addEventListener('click', () => vistaBuscar());
    if (perm.postergar) $('minePost').addEventListener('click', () => subPostergar(x));
    if (perm.cancelar) $('mineCancel').addEventListener('click', () => subCancelar(x));
  }

  /* ---------- postergar ---------- */
  function subPostergar(x) {
    $('mineActions').hidden = true;
    $('mineSub').innerHTML = `
      <div class="mine-sub">
        <h3 class="step-title"><span>📅</span>Nuevo día de ${x.tipoEntrega === 'Entrega a domicilio' ? 'entrega' : 'recojo'}</h3>
        <div id="mineEnt"></div>
        <p class="sale-error" id="mineSubErr" role="alert" hidden></p>
        <div class="mine-btnrow">
          <button type="button" class="btn btn-primary" id="mineOkPost">Confirmar nueva fecha</button>
          <button type="button" class="btn btn-outline" id="mineNoPost">Volver</button>
        </div>
      </div>`;
    postEnt = Checkout.entrega($('mineEnt'), 'mn', { required: true, sinTipo: true, tipoFijo: x.tipoEntrega, etiqueta: 'Elige el nuevo día' });
    $('mineNoPost').addEventListener('click', () => vistaDetalle(x));
    $('mineOkPost').addEventListener('click', async () => {
      const m = postEnt.validate('');
      if (m) return;
      const v = postEnt.values();
      if (v.fecha === x.fecha && v.franja === x.franja) { $('mineSubErr').textContent = 'Es la misma fecha que ya tienes. Elige otra.'; $('mineSubErr').hidden = false; return; }
      const button = $('mineOkPost'); button.disabled = true;
      try {
        let r;
        if (window.EMQCloud && EMQCloud.configured) r = await mutateCloud(x, 'reschedule', { fecha: v.fecha, franja: v.franja });
        else {
          const local = EMQ.reprogramar(x.kind, x.id, { fecha: v.fecha, franja: v.franja }, 'cliente');
          r = local.ok ? { ok: true, view: EMQ.buscarPorId(x.kind, x.id) } : local;
        }
        if (!r.ok) { $('mineSubErr').textContent = r.error; $('mineSubErr').hidden = false; return; }
        vistaDetalle(r.view, 'Listo, tu reserva se postergó al ' + EMQ.fmtFecha(v.fecha, true) + (v.franja ? ' · ' + v.franja : '') + '.');
      } catch (err) {
        $('mineSubErr').textContent = err.message || 'No se pudo actualizar la reserva.'; $('mineSubErr').hidden = false;
      } finally { button.disabled = false; }
    });
  }

  /* ---------- cancelar ---------- */
  function subCancelar(x) {
    $('mineActions').hidden = true;
    const conAdelanto = x.kind === 'venta' ? x.rec.adelanto : x.rec.pago === 'adelanto';
    $('mineSub').innerHTML = `
      <div class="mine-sub">
        <h3 class="step-title"><span>✕</span>¿Cancelar la reserva ${esc(x.codigo)}?</h3>
        ${x.kind === 'venta' ? '<p class="mine-note">Las unidades que apartaste volverán a estar disponibles para otros clientes.</p>' : ''}
        ${conAdelanto ? '<p class="mine-note">Si ya enviaste un adelanto, coordina la devolución con el taller por WhatsApp.</p>' : ''}
        <div class="form-group"><label for="mineMotivo">Motivo (opcional)</label>
          <select id="mineMotivo" class="form-control">
            <option value="">Prefiero no decirlo</option><option>Ya no lo necesito</option><option>Cambié de opinión</option>
            <option>Encontré otra opción</option><option>Me equivoqué al reservar</option><option>Otro motivo</option>
          </select></div>
        <p class="sale-error" id="mineSubErr" role="alert" hidden></p>
        <div class="mine-btnrow">
          <button type="button" class="btn btn-danger" id="mineOkCancel">Sí, cancelar mi reserva</button>
          <button type="button" class="btn btn-outline" id="mineNoCancel">No, mantenerla</button>
        </div>
      </div>`;
    $('mineNoCancel').addEventListener('click', () => vistaDetalle(x));
    $('mineOkCancel').addEventListener('click', async () => {
      const button = $('mineOkCancel'); button.disabled = true;
      try {
        let r;
        if (window.EMQCloud && EMQCloud.configured) r = await mutateCloud(x, 'cancel', { motivo: $('mineMotivo').value });
        else {
          const local = EMQ.cancelar(x.kind, x.id, 'cliente', $('mineMotivo').value);
          r = local.ok ? { ok: true, view: EMQ.buscarPorId(x.kind, x.id) } : local;
        }
        if (!r.ok) { $('mineSubErr').textContent = r.error; $('mineSubErr').hidden = false; return; }
        vistaDetalle(r.view, 'Tu reserva fue cancelada.');
      } catch (err) {
        $('mineSubErr').textContent = err.message || 'No se pudo cancelar la reserva.'; $('mineSubErr').hidden = false;
      } finally { button.disabled = false; }
    });
  }

  /* ---------- puntos de entrada ---------- */
  document.addEventListener('click', (e) => {
    const t = e.target.closest('[data-open-mine]'); if (!t) return;
    e.preventDefault();
    const desdeConfirmacion = t.id === 'confirmMine' || t.id === 'saleConfirmMine';
    ['confirmModal', 'saleConfirm'].forEach((id) => { const m = $(id); if (m) m.classList.remove('open'); });
    const ultima = desdeConfirmacion ? EMQ.buscarPorCodigo(EMQ.misCodigos()[0] || '') : null;
    if (panel.hidden) open();
    if (ultima) vistaDetalle(ultima); else vistaBuscar();
  });

  // Si el dueño cambia la reserva (otra pestaña), se refresca lo que se ve.
  EMQ.onChange(() => { if (!panel.hidden && current && !$('mineSub').innerHTML.trim()) vistaDetalle(EMQ.buscarPorId(current.kind, current.id)); });
})();
