(() => {
  "use strict";

  // Only the visitor's explicit choice survives hover, visibility changes and reloads.
  for (const button of document.querySelectorAll("[data-rotation]")) {
    const key = "somos.pause." + button.dataset.rotation;
    function display(paused) {
      button.toggleAttribute("data-paused", paused);
      const action = paused ? "Reanudar" : "Pausar";
      button.textContent = action;
      button.setAttribute("aria-label", action + " " + button.dataset.rotationLabel);
    }

    try {
      display(localStorage.getItem(key) === "1");
    } catch {
      display(false);
    }

    button.addEventListener("click", () => {
      const paused = !button.hasAttribute("data-paused");
      display(paused);
      try {
        if (paused) localStorage.setItem(key, "1");
        else localStorage.removeItem(key);
      } catch {
        // The button still works in the current document when storage is unavailable.
      }
      button.dispatchEvent(new Event("change"));
    });
  }

  // Keep the shortcut local to the focused photo or advisory button.
  document.addEventListener("keydown", event => {
    if (event.repeat || event.ctrlKey || event.altKey || event.metaKey || event.isComposing) return;
    if (event.key !== "p" && event.key !== "P") return;
    const region = event.target.closest("[data-motion-shortcut]");
    const pause = region?.querySelector("[data-rotation]");
    if (pause && !pause.hidden) pause.click();
  });

  let touchedRegion = null;
  document.addEventListener("pointerdown", event => {
    const region = event.pointerType === "mouse" ? null : event.target.closest("[data-rotation-region]");
    if (region === touchedRegion) return;
    touchedRegion?.removeAttribute("data-touch-controls");
    region?.setAttribute("data-touch-controls", "");
    touchedRegion = region;
  }, { passive: true });
})();
