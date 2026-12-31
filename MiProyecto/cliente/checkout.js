/* Piezas de la reserva que usan tanto el formulario de trabajos a medida como el panel de venta:
   - Entrega: recojo en taller o a domicilio (con costo adicional), día y horario.
   - Pago: efectivo/cotización o adelanto con Yape, tarjeta VCP+, BBVA, Caja Huancayo o Caja Cusco,
     con los datos de cuenta que el dueño escribe en Configuración, botón copiar y captura del pago.
   Depende de stock.js y agenda.js. */
(function (global) {
  'use strict';
  const { esc, money } = global.EMQ;
  const $ = (id) => document.getElementById(id);

  let toastT;
  function aviso(msg) {
    let t = $('saleToast');
    if (!t) return;
    t.textContent = msg; t.classList.add('show');
    clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 2200);
  }
  async function copiar(texto) {
    try { await navigator.clipboard.writeText(texto); aviso('Copiado: ' + texto); }
    catch (e) {
      const ta = document.createElement('textarea'); ta.value = texto; document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); aviso('Copiado: ' + texto); } catch (err) { aviso('No se pudo copiar'); }
      ta.remove();
    }
  }

  /* ---------- Entrega ---------- */
  function costoTexto(tipo) {
    if (tipo !== 'Entrega a domicilio') return 'Sin costo';
    const c = EMQ.costoEntrega(tipo);
    return c === null ? 'Costo adicional por confirmar' : '+ ' + money(c);
  }

  function entrega(container, key, opts) {
    opts = opts || {};
    const req = !!opts.required;
    const sinTipo = !!opts.sinTipo;
    const state = { fecha: '' };
    let cfg = EMQ.config();
    let franjas = [];

    function render() {
      cfg = EMQ.config();
      const fechas = EMQ.proximasFechas(7, cfg);
      const e = cfg.entrega;
      franjas = (e.franjas || []).filter(Boolean);
      if (state.fecha && !EMQ.fechaValida(state.fecha, cfg).ok) state.fecha = '';
      const previousType = container.querySelector(`input[name="${key}Tipo"]:checked`)?.value;
      const previousFranja = container.querySelector(`#${key}Franja`)?.value;
      container.innerHTML = `
        ${sinTipo ? '' : `<div class="form-group">
          <div class="radio-group">
            ${EMQ.TIPOS_ENTREGA.map((t, i) => `
              <label class="radio-option"><input type="radio" name="${key}Tipo" value="${esc(t)}"${(previousType ? previousType === t : i === 0) ? ' checked' : ''}>
                <span>${esc(t)} <em class="co-cost" data-cost="${esc(t)}">${esc(costoTexto(t))}</em></span></label>`).join('')}
          </div>
        </div>`}
        <div class="form-group">
          <label>${opts.etiqueta || 'Día de recojo o entrega'} ${req ? '*' : '<small>(opcional: el taller la confirma al cotizar)</small>'}</label>
          <div class="fp-chips" role="group" aria-label="Fechas disponibles">
            ${fechas.length ? fechas.map((f) => `<button type="button" class="fp-chip" data-f="${f}">${esc(EMQ.fmtFecha(f))}</button>`).join('') : '<span class="form-help">No hay fechas disponibles; escríbenos por WhatsApp.</span>'}
          </div>
          <label class="sub-label" for="${key}Otra" style="margin-top:10px">Otra fecha</label>
          <input type="date" id="${key}Otra" class="form-control fp-date" min="${EMQ.ymd(EMQ.addDias(EMQ.hoy(), Number(e.diasMinimos) || 0))}" max="${EMQ.ymd(EMQ.addDias(EMQ.hoy(), Number(e.diasMaximos) || 60))}">
          <span class="fp-picked" id="${key}Picked" hidden></span>
          <span class="error-msg" id="${key}ErrEntrega"></span>
        </div>
        ${franjas.length ? `<div class="form-group"><label for="${key}Franja">Horario</label>
          <select id="${key}Franja" class="form-control">${req ? '' : '<option value="">Sin preferencia</option>'}${franjas.map((f) => `<option>${esc(f)}</option>`).join('')}</select></div>` : ''}`;
      const other = $(key + 'Otra'), picked = $(key + 'Picked'), franja = $(key + 'Franja');
      if (franja && previousFranja && [...franja.options].some((option) => option.value === previousFranja)) franja.value = previousFranja;
      other.value = state.fecha;
      picked.hidden = !state.fecha;
      picked.textContent = state.fecha ? '📅 ' + EMQ.fmtFecha(state.fecha, true) : '';
      container.querySelectorAll('.fp-chip').forEach((c) => {
        const on = c.dataset.f === state.fecha;
        c.classList.toggle('on', on); c.setAttribute('aria-pressed', String(on));
      });
    }

    const showErr = (t) => {
      const err = $(key + 'ErrEntrega');
      if (!err) return;
      err.textContent = t || ''; err.classList.toggle('visible', !!t);
    };
    function setFecha(f) {
      state.fecha = f || '';
      const picked = $(key + 'Picked'), other = $(key + 'Otra');
      container.querySelectorAll('.fp-chip').forEach((c) => {
        const on = c.dataset.f === state.fecha;
        c.classList.toggle('on', on); c.setAttribute('aria-pressed', String(on));
      });
      if (other) other.value = state.fecha;
      if (picked) { picked.hidden = !state.fecha; picked.textContent = state.fecha ? '📅 ' + EMQ.fmtFecha(state.fecha, true) : ''; }
      showErr(''); if (opts.onChange) opts.onChange();
    }

    container.addEventListener('click', (ev) => {
      const c = ev.target.closest('.fp-chip'); if (!c) return;
      setFecha(state.fecha === c.dataset.f ? '' : c.dataset.f);
    });
    container.addEventListener('change', (ev) => {
      if (ev.target.matches('.fp-date')) {
        if (!ev.target.value) return setFecha('');
        const v = EMQ.fechaValida(ev.target.value, cfg);
        if (!v.ok) { state.fecha = ''; setFecha(''); return showErr(v.error); }
        setFecha(ev.target.value);
      } else if (!sinTipo && ev.target.matches(`input[name="${key}Tipo"]`)) {
        showErr(''); if (opts.onChange) opts.onChange();
      }
    });
    render();

    const tipo = () => (sinTipo ? (opts.tipoFijo || '') : (container.querySelector(`input[name="${key}Tipo"]:checked`) || {}).value || EMQ.TIPOS_ENTREGA[0]);
    return {
      values() { const f = $(key + 'Franja'); return { tipo: tipo(), fecha: state.fecha, franja: f ? f.value : '', costo: EMQ.costoEntrega(tipo(), cfg) }; },
      validate(direccion) {
        let m = '';
        if (req && !state.fecha) m = 'Elige el día de recojo o entrega.';
        else if (state.fecha) { const v = EMQ.fechaValida(state.fecha, cfg); if (!v.ok) m = v.error; }
        if (!m && !sinTipo && tipo() === 'Entrega a domicilio' && !String(direccion || '').trim()) m = 'Escribe tu dirección para la entrega a domicilio.';
        showErr(m); return m;
      },
      reset() { if (!sinTipo) { const first = container.querySelector(`input[name="${key}Tipo"]`); if (first) first.checked = true; } const f = $(key + 'Franja'); if (f) f.selectedIndex = 0; setFecha(''); },
      refresh() { render(); if (opts.onChange) opts.onChange(); }
    };
  }

  /* ---------- Pago ---------- */
  const ROTULO = { billetera: 'Número de celular', banco: 'N.º de cuenta', tarjeta: 'Datos de pago' };

  function pago(container, key, opts) {
    opts = opts || {};
    let metodos = EMQ.pagosActivos();
    let fileInput = null;
    let monto = '';

    function render() {
      const previous = container.querySelector(`input[name="${key}Pago"]:checked`)?.value || 'cash';
      metodos = EMQ.pagosActivos();
      const selected = metodos.some((x) => x.id === previous) ? previous : 'cash';
      container.innerHTML = `
        <div class="form-group">
          <div class="radio-group co-pagos">
            <label class="radio-option"><input type="radio" name="${key}Pago" value="cash"${selected === 'cash' ? ' checked' : ''}><span>${esc(opts.cashLabel || 'Pagar al recoger')}</span></label>
            ${metodos.map((m) => `<label class="radio-option"><input type="radio" name="${key}Pago" value="${esc(m.id)}"${selected === m.id ? ' checked' : ''}><span>Adelanto con <b>${esc(m.nombre)}</b></span></label>`).join('')}
          </div>
        </div>
        <div class="pay-card" id="${key}PayCard" hidden></div>`;
      pinta();
    }

    const fila = (rotulo, valor, copiable) => `<div class="pay-row"><span>${esc(rotulo)}</span><b>${esc(valor)}</b>${copiable ? `<button type="button" class="pay-copy" data-copy="${esc(String(valor).replace(/\s/g, ''))}">Copiar</button>` : ''}</div>`;
    function aplicaMonto() {
      const el = $(key + 'Monto');
      if (el) { el.hidden = !monto; el.textContent = monto; }
    }
    function pinta() {
      const id = container.querySelector(`input[name="${key}Pago"]:checked`)?.value || 'cash';
      const m = metodos.find((x) => x.id === id);
      const card = $(key + 'PayCard');
      if (!card) return;
      if (!m) { card.hidden = true; fileInput = null; return; }
      card.hidden = false;
      card.innerHTML = `
        <div class="pay-title">${esc(m.nombre)}</div>
        ${m.titular ? fila('Titular', m.titular) : ''}
        ${m.numero ? fila(ROTULO[m.tipo] || 'Datos', m.numero, m.tipo !== 'tarjeta') : ''}
        ${m.cci ? fila('CCI', m.cci, true) : ''}
        ${!m.numero ? '<p class="pay-pending">El taller te enviará los datos para pagar con ' + esc(m.nombre) + ' por WhatsApp apenas recibamos tu reserva.</p>' : ''}
        ${m.instrucciones ? `<p class="pay-note">${esc(m.instrucciones)}</p>` : ''}
        <p class="pay-amount" id="${key}Monto" hidden></p>
        <label class="sub-label" for="${key}Voucher">Adjuntar captura o voucher del pago (opcional)</label>
        <input type="file" id="${key}Voucher" class="form-control" accept="image/*">
        <img class="pay-preview" id="${key}Prev" alt="Vista previa de la captura" hidden>
        <small class="form-help">La captura se guarda con tu reserva para que el taller confirme tu pago. Si prefieres, también puedes enviarla por WhatsApp.</small>`;
      fileInput = $(key + 'Voucher');
      aplicaMonto();
    }

    container.addEventListener('click', (ev) => { const b = ev.target.closest('.pay-copy'); if (b) copiar(b.dataset.copy); });
    container.addEventListener('change', (ev) => {
      if (ev.target.matches(`input[name="${key}Pago"]`)) {
        pinta(); if (opts.onChange) opts.onChange();
      } else if (ev.target.matches(`#${key}Voucher`)) {
        const f = ev.target.files[0], prev = $(key + 'Prev');
        if (!f) { if (prev) prev.hidden = true; return; }
        if (!/^image\//.test(f.type)) { aviso('La captura debe ser una imagen'); ev.target.value = ''; if (prev) prev.hidden = true; return; }
        if (prev) { prev.src = URL.createObjectURL(f); prev.hidden = false; }
      }
    });
    render();

    return {
      values() {
        const id = container.querySelector(`input[name="${key}Pago"]:checked`)?.value || 'cash';
        const m = metodos.find((x) => x.id === id);
        return m
          ? { adelanto: true, metodoId: m.id, metodoNombre: m.nombre, texto: 'Adelanto con ' + m.nombre }
          : { adelanto: false, metodoId: '', metodoNombre: '', texto: opts.cashLabel || 'Pagar al recoger' };
      },
      setMonto(t) { monto = t || ''; aplicaMonto(); },
      async comprobante() {
        const f = fileInput && fileInput.files[0];
        if (!f) return '';
        return global.EMQ.fotoADataUrl(f, 800, 0.62);
      },
      reset() { const first = container.querySelector(`input[name="${key}Pago"]`); if (first) first.checked = true; pinta(); },
      refresh() {
        if (fileInput && fileInput.files && fileInput.files.length) return;
        render();
      }
    };
  }

  global.Checkout = { entrega, pago, copiar, aviso, costoTexto };
})(window);
