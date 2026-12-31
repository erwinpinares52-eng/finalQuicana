/* Panel del dueño: edita la sección «¿Tienes un proyecto especial?» de la página. */
(function () {
  'use strict';
  const E = window.EMQ;
  const form = document.getElementById('contactForm');
  if (!E || !form) return;
  const $ = (id) => document.getElementById(id);
  const campos = { titulo: 'ctTitulo', texto: 'ctTexto', telefono: 'ctTelefono', whatsapp: 'ctWhatsapp', mensaje: 'ctMensaje', horario: 'ctHorario' };
  const checks = { verLlamada: 'ctVerLlamada', verWhatsapp: 'ctVerWhatsapp' };
  const aviso = (texto, ok) => { const m = $('ctMsg'); m.textContent = texto; m.className = 'form-msg ' + (ok ? 'ok' : 'err'); m.hidden = false; };

  function llenar() {
    const c = E.config().contacto;
    Object.entries(campos).forEach(([k, id]) => { $(id).value = c[k]; });
    Object.entries(checks).forEach(([k, id]) => { $(id).checked = c[k]; });
    $('ctMsg').hidden = true;
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const c = {};
    Object.entries(campos).forEach(([k, id]) => { c[k] = $(id).value.trim(); });
    Object.entries(checks).forEach(([k, id]) => { c[k] = $(id).checked; });
    if (Object.values(c).some((v) => v === '')) return aviso('Completa todos los campos.');
    const valido = (n) => /^\d{9,15}$/.test(n.replace(/[\s()+-]/g, ''));
    if (!valido(c.telefono) || !valido(c.whatsapp)) return aviso('Escribe números válidos, por ejemplo 944 774 182.');
    const cfg = E.config();
    cfg.contacto = c;
    if (!E.saveConfig(cfg)) return aviso('No se pudo guardar: el almacenamiento del navegador está lleno.');
    aviso('Guardado. La página del cliente mostrará estos datos.', true);
  });

  document.querySelectorAll('[data-view="config"]').forEach((a) => a.addEventListener('click', llenar));
  llenar();
})();
