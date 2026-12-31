/* Sección «¿Tienes un proyecto especial?»: se llena con lo que el dueño guarda en el panel. */
(function () {
  'use strict';
  const E = window.EMQ;
  if (!E || !document.getElementById('contactTitle')) return;
  const $ = (id) => document.getElementById(id);

  function pintar() {
    const c = E.config().contacto;
    const wa = E.numeroPeru(c.whatsapp), tel = E.numeroPeru(c.telefono);
    $('contactTitle').textContent = c.titulo;
    $('contactSub').textContent = c.texto;
    $('contactHours').textContent = c.horario;
    $('contactPhones').textContent = tel === wa ? E.verNumero(tel) : `Llamadas: ${E.verNumero(tel)} · WhatsApp: ${E.verNumero(wa)}`;
    $('contactCall').href = 'tel:+' + tel;
    $('contactCall').hidden = !c.verLlamada;
    const enlace = (msg) => `https://wa.me/${wa}?text=${encodeURIComponent(msg)}`;
    $('contactWa').href = enlace(c.mensaje);
    $('contactWa').hidden = !c.verWhatsapp;
    const flotante = document.querySelector('.wa-float');
    if (flotante) flotante.href = enlace(c.mensaje);
    // Pedidos y reservas usan el mismo número de WhatsApp.
    if (typeof WHATSAPP_NUMBER !== 'undefined') WHATSAPP_NUMBER = wa;
  }

  pintar();
  window.addEventListener('emq-cloud-ready', pintar);
  window.addEventListener('storage', pintar);
})();
