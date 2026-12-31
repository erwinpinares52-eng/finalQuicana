(() => {
  let deferredPrompt = null;
  const button = document.getElementById("installAppBtn");
  if (!button) return;
  const isStandalone = () => window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;
  const setInstalled = () => { button.textContent = "✓ Aplicación instalada"; button.disabled = true; button.setAttribute("aria-label", "Aplicación ya instalada"); };
  if (isStandalone()) setInstalled();
  window.addEventListener("beforeinstallprompt", event => {
    event.preventDefault();
    deferredPrompt = event;
    button.hidden = false;
  });
  button.addEventListener("click", async () => {
    if (isStandalone()) return setInstalled();
    if (deferredPrompt) {
      deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      deferredPrompt = null;
      if (choice && choice.outcome === "accepted") setInstalled();
      return;
    }
    const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
    const message = isIOS
      ? 'Para añadir Quicaña: pulsa Compartir en Safari y selecciona “Añadir a pantalla de inicio”.'
      : 'Si tu navegador permite instalarla, abre el menú ⋮ y elige “Instalar aplicación” o “Añadir a pantalla de inicio”.';
    window.alert(message);
  });
  window.addEventListener("appinstalled", setInstalled);
  if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost")) {
    window.addEventListener("load", () => navigator.serviceWorker.register("../sw.js", { scope: "../" }).catch(error => console.warn("No se pudo registrar el modo instalable:", error)));
  }
})();
