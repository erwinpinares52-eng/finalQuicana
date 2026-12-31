/* Conexión Supabase para Estructuras Metálicas Quicaña.
   Los datos de negocio se guardan en una fila JSONB protegida por RLS.
   Los visitantes solo pueden usar RPCs limitadas; el panel requiere un usuario
   autorizado en Supabase Auth y en la tabla emq_admins. */
(function (global) {
  'use strict';

  const config = global.EMQ_SUPABASE_CONFIG || {};
  const configured = /^https:\/\/[\w-]+\.supabase\.co$/i.test(config.url || '') &&
    typeof config.publishableKey === 'string' && config.publishableKey.length > 20 &&
    !/TU_CLAVE|TU-PROYECTO|YOUR/i.test(config.publishableKey);
  const ADMIN_PAGE = /\/admin(?:\/|$|\.html$)/i.test((global.location && global.location.pathname) || '');
  let client = null;
  if (configured && global.supabase && typeof global.supabase.createClient === 'function') {
    client = global.supabase.createClient(config.url, config.publishableKey, {
      auth: { persistSession: ADMIN_PAGE, autoRefreshToken: ADMIN_PAGE, detectSessionInUrl: ADMIN_PAGE }
    });
  }
  // La página pública no debe sobrescribir la caché completa y privada del panel.
  const PUBLIC_CACHE = !!client && !ADMIN_PAGE;
  const KEYS = {
    reservas: PUBLIC_CACHE ? 'emq_public_reservas' : 'emq_reservas',
    productos: PUBLIC_CACHE ? 'emq_public_productos' : 'emq_productos',
    ventas: PUBLIC_CACHE ? 'emq_public_ventas' : 'emq_ventas',
    movimientos: PUBLIC_CACHE ? 'emq_public_stock_mov' : 'emq_stock_mov',
    config: PUBLIC_CACHE ? 'emq_public_config' : 'emq_config'
  };
  const WATCHED = new Set(Object.values(KEYS));
  const nativeSetItem = Storage.prototype.setItem;
  let adminSync = false;
  let saveTimer = null;
  let saveChain = Promise.resolve();
  let localRevision = 0;
  let lastError = '';
  let currentEmail = '';
  // Copia del último estado confirmado en la nube: permite enviar solo filas modificadas
  // y evita que una pestaña antigua sobrescriba reservas editadas por un cliente.
  let cloudBaseline = { reservas: [], ventas: [], movimientos: [] };

  function writeLocal(key, value) {
    try { nativeSetItem.call(global.localStorage, key, JSON.stringify(value)); } catch (e) { /* respaldo local */ }
  }
  function readLocal(key, fallback) {
    try {
      const raw = global.localStorage.getItem(key);
      return raw === null ? fallback : JSON.parse(raw);
    } catch (e) { return fallback; }
  }
  function snapshot() {
    return {
      schemaVersion: 1,
      initialized: true,
      reservas: readLocal(KEYS.reservas, []),
      productos: readLocal(KEYS.productos, []),
      ventas: readLocal(KEYS.ventas, []),
      movimientos: readLocal(KEYS.movimientos, []),
      config: readLocal(KEYS.config, null)
    };
  }
  function copyRows(rows) {
    return Array.isArray(rows) ? JSON.parse(JSON.stringify(rows)) : [];
  }
  function mergeRows(remote, local) {
    const byId = new Map();
    const withoutId = [];
    [...(Array.isArray(remote) ? remote : []), ...(Array.isArray(local) ? local : [])].forEach((row) => {
      if (!row || !row.id) withoutId.push(row);
      else byId.set(String(row.id), row);
    });
    return [...byId.values(), ...withoutId];
  }
  function changedRows(current, baseline) {
    const oldById = new Map((baseline || []).filter((row) => row && row.id).map((row) => [String(row.id), row]));
    return (Array.isArray(current) ? current : []).filter((row) => {
      if (!row || !row.id) return true;
      const old = oldById.get(String(row.id));
      return !old || JSON.stringify(row) !== JSON.stringify(old);
    });
  }
  function deletedRowIds(current, baseline) {
    const currentIds = new Set((Array.isArray(current) ? current : []).filter((row) => row && row.id).map((row) => String(row.id)));
    return (Array.isArray(baseline) ? baseline : []).filter((row) => row && row.id && !currentIds.has(String(row.id))).map((row) => String(row.id));
  }
  function scheduleAdminSave() {
    if (!client || !adminSync) return;
    localRevision += 1;
    global.clearTimeout(saveTimer);
    saveTimer = global.setTimeout(() => {
      saveTimer = null;
      saveChain = saveChain.then(saveAdminState).catch((err) => {
        lastError = err && err.message ? err.message : 'No se pudo sincronizar con Supabase.';
        console.error('[EMQ Supabase]', lastError);
      });
    }, 450);
  }

  // Intercepta solo cambios locales del panel autenticado, no datos de sesión ni otras claves.
  Storage.prototype.setItem = function (key, value) {
    nativeSetItem.call(this, key, value);
    if (this === global.localStorage && WATCHED.has(String(key))) scheduleAdminSave();
  };

  async function publicBootstrap() {
    if (!client) return { ok: false, disabled: true };
    const { data, error } = await client.rpc('emq_public_bootstrap');
    if (error) throw error;
    if (data && data.initialized) {
      if (Array.isArray(data.productos)) writeLocal(KEYS.productos, data.productos);
      if (Array.isArray(data.ventas_stock)) writeLocal(KEYS.ventas, data.ventas_stock);
      if (data.config && typeof data.config === 'object') writeLocal(KEYS.config, data.config);
      global.dispatchEvent(new CustomEvent('emq-cloud-ready', { detail: { initialized: true } }));
    }
    return { ok: true, data };
  }

  async function signIn(email, password) {
    if (!client) throw new Error('Configura primero la URL y la clave pública de Supabase.');
    const { data, error } = await client.auth.signInWithPassword({ email: String(email || '').trim(), password });
    if (error) throw error;
    currentEmail = data && data.user ? data.user.email || '' : String(email || '').trim();
    try {
      await loadAdminState();
      adminSync = true;
      await saveAdminState();
      return data;
    } catch (e) {
      adminSync = false;
      currentEmail = '';
      await client.auth.signOut();
      throw e;
    }
  }

  async function restoreAdmin() {
    if (!client) return false;
    const { data, error } = await client.auth.getSession();
    if (error || !data.session) return false;
    const { data: userData } = await client.auth.getUser();
    currentEmail = userData && userData.user ? userData.user.email || '' : '';
    try {
      await loadAdminState();
      adminSync = true;
      await saveAdminState();
      return true;
    } catch (e) {
      lastError = e.message || 'No se pudo cargar la información del panel.';
      await client.auth.signOut();
      return false;
    }
  }

  async function loadAdminState() {
    if (!client) throw new Error('Supabase no está configurado.');
    const { data, error } = await client.from('emq_app_state').select('payload').eq('id', 'principal').single();
    if (error) throw error;
    const p = data && data.payload ? data.payload : {};
    const existing = snapshot();

    cloudBaseline = {
      reservas: copyRows(p.reservas),
      ventas: copyRows(p.ventas),
      movimientos: copyRows(p.movimientos)
    };

    if (p.initialized) {
      writeLocal(KEYS.reservas, Array.isArray(p.reservas) ? p.reservas : []);
      writeLocal(KEYS.productos, Array.isArray(p.productos) ? p.productos : []);
      writeLocal(KEYS.ventas, Array.isArray(p.ventas) ? p.ventas : []);
      writeLocal(KEYS.movimientos, Array.isArray(p.movimientos) ? p.movimientos : []);
      if (p.config && typeof p.config === 'object') writeLocal(KEYS.config, p.config);
      else global.localStorage.removeItem(KEYS.config);
    } else {
      // Primera conexión: conserva los datos que ya existían en este equipo y agrega
      // las reservas online recibidas antes de que el dueño iniciara sesión.
      writeLocal(KEYS.reservas, mergeRows(p.reservas, existing.reservas));
      writeLocal(KEYS.ventas, mergeRows(p.ventas, existing.ventas));
      writeLocal(KEYS.movimientos, mergeRows(p.movimientos, existing.movimientos));
    }
  }


  async function flushPendingSave() {
    if (!client || !adminSync) return { ok: false, disabled: true };
    global.clearTimeout(saveTimer);
    saveTimer = null;
    const pending = saveChain.then(saveAdminState);
    saveChain = pending.catch((err) => {
      lastError = err && err.message ? err.message : 'No se pudo sincronizar con Supabase.';
      console.error('[EMQ Supabase]', lastError);
      return null;
    });
    return pending;
  }

  async function saveAdminState() {
    if (!client || !adminSync) return { ok: false, disabled: true };
    const { data: userData, error: userError } = await client.auth.getUser();
    if (userError || !userData.user) { adminSync = false; throw new Error('La sesión del administrador expiró. Vuelve a iniciar sesión.'); }
    currentEmail = userData.user.email || currentEmail;
    const revisionAtStart = localRevision;
    const fullPayload = snapshot();
    const baseline = cloudBaseline || { reservas: [], ventas: [], movimientos: [] };
    // Mandamos únicamente las filas que cambiaron y los IDs eliminados. Así, una reserva
    // que un cliente modificó mientras el panel estaba abierto no se restaura desde una copia vieja.
    const payload = {
      ...fullPayload,
      reservas: changedRows(fullPayload.reservas, baseline.reservas),
      ventas: changedRows(fullPayload.ventas, baseline.ventas),
      movimientos: changedRows(fullPayload.movimientos, baseline.movimientos),
      _deleted: {
        reservas: deletedRowIds(fullPayload.reservas, baseline.reservas),
        ventas: deletedRowIds(fullPayload.ventas, baseline.ventas),
        movimientos: deletedRowIds(fullPayload.movimientos, baseline.movimientos)
      }
    };
    const { data, error } = await client.rpc('emq_admin_save_state', { p_payload: payload });
    if (error) throw error;
    if (!data || data.ok !== true) throw new Error(data && data.error ? data.error : 'No se pudieron guardar los cambios en Supabase.');
    const saved = data.payload || fullPayload;
    cloudBaseline = {
      reservas: copyRows(saved.reservas),
      ventas: copyRows(saved.ventas),
      movimientos: copyRows(saved.movimientos)
    };
    // Si hubo otra edición mientras esperábamos la respuesta, no la sobrescribimos;
    // el siguiente guardado enviará esa diferencia contra la nueva línea base.
    if (localRevision === revisionAtStart) {
      writeLocal(KEYS.reservas, saved.reservas || []);
      writeLocal(KEYS.ventas, saved.ventas || []);
      writeLocal(KEYS.movimientos, saved.movimientos || []);
    }
    lastError = '';
    return { ok: true };
  }

  async function signOut() {
    adminSync = false;
    currentEmail = '';
    if (!client) return;
    const { error } = await client.auth.signOut();
    if (error) throw error;
  }

  async function updateCredentials(email, password) {
    if (!client) throw new Error('Supabase no está configurado.');
    const changes = { password };
    const current = await currentUser();
    if (email && current && email.trim().toLowerCase() !== current.toLowerCase()) changes.email = email.trim();
    const { data, error } = await client.auth.updateUser(changes);
    if (error) throw error;
    currentEmail = data && data.user ? data.user.email || currentEmail : (changes.email || currentEmail);
    return { ok: true, email: changes.email || current };
  }

  async function currentUser() {
    if (!client) return '';
    const { data } = await client.auth.getUser();
    return data && data.user ? data.user.email || '' : '';
  }

  async function createWorkReservation(record) {
    if (!client) return null;
    const { data, error } = await client.rpc('emq_create_work_reservation', { p_data: record });
    if (error) throw error;
    if (data && data.ok === false) throw new Error(data.error || 'No se pudo registrar la reserva.');
    return data;
  }

  async function createSaleReservation(record) {
    if (!client) return null;
    const { data, error } = await client.rpc('emq_create_sale_reservation', { p_data: record });
    if (error) throw error;
    if (data && data.ok === false) return { ok: false, error: data.error || 'No se pudo reservar el producto.' };
    return data;
  }

  async function lookupReservation(code, phone) {
    if (!client) return null;
    const { data, error } = await client.rpc('emq_lookup_reservation', {
      p_codigo: String(code || '').trim().toUpperCase(), p_telefono: String(phone || '')
    });
    if (error) throw error;
    return data || null;
  }

  async function updateMyReservation(code, phone, action, details) {
    if (!client) return null;
    const { data, error } = await client.rpc('emq_update_my_reservation', {
      p_codigo: String(code || '').trim().toUpperCase(), p_telefono: String(phone || ''),
      p_action: action, p_details: details || {}
    });
    if (error) throw error;
    return data || null;
  }

  async function uploadProductImage(file) {
    if (!client) throw new Error('Supabase no está configurado.');
    if (!file || !/^image\//.test(file.type)) throw new Error('Selecciona un archivo de imagen.');
    // Reutiliza la compresión que ya aplica el proyecto antes de subir a Storage.
    const compressed = await global.EMQ.fotoADataUrl(file, 1100, 0.78);
    const blob = await (await fetch(compressed)).blob();
    const path = 'productos/' + (global.crypto && crypto.randomUUID ? crypto.randomUUID() : Date.now() + '-' + Math.random().toString(36).slice(2)) + '.jpg';
    const { error } = await client.storage.from('emq-product-images').upload(path, blob, {
      contentType: 'image/jpeg', cacheControl: '31536000', upsert: false
    });
    if (error) throw error;
    return client.storage.from('emq-product-images').getPublicUrl(path).data.publicUrl;
  }

  const api = {
    configured: !!client,
    get userEmail() { return currentEmail; },
    get lastError() { return lastError; },
    async publicBootstrap() {
      try { return await publicBootstrap(); }
      catch (e) { lastError = e.message || 'No se pudo conectar con Supabase.'; console.error('[EMQ Supabase]', lastError); return { ok: false, error: lastError }; }
    },
    signIn, signOut, restoreAdmin, currentUser, updateCredentials,
    createWorkReservation, createSaleReservation, lookupReservation, updateMyReservation,
    uploadProductImage,
    async askCatalogAI(query) {
      if (!client) throw new Error('Configura Supabase para usar Gemini.');
      const { data, error } = await client.functions.invoke('catalog-assistant', {
        body: { query: String(query || '').trim().slice(0, 300) }
      });
      if (error) throw new Error(error.message || 'Error al consultar el asistente.');
      if (!data || data.ok !== true) throw new Error((data && data.error) || 'No se pudo consultar el catálogo.');
      return data;
    },
    async refreshAdmin() { if (adminSync) await flushPendingSave(); return loadAdminState(); },
    async flush() { return flushPendingSave(); },
    get adminSyncEnabled() { return adminSync; }
  };
  global.EMQCloud = api;

  if (client) {
    // Solo la tienda necesita la vista pública; el panel carga su estado privado tras Auth.
    if (!ADMIN_PAGE) publicBootstrap().catch((e) => { lastError = e.message || 'No se pudo conectar con Supabase.'; console.error('[EMQ Supabase]', lastError); });
    global.addEventListener('focus', async () => {
      if (adminSync) {
        try {
          await flushPendingSave();
          await loadAdminState();
          global.dispatchEvent(new Event('emq-cloud-admin-refresh'));
        } catch (e) { console.error('[EMQ Supabase]', e); }
      } else if (!ADMIN_PAGE) {
        publicBootstrap();
      }
    });
  } else {
    console.info('[EMQ] Supabase pendiente de configurar. La aplicación conserva el modo local.');
  }
})(window);
