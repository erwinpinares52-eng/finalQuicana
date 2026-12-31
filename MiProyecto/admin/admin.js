/* Panel del dueño — Estructuras Metálicas Quicaña
   Si Supabase está configurado, Auth valida el acceso y la información se sincroniza
   con emq_app_state bajo RLS. Sin configuración, se conserva el modo local de demostración. */
(function () {
  'use strict';

  const KEY_RES = 'emq_reservas';
  const KEY_CRED = 'emq_admin_cred';
  const KEY_SESSION = 'emq_admin_session';
  const KEY_LOCK = 'emq_admin_lock';
  const MIN_PASS = 8;
  const ESTADOS = ['Pendiente', 'En proceso', 'Listo', 'Entregado', 'Cancelado'];
  const PRIORIDADES = ['Alta', 'Media', 'Baja'];

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /* ---------- Almacenamiento seguro ---------- */
  const store = {
    get(k, fb) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : fb; } catch (e) { return fb; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } }
  };
  const sess = {
    get() { try { return sessionStorage.getItem(KEY_SESSION); } catch (e) { return null; } },
    set(v) { try { sessionStorage.setItem(KEY_SESSION, v); } catch (e) {} },
    clear() { try { sessionStorage.removeItem(KEY_SESSION); } catch (e) {} }
  };

  /* ---------- Autenticación (sin credenciales en el código) ---------- */
  const enc = new TextEncoder();
  const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
  const unb64 = (t) => Uint8Array.from(atob(t), (c) => c.charCodeAt(0));
  const PBKDF2_ITER = 150000;

  async function derive(pass, salt, iter) {
    if (!(window.crypto && crypto.subtle)) throw new Error('crypto');
    const key = await crypto.subtle.importKey('raw', enc.encode(pass), 'PBKDF2', false, ['deriveBits']);
    return b64(await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: iter, hash: 'SHA-256' }, key, 256));
  }
  async function legacyHash(u, p) { // formato de versiones anteriores (solo para migrar)
    const buf = await crypto.subtle.digest('SHA-256', enc.encode('emq|' + u.toLowerCase() + '|' + p));
    return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  async function makeCred(user, pass) {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    return { user, salt: b64(salt), iter: PBKDF2_ITER, hash: await derive(pass, salt, PBKDF2_ITER) };
  }

  const cloudMode = !!(window.EMQCloud && EMQCloud.configured);
  const localAUTH = {
    configured() { const c = store.get(KEY_CRED, null); return !!(c && c.user && c.hash); },
    user() { const c = store.get(KEY_CRED, null); return c && c.user ? c.user : 'Dueño'; },
    async create(user, pass) { return store.set(KEY_CRED, await makeCred(user, pass)); },
    async verify(user, pass) {
      const c = store.get(KEY_CRED, null);
      if (!c || !c.user || !c.hash || user.toLowerCase() !== c.user.toLowerCase()) return false;
      if (c.salt) return (await derive(pass, unb64(c.salt), c.iter || PBKDF2_ITER)) === c.hash;
      if ((await legacyHash(c.user, pass)) !== c.hash) return false;
      await localAUTH.create(c.user, pass); // migra al formato con sal
      return true;
    }
  };
  const cloudAUTH = {
    configured() { return true; },
    user() { return EMQCloud.userEmail || 'Administrador'; },
    async create(user, pass) {
      try { await EMQCloud.updateCredentials(user, pass); return true; }
      catch (e) { return false; }
    },
    async verify(user, pass) {
      try { await EMQCloud.signIn(user, pass); return true; }
      catch (e) { return false; }
    }
  };
  const AUTH = cloudMode ? cloudAUTH : localAUTH;
  const checkLogin = (u, p) => AUTH.verify(u, p);
  const currentUser = () => AUTH.user();
  const CRYPTO_MSG = 'Este navegador no permite cifrar contraseñas aquí. Abre el panel desde https:// o http://localhost.';

  /* ---------- Datos ---------- */
  let data = [];
  const load = () => { data = store.get(KEY_RES, []); if (!Array.isArray(data)) data = []; };
  const save = () => store.set(KEY_RES, data);

  /* ---------- Utilidades ---------- */
  function toast(msg) {
    const t = $('toast'); t.textContent = msg; t.classList.add('show');
    clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 2400);
  }
  const startOfDay = (d) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
  function daysAgo(iso) { return Math.round((startOfDay(new Date()) - startOfDay(iso)) / 86400000); }
  function relDate(iso) {
    const n = daysAgo(iso);
    if (n <= 0) return 'Hoy';
    if (n === 1) return 'Ayer';
    if (n < 7) return `Hace ${n} días`;
    return new Date(iso).toLocaleDateString('es-PE');
  }
  const fullDate = (iso) => new Date(iso).toLocaleString('es-PE', { dateStyle: 'medium', timeStyle: 'short' });
  const prodText = (r) => {
    const a = (r.productos || []).slice();
    if (r.personalizado) a.push('Personalizado');
    return a.length ? a.join(', ') : '—';
  };
  const medText = (r) => r.medidas || 'Por definir';
  const phoneWa = (p) => { const d = String(p || '').replace(/\D/g, ''); return d.length === 9 ? '51' + d : d; };
  const waLink = (r) => `https://wa.me/${phoneWa(r.telefono)}?text=${encodeURIComponent(`Hola ${r.cliente}, te escribimos de Estructuras Metálicas Quicaña por tu reserva ${r.codigo}.`)}`;
  const isAdel = (r) => r.adelanto === true || r.pago === 'adelanto';
  const payLabel = (r) => (isAdel(r) ? 'Adelanto' + (r.metodoNombre ? ' · ' + r.metodoNombre : '') : 'Cotización');
  const H = window.EMQ_ADMIN = {};

  /* ---------- Login ---------- */
  const loginForm = $('loginForm');
  const loginError = $('loginError');
  let setupMode = false;
  function paintLoginMode() {
    setupMode = !AUTH.configured();
    $('loginTag').textContent = setupMode ? 'Primer ingreso' : 'Solo el dueño';
    $('loginTitle').textContent = setupMode ? 'Crea tu acceso' : 'Iniciar sesión';
    $('loginBtn').textContent = setupMode ? 'Crear acceso e ingresar' : 'Ingresar';
    $('loginPass2Group').hidden = !setupMode;
    $('loginSetupHelp').hidden = !setupMode;
    $('loginPass').autocomplete = setupMode ? 'new-password' : 'current-password';
    $('loginUser').type = cloudMode ? 'email' : 'text';
    $('loginUser').autocomplete = cloudMode ? 'username' : 'username';
    loginError.hidden = true;
  }
  function showLogin() {
    $('app').hidden = true; $('adminFooter').hidden = true; $('adminTabs').hidden = true; $('logoutBtn').hidden = true;
    $('loginScreen').hidden = false; $('loginPass').value = ''; $('loginPass2').value = ''; paintLoginMode(); window.scrollTo(0, 0);
  }
  function showApp() {
    $('loginScreen').hidden = true; $('app').hidden = false; $('adminFooter').hidden = false;
    $('adminTabs').hidden = false; $('logoutBtn').hidden = false;
    $('whoAmI').innerHTML = 'Sesión iniciada como <b>' + esc(currentUser()) + '</b>';
    window.scrollTo(0, 0); load(); setView('reservas'); renderAll(true);
  }

  $('passToggle').addEventListener('click', () => {
    const p = $('loginPass'); const show = p.type === 'password';
    p.type = show ? 'text' : 'password'; $('passToggle').textContent = show ? 'Ocultar' : 'Ver';
  });

  const loginFail = (t) => { loginError.textContent = t; loginError.hidden = false; };
  loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const u = $('loginUser').value.trim(), p = $('loginPass').value;
    try {
      if (setupMode) { // primer ingreso: el dueño elige sus credenciales
        if (u.length < 3) return loginFail('El usuario debe tener al menos 3 caracteres.');
        if (p.length < MIN_PASS) return loginFail(`La contraseña debe tener al menos ${MIN_PASS} caracteres.`);
        if (p.toLowerCase() === u.toLowerCase()) return loginFail('La contraseña no puede ser igual al usuario.');
        if (p !== $('loginPass2').value) return loginFail('Las contraseñas no coinciden.');
        if (!(await AUTH.create(u, p))) return loginFail('No se pudo guardar el acceso en este navegador.');
        loginError.hidden = true; sess.set('1'); return showApp();
      }
      const lock = store.get(KEY_LOCK, { n: 0, until: 0 });
      if (Date.now() < lock.until) return loginFail(`Demasiados intentos. Espera ${Math.ceil((lock.until - Date.now()) / 1000)} segundos.`);
      if (!u || !p) return loginFail('Escribe tu usuario y contraseña.');
      if (await AUTH.verify(u, p)) {
        store.set(KEY_LOCK, { n: 0, until: 0 }); loginError.hidden = true; sess.set('1'); showApp();
      } else {
        const n = lock.n + 1;
        store.set(KEY_LOCK, { n, until: n >= 5 ? Date.now() + 30000 : 0 });
        loginFail(n >= 5 ? 'Demasiados intentos. Espera 30 segundos.' : 'Usuario o contraseña incorrectos.');
        $('loginPass').select();
      }
    } catch (err) { loginFail(CRYPTO_MSG); }
  });
  $('logoutBtn').addEventListener('click', async () => {
    sess.clear();
    if (cloudMode) { try { await EMQCloud.signOut(); } catch (e) { console.error(e); } }
    showLogin();
  });

  /* ---------- Navegación ---------- */
  const VIEWS = ['reservas', 'ventas', 'calendario', 'catalogo', 'stock', 'estadisticas', 'config'];
  const viewInfo = {
    reservas: ['01 / Panel del dueño', 'Reservas', 'Pedidos a medida recibidos desde la página. Cambia su estado, escribe al cliente o exporta el reporte.'],
    ventas: ['02 / Panel del dueño', 'Ventas', 'Reservas de productos terminados. Al entregar una, el stock se descuenta solo.'],
    calendario: ['03 / Panel del dueño', 'Calendario', 'Todos los recojos y entregas en un solo lugar. Cambia el día arrastrando, o cancela y reprograma desde aquí.'],
    catalogo: ['04 / Panel del dueño', 'Catálogo', 'Modelos que fabricas a medida, con sus medidas y precios.'],
    stock: ['05 / Panel del dueño', 'Productos en venta', 'Agrega, edita o quita los productos terminados que ven tus clientes y controla sus unidades.'],
    estadisticas: ['06 / Panel del dueño', 'Estadísticas', 'Un vistazo rápido a cómo va el taller.'],
    config: ['07 / Panel del dueño', 'Configuración', 'Métodos de pago, entregas, tu acceso y la copia de seguridad.']
  };
  let currentView = 'reservas';
  function setView(v) {
    currentView = v;
    document.querySelectorAll('[data-view]').forEach((a) => a.classList.toggle('active', a.dataset.view === v));
    VIEWS.forEach((x) => { $('view-' + x).hidden = x !== v; });
    const [eb, t, s] = viewInfo[v];
    $('viewEyebrow').textContent = eb; $('viewTitle').textContent = t; $('viewSub').textContent = s;
    if (v === 'estadisticas') renderCharts();
    if (v === 'reservas') renderTable(true);
    if (v === 'ventas') renderVentas(true);
    if (v === 'catalogo') renderCatalogo();
    if (v === 'stock') renderStock(true);
    if (v === 'calendario' && H.onView) H.onView(v);
    if (v === 'config' && H.onView) H.onView(v);
    observeReveals();
  }
  document.querySelectorAll('[data-view]').forEach((a) => a.addEventListener('click', (e) => { e.preventDefault(); setView(a.dataset.view); window.scrollTo({ top: 0, behavior: 'smooth' }); }));

  /* ---------- Resumen ---------- */
  function countTo(el, to) {
    const from = parseInt(el.textContent, 10) || 0;
    if (from === to) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { el.textContent = to; return; }
    const t0 = performance.now(), dur = 700;
    (function step(t) {
      const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3);
      el.textContent = Math.round(from + (to - from) * e);
      if (k < 1) requestAnimationFrame(step);
    })(t0);
  }
  function renderStats() {
    const v = {
      hoy: data.filter((r) => daysAgo(r.fecha) <= 0).length,
      pend: data.filter((r) => r.estado === 'Pendiente').length,
      proc: data.filter((r) => r.estado === 'En proceso').length,
      total: data.length
    };
    document.querySelectorAll('[data-stat]').forEach((el) => countTo(el, v[el.dataset.stat]));
  }

  /* ---------- Filtro por estado (botones) ---------- */
  let estadoFilter = '';
  function renderPills() {
    const items = [['', 'Todos', data.length]].concat(ESTADOS.map((e) => [e, e, data.filter((r) => r.estado === e).length]));
    $('estadoPills').innerHTML = items.map(([k, l, n]) => `<button type="button" class="filter-btn${k === estadoFilter ? ' active' : ''}" data-estado="${k}">${l}<span class="n">${n}</span></button>`).join('');
  }
  $('estadoPills').addEventListener('click', (e) => {
    const b = e.target.closest('[data-estado]'); if (!b) return;
    estadoFilter = b.dataset.estado; renderPills(); renderTable(true);
  });

  /* ---------- Tabla ---------- */
  const entregaCell = (r) => `<div class="cli-sub" style="color:var(--bone)">${r.fechaEntrega ? esc(EMQ.fmtFecha(r.fechaEntrega) + (r.franja ? ' · ' + r.franja : '')) : (r.entrega ? esc(r.entrega) + ' · sin fecha' : 'Sin fecha')}</div>`;
  const optList = (list, cur) => list.map((o) => `<option${o === cur ? ' selected' : ''}>${o}</option>`).join('');
  function filtered() {
    const q = $('fSearch').value.trim().toLowerCase();
    const fe = estadoFilter, fp = $('fPrioridad').value, fg = $('fPago').value;
    return data.filter((r) =>
      (!q || [r.codigo, r.cliente, r.telefono].some((x) => String(x || '').toLowerCase().includes(q))) &&
      (!fe || r.estado === fe) && (!fp || r.prioridad === fp) && (!fg || (fg === 'adelanto' ? isAdel(r) : !isAdel(r)))
    ).sort((a, b) => new Date(b.fecha) - new Date(a.fecha));
  }
  function renderTable(animate) {
    const rows = filtered();
    $('resBody').innerHTML = rows.map((r, i) => `
      <tr data-id="${esc(r.id)}"${animate ? ` class="row-in" style="--d:${Math.min(i, 12) * 45}ms"` : ''}>
        <td><button type="button" class="code" data-act="ver">${esc(r.codigo)}</button></td>
        <td><div class="cli-name">${esc(r.cliente)}</div><div class="cli-sub">${esc(r.telefono)}</div></td>
        <td title="${esc(fullDate(r.fecha))}">${relDate(r.fecha)}</td>
        <td class="prods">${esc(prodText(r))}</td>
        <td>${esc(medText(r))}</td>
        <td>${entregaCell(r)}<span class="pill ${isAdel(r) ? 'adelanto' : ''}">${esc(payLabel(r))}</span>${isAdel(r) && r.pagado ? ' <span class="pill paid">Recibido</span>' : ''}</td>
        <td><select class="row-select p-${r.prioridad}" data-field="prioridad" aria-label="Prioridad">${optList(PRIORIDADES, r.prioridad)}</select></td>
        <td><select class="row-select e-${r.estado}" data-field="estado" aria-label="Estado">${optList(ESTADOS, r.estado)}</select></td>
        <td><div class="acts">
          <a class="icon-btn wa" href="${waLink(r)}" target="_blank" rel="noopener" aria-label="WhatsApp a ${esc(r.cliente)}"><svg viewBox="0 0 24 24"><path d="M20.5 3.5A11.8 11.8 0 0 0 12 0C5.4 0 0 5.4 0 12c0 2.1.5 4.2 1.6 6L0 24l6.2-1.6c1.8 1 3.8 1.5 5.8 1.5 6.6 0 12-5.4 12-12 0-3.2-1.2-6.2-3.5-8.4zM12 21.8c-1.8 0-3.6-.5-5.1-1.4l-.4-.2-3.7 1 1-3.6-.2-.4A9.8 9.8 0 0 1 2.2 12c0-5.4 4.4-9.8 9.8-9.8 2.6 0 5.1 1 6.9 2.9a9.7 9.7 0 0 1 2.9 6.9c0 5.4-4.4 9.8-9.8 9.8zm5.4-7.3c-.3-.1-1.7-.9-2-.9-.3-.1-.5-.1-.7.1-.2.3-.8 1-.9 1.2-.2.2-.3.2-.6.1-.3-.1-1.3-.5-2.4-1.5-.9-.8-1.5-1.8-1.7-2.1-.2-.3 0-.5.1-.6.1-.1.3-.3.4-.5.1-.2.2-.3.3-.5.1-.2 0-.4 0-.5-.1-.1-.7-1.6-.9-2.2-.2-.6-.5-.5-.7-.5h-.6c-.2 0-.5.1-.8.4-.3.3-1 1-1 2.4s1 2.8 1.2 3c.1.2 2 3.1 4.9 4.3.7.3 1.2.5 1.6.6.7.2 1.3.2 1.8.1.5-.1 1.7-.7 1.9-1.4.2-.7.2-1.3.2-1.4-.1-.1-.3-.2-.6-.3z"/></svg></a>
          <button type="button" class="icon-btn" data-act="ver" aria-label="Ver detalle de ${esc(r.codigo)}"><svg viewBox="0 0 24 24"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg></button>
        </div></td>
      </tr>`).join('');
    const empty = $('emptyMsg');
    empty.hidden = rows.length > 0;
    if (!rows.length) empty.textContent = data.length ? 'No hay reservas con esos filtros.' : 'Aún no hay reservas. Cuando un cliente reserve desde la página, aparecerá aquí. (Puedes probar con "Cargar datos de ejemplo" en Configuración.)';
    $('resTable').parentElement.hidden = rows.length === 0;
    $('tableFoot').textContent = rows.length ? `Mostrando ${rows.length} de ${data.length} reservas.` : '';
  }
  ['fSearch', 'fPrioridad', 'fPago'].forEach((id) => $(id).addEventListener('input', () => renderTable(true)));

  $('resBody').addEventListener('change', (e) => {
    const sel = e.target.closest('select[data-field]'); if (!sel) return;
    const r = data.find((x) => x.id === sel.closest('tr').dataset.id); if (!r) return;
    if (sel.dataset.field === 'estado' && r.estado !== sel.value) EMQ.addHist(r, sel.value === 'Cancelado' ? 'Cancelada' : 'Estado', r.estado + ' → ' + sel.value, 'admin');
    r[sel.dataset.field] = sel.value; save(); renderAll(false); toast('Reserva actualizada');
  });
  $('resBody').addEventListener('click', (e) => {
    if (e.target.closest('[data-act="ver"]')) openDetail(e.target.closest('tr').dataset.id);
  });

  /* ---------- Detalle ---------- */
  let detId = null;
  function openDetail(id) {
    const r = data.find((x) => x.id === id); if (!r) return; detId = id;
    $('detTitle').textContent = r.codigo;
    const rows = [
      ['Cliente', r.cliente], ['Celular', r.telefono], ['Dirección', r.direccion || 'No especificada'],
      ['Fecha', fullDate(r.fecha)], ['Productos', (r.productos || []).join(', ') || '—'],
      ['Trabajo personalizado', r.personalizado ? (r.descripcion || 'Sí (detalles por WhatsApp)') : 'No'],
      ['Medidas', medText(r)], ['Modalidad', payLabel(r)], ['Estado', r.estado], ['Prioridad', r.prioridad]
    ];
    if (H.extraRows) rows.push(...H.extraRows('trabajo', r));
    $('detList').innerHTML = rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${v && v.html !== undefined ? v.html : esc(v)}</dd></div>`).join('');
    $('detNotes').value = r.notas || '';
    $('detPaid').checked = !!r.pagado;
    $('detPaidRow').hidden = !isAdel(r);
    $('detPaidRow').style.display = isAdel(r) ? 'flex' : 'none';
    $('detWa').href = waLink(r);
    $('detailModal').classList.add('open'); $('detClose').focus();
  }
  const closeDetail = () => { $('detailModal').classList.remove('open'); detId = null; };
  $('detClose').addEventListener('click', closeDetail);
  $('detailModal').addEventListener('click', (e) => { if (e.target === $('detailModal')) closeDetail(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && $('detailModal').classList.contains('open')) closeDetail(); });
  $('detSave').addEventListener('click', () => {
    const r = data.find((x) => x.id === detId); if (!r) return;
    r.notas = $('detNotes').value.trim(); r.pagado = $('detPaid').checked;
    save(); renderAll(false); closeDetail(); toast('Cambios guardados');
  });
  $('detDelete').addEventListener('click', () => {
    const r = data.find((x) => x.id === detId); if (!r) return;
    if (!confirm(`¿Eliminar la reserva ${r.codigo} de ${r.cliente}? Esta acción no se puede deshacer.`)) return;
    data = data.filter((x) => x.id !== detId); save(); renderAll(false); closeDetail(); toast('Reserva eliminada');
  });

  /* ---------- Estadísticas ---------- */
  function grow() {
    requestAnimationFrame(() => requestAnimationFrame(() => {
      document.querySelectorAll('[data-w]').forEach((i) => { i.style[i.dataset.prop] = i.dataset.w; });
    }));
  }
  function bars(el, items, color) {
    const max = Math.max(1, ...items.map((i) => i[1]));
    el.innerHTML = items.length ? items.map(([l, v, c]) => `<div class="bar-row"><span title="${esc(l)}">${esc(l)}</span><div class="bar-track"><i data-prop="width" data-w="${(v / max) * 100}%" style="--c:${c || color}"></i></div><b>${v}</b></div>`).join('') : '<p class="empty">Sin datos todavía.</p>';
  }
  function renderCharts() {
    const days = [];
    for (let i = 6; i >= 0; i--) { const d = startOfDay(new Date()); d.setDate(d.getDate() - i); days.push(d); }
    const counts = days.map((d) => data.filter((r) => startOfDay(r.fecha).getTime() === d.getTime()).length);
    const max = Math.max(1, ...counts);
    $('chartDias').innerHTML = days.map((d, i) => `<div class="col"><b>${counts[i]}</b><i data-prop="height" data-w="${(counts[i] / max) * 78}%"></i><span>${d.toLocaleDateString('es-PE', { weekday: 'short' })}</span></div>`).join('');

    const colors = { Pendiente: 'var(--weld)', 'En proceso': 'var(--info)', Listo: 'var(--success)', Entregado: 'var(--muted)', Cancelado: 'var(--danger)' };
    bars($('chartEstado'), ESTADOS.map((e) => [e, data.filter((r) => r.estado === e).length, colors[e]]), 'var(--weld)');

    const map = {};
    data.forEach((r) => { (r.productos || []).forEach((p) => { map[p] = (map[p] || 0) + 1; }); if (r.personalizado) map['Trabajo personalizado'] = (map['Trabajo personalizado'] || 0) + 1; });
    bars($('chartProductos'), Object.entries(map).sort((a, b) => b[1] - a[1]).slice(0, 8), 'var(--weld)');

    const pc = { Alta: '#c8283a', Media: '#f0a21a', Baja: '#1f9d55' };
    $('chartOtros').innerHTML = '<div class="bar-sep">Modalidad</div><div class="bar-list" id="bm"></div><div class="bar-sep">Prioridad</div><div class="bar-list" id="bp"></div>';
    bars($('bm'), [['Cotización', data.filter((r) => !isAdel(r)).length], ['Con adelanto', data.filter(isAdel).length]], 'var(--weld)');
    bars($('bp'), PRIORIDADES.map((p) => [p, data.filter((r) => r.prioridad === p).length, pc[p]]), 'var(--weld)');
    const vs = EMQ.ventas(), prods = EMQ.enVenta();
    bars($('chartStock'), prods.map((p) => { const i = EMQ.info(p, vs); return [p.nombre, i.disponible, i.estado === 'agotado' ? 'var(--danger)' : i.estado === 'ultimas' ? 'var(--weld)' : 'var(--success)']; }), 'var(--weld)');
    const sold = {};
    vs.filter((v) => v.estado === 'Entregada').forEach((v) => { sold[v.productoNombre] = (sold[v.productoNombre] || 0) + (Number(v.cantidad) || 0); });
    bars($('chartVendidos'), Object.entries(sold).sort((a, b) => b[1] - a[1]).slice(0, 8), 'var(--success)');
    grow();
  }

  function renderAll(animate) { EMQ.migrarCatalogo(); renderCatalogo(); renderStats(); renderPills(); renderTable(!!animate); renderVentas(!!animate); renderStock(!!animate); if (H.render) H.render(); if (currentView === 'estadisticas') renderCharts(); }

  /* ---------- Exportar ---------- */
  function download(name, text, type) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type }));
    a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  $('exportCsv').addEventListener('click', () => {
    const rows = filtered(); if (!rows.length) { toast('No hay reservas para exportar'); return; }
    const head = ['Código', 'Fecha', 'Cliente', 'Celular', 'Dirección', 'Productos', 'Personalizado', 'Medidas', 'Modalidad', 'Adelanto recibido', 'Fecha entrega', 'Horario', 'Prioridad', 'Estado', 'Notas'];
    const q = (v) => '"' + String(v ?? '').replace(/"/g, '""') + '"';
    const lines = rows.map((r) => [r.codigo, fullDate(r.fecha), r.cliente, r.telefono, r.direccion, (r.productos || []).join(' / '), r.personalizado ? (r.descripcion || 'Sí') : 'No', medText(r), payLabel(r), isAdel(r) ? (r.pagado ? 'Sí' : 'No') : '', r.fechaEntrega || '', r.franja || '', r.prioridad, r.estado, r.notas].map(q).join(','));
    download('reservas-quicana.csv', '﻿' + head.map(q).join(',') + '\n' + lines.join('\n'), 'text/csv;charset=utf-8');
  });
  $('printReport').addEventListener('click', () => window.print());
  $('exportJson').addEventListener('click', () => download('copia-quicana.json', JSON.stringify({
    version: 2, reservas: data, productos: EMQ.productos(), ventas: EMQ.ventas(), movimientos: EMQ.movimientos(), config: EMQ.config()
  }, null, 2), 'application/json'));

  /* ---------- Configuración ---------- */
  function msg(el, text, ok) { el.textContent = text; el.className = 'form-msg ' + (ok ? 'ok' : 'err'); el.hidden = false; }

  $('passForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const m = $('passMsg');
    const u = $('cfgUser').value.trim() || currentUser(), o = $('cfgOld').value, n = $('cfgNew').value, n2 = $('cfgNew2').value;
    try {
      if (!(await AUTH.verify(currentUser(), o))) return msg(m, 'La contraseña actual no es correcta.');
      if (u.length < 3) return msg(m, 'El usuario debe tener al menos 3 caracteres.');
      if (n.length < MIN_PASS) return msg(m, `La contraseña nueva debe tener al menos ${MIN_PASS} caracteres.`);
      if (n.toLowerCase() === u.toLowerCase()) return msg(m, 'La contraseña no puede ser igual al usuario.');
      if (n !== n2) return msg(m, 'Las contraseñas nuevas no coinciden.');
      if (!(await AUTH.create(u, n))) return msg(m, 'No se pudo guardar el cambio en este navegador.');
    } catch (err) { return msg(m, CRYPTO_MSG); }
    $('passForm').reset(); $('whoAmI').innerHTML = (cloudMode ? 'Correo: <b>' : 'Usuario: <b>') + esc(cloudMode ? (EMQCloud.userEmail || u) : u) + '</b>';
    msg(m, cloudMode ? 'Cambios guardados en Supabase Auth. Si cambiaste el correo, confirma el mensaje que te enviaron.' : 'Listo. Desde ahora ingresa con tu nuevo usuario y contraseña.', true);
  });

  const demoNames = [['Carlos Mendoza', '984123456'], ['María Quispe', '952331870'], ['Jorge Huamán', '974552210'], ['Rosa Torres', '961778320'], ['Luis Paredes', '986004411']];
  $('loadDemo').addEventListener('click', () => {
    const items = [
      [0, ['Portón Corredizo Reforzado'], '250 x 210 cm', 'adelanto', 'Alta', 'Pendiente'],
      [0, ['Reja de Seguridad para Ventana', 'Baranda Metálica para Escalera'], '180 x 90 cm', 'cotizacion', 'Alta', 'En proceso'],
      [1, ['Parrilla con Tapa y Ruedas'], '100 x 60 cm', 'cotizacion', 'Media', 'Pendiente'],
      [2, ['Escalera Metálica'], '300 x 100 x 220 cm', 'adelanto', 'Media', 'Listo'],
      [3, ['Puerta Metálica Principal'], '120 x 210 cm', 'cotizacion', 'Baja', 'Entregado'],
      [4, ['Techo Metálico / Pérgola'], '400 x 200 cm', 'adelanto', 'Baja', 'Cancelado']
    ];
    const nextN = () => Math.max(0, ...data.map((r) => parseInt(String(r.codigo).replace(/\D/g, ''), 10) || 0)) + 1;
    items.forEach(([ni, prods, med, pago, pr, est], i) => {
      const d = new Date(); d.setDate(d.getDate() - [0, 0, 1, 2, 4, 6][i]); d.setHours(9 + i, 15);
      const n = nextN();
      data.push({ id: 'demo-' + Date.now() + '-' + i, demo: true, codigo: 'EMQ-' + String(n).padStart(4, '0'), fecha: d.toISOString(), cliente: demoNames[ni][0], telefono: demoNames[ni][1], direccion: 'Wanchaq, Cusco', productos: prods, personalizado: false, descripcion: '', medidas: med, pago, pagado: pago === 'adelanto' && est !== 'Pendiente', prioridad: pr, estado: est, notas: '' });
    });
    save(); renderAll(); msg($('dataMsg'), 'Se cargaron 6 reservas de ejemplo.', true);
  });
  $('removeDemo').addEventListener('click', () => {
    const n = data.filter((r) => r.demo).length; data = data.filter((r) => !r.demo); save(); renderAll();
    msg($('dataMsg'), n ? `Se quitaron ${n} reservas de ejemplo.` : 'No había datos de ejemplo.', true);
  });
  $('wipeAll').addEventListener('click', () => {
    if (!data.length) return msg($('dataMsg'), 'No hay reservas que borrar.');
    if (!confirm(`¿Borrar las ${data.length} reservas? Descarga antes una copia si las necesitas.`)) return;
    data = []; save(); renderAll(); msg($('dataMsg'), 'Se borraron todas las reservas.', true);
  });
  const validRes = (r) => r && r.codigo && r.cliente;
  function mergeById(current, incoming, ok) {
    const ids = new Set(current.map((x) => x.id)); let added = 0;
    incoming.forEach((x) => { if (ok(x) && x.id && !ids.has(x.id)) { current.push(x); ids.add(x.id); added++; } });
    return added;
  }
  const cleanProd = (p) => p && typeof p.id === 'string' && typeof p.nombre === 'string' && Array.isArray(p.fotos) &&
    p.fotos.every((f) => f && typeof f.src === 'string');
  $('importJson').addEventListener('change', (e) => {
    const f = e.target.files[0]; if (!f) return;
    const rd = new FileReader();
    rd.onload = () => {
      try {
        const parsed = JSON.parse(rd.result);
        // formato anterior: solo una lista de reservas; formato nuevo: objeto con todo
        const obj = Array.isArray(parsed) ? { reservas: parsed } : parsed;
        if (!obj || typeof obj !== 'object' || (obj.reservas && (!Array.isArray(obj.reservas) || obj.reservas.some((r) => !validRes(r))))) throw new Error('formato');
        let nr = 0, np = 0, nv = 0;
        (obj.reservas || []).forEach((r, i) => { if (!r.id) r.id = 'imp-' + Date.now() + '-' + i; });
        nr = mergeById(data, obj.reservas || [], validRes);
        if (Array.isArray(obj.productos)) { const ps = EMQ.productos(); np = mergeById(ps, obj.productos, cleanProd); EMQ.saveProductos(ps); }
        if (Array.isArray(obj.ventas)) { const vs = EMQ.ventas(); nv = mergeById(vs, obj.ventas, (v) => v && v.codigo && v.productoId); EMQ.saveVentas(vs); }
        if (Array.isArray(obj.movimientos)) { const ms = EMQ.movimientos(); mergeById(ms, obj.movimientos, (m) => m && m.productoId); localStorage.setItem(EMQ.KEY_MOV, JSON.stringify(ms)); }
        if (obj.config && Array.isArray(obj.config.pagos) && obj.config.entrega) { EMQ.saveConfig(obj.config); if (H.onView) H.onView('config'); }
        save(); renderAll();
        msg($('dataMsg'), `Copia restaurada: ${nr} reservas, ${np} productos y ${nv} ventas agregados.`, true);
      } catch (err) { msg($('dataMsg'), 'El archivo no es una copia válida.'); }
      e.target.value = '';
    };
    rd.readAsText(f);
  });
  $('resetProds').addEventListener('click', () => {
    if (!confirm('¿Reemplazar TODOS los productos actuales por los 4 productos de ejemplo? Se pierden las fotos y cambios que hayas hecho en ellos. Las reservas de venta se conservan.')) return;
    const seeds = EMQ.seed().map((p) => ({ ...p, catMigrado: true }));
    EMQ.saveProductos(EMQ.catalogo().concat(seeds));
    seeds.forEach((p) => EMQ.logMov(p, 'Inicial', p.stock, p.stock, 'Productos de ejemplo restablecidos'));
    renderAll(); msg($('dataMsg'), 'Se restablecieron los productos de ejemplo.', true);
  });

  /* ============================================================
     VENTAS: reservas de productos terminados
     ============================================================ */
  const WA_SVG = '<svg viewBox="0 0 24 24"><path d="M20.5 3.5A11.8 11.8 0 0 0 12 0C5.4 0 0 5.4 0 12c0 2.1.5 4.2 1.6 6L0 24l6.2-1.6c1.8 1 3.8 1.5 5.8 1.5 6.6 0 12-5.4 12-12 0-3.2-1.2-6.2-3.5-8.4zM12 21.8c-1.8 0-3.6-.5-5.1-1.4l-.4-.2-3.7 1 1-3.6-.2-.4A9.8 9.8 0 0 1 2.2 12c0-5.4 4.4-9.8 9.8-9.8 2.6 0 5.1 1 6.9 2.9a9.7 9.7 0 0 1 2.9 6.9c0 5.4-4.4 9.8-9.8 9.8zm5.4-7.3c-.3-.1-1.7-.9-2-.9-.3-.1-.5-.1-.7.1-.2.3-.8 1-.9 1.2-.2.2-.3.2-.6.1-.3-.1-1.3-.5-2.4-1.5-.9-.8-1.5-1.8-1.7-2.1-.2-.3 0-.5.1-.6.1-.1.3-.3.4-.5.1-.2.2-.3.3-.5.1-.2 0-.4 0-.5-.1-.1-.7-1.6-.9-2.2-.2-.6-.5-.5-.7-.5h-.6c-.2 0-.5.1-.8.4-.3.3-1 1-1 2.4s1 2.8 1.2 3c.1.2 2 3.1 4.9 4.3.7.3 1.2.5 1.6.6.7.2 1.3.2 1.8.1.5-.1 1.7-.7 1.9-1.4.2-.7.2-1.3.2-1.4-.1-.1-.3-.2-.6-.3z"/></svg>';
  const hasPrice = (v) => v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v));
  const vTotalText = (v) => EMQ.totalTexto(v);
  const vPagoTxt = (v) => (v.adelanto ? 'Adelanto' + (v.metodoNombre ? ' · ' + v.metodoNombre : '') : (v.pago || 'Pagar al recoger'));
  const vWaLink = (v) => `https://wa.me/${phoneWa(v.telefono)}?text=${encodeURIComponent(`Hola ${v.cliente}, te escribimos de Estructuras Metálicas Quicaña por tu reserva ${v.codigo} (${v.cantidad} × ${v.productoNombre}).`)}`;
  const chipClass = (inf) => (inf.estado === 'agotado' ? 'stk-out' : inf.estado === 'ultimas' ? 'stk-low' : 'stk-ok');

  let vEstado = '';
  function filteredVentas() {
    const q = $('vSearch').value.trim().toLowerCase(), fp = $('vProd').value, fg = $('vPago').value;
    return EMQ.ventas().filter((v) =>
      (!q || [v.codigo, v.cliente, v.telefono].some((x) => String(x || '').toLowerCase().includes(q))) &&
      (!vEstado || v.estado === vEstado) && (!fp || v.productoId === fp) && (!fg || (fg === 'adelanto' ? !!v.adelanto : !v.adelanto))
    ).sort((a, b) => new Date(b.fecha) - new Date(a.fecha));
  }
  function renderVentas(animate) {
    const all = EMQ.ventas();
    const cnt = (e) => all.filter((v) => v.estado === e).length;
    const vals = {
      pend: cnt('Pendiente'), conf: cnt('Confirmada'), entr: cnt('Entregada'),
      uds: all.filter((v) => EMQ.ESTADOS_RETIENEN.includes(v.estado)).reduce((n, v) => n + (Number(v.cantidad) || 0), 0)
    };
    document.querySelectorAll('[data-vstat]').forEach((el) => countTo(el, vals[el.dataset.vstat]));
    const badge = $('ventasBadge'); badge.hidden = !vals.pend; badge.textContent = vals.pend;

    $('vEstadoPills').innerHTML = [['', 'Todos', all.length]].concat(EMQ.ESTADOS_VENTA.map((e) => [e, e, cnt(e)]))
      .map(([k, l, n]) => `<button type="button" class="filter-btn${k === vEstado ? ' active' : ''}" data-vestado="${k}">${l}<span class="n">${n}</span></button>`).join('');

    const sel = $('vProd'), cur = sel.value, seen = new Map();
    all.forEach((v) => seen.set(v.productoId, v.productoNombre));
    sel.innerHTML = '<option value="">Producto: todos</option>' + [...seen].map(([id, n]) => `<option value="${esc(id)}"${id === cur ? ' selected' : ''}>${esc(n)}</option>`).join('');

    const rows = filteredVentas();
    $('vBody').innerHTML = rows.map((v, i) => `
      <tr data-id="${esc(v.id)}"${animate ? ` class="row-in" style="--d:${Math.min(i, 12) * 45}ms"` : ''}>
        <td><button type="button" class="code" data-act="ver">${esc(v.codigo)}</button></td>
        <td><div class="cli-name">${esc(v.cliente)}</div><div class="cli-sub">${esc(v.telefono)}</div></td>
        <td title="${esc(fullDate(v.fecha))}">${relDate(v.fecha)}</td>
        <td class="prods">${esc(v.productoNombre)}</td>
        <td><b>${esc(v.cantidad)}</b></td>
        <td>${esc(vTotalText(v))}</td>
        <td><div class="cli-sub" style="color:var(--bone)">${esc(v.entrega)}${v.fechaEntrega ? ' · ' + esc(EMQ.fmtFecha(v.fechaEntrega) + (v.franja ? ' · ' + v.franja : '')) : ''}</div><span class="pill ${v.adelanto ? 'adelanto' : ''}">${esc(vPagoTxt(v))}</span>${v.adelanto && v.pagado ? ' <span class="pill paid">Recibido</span>' : ''}</td>
        <td><select class="row-select e-${v.estado}" aria-label="Estado">${optList(EMQ.ESTADOS_VENTA, v.estado)}</select></td>
        <td><div class="acts">
          <a class="icon-btn wa" href="${vWaLink(v)}" target="_blank" rel="noopener" aria-label="WhatsApp a ${esc(v.cliente)}">${WA_SVG}</a>
          <button type="button" class="icon-btn" data-act="ver" aria-label="Ver detalle de ${esc(v.codigo)}"><svg viewBox="0 0 24 24"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg></button>
        </div></td>
      </tr>`).join('');
    $('vEmpty').hidden = rows.length > 0;
    if (!rows.length) $('vEmpty').textContent = all.length ? 'No hay reservas con esos filtros.' : 'Aún no hay reservas de productos terminados. Cuando un cliente reserve uno desde la página, aparecerá aquí.';
    $('vTable').parentElement.hidden = rows.length === 0;
    $('vFoot').textContent = rows.length ? `Mostrando ${rows.length} de ${all.length} reservas.` : '';
  }
  $('vEstadoPills').addEventListener('click', (e) => {
    const b = e.target.closest('[data-vestado]'); if (!b) return;
    vEstado = b.dataset.vestado; renderVentas(true);
  });
  ['vSearch', 'vProd', 'vPago'].forEach((id) => $(id).addEventListener('input', () => renderVentas(true)));
  $('vBody').addEventListener('change', (e) => {
    const sel = e.target.closest('select'); if (!sel) return;
    const r = EMQ.setEstadoVenta(sel.closest('tr').dataset.id, sel.value);
    if (!r.ok) toast(r.error);
    renderAll(false);
    if (r.ok) toast(sel.value === 'Entregada' ? 'Entregada: stock descontado' : 'Reserva actualizada');
  });
  $('vBody').addEventListener('click', (e) => { if (e.target.closest('[data-act="ver"]')) openVenta(e.target.closest('tr').dataset.id); });

  let vdId = null;
  function openVenta(id) {
    const v = EMQ.ventas().find((x) => x.id === id); if (!v) return; vdId = id;
    $('vdTitle').textContent = v.codigo;
    const rows = [
      ['Cliente', v.cliente], ['Celular', v.telefono], ['Dirección', v.direccion || 'No especificada'], ['Fecha', fullDate(v.fecha)],
      ['Producto', v.productoNombre], ['Cantidad', v.cantidad], ['Total', vTotalText(v)], ['Entrega', v.entrega], ['Pago', vPagoTxt(v)], ['Estado', v.estado]
    ];
    if (H.extraRows) rows.push(...H.extraRows('venta', v));
    $('vdList').innerHTML = rows.map(([k, x]) => `<div><dt>${k}</dt><dd>${x && x.html !== undefined ? x.html : esc(x)}</dd></div>`).join('');
    $('vdNotes').value = v.notas || '';
    $('vdPaid').checked = !!v.pagado;
    const yape = !!v.adelanto;
    $('vdPaidRow').style.display = yape ? 'flex' : 'none';
    $('vdWa').href = vWaLink(v);
    $('ventaModal').classList.add('open'); $('vdClose').focus();
  }
  const closeVenta = () => { $('ventaModal').classList.remove('open'); vdId = null; };
  $('vdClose').addEventListener('click', closeVenta);
  $('ventaModal').addEventListener('click', (e) => { if (e.target === $('ventaModal')) closeVenta(); });
  $('vdSave').addEventListener('click', () => {
    const vs = EMQ.ventas(), v = vs.find((x) => x.id === vdId); if (!v) return;
    v.notas = $('vdNotes').value.trim(); v.pagado = $('vdPaid').checked;
    EMQ.saveVentas(vs); renderAll(false); closeVenta(); toast('Cambios guardados');
  });
  $('vdDelete').addEventListener('click', () => {
    const vs = EMQ.ventas(), v = vs.find((x) => x.id === vdId); if (!v) return;
    const nota = v.descontado ? '\n\nEsta entrega ya descontó stock; el stock NO se devuelve al eliminarla.' : '\n\nLas unidades apartadas volverán a estar disponibles.';
    if (!confirm(`¿Eliminar la reserva ${v.codigo} de ${v.cliente}?${nota}`)) return;
    EMQ.saveVentas(vs.filter((x) => x.id !== vdId)); renderAll(false); closeVenta(); toast('Reserva eliminada');
  });

  /* ============================================================
     CATÁLOGO: modelos a medida (varias medidas y precios, sin stock)
     ============================================================ */
  let catEdit = null, catBusy = false;
  const cmsg = (text) => msg($('cMsg'), text, false);

  function renderCatalogo() {
    const items = EMQ.catalogo();
    $('cBody').innerHTML = items.map((p) => `
      <tr data-id="${esc(p.id)}">
        <td><div class="prod-cell">
          ${p.fotos && p.fotos[0] && thumbOf(p.fotos[0]) ? `<img class="prod-thumb" src="${esc(thumbOf(p.fotos[0]))}" alt="">` : '<span class="prod-thumb"></span>'}
          <div><div class="cli-name">${esc(p.nombre)}</div><div class="cli-sub">${esc(p.categoria || 'Otros')}</div></div>
        </div></td>
        <td>${(p.variantes || []).map((v) => `<div>${esc(v.medida)} — <b>${esc(EMQ.money(v.precio))}</b></div>`).join('') || '<span class="cli-sub">Sin medidas</span>'}</td>
        <td><label class="switch" title="Visible en la página"><input type="checkbox" data-act="toggle" aria-label="Visible en la página"${p.activo ? ' checked' : ''}><i></i></label></td>
        <td><div class="acts">
          <button type="button" class="btn btn-outline" data-act="edit">Editar</button>
          <button type="button" class="btn btn-danger" data-act="del">Quitar</button>
        </div></td>
      </tr>`).join('');
    $('cEmpty').hidden = items.length > 0;
    $('cTable').parentElement.hidden = items.length === 0;
  }

  function addMedRow(medida, precio) {
    const row = document.createElement('div');
    row.className = 'med-row';
    row.innerHTML = `<input type="text" class="form-control med-medida" maxlength="60" placeholder="Ej: 100 x 200 cm" aria-label="Medida" value="${esc(medida || '')}">
      <input type="number" class="form-control med-precio" min="0" step="any" inputmode="decimal" placeholder="Precio S/" aria-label="Precio en soles" value="${esc(precio ?? '')}">
      <button type="button" class="btn btn-outline" aria-label="Quitar medida">&times;</button>`;
    $('cMedidas').appendChild(row);
    return row;
  }

  function renderCatPhotos() {
    const f = catEdit.fotos;
    $('cFotos').innerHTML = f.length ? f.map((x, i) => `<div class="ph" data-i="${i}">
        <img src="${esc(thumbOf(x))}" alt="Foto ${i + 1}">${i === 0 ? '<span class="ph-cover">Portada</span>' : ''}
        <div class="ph-tools">
          <button type="button" data-ph="left" aria-label="Mover a la izquierda"${i === 0 ? ' disabled' : ''}>&#9664;</button>
          <button type="button" data-ph="right" aria-label="Mover a la derecha"${i === f.length - 1 ? ' disabled' : ''}>&#9654;</button>
          <button type="button" data-ph="del" aria-label="Quitar foto">&times;</button>
        </div></div>`).join('') : '<p class="hint" style="margin:0">Aún sin fotos. Agrega al menos una.</p>';
  }

  function openCat(id) {
    const p = id ? EMQ.catalogo().find((x) => x.id === id) : null;
    catEdit = { id: p ? p.id : null, fotos: p ? (p.fotos || []).map((f) => ({ ...f })) : [] };
    $('catTitle').textContent = p ? 'Editar modelo' : 'Nuevo modelo';
    $('cNombre').value = p ? p.nombre : '';
    $('cCat').value = p ? (p.categoria || '') : '';
    $('cDesc').value = p ? (p.descripcion || '') : '';
    $('cActivo').checked = p ? !!p.activo : true;
    $('cMedidas').innerHTML = '';
    if (p && (p.variantes || []).length) p.variantes.forEach((v) => addMedRow(v.medida, v.precio));
    else addMedRow();
    $('cMsg').hidden = true;
    renderCatPhotos();
    $('catModal').classList.add('open'); $('cNombre').focus();
  }
  const closeCat = () => { $('catModal').classList.remove('open'); catEdit = null; };

  $('addCat').addEventListener('click', () => openCat(null));
  $('catClose').addEventListener('click', closeCat);
  $('cCancel').addEventListener('click', closeCat);
  $('catModal').addEventListener('click', (e) => { if (e.target === $('catModal')) closeCat(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && $('catModal').classList.contains('open')) closeCat(); });
  $('cAddMed').addEventListener('click', () => addMedRow().querySelector('input').focus());
  $('cMedidas').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) b.parentElement.remove(); });
  $('cFotos').addEventListener('click', (e) => {
    const b = e.target.closest('[data-ph]'); if (!b) return;
    const i = Number(b.closest('.ph').dataset.i), f = catEdit.fotos;
    if (b.dataset.ph === 'del') f.splice(i, 1);
    else { const j = b.dataset.ph === 'left' ? i - 1 : i + 1; if (j >= 0 && j < f.length) [f[i], f[j]] = [f[j], f[i]]; }
    renderCatPhotos();
  });
  $('cFile').addEventListener('change', async (e) => {
    const files = [...e.target.files]; e.target.value = '';
    const current = catEdit;
    if (!files.length || !current) return;
    $('cMsg').hidden = true;
    catBusy = true; $('cSave').disabled = true;
    let failed = 0;
    for (const file of files.slice(0, Math.max(0, MAX_FOTOS - current.fotos.length))) {
      try { current.fotos.push({ src: cloudMode ? await EMQCloud.uploadProductImage(file) : await EMQ.fotoADataUrl(file) }); }
      catch (err) { failed++; console.error('[EMQ] No se pudo cargar la foto:', err); }
    }
    catBusy = false; $('cSave').disabled = false;
    if (catEdit !== current) return;
    renderCatPhotos();
    if (failed) cmsg(`${failed} foto(s) no se pudieron subir.`);
  });

  $('catForm').addEventListener('submit', (e) => {
    e.preventDefault();
    if (catBusy || !catEdit) return;
    const nombre = $('cNombre').value.trim();
    if (!nombre) return cmsg('Escribe el nombre del modelo.');
    const variantes = [], usadas = new Set();
    for (const row of $('cMedidas').children) {
      const medida = row.querySelector('.med-medida').value.trim();
      const txt = row.querySelector('.med-precio').value.trim();
      if (!medida && !txt) continue;
      const precio = Number(txt);
      if (!medida || txt === '' || !Number.isFinite(precio) || precio < 0) return cmsg('Cada fila necesita una medida y un precio válido.');
      const clave = medida.toLowerCase().replace(/\s+/g, '');
      if (usadas.has(clave)) return cmsg(`La medida «${medida}» está repetida.`);
      usadas.add(clave);
      variantes.push({ medida, precio });
    }
    if (!variantes.length) return cmsg('Registra al menos una medida con su precio.');
    if (!catEdit.fotos.length) return cmsg('Agrega al menos una foto.');
    const arr = EMQ.productos();
    const campos = { tipo: 'catalogo', nombre, categoria: $('cCat').value.trim() || 'Otros', descripcion: $('cDesc').value.trim(),
      variantes, fotos: catEdit.fotos, activo: $('cActivo').checked, stock: 0, precio: null };
    const p = catEdit.id ? arr.find((x) => x.id === catEdit.id) : null;
    if (p) Object.assign(p, campos);
    else arr.unshift({ id: EMQ.uid('cat'), creado: new Date().toISOString(), ...campos });
    if (!EMQ.saveProductos(arr)) return cmsg('No se pudo guardar: el almacenamiento está lleno. Usa menos fotos.');
    closeCat(); renderAll(false); toast('Modelo guardado');
  });

  $('cBody').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-act]'); if (!b) return;
    const id = b.closest('tr').dataset.id;
    if (b.dataset.act === 'edit') return openCat(id);
    const arr = EMQ.productos(), p = arr.find((x) => x.id === id);
    if (!p || !confirm(`¿Quitar «${p.nombre}» del catálogo?`)) return;
    EMQ.saveProductos(arr.filter((x) => x.id !== id)); renderAll(false); toast('Modelo quitado');
  });
  $('cBody').addEventListener('change', (e) => {
    const cb = e.target.closest('[data-act="toggle"]'); if (!cb) return;
    const arr = EMQ.productos(), p = arr.find((x) => x.id === cb.closest('tr').dataset.id); if (!p) return;
    p.activo = cb.checked; EMQ.saveProductos(arr); renderAll(false);
  });

  /* ============================================================
     STOCK: base de datos de productos terminados + editor
     ============================================================ */
  const thumbOf = (f) => (f.type === 'video' ? (f.poster || '') : f.src);
  const dtShort = (iso) => new Date(iso).toLocaleString('es-PE', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });

  function renderStock(animate) {
    const prods = EMQ.enVenta(), vs = EMQ.ventas();
    const infos = prods.map((p) => [p, EMQ.info(p, vs)]);
    const tot = {
      prod: prods.filter((p) => p.activo).length,
      taller: infos.reduce((n, [, i]) => n + i.stock, 0),
      res: infos.reduce((n, [, i]) => n + i.reservado, 0),
      disp: infos.reduce((n, [, i]) => n + i.disponible, 0)
    };
    document.querySelectorAll('[data-sstat]').forEach((el) => countTo(el, tot[el.dataset.sstat]));

    $('sBody').innerHTML = infos.map(([p, i], k) => `
      <tr data-id="${esc(p.id)}"${animate ? ` class="row-in" style="--d:${Math.min(k, 12) * 45}ms"` : ''}>
        <td><div class="prod-cell">
          ${p.fotos && p.fotos[0] && thumbOf(p.fotos[0]) ? `<img class="prod-thumb" src="${esc(thumbOf(p.fotos[0]))}" alt="">` : '<span class="prod-thumb"></span>'}
          <div><div class="cli-name">${esc(p.nombre)}${p.ejemplo ? ' <span class="pill">Ejemplo</span>' : ''}</div><div class="cli-sub">${esc(p.categoria || 'Otros')} · ${(p.fotos || []).length} ${(p.fotos || []).length === 1 ? 'foto' : 'fotos'}</div></div>
        </div></td>
        <td>${hasPrice(p.precio) ? esc(EMQ.money(p.precio)) : '<span class="cli-sub">Consultar</span>'}</td>
        <td><div class="stock-ctl"><button type="button" data-act="dec" aria-label="Quitar una unidad">&minus;</button><b>${i.stock}</b><button type="button" data-act="inc" aria-label="Agregar una unidad">+</button></div></td>
        <td>${i.reservado}</td>
        <td><span class="stk ${chipClass(i)}">${esc(i.etiqueta)}</span></td>
        <td><label class="switch" title="Visible en la página"><input type="checkbox" data-act="toggle" aria-label="Visible en la página"${p.activo ? ' checked' : ''}><i></i></label></td>
        <td><div class="acts">
          <button type="button" class="icon-btn" data-act="edit" aria-label="Editar ${esc(p.nombre)}"><svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/></svg></button>
          <button type="button" class="icon-btn" data-act="del" aria-label="Quitar ${esc(p.nombre)}"><svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/></svg></button>
        </div></td>
      </tr>`).join('');
    $('sEmpty').hidden = prods.length > 0;
    $('sTable').parentElement.hidden = prods.length === 0;

    const mov = EMQ.movimientos().slice().reverse().slice(0, 20);
    $('mBody').innerHTML = mov.map((m) => `<tr><td>${esc(dtShort(m.fecha))}</td><td>${esc(m.productoNombre)}</td><td><span class="pill">${esc(m.tipo)}</span></td><td><b style="color:${m.cant < 0 ? 'var(--danger)' : 'var(--success)'}">${m.cant > 0 ? '+' : ''}${esc(m.cant)}</b></td><td>${esc(m.stockFinal)}</td><td class="cli-sub">${esc(m.nota)}</td></tr>`).join('');
    $('mEmpty').hidden = mov.length > 0;
    $('mTable').parentElement.hidden = mov.length === 0;
  }

  $('sBody').addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]'); if (!b || b.type === 'checkbox') return;
    const id = b.closest('tr').dataset.id;
    if (b.dataset.act === 'edit') return openEditor(id);
    if (b.dataset.act === 'del') return deleteProd(id);
    const p = EMQ.productos().find((x) => x.id === id); if (!p) return;
    if (b.dataset.act === 'inc') { EMQ.ajustarStock(id, 1, 'Entrada', 'Ajuste rápido (+1)'); }
    if (b.dataset.act === 'dec') {
      const res = EMQ.reservado(id);
      if ((parseInt(p.stock, 10) || 0) - 1 < res) return toast(res ? `No puedes bajar de ${res}: están reservadas` : 'El stock ya está en 0');
      EMQ.ajustarStock(id, -1, 'Ajuste', 'Ajuste rápido (−1)');
    }
    renderAll(false);
  });
  $('sBody').addEventListener('change', (e) => {
    const cb = e.target.closest('[data-act="toggle"]'); if (!cb) return;
    const arr = EMQ.productos(), p = arr.find((x) => x.id === cb.closest('tr').dataset.id); if (!p) return;
    p.activo = cb.checked; EMQ.saveProductos(arr); renderAll(false);
    toast(p.activo ? 'Ahora se ve en la página' : 'Oculto de la página');
  });

  function deleteProd(id) {
    const arr = EMQ.productos(), p = arr.find((x) => x.id === id); if (!p) return;
    const res = EMQ.reservado(id);
    if (res > 0) return toast(`Tiene ${res} unidad(es) reservada(s). Cancélalas o entrégalas antes de quitarlo.`);
    if (!confirm(`¿Quitar «${p.nombre}» de la venta?\n\nDesaparece de este panel y de la página. Si solo quieres ocultarlo, usa el interruptor «Visible».`)) return;
    EMQ.saveProductos(arr.filter((x) => x.id !== id)); renderAll(false); toast('Producto quitado');
  }
  $('exportStockCsv').addEventListener('click', () => {
    const prods = EMQ.enVenta(), vs = EMQ.ventas();
    if (!prods.length) return toast('No hay productos para exportar');
    const q = (v) => '"' + String(v ?? '').replace(/"/g, '""') + '"';
    const head = ['Producto', 'Categoría', 'Precio', 'En taller', 'Reservadas', 'Disponibles', 'Visible', 'Medidas', 'Descripción'];
    const lines = prods.map((p) => { const i = EMQ.info(p, vs); return [p.nombre, p.categoria, hasPrice(p.precio) ? p.precio : '', i.stock, i.reservado, i.disponible, p.activo ? 'Sí' : 'No', p.medidas, p.descripcion].map(q).join(','); });
    download('stock-quicana.csv', '﻿' + head.map(q).join(',') + '\n' + lines.join('\n'), 'text/csv;charset=utf-8');
  });
  $('exportVentasCsv').addEventListener('click', () => {
    const rows = filteredVentas(); if (!rows.length) return toast('No hay reservas para exportar');
    const q = (v) => '"' + String(v ?? '').replace(/"/g, '""') + '"';
    const head = ['Código', 'Fecha', 'Cliente', 'Celular', 'Dirección', 'Producto', 'Cantidad', 'Total', 'Entrega', 'Pago', 'Adelanto recibido', 'Estado', 'Notas'];
    const lines = rows.map((v) => [v.codigo, fullDate(v.fecha), v.cliente, v.telefono, v.direccion, v.productoNombre, v.cantidad, vTotalText(v), v.entrega, v.fechaEntrega || '', v.franja || '', vPagoTxt(v), v.adelanto ? (v.pagado ? 'Sí' : 'No') : '', v.estado, v.notas].map(q).join(','));
    download('ventas-quicana.csv', '﻿' + head.map(q).join(',') + '\n' + lines.join('\n'), 'text/csv;charset=utf-8');
  });

  /* ---------- Editor de producto ---------- */
  const MAX_FOTOS = 8;
  let editing = null, busy = false;
  const pmsg = (text, ok) => msg($('pMsg'), text, !!ok);

  function renderPhotos() {
    const f = editing.fotos;
    $('pFotos').innerHTML = f.length ? f.map((x, i) => {
      const t = thumbOf(x);
      return `<div class="ph" data-i="${i}">
        ${t ? `<img src="${esc(t)}" alt="Foto ${i + 1}">` : `<video src="${esc(x.src)}" muted preload="metadata"></video>`}
        ${x.type === 'video' ? '<span class="ph-tag">Video</span>' : ''}${i === 0 ? '<span class="ph-cover">Portada</span>' : ''}
        <div class="ph-tools">
          <button type="button" data-ph="left" aria-label="Mover a la izquierda"${i === 0 ? ' disabled' : ''}>&#9664;</button>
          <button type="button" data-ph="right" aria-label="Mover a la derecha"${i === f.length - 1 ? ' disabled' : ''}>&#9654;</button>
          <button type="button" data-ph="del" aria-label="Quitar foto">&times;</button>
        </div></div>`;
    }).join('') : '<p class="hint" style="margin:0">Aún sin fotos. Agrega al menos una.</p>';
  }
  $('pFotos').addEventListener('click', (e) => {
    const b = e.target.closest('[data-ph]'); if (!b) return;
    const i = Number(b.closest('.ph').dataset.i), f = editing.fotos;
    if (b.dataset.ph === 'del') f.splice(i, 1);
    else { const j = b.dataset.ph === 'left' ? i - 1 : i + 1; if (j >= 0 && j < f.length) [f[i], f[j]] = [f[j], f[i]]; }
    renderPhotos();
  });
  $('pFile').addEventListener('change', async (e) => {
    const files = [...e.target.files]; e.target.value = '';
    if (!files.length) return;
    $('pMsg').hidden = true;
    const room = MAX_FOTOS - editing.fotos.length;
    if (room <= 0) return pmsg(`Ya tienes ${MAX_FOTOS} fotos. Quita alguna para agregar otra.`);
    busy = true; $('pSave').disabled = true;
    let failed = 0;
    for (const file of files.slice(0, room)) {
      try {
        const src = cloudMode ? await EMQCloud.uploadProductImage(file) : await EMQ.fotoADataUrl(file);
        editing.fotos.push({ src });
      } catch (err) {
        failed++;
        console.error('[EMQ] No se pudo cargar la foto:', err);
      }
    }
    busy = false; $('pSave').disabled = false;
    renderPhotos();
    if (files.length > room) pmsg(`Solo caben ${MAX_FOTOS} fotos; se agregaron como máximo ${room}.`);
    if (failed) pmsg(`${failed} archivo(s) no se pudieron subir. Revisa que la sesión tenga permisos y que exista el bucket emq-product-images.`);
  });

  function openEditor(id) {
    const p = id ? EMQ.productos().find((x) => x.id === id) : null;
    editing = { id: p ? p.id : null, fotos: p ? p.fotos.map((f) => ({ ...f })) : [] };
    $('prodTitle').textContent = p ? 'Editar producto' : 'Nuevo producto';
    $('prodTag').textContent = p ? 'Producto terminado' : 'Añadir a la venta';
    $('pNombre').value = p ? p.nombre : '';
    $('pCat').value = p ? (p.categoria || '') : '';
    $('pPrecio').value = p && hasPrice(p.precio) ? p.precio : '';
    $('pStock').value = p ? (parseInt(p.stock, 10) || 0) : 1;
    $('pMedidas').value = p ? (p.medidas || '') : '';
    $('pDesc').value = p ? (p.descripcion || '') : '';
    $('pActivo').checked = p ? !!p.activo : true;
    $('catList').innerHTML = [...new Set(EMQ.enVenta().map((x) => x.categoria).filter(Boolean))].map((c) => `<option value="${esc(c)}">`).join('');
    const res = p ? EMQ.reservado(p.id) : 0;
    $('pInfo').hidden = !res;
    $('pInfo').textContent = res ? `Hay ${res} unidad(es) reservada(s) ahora mismo: el stock en taller no puede quedar por debajo de ${res}.` : '';
    $('pMsg').hidden = true;
    renderPhotos();
    $('prodModal').classList.add('open'); $('pNombre').focus();
  }
  const closeEditor = () => { $('prodModal').classList.remove('open'); editing = null; };
  $('addProd').addEventListener('click', () => openEditor(null));
  $('prodClose').addEventListener('click', closeEditor);
  $('pCancel').addEventListener('click', closeEditor);
  $('prodModal').addEventListener('click', (e) => { if (e.target === $('prodModal')) closeEditor(); });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if ($('prodModal').classList.contains('open')) closeEditor();
    else if ($('ventaModal').classList.contains('open')) closeVenta();
  });

  $('prodForm').addEventListener('submit', (e) => {
    e.preventDefault();
    if (busy || !editing) return;
    const nombre = $('pNombre').value.trim();
    if (!nombre) return pmsg('Escribe el nombre del producto.');
    const stockNuevo = Number($('pStock').value);
    if ($('pStock').value.trim() === '' || !Number.isInteger(stockNuevo) || stockNuevo < 0) return pmsg('El stock debe ser un número entero igual o mayor que 0.');
    const precioTxt = $('pPrecio').value.trim();
    const precio = precioTxt === '' ? null : Number(precioTxt);
    if (precio !== null && (!Number.isFinite(precio) || precio < 0)) return pmsg('El precio debe ser un número igual o mayor que 0.');
    if (!editing.fotos.length) return pmsg('Agrega al menos una foto para publicar el producto.');

    const arr = EMQ.productos();
    const p = editing.id ? arr.find((x) => x.id === editing.id) : null;
    if (p) {
      const res = EMQ.reservado(p.id);
      if (stockNuevo < res) return pmsg(`Hay ${res} unidad(es) reservada(s): el stock no puede ser menor.`);
    }
    const campos = {
      nombre, categoria: $('pCat').value.trim() || 'Otros', descripcion: $('pDesc').value.trim(), medidas: $('pMedidas').value.trim(),
      precio, catMigrado: true, activo: $('pActivo').checked, fotos: editing.fotos
    };
    let saved, target, diff = 0;
    if (p) {
      diff = stockNuevo - (parseInt(p.stock, 10) || 0);
      Object.assign(p, campos, { stock: stockNuevo, ejemplo: false });
      target = p; saved = EMQ.saveProductos(arr);
    } else {
      target = Object.assign({ id: EMQ.uid('p'), stock: stockNuevo, creado: new Date().toISOString() }, campos);
      arr.unshift(target); saved = EMQ.saveProductos(arr);
    }
    if (!saved) return pmsg('No se pudo guardar: el almacenamiento del navegador está lleno. Quita alguna foto o usa menos fotos.');
    if (p && diff !== 0) EMQ.logMov(target, diff > 0 ? 'Entrada' : 'Ajuste', diff, stockNuevo, 'Edición del producto');
    if (!p && stockNuevo > 0) EMQ.logMov(target, 'Inicial', stockNuevo, stockNuevo, 'Producto nuevo');
    closeEditor(); renderAll(false); toast(p ? 'Producto actualizado' : 'Producto añadido a la venta');
  });

  /* Si la tienda (otra pestaña) recibe una reserva o cambia datos, se refresca el panel. */
  window.addEventListener('storage', (e) => {
    if ($('app').hidden) return;
    if (cloudMode && e.key === 'emq_cloud_notify') {
      EMQCloud.refreshAdmin().then(() => { load(); renderAll(false); }).catch((err) => console.error('[EMQ Supabase]', err));
      return;
    }
    if ([KEY_RES, EMQ.KEY_PROD, EMQ.KEY_VENTAS, EMQ.KEY_MOV, EMQ.KEY_CFG].includes(e.key)) { load(); renderAll(false); }
  });
  window.addEventListener('emq-cloud-admin-refresh', () => {
    if ($('app').hidden) return;
    load(); renderAll(false);
  });

  /* ---------- Efectos de la página: reveal, progreso, chispas ---------- */
  const revealObserver = new IntersectionObserver((entries) => {
    entries.forEach((en) => { if (en.isIntersecting) { en.target.classList.add('in-view'); revealObserver.unobserve(en.target); } });
  }, { threshold: 0.08 });
  function observeReveals() { document.querySelectorAll('.reveal:not(.in-view)').forEach((el) => revealObserver.observe(el)); }

  const bar = $('scrollProgress'), header = $('siteHeader');
  window.addEventListener('scroll', () => {
    const h = document.documentElement.scrollHeight - window.innerHeight;
    if (bar) bar.style.width = (h > 0 ? (window.scrollY / h) * 100 : 0) + '%';
    if (header) header.classList.toggle('scrolled', window.scrollY > 24);
  }, { passive: true });

  (function createSparks() {
    const box = $('sparks');
    if (!box || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const total = window.innerWidth < 700 ? 14 : 30;
    for (let i = 0; i < total; i++) {
      const sp = document.createElement('span'), size = 2 + Math.random() * 3.5;
      sp.style.left = (Math.random() * 100) + '%';
      sp.style.width = sp.style.height = size + 'px';
      sp.style.animationDuration = (4.5 + Math.random() * 3.5) + 's';
      sp.style.animationDelay = (-Math.random() * 8) + 's';
      sp.style.setProperty('--drift', (-60 + Math.random() * 120) + 'px');
      box.appendChild(sp);
    }
  })();


  /* ---------- Asistente Gemini: consultas limitadas al catálogo ---------- */
  const aiForm = $('catalogAiForm');
  if (aiForm) aiForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const query = $('catalogAiQuery').value.trim();
    if (!query) return;
    const button = $('catalogAiBtn'), answer = $('catalogAiAnswer');
    button.disabled = true; button.textContent = 'Consultando…';
    answer.textContent = 'Buscando información autorizada del catálogo…';
    try {
      if (!window.EMQCloud || typeof window.EMQCloud.askCatalogAI !== 'function') {
        throw new Error('La función de Gemini todavía no está configurada. Revisa la guía de instalación.');
      }
      const result = await window.EMQCloud.askCatalogAI(query);
      answer.textContent = result.answer || 'No se encontró información en el catálogo.';
    } catch (error) {
      answer.textContent = error && error.message ? error.message : 'No se pudo completar la consulta. Verifica la configuración de Gemini.';
    } finally {
      button.disabled = false; button.textContent = 'Consultar';
    }
  });

  Object.assign(H, { toast, esc, fullDate, phoneWa, reload: () => { load(); renderAll(false); }, openDetail, openVenta });

  /* ---------- Inicio ---------- */
  if (cloudMode) {
    EMQCloud.restoreAdmin().then((active) => {
      if (active) { sess.set('1'); showApp(); }
      else { sess.clear(); showLogin(); }
    }).catch((err) => { console.error(err); sess.clear(); showLogin(); });
  } else if (sess.get() === '1' && AUTH.configured()) {
    showApp();
  } else {
    showLogin();
  }
})();
