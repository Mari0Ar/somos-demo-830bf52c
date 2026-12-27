(() => {
    "use strict";

    const FALLBACK_URL = "https://maps.app.goo.gl/HiZke5s4AtENhopQ6";
    const LOAD_TIMEOUT = 20000;
    let frameSequence = 0;

    function boot() {
        document.querySelectorAll("[data-map-shell]").forEach(setupMap);
    }

    function setupMap(root) {
        const frameHost = root.querySelector("[data-map-frame]");
        if (!frameHost) {
            return;
        }

        const source = sanitizeMapSource(root.dataset.mapSrc);
        const fallback = ensureFallback(root, frameHost);
        const status = ensureStatus(root, frameHost, fallback);
        const originalNodes = Array.from(frameHost.childNodes);
        let iframe = null;
        let loadTimer = 0;

        if (!frameHost.id) {
            frameHost.id = `googleMapFrame-${++frameSequence}`;
        }

        function setMapState(state, message) {
            root.dataset.mapState = state;
            status.textContent = message;
            status.hidden = !message;
            frameHost.setAttribute("aria-busy", state === "loading" ? "true" : "false");
        }

        function restoreFallback() {
            iframe = null;
            frameHost.replaceChildren(...originalNodes);
            setMapState(
                "error",
                "No pudimos cargar el mapa. Podés abrir la ubicación directamente en Google Maps."
            );
        }

        function finishLoading() {
            if (loadTimer) {
                window.clearTimeout(loadTimer);
                loadTimer = 0;
            }
            setMapState("ready", "");
        }

        function failLoading() {
            if (loadTimer) {
                window.clearTimeout(loadTimer);
                loadTimer = 0;
            }
            restoreFallback();
        }

        function loadMap() {
            if (iframe || !source) {
                return;
            }

            setMapState("loading", "Cargando mapa…");

            const nextFrame = document.createElement("iframe");
            iframe = nextFrame;
            nextFrame.className = "google-map-iframe";
            nextFrame.title = "Ubicación de Somos Soluciones Contables en Google Maps";
            nextFrame.loading = "eager";
            nextFrame.allowFullscreen = true;
            nextFrame.referrerPolicy = "no-referrer";
            nextFrame.addEventListener("load", () => {
                if (iframe === nextFrame) {
                    finishLoading();
                }
            }, { once: true });
            nextFrame.addEventListener("error", () => {
                if (iframe === nextFrame) {
                    failLoading();
                }
            }, { once: true });

            // El origen se valida contra una lista cerrada antes de iniciar la carga automática.
            nextFrame.src = source;
            frameHost.replaceChildren(nextFrame);
            loadTimer = window.setTimeout(failLoading, LOAD_TIMEOUT);
        }

        if (!source) {
            setMapState(
                "error",
                "El mapa no está disponible aquí. Podés abrir la ubicación en Google Maps."
            );
            return;
        }

        // Start before Contacto comes into view. Direct visits bypass the observer.
        if (!("IntersectionObserver" in window) || window.location.hash === "#contact") {
            loadMap();
            return;
        }
        const observer = new IntersectionObserver((entries) => {
            if (entries.some(entry => entry.isIntersecting)) start();
        }, { rootMargin: "1800px 0px" });
        function onContact(event) {
            if (event.target.closest?.('a[href="#contact"]')) start();
        }
        function start() {
            observer.disconnect();
            document.removeEventListener("click", onContact, true);
            loadMap();
        }
        document.addEventListener("click", onContact, true);
        observer.observe(root);
    }

    function ensureFallback(root, frameHost) {
        let fallback = root.querySelector("[data-map-fallback]");
        if (!fallback || fallback.tagName !== "A") {
            fallback = document.createElement("a");
            fallback.className = "map-fallback";
            fallback.setAttribute("data-map-fallback", "");
            fallback.textContent = "Abrir ubicación en Google Maps";
            frameHost.insertAdjacentElement("afterend", fallback);
        } else if (frameHost.contains(fallback)) {
            frameHost.insertAdjacentElement("afterend", fallback);
        }

        fallback.href = FALLBACK_URL;
        fallback.target = "_blank";
        fallback.rel = "noopener noreferrer";
        fallback.referrerPolicy = "no-referrer";
        return fallback;
    }

    function ensureStatus(root, frameHost, fallback) {
        let status = root.querySelector("[data-map-status]");
        if (!status) {
            status = document.createElement("p");
            status.className = "map-status";
            status.setAttribute("data-map-status", "");
            fallback.insertAdjacentElement("beforebegin", status);
        } else if (frameHost.contains(status)) {
            fallback.insertAdjacentElement("beforebegin", status);
        }
        status.setAttribute("role", "status");
        status.setAttribute("aria-live", "polite");
        return status;
    }

    function sanitizeMapSource(value) {
        if (!value) {
            return "";
        }

        try {
            const url = new URL(String(value));
            const host = url.hostname.toLowerCase();
            const isGoogleHost = ["www.google.com", "maps.google.com"].includes(host);
            const isEmbedPath = url.pathname.startsWith("/maps/embed")
                || (url.pathname.startsWith("/maps") && url.searchParams.get("output") === "embed");

            if (url.protocol !== "https:" || url.username || url.password
                || !isGoogleHost || !isEmbedPath) {
                return "";
            }
            url.hash = "";
            return url.href;
        } catch (error) {
            return "";
        }
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", boot, { once: true });
    } else {
        boot();
    }
})();
