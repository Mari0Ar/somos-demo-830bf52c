(() => {
  "use strict";

  const MOBILE_BREAKPOINT = 900;
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

  function boot() {
    // Pick one of two margin positions per section. Subsequent scrolling keeps them still.
    document.querySelectorAll(".section__watermark").forEach(mark => {
      mark.dataset.side = Math.random() < 0.5 ? "left" : "right";
    });
    initTeamTouch();
    initHeader();
    initNavigation();
    initServiceVideo();
    initAdvisoryCards();
    initContactForm();
    initBackToTop();
    initYear();
  }

  function initTeamTouch() {
    const grid = document.querySelector(".team-grid");
    if (!grid) return;
    let current = null;
    let point = null;
    let frame = 0;

    function highlight(card) {
      if (card === current) return;
      current?.classList.remove("is-touching");
      current = card;
      current?.classList.add("is-touching");
    }
    function clear() {
      point = null;
      window.cancelAnimationFrame(frame);
      frame = 0;
      highlight(null);
    }
    function schedule() {
      if (!point || frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        if (!point) return;
        const card = document.elementFromPoint(point.x, point.y)?.closest(".team-card");
        highlight(card && grid.contains(card) ? card : null);
      });
    }
    function track(event) {
      if (event.touches.length !== 1) { clear(); return; }
      const finger = event.touches[0];
      point = { x: finger.clientX, y: finger.clientY };
      schedule();
    }

    grid.addEventListener("touchstart", track, { passive: true });
    grid.addEventListener("touchmove", track, { passive: true });
    grid.addEventListener("touchend", clear, { passive: true });
    grid.addEventListener("touchcancel", clear, { passive: true });
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("pagehide", clear);
  }

  function initHeader() {
    const header = document.querySelector("[data-header]");
    if (!header) return;

    let frame = 0;
    const sync = () => {
      frame = 0;
      header.classList.toggle("is-scrolled", window.scrollY > 24);
    };
    const requestSync = () => {
      if (!frame) frame = window.requestAnimationFrame(sync);
    };

    window.addEventListener("scroll", requestSync, { passive: true });
    requestSync();
  }

  function initNavigation() {
    const toggle = document.querySelector("[data-menu-toggle]");
    const menu = document.querySelector("[data-mobile-menu]");
    const allLinks = Array.from(document.querySelectorAll(".desktop-nav a, .mobile-nav a"));
    const sections = Array.from(document.querySelectorAll("main section[id]"));

    function setMenu(open, restoreFocus = false) {
      if (!toggle || !menu) return;

      toggle.setAttribute("aria-expanded", String(open));
      toggle.setAttribute("aria-label", open ? "Cerrar menú de navegación" : "Abrir menú de navegación");
      menu.hidden = !open;

      if (open) {
        window.requestAnimationFrame(() => {
          if (!menu.hidden) menu.querySelector("a")?.focus({ preventScroll: true });
        });
      } else if (restoreFocus) {
        toggle.focus();
      }
    }

    toggle?.addEventListener("click", () => {
      setMenu(toggle.getAttribute("aria-expanded") !== "true");
    });

    menu?.addEventListener("click", (event) => {
      if (event.target.closest("a")) setMenu(false);
    });

    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && toggle?.getAttribute("aria-expanded") === "true") {
        setMenu(false, true);
      }
    });

    document.addEventListener("pointerdown", (event) => {
      if (
        toggle?.getAttribute("aria-expanded") === "true"
        && !toggle.contains(event.target)
        && !menu?.contains(event.target)
      ) {
        setMenu(false);
      }
    });

    document.querySelector("[data-header]")?.addEventListener("focusout", (event) => {
      if (!menu?.hidden && event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) {
        setMenu(false);
      }
    });
    const desktop = window.matchMedia(`(min-width: ${MOBILE_BREAKPOINT + 1}px)`);
    desktop.addEventListener("change", (event) => {
      if (event.matches) setMenu(false);
    });

    if (!("IntersectionObserver" in window) || !sections.length) return;

    const ratios = new Map();
    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => ratios.set(entry.target.id, entry.isIntersecting ? entry.intersectionRatio : 0));
      const active = Array.from(ratios.entries()).sort((a, b) => b[1] - a[1])[0];
      allLinks.forEach((link) => {
        const isActive = active && active[1] > 0 && link.hash === `#${active[0]}`;
        if (isActive) link.setAttribute("aria-current", "location");
        else link.removeAttribute("aria-current");
      });
    }, {
      rootMargin: "-22% 0px -60%",
      threshold: [0.01, 0.2, 0.45, 0.7]
    });

    sections.forEach((section) => observer.observe(section));
  }

  function initServiceVideo() {
    const video = document.querySelector("[data-service-video]");
    if (!video) return;

    const automaticPlaybackAllowed = () => !reducedMotion.matches && !navigator.connection?.saveData;
    let visible = !("IntersectionObserver" in window);
    function syncPlayback() {
      if (!visible || document.hidden || !automaticPlaybackAllowed()) {
        video.pause();
        return;
      }

      if (video.paused) {
        video.play().catch(() => { /* Autoplay may be blocked; the poster remains visible. */ });
      }
    }

    if ("IntersectionObserver" in window) {
      const observer = new IntersectionObserver(([entry]) => {
        visible = entry.isIntersecting && entry.intersectionRatio >= 0.28;
        syncPlayback();
      }, { threshold: [0, 0.28] });
      observer.observe(video);
    } else {
      syncPlayback();
    }

    document.addEventListener("visibilitychange", syncPlayback);
    reducedMotion.addEventListener?.("change", syncPlayback);
  }

  function initAdvisoryCards() {
    const cards = document.querySelectorAll("[data-advisory-card]");
    if (!cards.length) return;

    const dialog = document.querySelector("#advisory-dialog");
    const supportsDialog = typeof dialog?.showModal === "function";
    if (supportsDialog) {
      const close = () => dialog.close();
      dialog.querySelector("[data-advisory-close]").addEventListener("click", close);
      dialog.querySelector('a[href="#contact"]').addEventListener("click", close);
      dialog.addEventListener("click", event => {
        if (event.target === dialog) close();
      });
    }

    function openSheet(trigger, detail) {
      const portrait = dialog.querySelector("[data-advisory-portrait]");
      dialog.dataset.area = detail.id.slice("detalle-".length);
      dialog.querySelector("#advisory-title").textContent = trigger.textContent.trim();
      dialog.querySelector("#advisory-description").textContent = trigger.dataset.description;

      // Hide the previous portrait while the browser fetches the selected one.
      portrait.hidden = true;
      portrait.onload = () => { portrait.hidden = false; };
      portrait.alt = trigger.dataset.name;
      portrait.src = trigger.dataset.portrait;
      if (portrait.complete && portrait.naturalWidth) portrait.hidden = false;

      // Safari doesn't focus a button on tap. Give the dialog a return target.
      trigger.focus({ preventScroll: true });
      dialog.showModal();
      dialog.scrollTop = 0;
    }

    cards.forEach(card => {
      const trigger = card.querySelector("[data-advisory-toggle]");
      const detail = card.querySelector(".advisory-card__detail");
      if (!trigger || !detail) return;
      let pinned = false;

      function preview(open) {
        card.classList.toggle("is-active", open);
        detail.inert = !open;
        if (!supportsDialog) trigger.setAttribute("aria-expanded", String(open));
      }

      card.addEventListener("pointerenter", event => {
        if (event.pointerType === "mouse") preview(true);
      });
      card.addEventListener("pointerleave", event => {
        if (event.pointerType === "mouse" && !pinned && !trigger.matches(":focus-visible")) preview(false);
      });
      trigger.addEventListener("focus", () => {
        if (trigger.matches(":focus-visible")) preview(true);
      });
      trigger.addEventListener("blur", () => {
        pinned = false;
        preview(false);
      });

      if (supportsDialog) {
        trigger.addEventListener("click", () => openSheet(trigger, detail));
      } else {
        trigger.removeAttribute("aria-haspopup");
        trigger.setAttribute("aria-controls", detail.id);
        preview(false);
        trigger.addEventListener("click", () => {
          pinned = !pinned;
          preview(pinned);
        });
        trigger.addEventListener("keydown", event => {
          if (event.key === "Escape") {
            pinned = false;
            preview(false);
          }
        });
      }
    });
  }

  function initContactForm() {
    const form = document.querySelector("[data-contact-form]");
    const status = form?.querySelector("[data-contact-status]");
    if (!form || !status) return;
    form.noValidate = true;

    const submitButton = form.querySelector("button[type='submit']");
    function finishPlaneLaunch(event) {
      if (event.animationName === "submit-plane-launch") submitButton.classList.remove("is-launching");
    }
    submitButton?.addEventListener("animationend", finishPlaneLaunch);
    submitButton?.addEventListener("animationcancel", finishPlaneLaunch);

    const requiredFields = Array.from(form.querySelectorAll("input[required], textarea[required]"));

    function syncField(field) {
      field.setCustomValidity(field.value && !field.value.trim() ? "Completá este campo." : "");
      const isInvalid = !field.validity.valid;
      field.closest(".field")?.classList.toggle("has-error", isInvalid);
      if (isInvalid) {
        field.setAttribute("aria-invalid", "true");
      } else {
        field.removeAttribute("aria-invalid");
      }
    }

    requiredFields.forEach((field) => {
      field.addEventListener("input", () => syncField(field));
      field.addEventListener("blur", () => syncField(field));
    });

    form.addEventListener("submit", (event) => {
      event.preventDefault();
      status.classList.remove("is-error");
      requiredFields.forEach(syncField);

      if (!form.checkValidity()) {
        status.textContent = "Revisá los campos marcados antes de enviar.";
        status.classList.add("is-error");
        form.querySelector(":invalid")?.focus();
        return;
      }

      const data = new FormData(form);
      if (String(data.get("empresa") || "").trim()) {
        status.textContent = "Gracias. Recibimos tu mensaje.";
        return;
      }

      const name = String(data.get("nombre") || "").trim().slice(0, 80);
      const phone = String(data.get("telefono") || "").trim().slice(0, 32);
      const email = String(data.get("email") || "").trim().slice(0, 120);
      const message = String(data.get("mensaje") || "").trim().slice(0, 1200);
      const subject = `Consulta desde el sitio — ${name}`;
      const body = [
        `Nombre: ${name}`,
        `Teléfono: ${phone}`,
        `Correo electrónico: ${email}`,
        "",
        "¿En qué podemos ayudarte?",
        message
      ].join("\n");

      status.textContent = "Abriendo tu aplicación de correo para completar el envío…";
      if (!reducedMotion.matches) submitButton?.classList.add("is-launching");
      // Some mail clients interpret a plus sign literally in a mailto query.
      const query = new URLSearchParams({ subject, body }).toString().replace(/\+/g, "%20");
      window.location.href = "mailto:estudio@somos-sc.com.ar?" + query;
    });
  }

  function initBackToTop() {
    const button = document.querySelector("[data-back-to-top]");
    if (!button) return;

    let frame = 0;
    const sync = () => {
      frame = 0;
      button.hidden = window.scrollY < 720;
    };
    const requestSync = () => {
      if (!frame) frame = window.requestAnimationFrame(sync);
    };

    window.addEventListener("scroll", requestSync, { passive: true });
    button.addEventListener("click", () => {
      if (reducedMotion.matches) return;

      button.classList.remove("is-returning");
      window.requestAnimationFrame(() => {
        button.classList.add("is-returning");
        window.setTimeout(() => button.classList.remove("is-returning"), 680);
      });
    });
    sync();
  }

  function initYear() {
    document.querySelectorAll("[data-current-year]").forEach((element) => {
      element.textContent = String(new Date().getFullYear());
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot, { once: true });
  } else {
    boot();
  }
})();
