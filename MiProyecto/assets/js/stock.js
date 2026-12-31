/* Base de datos de productos terminados — Estructuras Metálicas Quicaña
   Capa de datos compartida por la tienda (cliente/index.html) y el panel del dueño (admin/admin.html).

   Respaldo local: localStorage mantiene una copia para que la interfaz siga funcionando.
   En producción, supabase-client.js sincroniza el estado con Supabase y las reservas públicas
   pasan por funciones SQL transaccionales (ver database/supabase.sql).

   Tablas (claves de localStorage):
     emq_productos   productos terminados a la venta (con fotos y stock físico)
     emq_ventas      reservas de venta de productos terminados
     emq_stock_mov   historial de movimientos de stock (entradas, ventas, ajustes)

   Regla de stock:
     stock       = unidades físicas en el taller
     reservado   = unidades en reservas "Pendiente" o "Confirmada"
     disponible  = stock - reservado   (lo que ve el cliente)
     Al marcar una reserva como "Entregada" se descuenta del stock físico.
     Si se cancela o se revierte, las unidades vuelven a estar disponibles. */
(function (global) {
  'use strict';

  const ADMIN_PAGE = /\/admin(?:\/|$|\.html$)/i.test(window.location.pathname || '');
  const PUBLIC_CACHE = !!(global.EMQCloud && global.EMQCloud.configured && !ADMIN_PAGE);
  const KEY_PROD = PUBLIC_CACHE ? 'emq_public_productos' : 'emq_productos';
  const KEY_VENTAS = PUBLIC_CACHE ? 'emq_public_ventas' : 'emq_ventas';
  const KEY_MOV = PUBLIC_CACHE ? 'emq_public_stock_mov' : 'emq_stock_mov';
  const KEY_RES_SYNC = PUBLIC_CACHE ? 'emq_public_reservas' : 'emq_reservas';
  const KEY_CFG_SYNC = PUBLIC_CACHE ? 'emq_public_config' : 'emq_config';

  const ESTADOS_VENTA = ['Pendiente', 'Confirmada', 'Entregada', 'Cancelada'];
  const ESTADOS_RETIENEN = ['Pendiente', 'Confirmada'];
  const POCO_STOCK = 2; // "Últimas unidades" cuando quedan 2 o menos

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /* ---------- almacenamiento ---------- */
  const raw = {
    get(k) { try { const v = localStorage.getItem(k); return v === null ? null : JSON.parse(v); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } }
  };
  const list = (k) => { const v = raw.get(k); return Array.isArray(v) ? v : []; };
  const uid = (p) => p + '-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

  /* ---------- productos de ejemplo (editable desde el panel) ---------- */
  function seed() {
    const mk = (id, nombre, categoria, descripcion, medidas, stock, fotos) => ({
      id, nombre, categoria, descripcion, medidas, precio: null, stock, activo: true, ejemplo: true,
      creado: new Date().toISOString(), fotos
    });
    const p = '../assets/imagenes-proyectos/';
    return [
      mk('p-estanteria', 'Estantería metálica con repisas de madera', 'Estructuras',
        'Estructura en tubo negro con repisas de madera y barra para colgar. Lista para entrega.', 'Consultar medidas', 3,
        ['estanteria-1', 'estanteria-2', 'estanteria-3', 'estanteria-4', 'estanteria-5', 'estanteria-6', 'estanteria-7', 'estanteria-modelos'].map((n) => ({ src: p + n + '.jpg' }))),
      mk('p-puerta-madera', 'Puerta metálica acabado madera', 'Puertas y portones',
        'Puerta de plancha con acabado imitación madera.', 'Consultar medidas', 2,
        ['puerta-madera-1', 'puerta-madera-2', 'puerta-madera-3'].map((n) => ({ src: p + n + '.jpg' }))),
      mk('p-puerta-reja', 'Puerta y reja de seguridad (rojo)', 'Rejas',
        'Puerta y reja de ventana pintadas en rojo.', 'Consultar medidas', 1,
        [{ src: p + 'puerta-reja.jpg' }]),
      mk('p-porton-galv', 'Portón de plancha galvanizada', 'Puertas y portones',
        'Portón con plancha galvanizada, fabricado a medida.', 'Consultar medidas', 1,
        [{ type: 'video', src: p + 'porton-galv-video.mp4', poster: p + 'porton-galv-video.jpg' }, { src: p + 'porton-galv-1.jpg' }, { src: p + 'porton-galv-2.jpg' }])
    ];
  }

  /* Migración: versiones anteriores guardaban rutas 'img/proyectos/...' */
  function migrarRutas() {
    const arr = raw.get(KEY_PROD);
    if (!Array.isArray(arr)) return;
    let cambio = false;
    arr.forEach((p) => (p.fotos || []).forEach((f) => ['src', 'poster'].forEach((k) => {
      if (typeof f[k] === 'string' && f[k].startsWith('img/proyectos/')) { f[k] = '../assets/imagenes-proyectos/' + f[k].slice(14); cambio = true; }
    })));
    if (cambio) raw.set(KEY_PROD, arr);
  }

  function init() {
    migrarRutas();
    if (raw.get(KEY_PROD) === null) {
      const prods = seed();
      raw.set(KEY_PROD, prods);
      raw.set(KEY_MOV, prods.map((x) => ({
        id: uid('m'), fecha: new Date().toISOString(), productoId: x.id, productoNombre: x.nombre,
        tipo: 'Inicial', cant: x.stock, stockFinal: x.stock, nota: 'Stock inicial de ejemplo'
      })));
    }
  }

  /* ---------- lectura ---------- */
  const productos = () => list(KEY_PROD);
  const ventas = () => list(KEY_VENTAS);

  /* Separación: tipo 'catalogo' = modelos a medida (varias medidas y precios, sin stock).
     Cualquier otro registro es un producto terminado en venta (con stock). */
  const catalogo = () => productos().filter((p) => p.tipo === 'catalogo');
  const enVenta = () => productos().filter((p) => p.tipo !== 'catalogo');

  /* Convierte una sola vez los datos antiguos, donde ambas cosas estaban mezcladas. */
  function migrarCatalogo() {
    if (PUBLIC_CACHE) return; // en la nube solo migra el panel del dueño
    const arr = productos();
    if (!arr.length || arr.some((p) => p.tipo === 'catalogo' || p.catMigrado)) return;
    const origen = arr.filter((p) => Array.isArray(p.variantes) && p.variantes.length);
    const esPuerta = (p) => /puerta/i.test(String(p.nombre || ''));
    if (!origen.some(esPuerta)) {
      const puerta = arr.find((p) => p.activo !== false && esPuerta(p));
      if (puerta) origen.push(puerta);
    }
    const copias = origen.map((p) => ({
      id: 'cat-' + p.id, tipo: 'catalogo', nombre: p.nombre, categoria: p.categoria, descripcion: p.descripcion || '',
      variantes: (p.variantes || []).map((v) => ({ ...v })), fotos: (p.fotos || []).map((x) => ({ ...x })),
      activo: p.activo !== false, stock: 0, precio: null, creado: new Date().toISOString()
    }));
    arr.forEach((p) => { delete p.variantes; p.catMigrado = true; });
    saveProductos(copias.concat(arr));
  }
  const movimientos = () => list(KEY_MOV);

  function reservado(productoId, ventasList) {
    return (ventasList || ventas())
      .filter((v) => v.productoId === productoId && ESTADOS_RETIENEN.includes(v.estado))
      .reduce((n, v) => n + (Number(v.cantidad) || 0), 0);
  }

  /* Resumen de stock de un producto: lo que ven cliente y administrador. */
  function info(prod, ventasList) {
    const stock = Math.max(0, parseInt(prod.stock, 10) || 0);
    const res = reservado(prod.id, ventasList);
    const disponible = Math.max(0, stock - res);
    const estado = disponible === 0 ? 'agotado' : disponible <= POCO_STOCK ? 'ultimas' : 'disponible';
    const etiqueta = estado === 'agotado'
      ? (res > 0 ? 'Reservado' : 'Agotado')
      : estado === 'ultimas'
        ? (disponible === 1 ? 'Última unidad' : `Últimas ${disponible} unidades`)
        : `${disponible} disponibles`;
    return { stock, reservado: res, disponible, estado, etiqueta };
  }

  /* ---------- escritura ---------- */
  function saveProductos(arr) { return raw.set(KEY_PROD, arr); }
  function saveVentas(arr) { return raw.set(KEY_VENTAS, arr); }

  function logMov(prod, tipo, cant, stockFinal, nota) {
    const mov = movimientos();
    mov.push({ id: uid('m'), fecha: new Date().toISOString(), productoId: prod.id, productoNombre: prod.nombre, tipo, cant, stockFinal, nota: nota || '' });
    raw.set(KEY_MOV, mov.slice(-400)); // se conservan los últimos 400 movimientos
  }

  /* Cambia el stock físico (delta positivo = entrada, negativo = salida/ajuste). */
  function ajustarStock(productoId, delta, tipo, nota) {
    const arr = productos();
    const p = arr.find((x) => x.id === productoId);
    if (!p) return { ok: false, error: 'Producto no encontrado.' };
    const nuevo = (parseInt(p.stock, 10) || 0) + delta;
    if (nuevo < 0) return { ok: false, error: 'El stock no puede ser negativo.' };
    p.stock = nuevo;
    if (!saveProductos(arr)) return { ok: false, error: 'No se pudo guardar (almacenamiento lleno).' };
    logMov(p, tipo || (delta >= 0 ? 'Entrada' : 'Ajuste'), delta, nuevo, nota);
    return { ok: true, producto: p };
  }

  function nextCodigo(list_) {
    const n = Math.max(0, ...list_.map((v) => parseInt(String(v.codigo).replace(/\D/g, ''), 10) || 0)) + 1;
    return 'VTA-' + String(n).padStart(4, '0');
  }

  /* Crea una reserva de venta validando contra el stock disponible ACTUAL. */
  function crearVenta(d) {
    const prods = productos(), vs = ventas();
    const p = prods.find((x) => x.id === d.productoId);
    if (!p || !p.activo || p.tipo === 'catalogo') return { ok: false, error: 'Este producto ya no está disponible.' };
    const cant = parseInt(d.cantidad, 10);
    if (!Number.isInteger(cant) || cant < 1) return { ok: false, error: 'Indica una cantidad válida.' };
    const inf = info(p, vs);
    if (cant > inf.disponible) {
      return { ok: false, error: inf.disponible === 0 ? 'Este producto se agotó mientras reservabas.' : `Solo quedan ${inf.disponible} unidad(es) disponibles.`, disponible: inf.disponible };
    }
    if (!d.fechaEntrega) return { ok: false, error: 'Elige el día de recojo o entrega.' };
    if (global.EMQ && global.EMQ.fechaValida) {
      const fv = global.EMQ.fechaValida(d.fechaEntrega);
      if (!fv.ok) return { ok: false, error: fv.error };
    }
    const ahora = new Date().toISOString();
    const venta = {
      id: uid('v'), codigo: nextCodigo(vs), fecha: ahora,
      productoId: p.id, productoNombre: p.nombre, cantidad: cant, precioUnit: p.precio,
      cliente: d.cliente, telefono: d.telefono, direccion: d.direccion || '',
      entrega: d.entrega, fechaEntrega: d.fechaEntrega, franja: d.franja || '',
      costoEntrega: d.costoEntrega === undefined ? null : d.costoEntrega,
      pago: d.pago, metodoId: d.metodoId || '', metodoNombre: d.metodoNombre || '', adelanto: !!d.adelanto,
      comprobante: d.comprobante || '', pagado: false, estado: 'Pendiente', notas: '', descontado: false,
      historial: [{ fecha: ahora, accion: 'Creada', detalle: 'Reserva hecha por el cliente', por: 'cliente' }]
    };
    vs.push(venta);
    if (!saveVentas(vs)) return { ok: false, error: 'No se pudo guardar la reserva en este navegador.' };
    return { ok: true, venta };
  }

  /* Cambia el estado de una venta aplicando la regla de stock. */
  function setEstadoVenta(id, estado, opts) {
    opts = opts || {};
    if (!ESTADOS_VENTA.includes(estado)) return { ok: false, error: 'Estado no válido.' };
    const vs = ventas(), v = vs.find((x) => x.id === id);
    if (!v) return { ok: false, error: 'Reserva no encontrada.' };
    const anterior = v.estado;
    const prods = productos(), p = prods.find((x) => x.id === v.productoId);
    const cant = Number(v.cantidad) || 0;

    if (estado === 'Entregada' && !v.descontado) {
      if (p) {
        p.stock = Math.max(0, (parseInt(p.stock, 10) || 0) - cant);
        saveProductos(prods);
        logMov(p, 'Venta', -cant, p.stock, 'Entrega ' + v.codigo);
      }
      v.descontado = true;
    } else if (estado !== 'Entregada' && v.descontado) {
      if (p) {
        p.stock = (parseInt(p.stock, 10) || 0) + cant;
        saveProductos(prods);
        logMov(p, 'Devolución', cant, p.stock, 'Reserva ' + v.codigo + ' pasó a ' + estado);
      }
      v.descontado = false;
    }
    v.estado = estado;
    if (anterior !== estado) {
      (v.historial = v.historial || []).push({
        fecha: new Date().toISOString(), accion: estado === 'Cancelada' ? 'Cancelada' : 'Estado',
        detalle: anterior + ' → ' + estado + (opts.motivo ? ' · Motivo: ' + opts.motivo : ''), por: opts.por || 'admin'
      });
    }
    saveVentas(vs);
    return { ok: true, venta: v };
  }

  /* Reduce una foto del celular/cámara para que quepa en el almacenamiento local. */
  function fotoADataUrl(file, maxLado = 900, calidad = 0.74) {
    return new Promise((resolve, reject) => {
      if (!file || !/^image\//.test(file.type)) return reject(new Error('El archivo no es una imagen.'));
      const rd = new FileReader();
      rd.onerror = () => reject(new Error('No se pudo leer la imagen.'));
      rd.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('No se pudo abrir la imagen.'));
        img.onload = () => {
          const k = Math.min(1, maxLado / Math.max(img.width, img.height));
          const c = document.createElement('canvas');
          c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
          c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
          resolve(c.toDataURL('image/jpeg', calidad));
        };
        img.src = rd.result;
      };
      rd.readAsDataURL(file);
    });
  }

  /* Avisa cuando otra pestaña (por ejemplo el panel del dueño) cambia los datos. */
  function onChange(cb) {
    window.addEventListener('storage', (e) => {
      if ([KEY_PROD, KEY_VENTAS, KEY_MOV, KEY_RES_SYNC, KEY_CFG_SYNC].includes(e.key)) cb(e.key);
    });
  }

  const money = (n) => 'S/ ' + Number(n).toLocaleString('es-PE', { minimumFractionDigits: Number.isInteger(Number(n)) ? 0 : 2, maximumFractionDigits: 2 });

  global.EMQ = {
    KEY_PROD, KEY_VENTAS, KEY_MOV, ESTADOS_VENTA, ESTADOS_RETIENEN, POCO_STOCK,
    esc, uid, money, init, productos, catalogo, enVenta, migrarCatalogo, ventas, movimientos, saveProductos, saveVentas,
    reservado, info, ajustarStock, logMov, crearVenta, setEstadoVenta, fotoADataUrl, onChange, seed
  };
  init();
})(window);
