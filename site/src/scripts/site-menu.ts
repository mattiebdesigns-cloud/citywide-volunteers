// The header's Menu button (owner, 2026-11-29): opens and closes the page links
// (About, Progress, MLK Day of Service while its window is open, Contact).
// A disclosure, not an ARIA menu: the button says open or closed with
// aria-expanded, the links stay ordinary links, and Tab moves through them.
// It closes on Escape (focus goes back to the button when it was inside),
// on a tap or click anywhere outside, when focus leaves it, and when a page
// comes back from the browser's back button. The inline script in
// components/SiteHeader.astro has already shown the button and folded the
// links away ("closed") before the first paint.
// Nothing is stored and nothing is sent: the Medicaid page runs this too.

const menu = document.querySelector<HTMLElement>("[data-site-menu]");
const button = menu?.querySelector<HTMLButtonElement>("[data-site-menu-button]");

if (menu && button) {
  const isOpen = (): boolean => menu.dataset.siteMenu === "open";

  const setOpen = (open: boolean, focusButton = false): void => {
    menu.dataset.siteMenu = open ? "open" : "closed";
    button.setAttribute("aria-expanded", String(open));
    if (!open && focusButton) button.focus();
  };

  // In case the inline script did not run (it always should).
  setOpen(false);
  button.hidden = false;

  button.addEventListener("click", () => setOpen(!isOpen()));

  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || !isOpen()) return;
    // Put focus back on the button only when it was in the menu, so Escape
    // pressed elsewhere never pulls focus up to the header.
    setOpen(false, menu.contains(document.activeElement));
  });

  // pointerdown, not click: Safari on iPhone sends no click to the page for a
  // tap on plain text or empty space, so a tap there would leave it open.
  document.addEventListener("pointerdown", (event) => {
    if (isOpen() && event.target instanceof Node && !menu.contains(event.target)) setOpen(false);
  });

  // Tab past the last link (or Shift+Tab back past the button) closes it.
  menu.addEventListener("focusout", (event) => {
    const next = event.relatedTarget;
    if (isOpen() && next instanceof Node && !menu.contains(next)) setOpen(false);
  });

  // A page restored by the back button shows the menu closed again.
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) setOpen(false);
  });
}
