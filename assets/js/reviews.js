(() => {
    "use strict";

    const PROFILE_URL = "https://maps.app.goo.gl/HiZke5s4AtENhopQ6";
    const ENDPOINT_PATH = "public/data/google-reviews.json";
    const AUTOPLAY_DELAY = 6800;
    const FETCH_TIMEOUT = 10000;
    const MAX_PAYLOAD_SIZE = 120000;
    const STATE_MESSAGES = Object.freeze({
        loading: "Cargando reseñas de Google Maps…",
        ready: "Reseñas ordenadas por relevancia.",
        empty: "Por ahora no hay reseñas para mostrar acá. Podés consultar el perfil del estudio.",
        direct: "Consultá las reseñas en el perfil del estudio.",
        quota: "Podés seguir leyendo las reseñas del estudio en Google Maps.",
        error: "No pudimos cargar las reseñas ahora. Podés verlas en Google Maps."
    });

    function boot() {
        document.querySelectorAll("[data-reviews-widget]").forEach(setupReviewsWidget);
    }

    function setupReviewsWidget(root) {
        const ui = {
            status: root.querySelector("[data-reviews-status]"),
            sample: root.querySelector("[data-reviews-sample]"),
            viewport: root.querySelector("[data-reviews-viewport]"),
            track: root.querySelector("[data-reviews-track]"),
            dots: root.querySelector("[data-reviews-dots]"),
            pause: root.querySelector("[data-rotation]"),
            previous: root.querySelector("[data-reviews-prev]"),
            next: root.querySelector("[data-reviews-next]"),
            rating: root.querySelector("[data-reviews-rating]"),
            total: root.querySelector("[data-reviews-total]"),
            providers: root.querySelector("[data-reviews-providers]"),
            profile: root.querySelector("[data-reviews-profile]")
        };

        if (!ui.viewport || !ui.track || !ui.dots || !ui.previous || !ui.next) {
            setState(root, ui.status, "error");
            return;
        }

        const reviewByCard = new WeakMap();
        const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
        let reviews = [];
        let currentIndex = 0;
        let currentState = "loading";
        let autoplayTimer = 0;
        let hasLoaded = false;
        let isVisible = !("IntersectionObserver" in window);
        let isHovered = false;
        let hasFocus = false;
        let modal = null;

        configureProfileLink(ui.profile, PROFILE_URL);
        clearStats(ui);
        clearReviews(ui);
        setWidgetState(root.dataset.endpoint ? "loading" : "direct");

        function setWidgetState(state) {
            currentState = state;
            setState(root, ui.status, state);
            syncAutoplay();
        }

        function getSlides() {
            return Array.from(ui.track.querySelectorAll("[data-review-card]"));
        }

        function getGap() {
            const styles = window.getComputedStyle(ui.track);
            return Number.parseFloat(styles.columnGap || styles.gap || "0") || 0;
        }

        function syncSlider() {
            const slides = getSlides();

            if (!slides.length) {
                currentIndex = 0;
                ui.track.style.transform = "translate3d(0, 0, 0)";
                return;
            }

            currentIndex = ((currentIndex % slides.length) + slides.length) % slides.length;
            const viewportWidth = ui.viewport.getBoundingClientRect().width
                || slides[0].getBoundingClientRect().width;
            const offset = currentIndex * (viewportWidth + getGap());
            ui.track.style.transform = motionQuery.matches
                ? "none"
                : "translate3d(" + (-offset) + "px, 0, 0)";

            slides.forEach((slide, index) => {
                const isActive = index === currentIndex;
                slide.classList.toggle("is-active", isActive);
                slide.inert = !isActive;
                slide.setAttribute("aria-hidden", String(!isActive));
                const moreButton = slide.querySelector("[data-review-more]");
                if (moreButton) {
                    moreButton.tabIndex = isActive ? 0 : -1;
                }
            });

            Array.from(ui.dots.children).forEach((dot, index) => {
                const isActive = index === currentIndex;
                dot.classList.toggle("is-active", isActive);
                dot.setAttribute("aria-current", isActive ? "true" : "false");
            });
        }

        function moveTo(index, restart = true) {
            if (!getSlides().length) {
                return;
            }

            currentIndex = index;
            syncSlider();
            if (motionQuery.matches) syncReadMoreButtons(ui.track);
            if (restart) {
                syncAutoplay();
            }
        }

        function buildDots() {
            const fragment = document.createDocumentFragment();
            const slides = getSlides();

            slides.forEach((_, index) => {
                const dot = document.createElement("button");
                dot.type = "button";
                dot.className = "google-reviews-dot";
                dot.setAttribute("aria-label", `Ir a la reseña ${index + 1}`);
                dot.addEventListener("click", () => moveTo(index));
                fragment.appendChild(dot);
            });

            ui.dots.replaceChildren(fragment);
            ui.dots.hidden = slides.length < 2;
            ui.previous.disabled = slides.length < 2;
            ui.next.disabled = slides.length < 2;
        }

        function renderReviews(nextReviews) {
            reviews = nextReviews;
            currentIndex = 0;
            const fragment = document.createDocumentFragment();

            reviews.forEach((review) => {
                const card = createReviewCard(review);
                reviewByCard.set(card, review);
                fragment.appendChild(card);
            });

            ui.track.replaceChildren(fragment);
            ui.viewport.hidden = reviews.length === 0;
            buildDots();
            syncSlider();

            window.requestAnimationFrame(() => {
                syncReadMoreButtons(ui.track);
                syncSlider();
            });
        }

        function openModal(review) {
            if (!modal) {
                modal = createReviewModal(syncAutoplay, ui.sample?.dataset.reviewsSample);
            }
            modal.open(review);
            syncAutoplay();
        }

        function clearAutoplay() {
            if (autoplayTimer) {
                window.clearTimeout(autoplayTimer);
                autoplayTimer = 0;
            }
        }

        function canAutoplay() {
            return currentState === "ready"
                && reviews.length > 1
                && isVisible
                && !document.hidden
                && !motionQuery.matches
                && !ui.pause?.hasAttribute("data-paused")
                && !modal?.isOpen()
                && !isHovered
                && !hasFocus;
        }

        function syncAutoplay() {
            clearAutoplay();
            if (ui.pause) ui.pause.hidden = currentState !== "ready" || reviews.length < 2 || motionQuery.matches;
            if (!canAutoplay()) {
                return;
            }

            autoplayTimer = window.setTimeout(() => {
                moveTo(currentIndex + 1, false);
                syncAutoplay();
            }, AUTOPLAY_DELAY);
        }

        function applyPayload(payload) {
            if (payload.status !== "ready") {
                setWidgetState(payload.status);
                return;
            }
            if (payload.sample && !ui.sample?.dataset.reviewsSample) throw new Error("reviews-sample-disabled");
            if (payload.profileUrl) configureProfileLink(ui.profile, payload.profileUrl);
            renderReviews(payload.reviews);
            renderStats(ui, payload);
            setWidgetState("ready");
            if (payload.sample) {
                ui.status.textContent = ui.sample.dataset.reviewsSample;
                ui.sample.hidden = false;
                root.dataset.sample = "true";
            }
        }

        async function loadReviews() {
            if (hasLoaded) {
                return;
            }
            hasLoaded = true;

            const endpoint = resolveEndpoint(root.dataset.endpoint);
            if (!endpoint) {
                setWidgetState("direct");
                return;
            }

            const controller = "AbortController" in window ? new AbortController() : null;
            const timeout = controller
                ? window.setTimeout(() => controller.abort(), FETCH_TIMEOUT)
                : 0;

            try {
                const options = {
                    headers: { Accept: "application/json" },
                    cache: "no-store",
                    credentials: "omit",
                    redirect: "error",
                    referrerPolicy: "same-origin"
                };
                if (controller) {
                    options.signal = controller.signal;
                }

                const response = await fetch(endpoint, options);
                if (response.status === 429) {
                    setWidgetState("quota");
                    return;
                }
                if (!response.ok || !/^application\/json(?:;|$)/i.test(response.headers.get("Content-Type") || "")) {
                    throw new Error("reviews-response");
                }

                const payload = await readReviewPayload(response);
                if (payload.status === "ready" && !payload.sample) {
                    await requireAvatars(payload, controller?.signal);
                }
                applyPayload(payload);
            } catch (error) {
                clearReviews(ui);
                clearStats(ui);
                setWidgetState("error");
            } finally {
                if (timeout) {
                    window.clearTimeout(timeout);
                }
            }
        }

        ui.pause?.addEventListener("change", syncAutoplay);
        ui.previous.addEventListener("click", () => moveTo(currentIndex - 1));
        ui.next.addEventListener("click", () => moveTo(currentIndex + 1));
        ui.track.addEventListener("click", (event) => {
            const button = event.target.closest("[data-review-more]");
            if (!button) {
                return;
            }

            const card = button.closest("[data-review-card]");
            const review = card ? reviewByCard.get(card) : null;
            if (review) {
                button.focus({ preventScroll: true });
                openModal(review);
            }
        });

        root.addEventListener("mouseenter", () => {
            isHovered = true;
            syncAutoplay();
        });
        root.addEventListener("mouseleave", () => {
            isHovered = false;
            syncAutoplay();
        });
        root.addEventListener("focusin", () => {
            hasFocus = true;
            syncAutoplay();
        });
        root.addEventListener("focusout", () => {
            window.requestAnimationFrame(() => {
                hasFocus = root.contains(document.activeElement);
                syncAutoplay();
            });
        });
        function updateVisibility() {
            if (isVisible && !document.hidden && !document.prerendering) loadReviews();
            syncAutoplay();
        }

        function refreshLayout() {
            syncSlider();
            syncReadMoreButtons(ui.track);
        }

        document.addEventListener("visibilitychange", updateVisibility);
        document.addEventListener("prerenderingchange", updateVisibility);
        window.addEventListener("resize", refreshLayout, { passive: true });
        document.fonts?.ready.then(refreshLayout);

        // Fonts can change the height of earlier sections after a deep link is resolved.
        if (window.location.hash === "#resenas") {
            window.addEventListener("load", () => {
                const top = root.getBoundingClientRect().top;
                const header = parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop);
                if (window.location.hash === "#resenas" && top < header && top > -120) {
                    root.scrollIntoView({ block: "start", behavior: "instant" });
                }
            }, { once: true });
        }

        const motionListener = () => {
            refreshLayout();
            syncAutoplay();
        };
        if (typeof motionQuery.addEventListener === "function") {
            motionQuery.addEventListener("change", motionListener);
        } else if (typeof motionQuery.addListener === "function") {
            motionQuery.addListener(motionListener);
        }

        if ("IntersectionObserver" in window) {
            const visibilityObserver = new IntersectionObserver((entries) => {
                const entry = entries[entries.length - 1];
                isVisible = Boolean(entry?.isIntersecting && entry.intersectionRatio > 0);
                updateVisibility();
            }, { threshold: [0, 0.001] });
            visibilityObserver.observe(root);
        } else {
            updateVisibility();
        }
    }

    // A blocked or unavailable photo must not leave an unattributed review on screen.
    async function requireAvatars(payload, signal) {
        const checks = payload.reviews.map(async review => {
            const img = new Image(52, 52);
            img.referrerPolicy = "no-referrer";
            img.src = review.avatarUrl;
            await img.decode();
            review.avatar = img;
        });
        if (!signal) return Promise.all(checks);
        if (signal.aborted) throw new Error("reviews-timeout");
        const abort = new Promise((_, reject) => {
            signal.addEventListener("abort", () => reject(new Error("reviews-timeout")), { once: true });
        });
        return Promise.race([Promise.all(checks), abort]);
    }

    function element(tag, className, text) {
        const node = document.createElement(tag);
        node.className = className;
        if (text) node.textContent = text;
        return node;
    }

    function sourceLink(url, className, label) {
        const link = element(url ? "a" : "span", className, label);
        if (url) configureProfileLink(link, url);
        return link;
    }

    // Google Material Icons, toggle/star (Apache 2.0). The viewBox sets the optical padding.
    const STAR_PATH = "M12 17.27 18.18 21l-1.64-7.03L22 9.24l-7.19-.61L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21z";
    const SVG_NS = "http://www.w3.org/2000/svg";

    function reviewStars(rating) {
        const stars = element("span", "google-review-stars");
        stars.setAttribute("role", "img");
        stars.setAttribute("aria-label", rating + " de 5 estrellas");
        for (let i = 1; i <= 5; i++) {
            const star = document.createElementNS(SVG_NS, "svg");
            star.setAttribute("viewBox", "0.5 0 23 23");
            star.setAttribute("aria-hidden", "true");
            star.setAttribute("focusable", "false");
            if (i > rating) star.setAttribute("class", "is-empty");
            const path = document.createElementNS(SVG_NS, "path");
            path.setAttribute("d", STAR_PATH);
            star.append(path);
            stars.append(star);
        }
        return stars;
    }

    function reviewHeader(review) {
        const top = element("div", "google-review-card-top");
        const author = sourceLink(review.authorUrl, "google-review-author");
        const avatar = element("span", "google-review-avatar");
        const img = review.sample ? element("img", "") : review.avatar.cloneNode(false);
        img.alt = "";
        img.width = img.height = 52;
        img.decoding = "async";
        img.referrerPolicy = "no-referrer";
        img.addEventListener("error", () => {
            const parent = top.closest("article, dialog");
            if (!parent) return;
            const notice = element("p", "reviews__status", STATE_MESSAGES.error);
            const profile = sourceLink(PROFILE_URL, "google-review-more", "Ver perfil en Google Maps");
            const close = parent.querySelector(".google-review-modal-close");
            parent.replaceChildren(...(close ? [close] : []), notice, profile);
        }, { once: true });
        if (review.sample) {
            img.className = "sheet-" + review.portrait;
            img.src = "assets/images/demo/avatars.webp";
        }
        avatar.append(img);

        const copy = element("span", "google-review-author-copy");
        const name = element("strong", "", review.authorName);
        name.dir = "auto";
        const date = element("time", "", review.dateLabel);
        date.dateTime = review.publishTime;
        copy.append(name, date);
        if (review.translated) copy.append(element("span", "google-review-flag", "Versión localizada de Google"));
        author.append(avatar, copy);
        top.append(author, reviewStars(review.rating));
        return top;
    }

    function reviewSources(review) {
        const sources = element("div", "google-review-sources");
        const original = sourceLink(review.reviewUrl, "google-review-source");
        const logo = element("img", "");
        logo.src = "assets/vendor/google-maps/GoogleMaps_Logo_Gray.svg";
        logo.width = 98;
        logo.height = 18;
        logo.alt = "Google Maps";
        original.append(logo);
        original.setAttribute("aria-label", review.sample ? "Google Maps · Ejemplo" : "Ver reseña original en Google Maps");
        sources.append(original);
        if (review.flagUrl || review.sample) {
            sources.append(sourceLink(review.flagUrl, "google-review-flag", "Denunciar reseña"));
        }
        return sources;
    }

    function createReviewCard(review) {
        const card = element("article", "google-review-card");
        card.setAttribute("data-review-card", "");
        const text = element("p", "google-review-text", review.text);
        text.dir = "auto";
        const more = element("button", "google-review-more", "Leer reseña completa");
        more.type = "button";
        more.setAttribute("data-review-more", "");
        more.setAttribute("aria-haspopup", "dialog");
        more.hidden = true;
        card.append(reviewHeader(review), text, more, reviewSources(review));
        return card;
    }

    function syncReadMoreButtons(track) {
        track.querySelectorAll("[data-review-card]").forEach((card) => {
            const text = card.querySelector(".google-review-text");
            const button = card.querySelector("[data-review-more]");
            if (!text || !button) {
                return;
            }

            const overflows = text.scrollHeight > text.clientHeight + 2
                || text.scrollWidth > text.clientWidth + 2;
            button.hidden = !overflows;
            card.classList.toggle("has-review-more", overflows);
        });
    }

    function createReviewModal(onClose, sampleNotice) {
        const dialog = element("dialog", "google-review-modal-dialog");
        const close = element("button", "google-review-modal-close", "×");
        close.setAttribute("aria-label", "Cerrar reseña");
        close.type = "button";
        close.autofocus = true;
        close.addEventListener("click", () => dialog.close());
        dialog.addEventListener("close", () => {
            document.body.classList.remove("google-review-modal-open");
            dialog.replaceChildren();
            onClose();
        });
        dialog.addEventListener("click", event => {
            if (event.target !== dialog) return;
            const box = dialog.getBoundingClientRect();
            if (event.clientX < box.left || event.clientX > box.right ||
                event.clientY < box.top || event.clientY > box.bottom) dialog.close();
        });
        document.body.append(dialog);

        return {
            isOpen: () => dialog.open,
            open(review) {
                dialog.setAttribute("aria-label", "Reseña de " + review.authorName);
                const text = element("p", "google-review-modal-text", review.text);
                text.dir = "auto";
                dialog.replaceChildren(close, reviewHeader(review), text, reviewSources(review));
                if (review.sample) dialog.append(element("p", "reviews__status", sampleNotice));
                document.body.classList.add("google-review-modal-open");
                dialog.showModal();
                dialog.scrollTop = 0;
            }
        };
    }

    async function readReviewPayload(response) {
        const stream = response.body;
        if (Number(response.headers.get("content-length")) > MAX_PAYLOAD_SIZE) {
            await stream?.cancel();
            throw new Error("reviews-payload-size");
        }
        if (!stream) throw new Error("reviews-empty-response");

        const reader = stream.getReader();
        const decoder = new TextDecoder("utf-8", { fatal: true });
        let size = 0;
        let text = "";
        try {
            while (true) {
                const { done, value } = await reader.read();
                if (done) break;
                size += value.byteLength;
                if (size > MAX_PAYLOAD_SIZE) {
                    await reader.cancel();
                    throw new Error("reviews-payload-size");
                }
                text += decoder.decode(value, { stream: true });
            }
            return parseReviewPayload(text + decoder.decode());
        } finally {
            reader.releaseLock();
        }
    }

    function parseReviewPayload(body, declaredSize = 0) {
        const source = String(body ?? "");
        const headerSize = Number(declaredSize) || 0;

        if (headerSize > MAX_PAYLOAD_SIZE || source.length > MAX_PAYLOAD_SIZE) {
            throw new Error("reviews-payload-size");
        }

        return normalizePayload(JSON.parse(source));
    }

    function nonEmpty(value) {
        return typeof value === "string" && value.trim() !== "";
    }

    function safeLink(raw, type) {
        if (!nonEmpty(raw) || !/^https:\/\/[^\s\\]+$/i.test(raw)) return null;
        let url;
        try {
            url = new URL(raw);
        } catch {
            return null;
        }
        if (url.protocol !== "https:" || url.username || url.password || url.port) return null;
        const { hostname, pathname } = url;
        if (type === "provider") return /^(?:[a-z0-9-]+\.)+[a-z]{2,}$/.test(hostname) ? url.href : null;
        if (type === "avatar") {
            return /^lh\d+\.googleusercontent\.com$/.test(hostname) && pathname.length > 1 ? url.href : null;
        }
        if (!["google.com", "www.google.com", "maps.google.com"].includes(hostname)) return null;
        if (type === "profile" && (/^\/maps(?:\/|$)/.test(pathname)
            || (hostname === "maps.google.com" && pathname === "/"))) return url.href;
        if (type === "author" && /^\/maps\/contrib\/.+/.test(pathname)) return url.href;
        if (type === "review" && /^\/maps\/(?:reviews|place)\/.+/.test(pathname)) return url.href;
        if (type === "flag" && /^\/(?:local\/review\/rap\/report\/?|maps\/report\/.*)$/.test(pathname)) return url.href;
        return null;
    }

    function normalizePayload(payload) {
        if (payload?.schemaVersion !== 2 || !Array.isArray(payload.reviews)
            || payload.reviews.length > 5) throw new Error("reviews-schema");
        if (payload.status === "empty") return { status: "empty", reviews: [] };
        const sample = payload.sample === true;
        if (payload.status !== "ready" || !sample) throw new Error("reviews-status");
        const profileUrl = safeLink(payload.profileUrl, "profile");
        if (!sample && !profileUrl) throw new Error("reviews-profile");

        const reviews = payload.reviews.map(item => {
            const { authorName, text, publishTime, rating, portrait } = item;
            if (!nonEmpty(authorName) || !nonEmpty(text) || !Number.isInteger(rating)
                || rating < 1 || rating > 5 || !nonEmpty(publishTime)
                || !Number.isFinite(Date.parse(publishTime))) throw new Error("reviews-content");
            const fields = { authorName, text, rating, publishTime, translated: item.translated === true, dateLabel: formatDateLabel(publishTime), sample };
            if (sample && [0, 1, 2].includes(portrait)) return { ...fields, portrait };
            const authorUrl = safeLink(item.authorUrl, "author");
            const reviewUrl = safeLink(item.reviewUrl, "review");
            const avatarUrl = safeLink(item.avatarUrl, "avatar");
            const flagUrl = safeLink(item.flagUrl, "flag");
            if (sample || !authorUrl || !reviewUrl || !avatarUrl || (item.flagUrl != null && !flagUrl)) {
                throw new Error("reviews-attribution");
            }
            return { ...fields, authorUrl, reviewUrl, avatarUrl, flagUrl };
        });
        const { rating, totalReviews } = payload;
        if (!reviews.length || (rating != null && (!Number.isFinite(rating) || rating < 1 || rating > 5))
            || (totalReviews != null && (!Number.isSafeInteger(totalReviews) || totalReviews < reviews.length))
            || !Array.isArray(payload.attributions)) throw new Error("reviews-stats");

        const attributions = payload.attributions.map(({ provider, providerUri }) => {
            const link = safeLink(providerUri, "provider");
            if (!nonEmpty(provider) || (providerUri != null && !link)) throw new Error("reviews-provider");
            return { provider, providerUri: link };
        });
        return { status: "ready", profileUrl, reviews, rating, totalReviews, attributions, sample };
    }

    function clearReviews(ui) {
        ui.track.replaceChildren();
        ui.dots.replaceChildren();
        ui.track.style.transform = "translate3d(0, 0, 0)";
        ui.viewport.hidden = true;
        ui.dots.hidden = true;
        ui.previous.disabled = true;
        ui.next.disabled = true;
    }

    function clearStats(ui) {
        [ui.rating, ui.total, ui.providers].forEach((element) => {
            if (!element) {
                return;
            }
            element.textContent = "";
            element.hidden = true;
        });
    }

    function renderStats(ui, payload) {
        setMetric(ui.rating, payload.rating, (value) => value.toLocaleString("es-AR", {
            minimumFractionDigits: 1,
            maximumFractionDigits: 1
        }));
        setMetric(ui.total, payload.totalReviews, (value) => value.toLocaleString("es-AR"));

        if (ui.providers) {
            const credits = payload.attributions.map(item => sourceLink(item.providerUri, "", item.provider));
            ui.providers.replaceChildren(...credits);
            ui.providers.hidden = !credits.length;
        }
    }

    function setMetric(element, value, formatter) {
        if (!element) {
            return;
        }
        if (!Number.isFinite(value)) {
            element.textContent = "";
            element.hidden = true;
            return;
        }
        element.textContent = formatter(value);
        element.hidden = false;
    }

    function setState(root, statusElement, state) {
        root.dataset.reviewsState = state;
        root.setAttribute("aria-busy", state === "loading" ? "true" : "false");
        if (!statusElement) {
            return;
        }
        statusElement.dataset.state = state;
        statusElement.setAttribute("role", "status");
        statusElement.setAttribute("aria-live", "polite");
        statusElement.textContent = STATE_MESSAGES[state] || STATE_MESSAGES.error;
        statusElement.hidden = false;
    }

    function configureProfileLink(link, profileUrl) {
        if (!link || link.tagName !== "A") {
            return;
        }
        link.href = profileUrl;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        link.referrerPolicy = "no-referrer";
    }

    function resolveEndpoint(value) {
        if (value !== ENDPOINT_PATH) return "";
        const url = new URL(ENDPOINT_PATH, document.baseURI);
        if (url.origin !== window.location.origin || !["http:", "https:"].includes(url.protocol)) return "";
        url.searchParams.set("v", "3.16.3");
        return url.href;
    }

    function formatDateLabel(value) {
        if (!value) {
            return "";
        }
        const timestamp = Date.parse(value);
        if (!Number.isFinite(timestamp)) {
            return "";
        }
        return new Date(timestamp).toLocaleDateString("es-AR", {
            year: "numeric",
            month: "short",
            day: "numeric",
            timeZone: "America/Argentina/Cordoba"
        });
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", boot, { once: true });
    } else {
        boot();
    }
})();
