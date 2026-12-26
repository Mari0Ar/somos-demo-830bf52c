(() => {
    "use strict";

    const PROFILE_URL = "https://maps.app.goo.gl/HiZke5s4AtENhopQ6";
    const ENDPOINT_PATH = "/public/data/google-reviews.json";
    const AUTOPLAY_DELAY = 6800;
    const FETCH_TIMEOUT = 8000;
    const MAX_PAYLOAD_SIZE = 120000;
    const STALE_AFTER = 36 * 60 * 60 * 1000;
    const LIMITS = Object.freeze({ reviews: 5, author: 80, text: 600, date: 40 });
    const STATE_MESSAGES = Object.freeze({
        loading: "Cargando reseñas de Google…",
        preview: "\u200B",
        ready: "Reseñas verificadas en Google.",
        empty: "Google todavía no devolvió reseñas para mostrar. Podés consultar el perfil.",
        error: "No pudimos cargar las reseñas ahora. Podés consultar el perfil de Google.",
        stale: "Mostramos la última actualización disponible de Google."
    });

    let modalSequence = 0;

    function boot() {
        document.querySelectorAll("[data-reviews-widget]").forEach(setupReviewsWidget);
    }

    function setupReviewsWidget(root) {
        const ui = {
            status: root.querySelector("[data-reviews-status]"),
            viewport: root.querySelector("[data-reviews-viewport]"),
            track: root.querySelector("[data-reviews-track]"),
            dots: root.querySelector("[data-reviews-dots]"),
            pause: root.querySelector("[data-rotation]"),
            previous: root.querySelector("[data-reviews-prev]"),
            next: root.querySelector("[data-reviews-next]"),
            rating: root.querySelector("[data-reviews-rating]"),
            total: root.querySelector("[data-reviews-total]"),
            updated: root.querySelector("[data-reviews-updated]"),
            profile: root.querySelector("[data-reviews-profile]")
        };

        if (!ui.viewport || !ui.track || !ui.dots || !ui.previous || !ui.next) {
            setState(root, ui.status, "error");
            return;
        }

        const profileUrl = resolveProfileUrl(root, ui.profile);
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

        configureProfileLink(ui.profile, profileUrl);
        clearStats(ui);
        clearReviews(ui);
        setWidgetState("loading");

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

        function openModal(review, trigger) {
            if (!modal) {
                modal = createReviewModal(profileUrl, motionQuery);
            }
            modal.open(review, trigger);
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

        function applyPayload(normalized) {

            if (normalized.status === "preview") {
                clearReviews(ui);
                clearStats(ui);
                setWidgetState("preview");
                return;
            }

            if (normalized.status === "error") {
                clearReviews(ui);
                clearStats(ui);
                setWidgetState("error");
                return;
            }

            if (normalized.status === "empty" || normalized.reviews.length === 0) {
                clearReviews(ui);
                clearStats(ui);
                setWidgetState("empty");
                return;
            }

            renderReviews(normalized.reviews);
            renderStats(ui, normalized);
            const stale = normalized.status === "stale" || isStale(normalized.generatedAt);
            setWidgetState(stale ? "stale" : "ready");
        }

        async function loadReviews() {
            if (hasLoaded) {
                return;
            }
            hasLoaded = true;

            const endpoint = resolveEndpoint(root.dataset.endpoint);
            if (!endpoint) {
                setWidgetState("error");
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
                    credentials: "same-origin",
                    redirect: "error",
                    referrerPolicy: "same-origin"
                };
                if (controller) {
                    options.signal = controller.signal;
                }

                const response = await fetch(endpoint, options);
                if (!response.ok) {
                    throw new Error("reviews-response");
                }

                applyPayload(await readReviewPayload(response));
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
                openModal(review, button);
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
        document.addEventListener("visibilitychange", syncAutoplay);
        window.addEventListener("resize", syncSlider, { passive: true });

        const motionListener = () => {
            syncSlider();
            syncAutoplay();
        };
        if (typeof motionQuery.addEventListener === "function") {
            motionQuery.addEventListener("change", motionListener);
        } else if (typeof motionQuery.addListener === "function") {
            motionQuery.addListener(motionListener);
        }

        if ("IntersectionObserver" in window) {
            const visibilityObserver = new IntersectionObserver((entries) => {
                const entry = entries[0];
                isVisible = Boolean(entry?.isIntersecting && entry.intersectionRatio > 0);
                syncAutoplay();
            }, { threshold: [0, 0.05] });
            visibilityObserver.observe(root);

            const loadObserver = new IntersectionObserver((entries) => {
                if (!entries.some((entry) => entry.isIntersecting)) {
                    return;
                }
                loadObserver.disconnect();
                loadReviews();
            }, { rootMargin: "320px 0px" });
            loadObserver.observe(root);
        } else {
            loadReviews();
        }
    }

    function createReviewCard(review) {
        const card = document.createElement("article");
        card.className = "google-review-card";
        card.setAttribute("data-review-card", "");

        const top = document.createElement("div");
        top.className = "google-review-card-top";

        const author = document.createElement("div");
        author.className = "google-review-author";

        const avatar = document.createElement("span");
        avatar.className = "google-review-avatar";
        avatar.setAttribute("aria-hidden", "true");
        avatar.textContent = buildInitials(review.authorName);

        const authorCopy = document.createElement("div");
        authorCopy.className = "google-review-author-copy";
        const authorName = document.createElement("strong");
        authorName.textContent = review.authorName;
        const date = document.createElement("span");
        date.textContent = review.dateLabel;
        authorCopy.append(authorName, date);
        author.append(avatar, authorCopy);

        const googleMark = document.createElement("span");
        googleMark.className = "google-review-mark";
        googleMark.setAttribute("aria-hidden", "true");
        const googleIcon = document.createElement("i");
        googleIcon.className = "fa-brands fa-google";
        googleMark.appendChild(googleIcon);
        top.append(author, googleMark);

        const stars = document.createElement("span");
        stars.className = "google-review-stars";
        stars.setAttribute("role", "img");
        stars.textContent = review.rating ? "★".repeat(review.rating) : "";
        stars.setAttribute(
            "aria-label",
            review.rating ? `${review.rating} de 5 estrellas` : "Calificación no disponible"
        );

        const text = document.createElement("p");
        text.className = "google-review-text";
        text.textContent = review.text;

        const more = document.createElement("button");
        more.type = "button";
        more.className = "google-review-more";
        more.setAttribute("data-review-more", "");
        more.textContent = "Leer reseña completa";
        more.hidden = true;

        const accent = document.createElement("span");
        accent.className = "google-review-accent";
        accent.setAttribute("aria-hidden", "true");

        card.append(top, stars, text, more, accent);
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
                || text.scrollWidth > text.clientWidth + 2
                || text.textContent.length > 180;
            button.hidden = !overflows;
            card.classList.toggle("has-review-more", overflows);
        });
    }

    function createReviewModal(profileUrl, motionQuery) {
        const titleId = `googleReviewModalTitle-${++modalSequence}`;
        const modal = document.createElement("div");
        modal.className = "google-review-modal";
        modal.hidden = true;
        modal.setAttribute("data-review-modal", "");

        const backdrop = document.createElement("div");
        backdrop.className = "google-review-modal-backdrop";
        backdrop.setAttribute("data-review-modal-close", "");

        const dialog = document.createElement("div");
        dialog.className = "google-review-modal-dialog";
        dialog.setAttribute("role", "dialog");
        dialog.setAttribute("aria-modal", "true");
        dialog.setAttribute("aria-labelledby", titleId);
        dialog.tabIndex = -1;

        const close = document.createElement("button");
        close.type = "button";
        close.className = "google-review-modal-close";
        close.setAttribute("aria-label", "Cerrar reseña");
        close.setAttribute("data-review-modal-close", "");
        const closeIcon = document.createElement("i");
        closeIcon.className = "fa-solid fa-xmark";
        closeIcon.setAttribute("aria-hidden", "true");
        close.appendChild(closeIcon);

        const head = document.createElement("div");
        head.className = "google-review-modal-head";
        const stars = document.createElement("p");
        stars.className = "google-review-modal-stars";
        const author = document.createElement("h4");
        author.id = titleId;
        const date = document.createElement("p");
        date.className = "google-review-modal-date";
        head.append(stars, author, date);

        const text = document.createElement("p");
        text.className = "google-review-modal-text";

        const actions = document.createElement("div");
        actions.className = "google-review-modal-actions";
        const link = document.createElement("a");
        link.className = "google-review-modal-link";
        link.href = profileUrl;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        link.referrerPolicy = "no-referrer";
        link.textContent = "Ver perfil en Google";
        actions.appendChild(link);

        dialog.append(close, head, text, actions);
        modal.append(backdrop, dialog);
        document.body.appendChild(modal);

        let returnFocus = null;
        let closeTimer = 0;
        let isClosing = false;

        function finishClose() {
            window.clearTimeout(closeTimer);
            closeTimer = 0;
            isClosing = false;
            modal.hidden = true;
            document.body.classList.remove("google-review-modal-open");

            if (returnFocus && returnFocus.isConnected) {
                window.requestAnimationFrame(() => returnFocus.focus());
            }
        }

        function closeModal() {
            if (modal.hidden || isClosing) {
                return;
            }

            isClosing = true;
            modal.classList.remove("is-open");
            const exitDuration = motionQuery?.matches ? 190 : 260;
            closeTimer = window.setTimeout(finishClose, exitDuration);
        }

        modal.querySelectorAll("[data-review-modal-close]").forEach((trigger) => {
            trigger.addEventListener("click", closeModal);
        });

        modal.addEventListener("keydown", (event) => {
            if (event.key === "Escape") {
                event.preventDefault();
                closeModal();
                return;
            }

            if (event.key !== "Tab") {
                return;
            }

            const focusable = Array.from(
                modal.querySelectorAll("a[href], button:not([disabled]), [tabindex]:not([tabindex='-1'])")
            ).filter((element) => !element.hidden);
            const first = focusable[0];
            const last = focusable[focusable.length - 1];

            if (!first || !last) {
                event.preventDefault();
                dialog.focus();
            } else if (event.shiftKey && document.activeElement === first) {
                event.preventDefault();
                last.focus();
            } else if (!event.shiftKey && document.activeElement === last) {
                event.preventDefault();
                first.focus();
            }
        });

        return {
            open(review, trigger) {
                window.clearTimeout(closeTimer);
                closeTimer = 0;
                isClosing = false;
                returnFocus = trigger || document.activeElement;
                author.textContent = review.authorName;
                date.textContent = review.dateLabel;
                text.textContent = review.text;
                stars.textContent = review.rating ? "★".repeat(review.rating) : "";
                stars.setAttribute(
                    "aria-label",
                    review.rating ? `${review.rating} de 5 estrellas` : "Calificación no disponible"
                );
                modal.hidden = false;
                document.body.classList.add("google-review-modal-open");
                window.requestAnimationFrame(() => {
                    modal.classList.add("is-open");
                    close.focus();
                });
            },
            close: closeModal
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
        const decoder = new TextDecoder();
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

    function normalizePayload(payload) {
        if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
            throw new Error("reviews-schema");
        }

        if (Object.prototype.hasOwnProperty.call(payload, "schemaVersion")
            && Number(payload.schemaVersion) !== 1) {
            throw new Error("reviews-schema-version");
        }

        const rawReviews = payload.reviews || payload.result?.reviews || [];
        const reviews = Array.isArray(rawReviews)
            ? rawReviews.slice(0, LIMITS.reviews).map(normalizeReview).filter(Boolean)
            : [];
        const rating = boundedNumber(
            firstDefined(payload.rating, payload.averageRating, payload.result?.rating),
            0,
            5
        );
        const totalReviews = boundedInteger(
            firstDefined(
                payload.totalReviews,
                payload.totalReviewCount,
                payload.userRatingCount,
                payload.result?.userRatingCount
            ),
            0,
            10000000
        );
        const generatedAt = boundedString(
            firstDefined(payload.generatedAt, payload.updatedAt, payload.syncedAt),
            64
        );
        const explicitStatus = boundedString(payload.status, 16).toLowerCase();
        const allowedStatuses = new Set(["preview", "ready", "empty", "error", "stale"]);
        let status = allowedStatuses.has(explicitStatus) ? explicitStatus : "";

        // Compatibilidad de lectura con el fixture histórico mientras el workflow migra al esquema 1.
        if (!status) {
            if (payload.isPlaceholder === true) {
                status = "preview";
            } else if (reviews.length) {
                status = "ready";
            } else {
                status = "empty";
            }
        }

        return {
            status,
            generatedAt,
            rating,
            totalReviews,
            reviews: status === "preview" || status === "error" || status === "empty" ? [] : reviews
        };
    }

    function normalizeReview(source) {
        if (!source || typeof source !== "object" || Array.isArray(source)) {
            return null;
        }

        const rawAuthor = firstDefined(
            source.authorName,
            source.author_name,
            source.authorAttribution?.displayName,
            source.reviewer?.displayName,
            source.author
        );
        const rawText = firstDefined(
            source.text?.text,
            source.comment,
            source.originalText?.text,
            typeof source.text === "string" ? source.text : null
        );
        const text = boundedString(rawText, LIMITS.text);
        if (!text) {
            return null;
        }

        const dateSource = firstDefined(
            source.relativeTimeDescription,
            source.relativePublishTimeDescription
        );
        const dateLabel = boundedString(
            dateSource || formatDateLabel(
                firstDefined(source.publishTime, source.createTime, source.updateTime, source.reviewTime)
            ),
            LIMITS.date
        );

        return {
            authorName: boundedString(rawAuthor, LIMITS.author) || "Cliente de Google",
            rating: normalizeRating(firstDefined(source.rating, source.starRating, source.stars)),
            text,
            dateLabel
        };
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
        [ui.rating, ui.total, ui.updated].forEach((element) => {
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

        if (!ui.updated) {
            return;
        }
        const timestamp = Date.parse(payload.generatedAt);
        if (!Number.isFinite(timestamp)) {
            ui.updated.textContent = "";
            ui.updated.hidden = true;
            return;
        }

        ui.updated.textContent = `Actualizado ${new Date(timestamp).toLocaleString("es-AR", {
            dateStyle: "medium",
            timeStyle: "short"
        })}`;
        ui.updated.hidden = false;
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

    function resolveProfileUrl(root, link) {
        const candidates = [
            root.dataset.profileUrl,
            link?.getAttribute("href"),
            PROFILE_URL
        ];
        return candidates.map(sanitizeGoogleProfileUrl).find(Boolean) || PROFILE_URL;
    }

    function sanitizeGoogleProfileUrl(value) {
        if (!value) {
            return "";
        }

        try {
            const url = new URL(String(value));
            const host = url.hostname.toLowerCase();
            const isMapsShortLink = host === "maps.app.goo.gl";
            const isGoogleMapsPage = ["google.com", "www.google.com", "maps.google.com"].includes(host)
                && (url.pathname.startsWith("/maps") || host === "maps.google.com");

            if (url.protocol !== "https:" || url.username || url.password
                || (!isMapsShortLink && !isGoogleMapsPage)) {
                return "";
            }
            return url.href;
        } catch (error) {
            return "";
        }
    }

    function resolveEndpoint(value) {
        if (!value) {
            return "";
        }

        try {
            const url = new URL(value, document.baseURI);
            if (url.origin !== window.location.origin || url.username || url.password
                || !url.pathname.endsWith(ENDPOINT_PATH)) {
                return "";
            }
            url.hash = "";
            return url.href;
        } catch (error) {
            return "";
        }
    }

    function normalizeRating(value) {
        const labels = {
            ONE: 1,
            TWO: 2,
            THREE: 3,
            FOUR: 4,
            FIVE: 5,
            ONE_STAR: 1,
            TWO_STARS: 2,
            THREE_STARS: 3,
            FOUR_STARS: 4,
            FIVE_STARS: 5
        };
        const normalized = typeof value === "string" && labels[value.toUpperCase()]
            ? labels[value.toUpperCase()]
            : Number(value);
        if (!Number.isFinite(normalized)) {
            return null;
        }
        return Math.round(Math.min(5, Math.max(1, normalized)));
    }

    function boundedNumber(value, minimum, maximum) {
        if (value === null || value === undefined || value === "") {
            return null;
        }
        const number = Number(value);
        return Number.isFinite(number) ? Math.min(maximum, Math.max(minimum, number)) : null;
    }

    function boundedInteger(value, minimum, maximum) {
        const number = boundedNumber(value, minimum, maximum);
        return number === null ? null : Math.round(number);
    }

    function boundedString(value, maximumLength) {
        if (value === null || value === undefined) {
            return "";
        }
        return Array.from(String(value).trim()).slice(0, maximumLength).join("");
    }

    function firstDefined(...values) {
        return values.find((value) => value !== null && value !== undefined);
    }

    function buildInitials(name) {
        return name.split(/\s+/u)
            .filter(Boolean)
            .slice(0, 2)
            .map((part) => Array.from(part)[0]?.toLocaleUpperCase("es-AR") || "")
            .join("") || "G";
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
            month: "short"
        });
    }

    function isStale(value) {
        const timestamp = Date.parse(value);
        if (!Number.isFinite(timestamp)) {
            return true;
        }
        const age = Date.now() - timestamp;
        return age > STALE_AFTER || age < -10 * 60 * 1000;
    }

    if (globalThis.__SOMOS_TEST_MODE__ === true) {
        Object.defineProperty(globalThis, "__SOMOS_REVIEWS_TESTING__", {
            configurable: true,
            value: Object.freeze({
                maxPayloadSize: MAX_PAYLOAD_SIZE,
                normalizePayload,
                readReviewPayload,
                parseReviewPayload
            })
        });
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", boot, { once: true });
    } else {
        boot();
    }
})();
