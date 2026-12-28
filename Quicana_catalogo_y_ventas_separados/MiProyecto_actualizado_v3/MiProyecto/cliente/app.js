// Número oficial de WhatsApp (código de país + número, sin espacios ni +)
const WHATSAPP_NUMBER = '51944774182';
const catalogEsc = value => String(value ?? '').replace(/[&<>\"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','\"':'&quot;',"'":'&#39;'}[ch]));

// Catálogo público: modelos a medida que el dueño registra en la pestaña «Catálogo».
function buildCatalog() {
  if (!window.EMQ || typeof EMQ.productos !== 'function') return [];
  EMQ.migrarCatalogo();
  let source = EMQ.catalogo().filter(p => p.activo !== false);
  // Nube aún sin separar (el dueño no ha abierto el panel nuevo): se muestra la puerta como antes.
  if (!EMQ.productos().some(p => p.tipo === 'catalogo' || p.catMigrado)) {
    source = EMQ.productos().filter(p => p.activo !== false && /puerta/i.test(String(p.nombre || ''))).slice(0, 1);
  }
  return source.map((p, i) => ({
    id: i + 1, sourceId: p.id, name: p.nombre,
    category: 'puertas', catLabel: p.categoria || 'A medida',
    img: (p.fotos && p.fotos[0] && p.fotos[0].src) || '../assets/img/puerta.jpg',
    variants: Array.isArray(p.variantes) ? p.variantes : [],
    description: p.descripcion || ''
  }));
}
let products = buildCatalog();
let selectedVariant = null;

function refreshCatalogFromCloud() {
  products = buildCatalog();
  selectedIds = []; selectedVariant = null;
  renderCatalog(); renderSelectedChips();
}

let selectedIds = [];
let currentFilter = 'todos';

const catalogGrid = document.getElementById('catalogGrid');
const selectedChips = document.getElementById('selectedChips');
const mobileBar = document.getElementById('mobileBar');
const mobileCount = document.getElementById('mobileCount');
const panelReserva = document.getElementById('panelReserva');

// Observador para animaciones al hacer scroll
const revealObserver = new IntersectionObserver((entries) => {
  entries.forEach(entry => {
    if (entry.isIntersecting) {
      entry.target.classList.add('in-view');
      revealObserver.unobserve(entry.target);
    }
  });
}, { threshold: 0.1 });

function observeReveals(scope = document) {
  scope.querySelectorAll('.reveal:not(.in-view)').forEach(el => revealObserver.observe(el));
}

// Renderizar catálogo
function renderCatalog() {
  const filtered = currentFilter === 'todos'
    ? products
    : products.filter(p => p.category === currentFilter);

  catalogGrid.innerHTML = filtered.map((p, index) => {
    const isSelected = selectedIds.includes(p.id);
    return `
      <article class="product-card reveal ${isSelected ? 'selected' : ''}" style="transition-delay: ${(index % 3) * 65}ms" data-id="${p.id}" tabindex="0" aria-label="${catalogEsc(p.name)}. ${isSelected ? 'Seleccionado' : 'No seleccionado'}">
        <div class="product-img">
          <img src="${p.img}" alt="${catalogEsc(p.name)}" loading="lazy">
          <button type="button" class="catalog-zoom" data-zoom-id="${p.id}" aria-label="Ampliar imagen de ${catalogEsc(p.name)}" title="Ampliar imagen">
            <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8"></circle><path d="m16 16 5 5M10.8 7.5v6.6M7.5 10.8h6.6"></path></svg>
          </button>
          <span class="cat-pill">${p.catLabel}</span>
          <span class="check-badge" aria-hidden="true">&#10003;</span>
        </div>
        <div class="product-body">
          <h3 class="product-name">${catalogEsc(p.name)}</h3>
          ${p.description ? `<p class="product-hint">${catalogEsc(p.description)}</p>` : ''}
          <label class="variant-label" for="variant-${p.id}">Selecciona una medida</label>
          <select class="form-control door-variant-select" id="variant-${p.id}" aria-label="Medida de ${catalogEsc(p.name)}">
            <option value="">${p.variants.length ? 'Elige una medida' : 'Medidas por configurar'}</option>
            ${p.variants.map((v, i) => `<option value="${i}" ${isSelected && selectedVariant && selectedVariant.medida === v.medida ? 'selected' : ''}>${catalogEsc(v.medida)} — S/ ${Number(v.precio).toFixed(2)}</option>`).join('')}
          </select>
          <span class="product-hint">${isSelected ? 'Agregado a tu reserva' : 'Selecciona una medida para reservar'}</span>
        </div>
      </article>
    `;
  }).join('');

  observeReveals(catalogGrid);

  catalogGrid.querySelectorAll('.product-card').forEach(card => {
    const id = Number(card.dataset.id);
    const select = card.querySelector('.door-variant-select');
    const choose = () => { if (select.value !== '') applyVariant(id, Number(select.value)); };
    select.addEventListener('change', choose);
    card.addEventListener('click', (e) => {
      if (e.target.closest('.catalog-zoom') || e.target.closest('.door-variant-select')) return;
      choose();
    });
    card.addEventListener('keydown', (e) => {
      if (e.target.closest('.catalog-zoom') || e.target.closest('.door-variant-select')) return;
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      if (selectedIds.includes(id)) toggleProduct(id);
      else if (select.value !== '') choose();
      else select.focus();
    });
  });
  catalogGrid.querySelectorAll('.catalog-zoom').forEach(button => {
    button.addEventListener('click', (e) => {
      e.preventDefault(); e.stopPropagation();
      openCatalogImage(Number(button.dataset.zoomId));
    });
  });
}

function applyVariant(id, index) {
  const product = products.find(p => p.id === id);
  const variant = product && product.variants[index];
  if (!variant) return;
  selectedVariant = { medida: variant.medida, precio: Number(variant.precio) };
  selectedIds = [product.id];
  const parts = String(variant.medida).match(/[0-9]+(?:[.,][0-9]+)?/g) || [];
  const unit = /\bm\b|metros?/i.test(variant.medida) ? 'm' : 'cm';
  const ancho = document.getElementById('medAncho');
  const alto = document.getElementById('medAlto');
  const unitSelect = document.getElementById('unitSelect');
  if (ancho && parts[0]) ancho.value = parts[0].replace(',', '.');
  if (alto && parts[1]) alto.value = parts[1].replace(',', '.');
  if (unitSelect) unitSelect.value = unit;
  renderCatalog(); renderSelectedChips();
  const priceNote = document.getElementById('selectedVariantPrice');
  if (priceNote) priceNote.textContent = `Medida: ${variant.medida} · Precio referencial: S/ ${selectedVariant.precio.toFixed(2)}`;
}

function toggleProduct(id) {
  if (selectedIds.includes(id)) {
    selectedIds = selectedIds.filter(item => item !== id);
    selectedVariant = null;
    const note = document.getElementById('selectedVariantPrice');
    if (note) note.textContent = '';
  } else {
    selectedIds.push(id);
  }
  renderCatalog();
  renderSelectedChips();
}

function renderSelectedChips() {
  const errorProducts = document.getElementById('errorProducts');
  if (selectedIds.length === 0) {
    selectedChips.innerHTML = '<span class="empty-chips">Ningún producto seleccionado</span>';
    mobileBar.classList.remove('visible');
    return;
  }

  errorProducts.classList.remove('visible');
  selectedChips.innerHTML = selectedIds.map(id => {
    const prod = products.find(p => p.id === id);
    if (!prod) return '';
    return `
      <span class="chip">
        <img class="chip-thumb" src="${prod.img}" alt="" loading="lazy">
        <span class="chip-name">${catalogEsc(prod.name)}</span>
        <button type="button" onclick="toggleProduct(${id})" aria-label="Quitar ${catalogEsc(prod.name)}" title="Quitar de la reserva">&times;</button>
      </span>
    `;
  }).join('');

  mobileCount.textContent = selectedIds.length === 1 ? '1 producto seleccionado' : `${selectedIds.length} productos seleccionados`;
  mobileBar.classList.add('visible');
}

// Filtros de categoría
document.querySelectorAll('.filter-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.filter-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    currentFilter = btn.dataset.filter;
    renderCatalog();
  });
});

// Opción Personalizado
const checkPersonalizado = document.getElementById('checkPersonalizado');
const boxPersonalizado = document.getElementById('boxPersonalizado');
const descPersonalizado = document.getElementById('descPersonalizado');

checkPersonalizado.addEventListener('change', () => {
  boxPersonalizado.style.display = checkPersonalizado.checked ? 'block' : 'none';
  if (!checkPersonalizado.checked) {
    descPersonalizado.value = '';
  } else {
    document.getElementById('errorProducts').classList.remove('visible');
  }
});

// Recojo/entrega y forma de pago (componentes compartidos con la venta de productos terminados)
const wkEntrega = Checkout.entrega(document.getElementById('wkEntrega'), 'wk', { required: false });
const wkPago = Checkout.pago(document.getElementById('wkPago'), 'wk', { cashLabel: 'Cotizar primero por WhatsApp' });
window.addEventListener('emq-cloud-ready', () => { wkEntrega.refresh(); wkPago.refresh(); });

// Panel móvil
document.getElementById('openMobilePanel').addEventListener('click', () => {
  panelReserva.classList.add('mobile-open');
});
document.getElementById('closeMobilePanel').addEventListener('click', () => {
  panelReserva.classList.remove('mobile-open');
});
document.getElementById('heroReserveBtn').addEventListener('click', () => {
  if (window.innerWidth <= 980) {
    panelReserva.classList.add('mobile-open');
  }
});

// Envío del formulario y WhatsApp
const reservationForm = document.getElementById('reservationForm');
const confirmModal = document.getElementById('confirmModal');
const confirmCode = document.getElementById('confirmCode');
const whatsappSendBtn = document.getElementById('whatsappSendBtn');

reservationForm.addEventListener('submit', async (e) => {
  e.preventDefault();

  const name = document.getElementById('clientName').value.trim();
  const phone = document.getElementById('clientPhone').value.trim();
  const phoneDigits = phone.replace(/\D/g, '');
  const address = document.getElementById('clientAddress').value.trim();
  const unit = document.getElementById('unitSelect').value;
  const ancho = document.getElementById('medAncho').value;
  const alto = document.getElementById('medAlto').value;
  const fondo = document.getElementById('medFondo').value;

  let valid = true;

  if (selectedIds.length === 0 && !checkPersonalizado.checked) {
    document.getElementById('errorProducts').classList.add('visible');
    valid = false;
  } else {
    document.getElementById('errorProducts').classList.remove('visible');
  }

  if (!name) {
    document.getElementById('errorName').classList.add('visible');
    valid = false;
  } else {
    document.getElementById('errorName').classList.remove('visible');
  }

  if (phoneDigits.length < 7 || phoneDigits.length > 15) {
    document.getElementById('errorPhone').classList.add('visible');
    valid = false;
  } else {
    document.getElementById('errorPhone').classList.remove('visible');
  }

  // El formulario usa novalidate para mostrar mensajes propios; validamos
  // también aquí que las medidas sean números finitos y no negativos.
  const measurementInputs = [
    document.getElementById('medAncho'),
    document.getElementById('medAlto'),
    document.getElementById('medFondo')
  ];
  const invalidMeasurement = measurementInputs.some((input) => {
    if (input.value.trim() === '') return false;
    const value = Number(input.value);
    return !Number.isFinite(value) || value < 0;
  });
  document.getElementById('errorMeasurements').classList.toggle('visible', invalidMeasurement);
  if (invalidMeasurement) valid = false;

  if (wkEntrega.validate(address)) valid = false;

  if (!valid) {
    const bad = document.querySelector('#reservationForm .error-msg.visible');
    if (bad) bad.scrollIntoView({ block: 'center', behavior: 'smooth' });
    return;
  }

  const ent = wkEntrega.values(), pg = wkPago.values();
  let comprobante = '';
  try { comprobante = await wkPago.comprobante(); } catch (err) {
    Checkout.aviso('No se pudo leer la captura del pago; envíala por WhatsApp.');
  }
  const ahora = new Date();
  const cuando = ahora.toLocaleString('es-PE', { dateStyle: 'medium', timeStyle: 'short' });
  const quedia = ent.fecha ? EMQ.fmtFecha(ent.fecha, true) + (ent.franja ? ' · ' + ent.franja : '') : 'Por definir con el taller';
  const costoTxt = ent.tipo === 'Entrega a domicilio' ? (ent.costo === null ? 'Costo adicional por confirmar' : '+ ' + EMQ.money(ent.costo)) : 'Sin costo';

  const selectedProducts = selectedIds
    .map(id => products.find(p => p.id === id))
    .filter(Boolean);
  const selectedNames = selectedProducts.map(p => p.name);
  const selectedDetails = selectedProducts.map(p => ({
    id: p.id,
    nombre: p.name,
    imagen: p.img,
    medidaSeleccionada: selectedVariant ? selectedVariant.medida : '',
    precioMedida: selectedVariant ? selectedVariant.precio : null
  }));
  const medidasTexto = selectedVariant ? selectedVariant.medida : ((ancho || alto || fondo)
    ? `${ancho || '-'} x ${alto || '-'}${fondo ? ' x ' + fondo : ''} ${unit}` : 'Por definir');
  const metText = medidasTexto === 'Por definir' ? '' : medidasTexto;
  const record = {
    id: 'r-' + Date.now(), fecha: ahora.toISOString(),
    cliente: name, telefono: phone, direccion: address,
    productos: selectedNames,
    productosDetalle: selectedDetails,
    personalizado: checkPersonalizado.checked,
    descripcion: checkPersonalizado.checked ? descPersonalizado.value.trim() : '',
    medidas: metText, pago: pg.adelanto ? 'adelanto' : 'cotizacion', metodoId: pg.metodoId, metodoNombre: pg.metodoNombre,
    comprobante, pagado: false,
    entrega: ent.tipo, fechaEntrega: ent.fecha, franja: ent.franja, costoEntrega: ent.costo,
    prioridad: 'Media', estado: 'Pendiente', notas: '',
    historial: [{ fecha: ahora.toISOString(), accion: 'Creada', detalle: 'Reserva hecha por el cliente', por: 'cliente' }]
  };
  let code = '';
  if (window.EMQCloud && EMQCloud.configured) {
    try {
      const saved = await EMQCloud.createWorkReservation(record);
      if (!saved || !saved.record || !saved.record.codigo) throw new Error('Supabase no devolvió el código de reserva.');
      Object.assign(record, saved.record);
      code = record.codigo;
    } catch (err) {
      Checkout.aviso('No se pudo guardar tu reserva en Supabase: ' + (err.message || 'Comprueba la conexión e inténtalo otra vez.'));
      return;
    }
  } else {
    // Respaldo local mientras se termina de configurar Supabase.
    let stored = [];
    try { stored = JSON.parse(localStorage.getItem(EMQ.KEY_RES) || '[]'); } catch (err) { stored = []; }
    if (!Array.isArray(stored)) stored = [];
    const nextNum = Math.max(0, ...stored.map(r => parseInt(String(r.codigo).replace(/\D/g, ''), 10) || 0)) + 1;
    code = 'EMQ-' + String(nextNum).padStart(4, '0');
    record.codigo = code;
  }

  const textoPersonalizado = checkPersonalizado.checked
    ? `\n*Trabajo Personalizado:* ${descPersonalizado.value.trim() || 'Sí (detalles por WhatsApp)'}`
    : '';
  const mensaje =
    `Hola *ESTRUCTURAS METÁLICAS QUICAÑA*, quiero realizar una reserva:\n` +
    `*Código:* ${code}\n` +
    `*Reservado:* ${cuando}\n` +
    `*Cliente:* ${name}\n` +
    `*Celular:* ${phone}\n` +
    `*Dirección:* ${address || 'No especificada'}\n` +
    `*Productos:* ${selectedNames.length ? selectedNames.join(', ') : 'Solo trabajo personalizado'}` +
    `${textoPersonalizado}\n` +
    `*Medidas:* ${medidasTexto}\n` +
    `*${ent.tipo}:* ${quedia} (${costoTxt})\n` +
    `*Modalidad:* ${pg.texto}${comprobante ? ' (captura adjunta en mi reserva; la envío por aquí)' : ''}`;

  try {
    let stored = JSON.parse(localStorage.getItem(EMQ.KEY_RES) || '[]');
    if (!Array.isArray(stored)) stored = [];
    if (!stored.some(r => r.id === record.id)) stored.push(record);
    localStorage.setItem(EMQ.KEY_RES, JSON.stringify(stored));
    if (window.EMQCloud && EMQCloud.configured) localStorage.setItem('emq_cloud_notify', String(Date.now()));
    EMQ.recordarMia(code);
  } catch (err) { /* la reserva ya está guardada en Supabase */ }

  confirmCode.textContent = code;
  document.getElementById('confirmSummary').innerHTML =
    [['Reservado el', cuando], [ent.tipo, quedia], ['Costo de entrega', costoTxt], ['Pago', pg.texto]]
      .map(([k, x]) => `<div><span>${k}</span><b>${x.replace(/[&<>]/g, '')}</b></div>`).join('');
  reservationForm.reset(); wkEntrega.reset(); wkPago.reset();
  selectedIds = []; selectedVariant = null; renderCatalog(); renderSelectedChips();
  boxPersonalizado.style.display = 'none';
  whatsappSendBtn.href = `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(mensaje)}`;
  confirmModal.classList.add('open');
  panelReserva.classList.remove('mobile-open');
});

document.getElementById('closeConfirmModal').addEventListener('click', () => {
  confirmModal.classList.remove('open');
});

// Barra de progreso y estado del header al hacer scroll
const scrollProgress = document.getElementById('scrollProgress');
const siteHeader = document.getElementById('siteHeader');

window.addEventListener('scroll', () => {
  const scrollTop = window.scrollY;
  const docHeight = document.documentElement.scrollHeight - window.innerHeight;
  const percent = docHeight > 0 ? (scrollTop / docHeight) * 100 : 0;

  if (scrollProgress) scrollProgress.style.width = percent + '%';
  if (siteHeader) siteHeader.classList.toggle('scrolled', scrollTop > 24);
}, { passive: true });

// ---------- Proyectos terminados ----------
// Visor del catálogo: amplía la foto sin seleccionar ni quitar el producto de la reserva.
const catalogViewer = document.getElementById('catalogImageViewer');
const catalogViewerImage = document.getElementById('catalogViewerImage');
const catalogViewerTitle = document.getElementById('catalogViewerTitle');
const catalogViewerCount = document.getElementById('catalogViewerCount');
let catalogViewerItems = [], catalogViewerIndex = 0, catalogViewerOpener = null, catalogTouchX = null;
function paintCatalogViewer() {
  const item = catalogViewerItems[catalogViewerIndex];
  if (!item) return;
  catalogViewerImage.src = item.img;
  catalogViewerImage.alt = item.name;
  catalogViewerTitle.textContent = item.name;
  catalogViewerCount.textContent = `${catalogViewerIndex + 1} / ${catalogViewerItems.length}`;
  const multiple = catalogViewerItems.length > 1;
  document.getElementById('catalogViewerPrev').hidden = !multiple;
  document.getElementById('catalogViewerNext').hidden = !multiple;
  const next = catalogViewerItems[(catalogViewerIndex + 1) % catalogViewerItems.length];
  if (next && next.img) new Image().src = next.img;
}
function openCatalogImage(id) {
  catalogViewerItems = (currentFilter === 'todos' ? products : products.filter(p => p.category === currentFilter));
  catalogViewerIndex = catalogViewerItems.findIndex(p => p.id === id);
  if (catalogViewerIndex < 0) return;
  catalogViewerOpener = document.activeElement;
  catalogViewer.hidden = false;
  document.body.style.overflow = 'hidden';
  paintCatalogViewer();
  document.getElementById('catalogViewerClose').focus();
}
function closeCatalogImage() {
  catalogViewer.hidden = true;
  catalogViewerImage.removeAttribute('src');
  document.body.style.overflow = '';
  if (catalogViewerOpener && catalogViewerOpener.focus) catalogViewerOpener.focus();
}
function stepCatalogImage(dir) {
  if (!catalogViewerItems.length) return;
  catalogViewerIndex = (catalogViewerIndex + dir + catalogViewerItems.length) % catalogViewerItems.length;
  paintCatalogViewer();
}
document.getElementById('catalogViewerClose').addEventListener('click', closeCatalogImage);
document.getElementById('catalogViewerPrev').addEventListener('click', () => stepCatalogImage(-1));
document.getElementById('catalogViewerNext').addEventListener('click', () => stepCatalogImage(1));
catalogViewer.addEventListener('click', e => { if (e.target === catalogViewer) closeCatalogImage(); });
document.addEventListener('keydown', e => {
  if (catalogViewer.hidden) return;
  if (e.key === 'Escape') { e.preventDefault(); closeCatalogImage(); }
  else if (e.key === 'ArrowLeft') { e.preventDefault(); stepCatalogImage(-1); }
  else if (e.key === 'ArrowRight') { e.preventDefault(); stepCatalogImage(1); }
});
catalogViewer.addEventListener('touchstart', e => { catalogTouchX = e.touches[0].clientX; }, { passive: true });
catalogViewer.addEventListener('touchend', e => {
  if (catalogTouchX === null) return;
  const dx = e.changedTouches[0].clientX - catalogTouchX;
  if (Math.abs(dx) > 50 && catalogViewerItems.length > 1) stepCatalogImage(dx < 0 ? 1 : -1);
  catalogTouchX = null;
}, { passive: true });

const projects = [
  {
    title: 'Estantería metálica con repisas de madera',
    tag: 'Estructuras', featured: true,
    desc: 'Estructura en tubo negro con repisas y barra para colgar, fabricada a medida.',
    media: [
      { src: '../assets/imagenes-proyectos/estanteria-1.jpg' }, { src: '../assets/imagenes-proyectos/estanteria-2.jpg' },
      { src: '../assets/imagenes-proyectos/estanteria-3.jpg' }, { src: '../assets/imagenes-proyectos/estanteria-4.jpg' },
      { src: '../assets/imagenes-proyectos/estanteria-5.jpg' }, { src: '../assets/imagenes-proyectos/estanteria-6.jpg' },
      { src: '../assets/imagenes-proyectos/estanteria-7.jpg' }, { src: '../assets/imagenes-proyectos/estanteria-modelos.jpg' }
    ]
  },
  {
    title: 'Puerta metálica con acabado madera',
    tag: 'Puertas y portones',
    desc: 'Puerta de plancha con acabado imitación madera.',
    media: [
      { src: '../assets/imagenes-proyectos/puerta-madera-1.jpg' }, { src: '../assets/imagenes-proyectos/puerta-madera-2.jpg' },
      { src: '../assets/imagenes-proyectos/puerta-madera-3.jpg' }
    ]
  },
  {
    title: 'Puerta y reja de seguridad',
    tag: 'Rejas',
    desc: 'Puerta y reja de ventana pintadas en rojo.',
    media: [{ src: '../assets/imagenes-proyectos/puerta-reja.jpg' }]
  },
  {
    title: 'Portón de plancha galvanizada',
    tag: 'Puertas y portones',
    desc: 'Portón con plancha galvanizada, fabricado e instalado en obra.',
    media: [
      { type: 'video', src: '../assets/imagenes-proyectos/porton-galv-video.mp4', poster: '../assets/imagenes-proyectos/porton-galv-video.jpg' },
      { src: '../assets/imagenes-proyectos/porton-galv-1.jpg' }, { src: '../assets/imagenes-proyectos/porton-galv-2.jpg' }
    ]
  }
];

const projectsGrid = document.getElementById('projectsGrid');
projectsGrid.innerHTML = projects.map((p, i) => {
  const first = p.media[0];
  const cover = first.type === 'video' ? first.poster : first.src;
  const n = p.media.length;
  return `
    <button type="button" class="project-card reveal${p.featured ? ' featured' : ''}" data-project="${i}" aria-label="Ver galería: ${p.title}">
      <img src="${cover}" alt="${p.title}" loading="lazy">
      <span class="project-tag">${p.tag}</span>
      <span class="project-count">${n} ${p.media.some(m => m.type === 'video') ? (n === 1 ? 'archivo' : 'archivos') : (n === 1 ? 'foto' : 'fotos')}</span>
      <span class="project-body">
        <span class="project-title">${p.title}</span>
        <span class="project-desc">${p.desc}</span>
        <span class="project-cta">Ver galería <span aria-hidden="true">&rarr;</span></span>
      </span>
    </button>`;
}).join('');
observeReveals(projectsGrid);

// Visor (lightbox)
const lightbox = document.getElementById('lightbox');
const lbStage = document.getElementById('lbStage');
const lbTitle = document.getElementById('lbTitle');
const lbCount = document.getElementById('lbCount');
let lbProject = null, lbIndex = 0, lbOpener = null;

function showLightbox() {
  const p = projects[lbProject];
  const m = p.media[lbIndex];
  lbStage.innerHTML = m.type === 'video'
    ? `<video src="${m.src}" poster="${m.poster || ''}" controls playsinline autoplay muted loop></video>`
    : `<img src="${m.src}" alt="${p.title}, foto ${lbIndex + 1}">`;
  lbTitle.textContent = p.title;
  lbCount.textContent = `${lbIndex + 1} / ${p.media.length}`;
  const multi = p.media.length > 1;
  document.getElementById('lbPrev').style.display = multi ? '' : 'none';
  document.getElementById('lbNext').style.display = multi ? '' : 'none';
  // precarga de la siguiente foto
  const nx = p.media[(lbIndex + 1) % p.media.length];
  if (nx.type !== 'video') new Image().src = nx.src;
}
function openLightbox(pi) {
  lbProject = pi; lbIndex = 0; lbOpener = document.activeElement;
  lightbox.hidden = false;
  document.body.style.overflow = 'hidden';
  showLightbox();
  document.getElementById('lbClose').focus();
}
function closeLightbox() {
  lightbox.hidden = true;
  lbStage.innerHTML = '';
  document.body.style.overflow = '';
  if (lbOpener) lbOpener.focus();
}
function stepLightbox(d) {
  const n = projects[lbProject].media.length;
  lbIndex = (lbIndex + d + n) % n;
  showLightbox();
}
projectsGrid.addEventListener('click', (e) => {
  const card = e.target.closest('.project-card');
  if (card) openLightbox(Number(card.dataset.project));
});
document.getElementById('lbClose').addEventListener('click', closeLightbox);
document.getElementById('lbPrev').addEventListener('click', () => stepLightbox(-1));
document.getElementById('lbNext').addEventListener('click', () => stepLightbox(1));
lightbox.addEventListener('click', (e) => {
  if (e.target === lightbox || e.target === lbStage) closeLightbox();
});
document.addEventListener('keydown', (e) => {
  if (lightbox.hidden) return;
  if (e.key === 'Escape') closeLightbox();
  else if (e.key === 'ArrowLeft') stepLightbox(-1);
  else if (e.key === 'ArrowRight') stepLightbox(1);
});
let touchX = null;
lightbox.addEventListener('touchstart', (e) => { touchX = e.touches[0].clientX; }, { passive: true });
lightbox.addEventListener('touchend', (e) => {
  if (touchX === null) return;
  const dx = e.changedTouches[0].clientX - touchX;
  if (Math.abs(dx) > 50 && projects[lbProject].media.length > 1) stepLightbox(dx < 0 ? 1 : -1);
  touchX = null;
});

// Inicializar
renderCatalog();
window.addEventListener('emq-cloud-ready', refreshCatalogFromCloud);
observeReveals();

// Chispas de soldadura en toda la página
(function createSparks() {
  const box = document.getElementById('sparks');
  if (!box || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const total = window.innerWidth < 700 ? 14 : 30;
  for (let i = 0; i < total; i++) {
    const sp = document.createElement('span');
    const size = 2 + Math.random() * 3.5;
    sp.style.left = (Math.random() * 100) + '%';
    sp.style.width = sp.style.height = size + 'px';
    sp.style.animationDuration = (4.5 + Math.random() * 3.5) + 's';
    sp.style.animationDelay = (-Math.random() * 8) + 's';
    sp.style.setProperty('--drift', (-60 + Math.random() * 120) + 'px');
    box.appendChild(sp);
  }
})();

// Buscador Gemini de la tienda: la función del servidor devuelve solo datos públicos del catálogo.
(function setupPublicCatalogAI() {
  const form = document.getElementById('publicCatalogAiForm');
  if (!form) return;
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const query = document.getElementById('publicCatalogAiQuery').value.trim();
    const button = document.getElementById('publicCatalogAiBtn');
    const answer = document.getElementById('publicCatalogAiAnswer');
    if (!query) return;
    button.disabled = true; button.textContent = 'Buscando…';
    answer.textContent = 'Consultando el catálogo publicado…';
    try {
      if (!window.EMQCloud || typeof EMQCloud.askCatalogAI !== 'function') throw new Error('El buscador IA requiere configurar Supabase y desplegar catalog-assistant.');
      const result = await EMQCloud.askCatalogAI(query);
      answer.textContent = result.answer || 'No encontré coincidencias en el catálogo.';
    } catch (error) { answer.textContent = error.message || 'No se pudo consultar el catálogo.'; }
    finally { button.disabled = false; button.textContent = 'Buscar'; }
  });
})();
