/* Menú desplegable del panel en celular */
(() => {
  const header = document.getElementById('siteHeader');
  const btn = document.getElementById('menuBtn');
  const nav = document.getElementById('adminNav');
  if (!header || !btn || !nav) return;
  const setOpen = open => {
    header.classList.toggle('menu-open', open);
    btn.setAttribute('aria-expanded', String(open));
  };
  btn.addEventListener('click', () => setOpen(!header.classList.contains('menu-open')));
  nav.addEventListener('click', event => { if (event.target.closest('a')) setOpen(false); });
  document.addEventListener('click', event => { if (!header.contains(event.target)) setOpen(false); });
  document.addEventListener('keydown', event => { if (event.key === 'Escape') setOpen(false); });
})();
