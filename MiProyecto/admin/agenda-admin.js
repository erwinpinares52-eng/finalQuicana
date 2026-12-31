/* Panel del dueño: Calendario, reprogramar/cancelar y configuración de pagos y entregas.
   Se carga después de admin.js y usa window.EMQ_ADMIN (ganchos) + window.EMQ (datos). */
(function () {
  'use strict';
  const H = window.EMQ_ADMIN, E = window.EMQ;
  if (!H || !E || !E.agenda) return;
  const $ = (id) => document.getElementById(id);
  const { esc, toast, fullDate, phoneWa } = H;
  const KINDS = { trabajo: 'Trabajo a medida', venta: 'Venta de producto' };
  const pad = (n) => String(n).padStart(2, '0');
  const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
  const DOW = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
  const stCls = (e) => (/Cancel/.test(e) ? 'st-bad' : /Entreg|Listo/.test(e) ? 'st-ok' : /Confirm|proceso/.test(e) ? 'st-info' : 'st-warn');
  const cuando = (x) => (x.fecha ? E.fmtFecha(x.fecha, true) + (x.franja ? ' · ' + x.franja : '') : 'Sin fecha asignada');

  /* ---------- filas extra en los detalles ---------- */
  H.extraRows = function (kind, r) {
    const rows = [['Recojo / entrega', (r.entrega || '—') + (r.fechaEntrega ? ' · ' + E.fmtFecha(r.fechaEntrega, true) + (r.franja ? ' · ' + r.franja : '') : ' · sin fecha')]];
    if (r.entrega === 'Entrega a domicilio') rows.push(['Costo de entrega', r.costoEntrega === null || r.costoEntrega === undefined ? 'Por confirmar' : E.money(r.costoEntrega)]);
    if (r.metodoNombre) rows.push(['Método de pago', r.metodoNombre]);
    if (r.comprobante) rows.push(['Comprobante', { html: `<a href="${esc(r.comprobante)}" target="_blank" rel="noopener"><img class="voucher-thumb" src="${esc(r.comprobante)}" alt="Comprobante de pago"></a>` }]);
    else if (r.adelanto || r.pago === 'adelanto') rows.push(['Comprobante', 'No adjuntó']);
    const h = (r.historial || []).slice().reverse();
    if (h.length) rows.push(['Historial', { html: '<ul class="hist-list">' + h.map((x) => `<li><b>${esc(x.accion)}</b> <small>${esc(fullDate(x.fecha))} · ${x.por === 'cliente' ? 'cliente' : 'taller'}</small><br>${esc(x.detalle)}</li>`).join('') + '</ul>' }]);
    return rows;
  };

  /* ---------- modal reprogramar / cancelar ---------- */
  let cur = null;
  const pm = $('progModal');
  function franjaOpts(sel) {
    const f = E.config().entrega.franjas || [];
    $('progFranja').innerHTML = '<option value="">Sin horario</option>' + f.map((x) => `<option${x === sel ? ' selected' : ''}>${esc(x)}</option>`).join('') +
      (sel && !f.includes(sel) ? `<option selected>${esc(sel)}</option>` : '');
  }
  function openProg(kind, id) {
    const x = E.buscarPorId(kind, id); if (!x) return;
    cur = { kind, id };
    ['detailModal', 'ventaModal'].forEach((m) => $(m).classList.remove('open'));
    $('progTitle').textContent = x.codigo;
    $('progTag').textContent = KINDS[kind];
    $('progList').innerHTML = [['Cliente', x.cliente + ' · ' + x.telefono], ['Pedido', x.titulo], ['Estado', x.estado], ['Fecha actual', cuando(x)]]
      .map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('');
    $('progFecha').value = x.fecha || ''; franjaOpts(x.franja); $('progMotivo').value = ''; $('progMsg').hidden = true;
    $('progSave').hidden = $('progCancel').hidden = x.cerrada;
    $('progHist').innerHTML = (x.rec.historial || []).length ? '<h4 class="hist-h">Historial</h4><ul class="hist-list">' + x.rec.historial.slice().reverse().map((h) => `<li><b>${esc(h.accion)}</b> <small>${esc(fullDate(h.fecha))} · ${h.por === 'cliente' ? 'cliente' : 'taller'}</small><br>${esc(h.detalle)}</li>`).join('') + '</ul>' : '';
    if (x.cerrada) { $('progMsg').textContent = 'Esta reserva ya está cerrada (' + x.estado.toLowerCase() + ').'; $('progMsg').className = 'form-msg err'; $('progMsg').hidden = false; }
    pm.classList.add('open'); $('progClose').focus();
  }
  const closeProg = () => { pm.classList.remove('open'); cur = null; };
  $('progClose').addEventListener('click', closeProg);
  pm.addEventListener('click', (e) => { if (e.target === pm) closeProg(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && pm.classList.contains('open')) closeProg(); });
  const pmsg = (t) => { $('progMsg').textContent = t; $('progMsg').className = 'form-msg err'; $('progMsg').hidden = false; };
  function avisoDia(fecha) {
    const d = E.parseYmd(fecha), c = E.config().entrega; if (!d) return null;
    if ((c.fechasBloqueadas || []).includes(fecha)) return 'Ese día está bloqueado.';
    if ((c.diasCerrados || []).includes(d.getDay())) return 'Ese día el taller normalmente no atiende.';
    return null;
  }
  function mover(kind, id, fecha, franja, motivo) {
    const av = avisoDia(fecha);
    if (av && !confirm(av + ' ¿Reprogramar igual?')) return false;
    const r = E.reprogramar(kind, id, { fecha, franja }, 'admin', motivo);
    if (!r.ok) { toast(r.error); return false; }
    H.reload(); toast('Reserva reprogramada: ' + E.fmtFecha(fecha)); return true;
  }
  $('progSave').addEventListener('click', () => {
    if (!cur) return;
    const f = $('progFecha').value; if (!E.parseYmd(f)) return pmsg('Elige la nueva fecha.');
    if (mover(cur.kind, cur.id, f, $('progFranja').value, $('progMotivo').value.trim())) { closeProg(); }
  });
  $('progCancel').addEventListener('click', () => {
    if (!cur) return;
    const x = E.buscarPorId(cur.kind, cur.id);
    if (!confirm(`¿Cancelar la reserva ${x.codigo} de ${x.cliente}?` + (cur.kind === 'venta' ? '\n\nLas unidades apartadas volverán a estar disponibles.' : ''))) return;
    const r = E.cancelar(cur.kind, cur.id, 'admin', $('progMotivo').value.trim());
    if (!r.ok) return pmsg(r.error);
    closeProg(); H.reload(); toast('Reserva cancelada');
  });
  $('detProg').addEventListener('click', () => { const c = $('detTitle').textContent; const x = E.buscarPorCodigo(c); if (x) openProg(x.kind, x.id); });
  $('vdProg').addEventListener('click', () => { const c = $('vdTitle').textContent; const x = E.buscarPorCodigo(c); if (x) openProg(x.kind, x.id); });

  /* ---------- calendario ---------- */
  let mes = new Date(); mes.setDate(1);
  let sel = E.ymd(new Date());
  const cal = $('calGrid');
  const visibles = () => E.agenda().filter((x) => $('calCancelled').checked || !/Cancel/.test(x.estado));
  function renderCal() {
    if ($('view-calendario').hidden) return;
    const y = mes.getFullYear(), m = mes.getMonth(), cfg = E.config().entrega;
    $('calTitle').textContent = MESES[m] + ' ' + y;
    const items = visibles(), by = {};
    items.forEach((x) => { if (x.fecha) (by[x.fecha] = by[x.fecha] || []).push(x); });
    const first = (new Date(y, m, 1).getDay() + 6) % 7, start = new Date(y, m, 1 - first), today = E.ymd(new Date());
    let html = DOW.map((d) => `<div class="cal-dow" role="columnheader">${d}</div>`).join('');
    for (let i = 0; i < 42; i++) {
      const d = new Date(start); d.setDate(start.getDate() + i);
      const k = E.ymd(d), list = by[k] || [], out = d.getMonth() !== m;
      const blocked = (cfg.fechasBloqueadas || []).includes(k), closed = (cfg.diasCerrados || []).includes(d.getDay());
      html += `<div class="cal-cell${out ? ' out' : ''}${k === today ? ' today' : ''}${k === sel ? ' sel' : ''}${blocked ? ' blocked' : closed ? ' closed' : ''}" data-day="${k}" role="gridcell" tabindex="0" aria-label="${esc(E.fmtFecha(k, true))}, ${list.length} reservas">
        <span class="cal-num">${d.getDate()}</span>
        ${list.slice(0, 3).map((x) => `<span class="cal-chip ${x.kind}${/Cancel/.test(x.estado) ? ' cancel' : x.cerrada ? ' done' : ''}" draggable="${x.cerrada ? 'false' : 'true'}" data-kind="${x.kind}" data-id="${esc(x.id)}" title="${esc(x.codigo + ' · ' + x.cliente + ' · ' + x.titulo)}">${esc(x.codigo)}</span>`).join('')}
        ${list.length > 3 ? `<span class="cal-more">+${list.length - 3} más</span>` : ''}</div>`;
    }
    cal.innerHTML = html;
    renderDay(by);
    $('calNoDate').innerHTML = items.filter((x) => !x.fecha && !x.cerrada).map(itemHtml).join('') || '<p class="empty" style="display:block">Todas las reservas activas tienen fecha.</p>';
  }
  function itemHtml(x) {
    const wa = `https://wa.me/${phoneWa(x.telefono)}?text=${encodeURIComponent(`Hola ${x.cliente}, te escribimos de Estructuras Metálicas Quicaña por tu reserva ${x.codigo}.`)}`;
    return `<div class="cal-item ${x.kind}" data-kind="${x.kind}" data-id="${esc(x.id)}">
      <div><b>${esc(x.codigo)}</b> <span class="st-pill ${stCls(x.estado)}">${esc(x.estado)}</span> <small>${KINDS[x.kind]}${x.franja ? ' · ' + esc(x.franja) : ''}${x.tipoEntrega ? ' · ' + esc(x.tipoEntrega) : ''}</small>
      <div>${esc(x.cliente)} — ${esc(x.titulo)}</div></div>
      <div class="acts"><button type="button" class="btn btn-outline" data-a="ver">Ver</button>
      ${x.cerrada ? '' : '<button type="button" class="btn btn-primary" data-a="prog">Reprogramar / cancelar</button>'}
      <a class="btn btn-whatsapp" href="${wa}" target="_blank" rel="noopener">WhatsApp</a></div></div>`;
  }
  function renderDay(by) {
    by = by || {}; const list = (by[sel] || []);
    $('calDayTitle').textContent = E.fmtFecha(sel, true);
    $('calDayList').innerHTML = list.length ? list.map(itemHtml).join('') : '<p class="empty" style="display:block">No hay recojos ni entregas este día.</p>';
    const b = (E.config().entrega.fechasBloqueadas || []).includes(sel);
    $('calBlock').textContent = b ? 'Desbloquear este día' : 'Bloquear este día';
  }
  const goto = (n) => { mes = new Date(mes.getFullYear(), mes.getMonth() + n, 1); renderCal(); };
  $('calPrev').addEventListener('click', () => goto(-1));
  $('calNext').addEventListener('click', () => goto(1));
  $('calToday').addEventListener('click', () => { mes = new Date(); mes.setDate(1); sel = E.ymd(new Date()); renderCal(); });
  $('calCancelled').addEventListener('change', renderCal);
  $('calBlock').addEventListener('click', () => {
    const c = E.config(), a = c.entrega.fechasBloqueadas || [], i = a.indexOf(sel);
    if (i >= 0) a.splice(i, 1); else a.push(sel);
    c.entrega.fechasBloqueadas = a.sort(); E.saveConfig(c); renderCal(); toast(i >= 0 ? 'Día desbloqueado' : 'Día bloqueado para nuevas reservas');
  });
  cal.addEventListener('click', (e) => {
    if (e.target.closest('.cal-chip')) { const c = e.target.closest('.cal-chip'); const x = E.buscarPorId(c.dataset.kind, c.dataset.id); if (x) sel = x.fecha; renderCal(); return; }
    const c = e.target.closest('[data-day]'); if (!c) return;
    sel = c.dataset.day; const d = E.parseYmd(sel); if (d.getMonth() !== mes.getMonth()) mes = new Date(d.getFullYear(), d.getMonth(), 1); renderCal();
  });
  cal.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target.dataset.day) { e.preventDefault(); sel = e.target.dataset.day; renderCal(); } });
  let drag = null;
  cal.addEventListener('dragstart', (e) => { const c = e.target.closest('.cal-chip'); if (!c) return; drag = { kind: c.dataset.kind, id: c.dataset.id }; e.dataTransfer.setData('text/plain', c.dataset.id); e.dataTransfer.effectAllowed = 'move'; });
  cal.addEventListener('dragover', (e) => { if (drag && e.target.closest('[data-day]')) { e.preventDefault(); } });
  cal.addEventListener('drop', (e) => {
    const c = e.target.closest('[data-day]'); if (!c || !drag) return; e.preventDefault();
    const x = E.buscarPorId(drag.kind, drag.id), f = c.dataset.day, d = drag; drag = null;
    if (!x || x.fecha === f) return;
    if (!confirm(`¿Mover ${x.codigo} (${x.cliente}) al ${E.fmtFecha(f, true)}?`)) return;
    sel = f; mover(d.kind, d.id, f, x.franja, 'Movida en el calendario');
  });
  function itemClick(e) {
    const b = e.target.closest('[data-a]'); if (!b) return;
    const it = b.closest('.cal-item');
    if (b.dataset.a === 'prog') openProg(it.dataset.kind, it.dataset.id);
    else { const x = E.buscarPorId(it.dataset.kind, it.dataset.id); if (x) (x.kind === 'venta' ? H.openVenta : H.openDetail)(x.id); }
  }
  $('calDayList').addEventListener('click', itemClick); $('calNoDate').addEventListener('click', itemClick);

  /* ---------- configuración: pagos y entregas ---------- */
  const DIAS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
  let cfgDraft = null;
  function renderCfg() {
    const box = $('cfgAgenda'); if (!box) return;
    cfgDraft = JSON.parse(JSON.stringify(E.config()));
    const c = cfgDraft, en = c.entrega;
    box.innerHTML = `<div class="panel reveal in-view" style="margin-bottom:22px"><div class="plate-rivets" aria-hidden="true"><span></span><span></span></div>
      <h3 class="panel-title">Métodos de pago</h3>
      <p class="hint">Escribe aquí los datos de cada cuenta: así los ve el cliente al reservar, con botón de copiar. Si dejas el número vacío, al cliente se le dice que le enviarás los datos por WhatsApp. Desactiva los que no uses.</p>
      <div id="cfgPagos">${c.pagos.map(pagoHtml).join('')}</div>
      <button type="button" class="btn btn-outline" id="cfgAddPago">+ Agregar método de pago</button>
      <h3 class="panel-title" style="margin-top:28px">Recojo y entrega</h3>
      <div class="form-row-2">
        <div class="form-group"><label for="cfgCosto">Costo de entrega a domicilio (S/)</label><input type="number" id="cfgCosto" class="form-control" min="0" step="any" value="${en.costoDomicilio ?? ''}" placeholder="Vacío = costo por confirmar"></div>
        <div class="form-group"><label for="cfgFranjas">Horarios (separados por coma)</label><input type="text" id="cfgFranjas" class="form-control" value="${esc((en.franjas || []).join(', '))}"></div>
      </div>
      <div class="form-row-2">
        <div class="form-group"><label for="cfgMin">Reservar desde (días desde hoy)</label><input type="number" id="cfgMin" class="form-control" min="0" value="${en.diasMinimos}"></div>
        <div class="form-group"><label for="cfgMax">Reservar hasta (días desde hoy)</label><input type="number" id="cfgMax" class="form-control" min="1" value="${en.diasMaximos}"></div>
      </div>
      <div class="form-group"><label>Días que el taller NO atiende</label><div class="dias-row">${DIAS.map((d, i) => `<label class="radio-option"><input type="checkbox" data-dia="${i}"${(en.diasCerrados || []).includes(i) ? ' checked' : ''}> <span>${d}</span></label>`).join('')}</div></div>
      <div class="form-group"><label>Fechas bloqueadas (feriados, vacaciones)</label>
        <div class="blk-row"><input type="date" id="cfgBlkDate" class="form-control"><button type="button" class="btn btn-outline" id="cfgBlkAdd">Agregar</button></div>
        <div class="blk-list" id="cfgBlkList"></div></div>
      <p class="form-msg" id="cfgMsg" hidden></p>
      <button type="button" class="btn btn-primary" id="cfgSave">Guardar pagos y entregas</button></div>`;
    paintBlk();
  }
  const pagoHtml = (p, i) => `<fieldset class="pago-ed" data-i="${i}"><legend>${esc(p.nombre || 'Nuevo método')}</legend>
    <label class="radio-option"><input type="checkbox" data-f="activo"${p.activo ? ' checked' : ''}> <span>Visible para los clientes</span></label>
    <div class="form-row-2"><div class="form-group"><label>Nombre</label><input class="form-control" data-f="nombre" value="${esc(p.nombre)}" maxlength="40"></div>
    <div class="form-group"><label>Tipo</label><select class="form-control" data-f="tipo">${['billetera', 'banco', 'tarjeta'].map((t) => `<option value="${t}"${p.tipo === t ? ' selected' : ''}>${{ billetera: 'Billetera (Yape/Plin)', banco: 'Cuenta bancaria', tarjeta: 'Tarjeta' }[t]}</option>`).join('')}</select></div></div>
    <div class="form-row-2"><div class="form-group"><label>Titular</label><input class="form-control" data-f="titular" value="${esc(p.titular)}" maxlength="80"></div>
    <div class="form-group"><label>Número de cuenta / celular / tarjeta</label><input class="form-control" data-f="numero" value="${esc(p.numero)}" maxlength="40"></div></div>
    <div class="form-row-2"><div class="form-group"><label>CCI (opcional)</label><input class="form-control" data-f="cci" value="${esc(p.cci)}" maxlength="30"></div>
    <div class="form-group"><label>Instrucciones (opcional)</label><input class="form-control" data-f="instrucciones" value="${esc(p.instrucciones)}" maxlength="160"></div></div>
    <button type="button" class="btn btn-danger" data-del>Quitar este método</button></fieldset>`;
  function readPagos() {
    return [...document.querySelectorAll('#cfgPagos .pago-ed')].map((fs, i) => {
      const old = cfgDraft.pagos[i] || {}, o = { id: old.id || ('pm-' + Date.now().toString(36) + i) };
      fs.querySelectorAll('[data-f]').forEach((el) => { o[el.dataset.f] = el.type === 'checkbox' ? el.checked : el.value.trim(); });
      return o;
    });
  }
  function paintBlk() {
    const a = cfgDraft.entrega.fechasBloqueadas || [];
    $('cfgBlkList').innerHTML = a.length ? a.map((f) => `<span class="blk-chip">${esc(E.fmtFecha(f))}<button type="button" data-rm="${f}" aria-label="Quitar ${f}">&times;</button></span>`).join('') : '<small class="hint">Ninguna.</small>';
  }
  $('cfgAgenda').addEventListener('click', (e) => {
    if (e.target.id === 'cfgAddPago') { cfgDraft.pagos = readPagos(); cfgDraft.pagos.push({ id: '', nombre: '', tipo: 'banco', titular: '', numero: '', cci: '', instrucciones: '', activo: true }); $('cfgPagos').innerHTML = cfgDraft.pagos.map(pagoHtml).join(''); return; }
    if (e.target.matches('[data-del]')) { const fs = e.target.closest('.pago-ed'); if (!confirm('¿Quitar este método de pago?')) return; cfgDraft.pagos = readPagos(); cfgDraft.pagos.splice(+fs.dataset.i, 1); $('cfgPagos').innerHTML = cfgDraft.pagos.map(pagoHtml).join(''); return; }
    if (e.target.id === 'cfgBlkAdd') { const v = $('cfgBlkDate').value; if (!E.parseYmd(v)) return; const a = cfgDraft.entrega.fechasBloqueadas = cfgDraft.entrega.fechasBloqueadas || []; if (!a.includes(v)) a.push(v); a.sort(); $('cfgBlkDate').value = ''; paintBlk(); return; }
    if (e.target.dataset.rm) { cfgDraft.entrega.fechasBloqueadas = cfgDraft.entrega.fechasBloqueadas.filter((f) => f !== e.target.dataset.rm); paintBlk(); return; }
    if (e.target.id === 'cfgSave') {
      const m = $('cfgMsg'), bad = (t) => { m.textContent = t; m.className = 'form-msg err'; m.hidden = false; };
      const pagos = readPagos();
      if (pagos.some((p) => !p.nombre)) return bad('Todos los métodos necesitan un nombre.');
      const costo = $('cfgCosto').value.trim(), min = parseInt($('cfgMin').value, 10), max = parseInt($('cfgMax').value, 10);
      if (costo !== '' && !(Number(costo) >= 0)) return bad('El costo de entrega no es válido.');
      if (!(min >= 0) || !(max >= 1) || max < min) return bad('Revisa los días mínimo y máximo para reservar.');
      const franjas = $('cfgFranjas').value.split(',').map((x) => x.trim()).filter(Boolean);
      const dias = [...document.querySelectorAll('[data-dia]')].filter((c) => c.checked).map((c) => +c.dataset.dia);
      if (dias.length === 7) return bad('No puedes cerrar todos los días de la semana.');
      const out = { contacto: E.config().contacto, pagos, entrega: Object.assign({}, cfgDraft.entrega, { costoDomicilio: costo === '' ? null : Number(costo), franjas, diasMinimos: min, diasMaximos: max, diasCerrados: dias }) };
      if (!E.saveConfig(out)) return bad('No se pudo guardar: el almacenamiento del navegador está lleno.');
      m.textContent = 'Guardado. Los clientes ya ven estos datos.'; m.className = 'form-msg ok'; m.hidden = false; toast('Pagos y entregas guardados'); renderCfg();
      $('cfgMsg').textContent = 'Guardado. Los clientes ya ven estos datos.'; $('cfgMsg').className = 'form-msg ok'; $('cfgMsg').hidden = false;
    }
  });

  H.onView = (v) => { if (v === 'calendario') renderCal(); if (v === 'config') renderCfg(); };
  H.render = () => { renderCal(); };
})();
