/* Agenda, pagos y entregas — Estructuras Metálicas Quicaña
   Datos compartidos por la página (cliente/) y el panel (admin/). Se carga DESPUÉS de stock.js.

   localStorage mantiene una copia para uso inmediato. Supabase sincroniza el panel del dueño
   y recibe las reservas de clientes mediante funciones SQL protegidas (database/supabase.sql).

   Claves:
     emq_config        métodos de pago y reglas de entrega (las edita el dueño en Configuración)
     emq_reservas / emq_public_reservas  reservas privadas del panel y caché propia del cliente
     emq_mis_reservas  códigos reservados desde ESTE dispositivo (para «Mi reserva») */
(function (global) {
  'use strict';
  const EMQ = global.EMQ;
  if (!EMQ) return;

  const ADMIN_PAGE = /\/admin(?:\/|$|\.html$)/i.test(global.location.pathname || '');
  const PUBLIC_CACHE = !!(global.EMQCloud && global.EMQCloud.configured && !ADMIN_PAGE);
  const KEY_CFG = PUBLIC_CACHE ? 'emq_public_config' : 'emq_config';
  const KEY_RES = PUBLIC_CACHE ? 'emq_public_reservas' : 'emq_reservas';
  const KEY_MIS = 'emq_mis_reservas';
  const TIPOS_ENTREGA = ['Recojo en taller', 'Entrega a domicilio'];
  const CERRADAS = { trabajo: ['Entregado', 'Cancelado'], venta: ['Entregada', 'Cancelada'] };
  const CANCELADA = { trabajo: 'Cancelado', venta: 'Cancelada' };

  /* ---------- almacenamiento ---------- */
  const rd = (k, fb) => { try { const v = localStorage.getItem(k); return v === null ? fb : JSON.parse(v); } catch (e) { return fb; } };
  const wr = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } };

  /* ---------- configuración ---------- */
  // Los datos de cuenta de BBVA, Caja Huancayo, Caja Cusco y tarjeta VCP+ NO se inventan:
  // quedan vacíos para que el dueño los escriba en Configuración. Mientras estén vacíos,
  // la página le dice al cliente que el taller le enviará los datos por WhatsApp.
  const DEFAULT_CFG = {
    pagos: [
      { id: 'yape', nombre: 'Yape', tipo: 'billetera', titular: 'Estructuras Metálicas Quicaña', numero: '944 774 182', cci: '', instrucciones: 'Yapea al número y adjunta la captura del pago.', activo: true },
      { id: 'vcp', nombre: 'Tarjeta VCP+', tipo: 'tarjeta', titular: '', numero: '', cci: '', instrucciones: '', activo: true },
      { id: 'bbva', nombre: 'BBVA', tipo: 'banco', titular: '', numero: '', cci: '', instrucciones: '', activo: true },
      { id: 'caja-huancayo', nombre: 'Caja Huancayo', tipo: 'banco', titular: '', numero: '', cci: '', instrucciones: '', activo: true },
      { id: 'caja-cusco', nombre: 'Caja Cusco', tipo: 'banco', titular: '', numero: '', cci: '', instrucciones: '', activo: true }
    ],
    entrega: {
      costoDomicilio: null,          // null = «costo por confirmar»
      franjas: ['Mañana', 'Tarde'],
      diasCerrados: [0],             // 0 = domingo … 6 = sábado
      fechasBloqueadas: [],          // 'AAAA-MM-DD' (feriados, vacaciones…)
      diasMinimos: 1,                // desde cuántos días se puede reservar (1 = desde mañana)
      diasMaximos: 60
    },
    contacto: {
      titulo: '¿Tienes un proyecto especial?',
      texto: 'Escríbenos o visítanos en el taller y lo conversamos.',
      telefono: '944 774 182',
      whatsapp: '944 774 182',
      mensaje: 'Hola Estructuras Metálicas Quicaña, quisiera hacer una consulta.',
      horario: 'Lunes a domingo, de 8:00 a.m. a 6:30 p.m.',
      verLlamada: true,
      verWhatsapp: true
    }
  };
  // Un celular peruano de 9 dígitos recibe el código de país 51.
  const numeroPeru = (n) => { const d = String(n || '').replace(/\D/g, ''); return d.length === 9 ? '51' + d : d; };
  const verNumero = (d) => /^51\d{9}$/.test(d) ? `+51 ${d.slice(2, 5)} ${d.slice(5, 8)} ${d.slice(8)}` : '+' + d;

  function config() {
    const c = rd(KEY_CFG, null) || {};
    const e = Object.assign({}, DEFAULT_CFG.entrega, c.entrega || {});
    return {
      pagos: Array.isArray(c.pagos) ? c.pagos : DEFAULT_CFG.pagos.map((p) => Object.assign({}, p)),
      entrega: e,
      contacto: Object.assign({}, DEFAULT_CFG.contacto, c.contacto || {})
    };
  }
  const saveConfig = (c) => wr(KEY_CFG, c);
  const pagosActivos = () => config().pagos.filter((p) => p.activo);

  /* ---------- fechas (formato AAAA-MM-DD, hora local) ---------- */
  const pad = (n) => String(n).padStart(2, '0');
  const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const parseYmd = (s) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || '')); if (!m) return null; const d = new Date(+m[1], +m[2] - 1, +m[3]); return d.getFullYear() === +m[1] && d.getMonth() === +m[2] - 1 && d.getDate() === +m[3] ? d : null; };
  const hoy = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
  const addDias = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
  const fmtFecha = (s, largo) => {
    const d = parseYmd(s); if (!d) return 'Sin fecha';
    return d.toLocaleDateString('es-PE', largo ? { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' } : { weekday: 'short', day: 'numeric', month: 'short' });
  };

  /* Reglas para el CLIENTE. El administrador puede saltárselas (reprogramar con admin:true). */
  function fechaValida(s, cfg) {
    cfg = cfg || config();
    const d = parseYmd(s), e = cfg.entrega;
    if (!d) return { ok: false, error: 'Elige una fecha válida.' };
    const min = addDias(hoy(), Math.max(0, Number(e.diasMinimos) || 0));
    const max = addDias(hoy(), Math.max(1, Number(e.diasMaximos) || 60));
    if (d < min) return { ok: false, error: Number(e.diasMinimos) >= 1 ? `Elige una fecha desde el ${fmtFecha(ymd(min))}.` : 'Esa fecha ya pasó.' };
    if (d > max) return { ok: false, error: `Solo se puede reservar hasta el ${fmtFecha(ymd(max))}.` };
    if ((e.diasCerrados || []).includes(d.getDay())) return { ok: false, error: 'Ese día el taller no atiende. Elige otro.' };
    if ((e.fechasBloqueadas || []).includes(s)) return { ok: false, error: 'Ese día no hay atención (fecha bloqueada). Elige otro.' };
    return { ok: true };
  }
  function proximasFechas(n, cfg) {
    cfg = cfg || config();
    const out = []; let d = addDias(hoy(), Math.max(0, Number(cfg.entrega.diasMinimos) || 0));
    for (let i = 0; i < 120 && out.length < n; i++, d = addDias(d, 1)) if (fechaValida(ymd(d), cfg).ok) out.push(ymd(d));
    return out;
  }
  function costoEntrega(tipo, cfg) {
    if (tipo !== 'Entrega a domicilio') return 0;
    const c = (cfg || config()).entrega.costoDomicilio;
    return c === null || c === undefined || c === '' || !Number.isFinite(Number(c)) ? null : Number(c);
  }

  /* ---------- totales de una venta (producto + entrega a domicilio) ---------- */
  const hayNum = (n) => n !== null && n !== undefined && n !== '' && Number.isFinite(Number(n));
  function totalVenta(v) {
    const sub = hayNum(v.precioUnit) ? Number(v.precioUnit) * (Number(v.cantidad) || 0) : null;
    const dom = v.entrega === 'Entrega a domicilio';
    const costo = dom ? (hayNum(v.costoEntrega) ? Number(v.costoEntrega) : null) : 0;
    return { sub, dom, costo, total: sub !== null && costo !== null ? sub + costo : null };
  }
  function totalTexto(v) {
    const t = totalVenta(v);
    if (t.sub === null) return 'Por confirmar';
    if (t.costo === null) return EMQ.money(t.sub) + ' + envío por confirmar';
    return EMQ.money(t.total);
  }

  /* ---------- reservas de trabajos a medida ---------- */
  const reservas = () => { const v = rd(KEY_RES, []); return Array.isArray(v) ? v : []; };
  const saveReservas = (a) => wr(KEY_RES, a);

  /* ---------- historial ---------- */
  function addHist(rec, accion, detalle, por) {
    (rec.historial = rec.historial || []).push({ fecha: new Date().toISOString(), accion, detalle: detalle || '', por: por || 'admin' });
  }

  /* ---------- vista unificada (calendario y «Mi reserva») ---------- */
  function normaliza(kind, r) {
    return {
      kind, id: r.id, codigo: r.codigo, cliente: r.cliente, telefono: r.telefono,
      titulo: kind === 'venta' ? `${r.cantidad} × ${r.productoNombre}` : ((r.productos || []).join(', ') || (r.personalizado ? 'Trabajo personalizado' : '—')),
      fecha: r.fechaEntrega || '', franja: r.franja || '', tipoEntrega: r.entrega || '', estado: r.estado,
      cerrada: CERRADAS[kind].includes(r.estado), rec: r
    };
  }
  const agenda = () => reservas().map((r) => normaliza('trabajo', r)).concat(EMQ.ventas().map((v) => normaliza('venta', v)));
  const buscarPorId = (kind, id) => agenda().find((x) => x.kind === kind && x.id === id);

  /* Qué puede hacer el CLIENTE por sí solo; lo demás se coordina por WhatsApp. */
  function permisosCliente(kind, estado) {
    const ok = kind === 'venta' ? ['Pendiente', 'Confirmada'].includes(estado) : estado === 'Pendiente';
    return { cancelar: ok, postergar: ok };
  }

  const digitos = (t) => String(t || '').replace(/\D/g, '');
  function buscarReserva(codigo, telefono) {
    const c = String(codigo || '').trim().toUpperCase(), t = digitos(telefono).slice(-9);
    if (!c || t.length < 7) return null;
    return agenda().find((x) => String(x.codigo).toUpperCase() === c && digitos(x.telefono).slice(-9) === t) || null;
  }
  const buscarPorCodigo = (codigo) => agenda().find((x) => String(x.codigo).toUpperCase() === String(codigo).toUpperCase()) || null;

  const misCodigos = () => { const v = rd(KEY_MIS, []); return Array.isArray(v) ? v : []; };
  function recordarMia(codigo) { const a = misCodigos().filter((c) => c !== codigo); a.unshift(codigo); wr(KEY_MIS, a.slice(0, 20)); }

  /* ---------- cambios ---------- */
  function mutar(kind, id, fn) {
    if (kind === 'venta') {
      const vs = EMQ.ventas(), v = vs.find((x) => x.id === id); if (!v) return { ok: false, error: 'Reserva no encontrada.' };
      const r = fn(v); if (r && r.error) return { ok: false, error: r.error };
      return EMQ.saveVentas(vs) ? { ok: true, rec: v } : { ok: false, error: 'No se pudo guardar el cambio.' };
    }
    const rs = reservas(), x = rs.find((y) => y.id === id); if (!x) return { ok: false, error: 'Reserva no encontrada.' };
    const r = fn(x); if (r && r.error) return { ok: false, error: r.error };
    return saveReservas(rs) ? { ok: true, rec: x } : { ok: false, error: 'No se pudo guardar el cambio.' };
  }

  /* Postergar: cambia el día/horario de recojo o entrega. por = 'cliente' | 'admin'. */
  function reprogramar(kind, id, datos, por, motivo) {
    por = por || 'admin';
    return mutar(kind, id, (rec) => {
      if (CERRADAS[kind].includes(rec.estado)) return { error: 'Esta reserva ya está cerrada (entregada o cancelada).' };
      if (por === 'cliente' && !permisosCliente(kind, rec.estado).postergar) return { error: 'Esta reserva ya está en proceso: pide el cambio por WhatsApp.' };
      if (!parseYmd(datos.fecha)) return { error: 'Elige una fecha válida.' };
      if (por === 'cliente') { const fv = fechaValida(datos.fecha); if (!fv.ok) return { error: fv.error }; }
      const antes = rec.fechaEntrega ? fmtFecha(rec.fechaEntrega) + (rec.franja ? ' (' + rec.franja + ')' : '') : 'sin fecha';
      rec.fechaEntrega = datos.fecha;
      if (datos.franja !== undefined) rec.franja = datos.franja;
      addHist(rec, antes === 'sin fecha' ? 'Fecha asignada' : 'Postergada',
        `${antes} → ${fmtFecha(datos.fecha)}${rec.franja ? ' (' + rec.franja + ')' : ''}${motivo ? ' · ' + motivo : ''}`, por);
    });
  }

  function cancelar(kind, id, por, motivo) {
    por = por || 'admin';
    const cur = buscarPorId(kind, id);
    if (!cur) return { ok: false, error: 'Reserva no encontrada.' };
    if (cur.cerrada) return { ok: false, error: 'Esta reserva ya está cerrada (entregada o cancelada).' };
    if (por === 'cliente' && !permisosCliente(kind, cur.estado).cancelar) return { ok: false, error: 'Esta reserva ya está en proceso: pide la cancelación por WhatsApp.' };
    if (kind === 'venta') return EMQ.setEstadoVenta(id, 'Cancelada', { por, motivo }); // libera las unidades del stock
    return mutar(kind, id, (rec) => {
      const antes = rec.estado; rec.estado = CANCELADA.trabajo;
      addHist(rec, 'Cancelada', antes + ' → Cancelado' + (motivo ? ' · Motivo: ' + motivo : ''), por);
    });
  }

  Object.assign(EMQ, {
    KEY_CFG, KEY_RES, TIPOS_ENTREGA, DEFAULT_CFG, config, saveConfig, pagosActivos, numeroPeru, verNumero,
    ymd, parseYmd, hoy, addDias, fmtFecha, fechaValida, proximasFechas, costoEntrega, totalVenta, totalTexto,
    reservas, saveReservas, addHist, agenda, buscarPorId, permisosCliente,
    buscarReserva, buscarPorCodigo, misCodigos, recordarMia, reprogramar, cancelar
  });
})(window);
