(() => {
    "use strict";

    const HERO_PHRASES = Object.freeze([
        "Soluciones Contables.",
        "Asesoramiento personalizado.",
        "Estrategia y planificación.",
        "Crecimiento para tu empresa."
    ]);
    const HERO_PHRASE_HOLD = 5600;
    const HERO_PHRASE_EXIT = 320;
    const HERO_CAROUSEL_DELAY = 4400;
    const CLIENTS_STEP_DELAY = 2800;
    const CLIENTS_STEP_DURATION = 560;
    const CLIENTS_STEP_EASING = "cubic-bezier(0.77, 0, 0.175, 1)";

    let teardownRuntime = null;

    function boot() {
        if (teardownRuntime) {
            return;
        }

        teardownRuntime = createRuntime();
    }

    function stop() {
        if (!teardownRuntime) {
            return;
        }

        teardownRuntime();
        teardownRuntime = null;
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", boot, { once: true });
    } else {
        boot();
    }

    window.addEventListener("pagehide", stop);
    window.addEventListener("pageshow", (event) => {
        if (event.persisted) {
            boot();
        }
    });

    function createRuntime() {
        const abortController = typeof AbortController === "function"
            ? new AbortController()
            : null;
        const fallbackListeners = [];
        const moduleCleanups = [];
        const reducedMotion = typeof window.matchMedia === "function"
            ? window.matchMedia("(prefers-reduced-motion: reduce)")
            : createStaticMediaQuery();
        let destroyed = false;

        function listen(target, type, handler, options) {
            if (!target || typeof target.addEventListener !== "function") {
                return;
            }

            if (abortController) {
                const signalOptions = typeof options === "boolean"
                    ? { capture: options, signal: abortController.signal }
                    : { ...(options || {}), signal: abortController.signal };

                try {
                    target.addEventListener(type, handler, signalOptions);
                    return;
                } catch (_error) {
                    // Older EventTarget implementations do not accept AbortSignal.
                }
            }

            target.addEventListener(type, handler, options);
            fallbackListeners.push(() => {
                target.removeEventListener(type, handler, options);
            });
        }

        function listenToMediaQuery(query, handler) {
            if (typeof query.addEventListener === "function") {
                listen(query, "change", handler);
                return;
            }

            if (typeof query.addListener === "function") {
                query.addListener(handler);
                fallbackListeners.push(() => query.removeListener(handler));
            }
        }

        const environment = {
            listen,
            listenToMediaQuery,
            reducedMotion,
            isDestroyed: () => destroyed
        };

        moduleCleanups.push(initBrandWaves(environment));
        moduleCleanups.push(initEntryEffects(environment));
        moduleCleanups.push(initAdvisoryCues(environment));

        document.querySelectorAll("[data-hero]").forEach((hero) => {
            moduleCleanups.push(initHeroText(hero, environment));
            moduleCleanups.push(initHeroCarousel(hero, environment));
        });

        document.querySelectorAll("[data-clients-marquee]").forEach((marquee) => {
            moduleCleanups.push(initClientsMarquee(marquee, environment));
        });

        return () => {
            if (destroyed) {
                return;
            }

            destroyed = true;

            moduleCleanups.reverse().forEach((cleanup) => {
                if (typeof cleanup === "function") {
                    cleanup();
                }
            });

            abortController?.abort();
            fallbackListeners.reverse().forEach((removeListener) => removeListener());
        };
    }

    function initEntryEffects(environment) {
        if (!("IntersectionObserver" in window) || environment.reducedMotion.matches) return null;
        const targets = document.querySelectorAll("[data-heading-entry], .eyebrow");
        if (!targets.length) return null;

        const observer = new IntersectionObserver(entries => {
            entries.forEach(entry => {
                if (!entry.isIntersecting) return;
                observer.unobserve(entry.target);
                entry.target.classList.add("heading-entered");
            });
        }, { threshold: 0.15 });

        targets.forEach(element => {
            if (!element.classList.contains("heading-entered")) observer.observe(element);
        });
        return () => observer.disconnect();
    }

    function initAdvisoryCues(environment) {
        const cues = Array.from(document.querySelectorAll(".advisory-cue"));
        if (!cues.length) return null;

        const pause = document.querySelector('[data-rotation="advisory"]');
        const visible = new Set();
        let current = null;

        function nextVisible() {
            const start = cues.indexOf(current);
            for (let step = 1; step <= cues.length; step++) {
                const cue = cues[(start + step) % cues.length];
                if (visible.has(cue)) return cue;
            }
            return null;
        }

        function sync() {
            const reduced = environment.reducedMotion.matches;
            if (pause) pause.hidden = reduced;
            if (!visible.has(current)) current = nextVisible();
            const still = reduced || pause?.hasAttribute("data-paused");
            cues.forEach(cue => {
                const selected = cue === current && !document.hidden;
                cue.classList.toggle("cue-entered", selected && !still);
                cue.classList.toggle("cue-still", selected && !!still);
            });
        }

        // The fade is the only clock. Ignore events from the hand and its two rings.
        function advance(event) {
            if (event.target !== current || event.animationName !== "advisory-visit") return;
            current = nextVisible();
            sync();
        }

        const observer = "IntersectionObserver" in window ? new IntersectionObserver(entries => {
            for (const entry of entries) {
                if (entry.isIntersecting && entry.intersectionRatio >= .5) visible.add(entry.target);
                else visible.delete(entry.target);
            }
            sync();
        }, { threshold: .5 }) : null;
        cues.forEach(cue => {
            environment.listen(cue, "animationiteration", advance);
            if (observer) observer.observe(cue);
            else visible.add(cue);
        });
        environment.listen(pause, "change", sync);
        environment.listen(document, "visibilitychange", sync);
        environment.listenToMediaQuery(environment.reducedMotion, sync);
        sync();
        return () => observer?.disconnect();
    }

    function initBrandWaves(environment) {
        const waves = Array.from(document.querySelectorAll(".brand-wave"));

        if (!waves.length) {
            return null;
        }

        const visibleWaves = new WeakMap();
        const canObserve = "IntersectionObserver" in window;
        let observer = null;

        waves.forEach((wave) => {
            visibleWaves.set(wave, !canObserve);
            wave.setAttribute("aria-hidden", "true");
        });

        function syncWaveState() {
            waves.forEach((wave) => {
                const hasLayer = Boolean(wave.querySelector(".brand-wave__layer"));
                const shouldPause = environment.reducedMotion.matches
                    || document.hidden
                    || !visibleWaves.get(wave)
                    || !hasLayer;

                wave.classList.toggle("is-paused", shouldPause);
            });
        }

        if (canObserve) {
            observer = new IntersectionObserver(
                (entries) => {
                    entries.forEach((entry) => {
                        visibleWaves.set(entry.target, entry.isIntersecting);
                    });
                    syncWaveState();
                },
                {
                    rootMargin: "120px 0px",
                    threshold: 0.01
                }
            );

            waves.forEach((wave) => observer.observe(wave));
        }

        environment.listen(document, "visibilitychange", syncWaveState);
        environment.listenToMediaQuery(environment.reducedMotion, syncWaveState);
        syncWaveState();

        return () => {
            observer?.disconnect();
            waves.forEach((wave) => wave.classList.remove("is-paused"));
        };
    }

    function initHeroText(hero, environment) {
        const dynamic = hero.querySelector("[data-hero-dynamic]");
        if (!dynamic) return null;

        const pause = hero.querySelector("[data-rotation]");
        const phrases = HERO_PHRASES.map((text, index) => {
            const phrase = document.createElement("span");
            phrase.className = "hero-phrase";
            let offset = 0;

            // Each word occupies its final width even before its letters appear.
            for (const word of text.split(" ")) {
                const part = document.createElement("span");
                part.className = "hero-word";
                part.textContent = word;
                part.style.setProperty("--write-delay", offset * 34 + "ms");
                part.style.setProperty("--write-time", word.length * 34 + "ms");
                part.style.backgroundSize = (100 * text.length / word.length) + "% 100%";
                part.style.backgroundPositionX = (100 * offset / Math.max(1, text.length - word.length)) + "%";
                phrase.append(part, " ");
                offset += word.length + 1;
            }

            phrase.classList.toggle("is-current", index === 0);
            return phrase;
        });
        dynamic.replaceChildren(...phrases);

        let index = 0;
        let timer = 0;
        let completed = false;
        let inView = true;
        let observer = null;

        function sync() {
            window.clearTimeout(timer);
            phrases[index].classList.remove("is-departing");
            if (environment.reducedMotion.matches) {
                phrases.forEach((phrase, i) => {
                    phrase.classList.toggle("is-current", i === 0);
                    phrase.classList.remove("is-writing");
                });
                index = 0;
                completed = false;
                return;
            }
            if (document.hidden || !inView || completed || pause?.hasAttribute("data-paused")) return;

            timer = window.setTimeout(() => {
                const outgoing = phrases[index];
                outgoing.classList.add("is-departing");
                timer = window.setTimeout(() => {
                    outgoing.classList.remove("is-current", "is-writing", "is-departing");
                    index = (index + 1) % phrases.length;
                    phrases[index].classList.add("is-current", "is-writing");
                    completed = index === 0;
                    sync();
                }, HERO_PHRASE_EXIT);
            }, HERO_PHRASE_HOLD);
        }

        if ("IntersectionObserver" in window) {
            observer = new IntersectionObserver(([entry]) => {
                if (inView !== entry.isIntersecting) {
                    inView = entry.isIntersecting;
                    sync();
                }
            });
            observer.observe(hero);
        }
        environment.listen(document, "visibilitychange", sync);
        environment.listen(pause, "change", sync);
        environment.listenToMediaQuery(environment.reducedMotion, sync);
        sync();

        return () => {
            window.clearTimeout(timer);
            observer?.disconnect();
            dynamic.textContent = HERO_PHRASES[0];
        };
    }

    function initHeroCarousel(hero, environment) {
        const slides = Array.from(hero.querySelectorAll("[data-hero-slide]"));
        const dots = Array.from(hero.querySelectorAll("[data-hero-dot]"));

        if (!slides.length) {
            return null;
        }

        const pause = hero.querySelector("[data-rotation]");
        const mark = hero.querySelector(".hero-dot__mark");
        const trail = hero.querySelector(".hero-dots__trail");
        const tailWindow = trail?.querySelector("[data-trail-window]");
        const tailGradient = trail?.querySelector("linearGradient");
        const hopPath = trail?.querySelector("path");
        const wrappedTrail = trail?.querySelector("[data-trail-wrap]");
        let markAngle = 0;
        const canObserve = "IntersectionObserver" in window;
        let activeIndex = Math.max(0, slides.findIndex((slide) => slide.classList.contains("is-active")));
        let requestedIndex = activeIndex;
        let autoplayTimer = 0;
        let isVisible = !canObserve;
        let isHovered = false;
        let hasFocus = false;
        let observer = null;

        function ensureImage(index, preload = false) {
            const normalizedIndex = modulo(index, slides.length);
            const slide = slides[normalizedIndex];
            const image = slide?.matches("img")
                ? slide
                : slide?.querySelector("img");

            if (!image) {
                return;
            }

            if (preload && image.dataset.src) image.fetchPriority = "low";
            if (!preload && image.fetchPriority === "low") image.fetchPriority = "auto";
            if (image.dataset.src && !image.getAttribute("src")) {
                image.loading = "eager";
                image.setAttribute("src", image.dataset.src);
                image.removeAttribute("data-src");
            }

            if (image.dataset.srcset && !image.getAttribute("srcset")) {
                image.setAttribute("srcset", image.dataset.srcset);
                image.removeAttribute("data-srcset");
            }
            return image;
        }

        async function warmImages(index) {
            const current = ensureImage(index);
            if (environment.reducedMotion.matches || slides.length < 2) return;
            // Reserve the initial connection for the visible photo and its fonts.
            if (current?.decode && !current.complete) {
                try {
                    await current.decode();
                } catch {
                    // A missing first image must not block the next one.
                }
            }
            if (environment.isDestroyed() || environment.reducedMotion.matches || requestedIndex !== index) return;
            ensureImage(index + 1, true);
        }

        function settleMark() {
            mark?.getAnimations?.().forEach(animation => animation.cancel());
            trail?.getAnimations?.().forEach(animation => animation.cancel());
            tailWindow?.getAnimations?.().forEach(animation => animation.cancel());
        }

        function drawHopTrail(startX, travel, endY, dy, apex, ascent, descent, duration, period) {
            if (!tailWindow || Math.abs(travel) < 1) return;
            const endX = startX + travel;
            // Same parabola as the mark. Only the fading sliver directly behind it is visible.
            const controlX = startX + travel / 2;
            const controlY = endY + apex - ascent * descent;
            hopPath.setAttribute("d",
                `M ${startX} ${endY + dy} Q ${controlX} ${controlY} ${endX} ${endY}`);

            const forward = travel > 0;
            const length = Math.min(32, Math.abs(travel) * .9);
            const windowAt = x => `translateX(${forward ? x - length : x}px)`;
            tailWindow.setAttribute("width", length);
            tailGradient.setAttribute("x1", forward ? "0%" : "100%");
            tailGradient.setAttribute("x2", forward ? "100%" : "0%");
            wrappedTrail.setAttribute("display", period ? "inline" : "none");
            wrappedTrail.setAttribute("transform", `translate(${-period} 0)`);

            // After landing, let the trailing edge catch up to the stationary icon.
            const total = duration + Math.min(110, duration * length / Math.abs(travel));
            tailWindow.animate([
                { transform: windowAt(startX) },
                { transform: windowAt(endX), offset: duration / total },
                { transform: windowAt(endX + (forward ? length : -length)) }
            ], total);
            trail.animate([
                { opacity: .94 },
                { opacity: .94, offset: duration / total },
                { opacity: 0 }
            ], total);
        }

        function moveMark(previous, next, allowHop) {
            const target = dots[next];
            if (!mark || !target) return;
            if (mark.parentElement === target) {
                if (!allowHop) settleMark();
                return;
            }
            const wraps = previous === dots.length - 1 && next === 0;
            let endAngle = markAngle + (wraps || next > previous ? 360 : -360);
            if (allowHop && !environment.reducedMotion.matches && mark.animate) {
                // Read the actual pose, including a jump interrupted between two destinations.
                const from = mark.getBoundingClientRect();
                const to = target.getBoundingClientRect();
                const row = target.parentElement.getBoundingClientRect();
                const startX = from.x + from.width / 2 - row.x;
                const dx = from.x + from.width / 2 - to.x - to.width / 2;
                const dy = from.y + from.height / 2 - to.y - to.height / 2;
                const radius = mark.offsetWidth / 2;
                // A fast second click can arrive while the mark is still near the first dot.
                const period = wraps && dx > row.width / 2 ? row.width + radius * 2 : 0;
                const travel = period - dx;
                let fromAngle = markAngle;
                if (mark.getAnimations().length) {
                    const matrix = new DOMMatrixReadOnly(getComputedStyle(mark).transform);
                    const angle = Math.atan2(matrix.b, matrix.a) * 180 / Math.PI;
                    fromAngle += modulo(angle - markAngle + 180, 360) - 180;
                }
                endAngle = fromAngle + (travel >= 0 ? 360 : -360);

                settleMark();
                target.append(mark);
                const duration = 320 + Math.min(100, Math.abs(travel) * 0.65);
                const apex = Math.min(0, dy) - Math.min(22, 10 + Math.abs(travel) / 8);
                const ascent = Math.sqrt(dy - apex);
                const descent = Math.sqrt(-apex);
                const endY = to.y + to.height / 2 - row.y;
                drawHopTrail(startX, travel, endY, dy, apex, ascent, descent, duration, period);
                const horizontalFrame = (offset, x) => ({
                    offset,
                    transform: `translateX(${x}px) rotate(${fromAngle + (endAngle - fromAngle) * offset}deg)`
                });
                const horizontal = [horizontalFrame(0, dx)];
                if (period) {
                    // Switch edges only while the full icon is outside the clipped control.
                    const toSeam = row.width + radius - startX;
                    const seam = Math.max(0, Math.min(1, toSeam / travel));
                    horizontal.push(horizontalFrame(seam, dx + toSeam), horizontalFrame(seam, dx + toSeam - period));
                }
                horizontal.push(horizontalFrame(1, 0));
                mark.animate(horizontal, duration);
                mark.animate([
                    { translate: `0 ${dy}px`, easing: "cubic-bezier(.333333,.666667,.666667,1)" },
                    { translate: `0 ${apex}px`, offset: ascent / (ascent + descent), easing: "cubic-bezier(.333333,0,.666667,.333333)" },
                    { translate: "0 0" }
                ], duration);
            } else {
                settleMark();
                target.append(mark);
            }
            markAngle = endAngle;
            mark.style.transform = `rotate(${endAngle}deg)`;
        }

        async function render(index, allowHop = true, automatic = false) {
            const next = modulo(index, slides.length);
            requestedIndex = next;
            if (next !== activeIndex) {
                const image = ensureImage(next);
                if (image?.decode) {
                    try {
                        await image.decode();
                    } catch {
                        return;
                    }
                }
                if (next !== requestedIndex || environment.isDestroyed() || (automatic && shouldPause())) return;
            }
            const previous = activeIndex;
            activeIndex = next;

            moveMark(previous, next, allowHop);
            slides.forEach((slide, slideIndex) => {
                const isActive = slideIndex === activeIndex;
                slide.classList.toggle("is-previous", !isActive && slideIndex === previous);
                slide.classList.toggle("is-active", isActive);
                slide.classList.toggle("is-revealing", isActive && previous !== activeIndex && !environment.reducedMotion.matches);
                slide.setAttribute("aria-hidden", isActive ? "false" : "true");
            });

            dots.forEach((dot, dotIndex) => {
                const isActive = dotIndex === activeIndex;
                dot.classList.toggle("is-active", isActive);

                if (isActive) {
                    dot.setAttribute("aria-current", "true");
                } else {
                    dot.removeAttribute("aria-current");
                }
            });

            warmImages(activeIndex);
        }

        function clearAutoplay() {
            window.clearTimeout(autoplayTimer);
            autoplayTimer = 0;
        }

        function shouldPause() {
            return slides.length < 2
                || pause?.hasAttribute("data-paused")
                || environment.reducedMotion.matches
                || document.hidden
                || !isVisible
                || isHovered
                || hasFocus;
        }

        function syncAutoplay() {
            clearAutoplay();

            if (pause) pause.hidden = slides.length < 2 || environment.reducedMotion.matches;
            const paused = shouldPause();
            hero.classList.toggle("is-hero-carousel-paused", paused);

            if (paused) {
                return;
            }

            autoplayTimer = window.setTimeout(() => {
                autoplayTimer = 0;
                render(activeIndex + 1, true, true);
                syncAutoplay();
            }, HERO_CAROUSEL_DELAY);
        }

        environment.listen(pause, "change", syncAutoplay);
        dots.forEach((dot, index) => {
            environment.listen(dot, "click", (event) => {
                render(index, event.detail > 0);
                syncAutoplay();
            });
        });

        const stage = hero.querySelector("[data-hero-stage]") || hero;
        environment.listen(stage, "pointerenter", (event) => {
            if (event.pointerType !== "mouse") return;
            isHovered = true;
            syncAutoplay();
        });
        environment.listen(stage, "pointerleave", () => {
            isHovered = false;
            syncAutoplay();
        });
        environment.listen(hero, "focusin", (event) => {
            hasFocus = event.target.matches(":focus-visible");
            syncAutoplay();
        });
        environment.listen(hero, "focusout", (event) => {
            hasFocus = Boolean(event.relatedTarget?.matches(":focus-visible") && hero.contains(event.relatedTarget));
            syncAutoplay();
        });
        environment.listen(document, "visibilitychange", () => {
            if (document.hidden) settleMark();
            syncAutoplay();
        });
        environment.listenToMediaQuery(environment.reducedMotion, () => {
            settleMark();
            render(activeIndex);
            syncAutoplay();
        });

        if (canObserve) {
            observer = new IntersectionObserver(
                (entries) => {
                    entries.forEach((entry) => {
                        isVisible = entry.isIntersecting;
                    });
                    syncAutoplay();
                },
                {
                    rootMargin: "160px 0px",
                    threshold: 0.12
                }
            );
            observer.observe(hero);
        }

        render(activeIndex);
        syncAutoplay();

        return () => {
            clearAutoplay();
            settleMark();
            requestedIndex = -1;
            observer?.disconnect();
            hero.classList.remove("is-hero-carousel-paused");
        };
    }

    function initClientsMarquee(root, environment) {
        const pause = root.querySelector("[data-rotation]");
        const track = root.querySelector("[data-clients-track]");
        const previousButton = root.querySelector("[data-clients-prev]");
        const nextButton = root.querySelector("[data-clients-next]");
        const status = root.querySelector("[data-clients-status]");

        if (!track) {
            return null;
        }

        const originalCards = Array.from(track.children);
        const trackStyle = track.style || Object.create(null);
        const originalTransition = trackStyle.transition || "";
        const originalTransform = trackStyle.transform || "";
        const canObserve = "IntersectionObserver" in window;
        let observer = null;
        let isVisible = !canObserve;
        let isHovered = false;
        let hasFocus = false;
        let isStepping = false;
        let autoplayTimer = 0;
        let transitionTimer = 0;
        let transitionFrame = 0;

        function getCardStep() {
            const firstCard = track.firstElementChild;

            if (!firstCard) {
                return Math.max(1, root.clientWidth * 0.7);
            }

            const trackStyles = window.getComputedStyle(track);
            const trackGap = parseFloat(trackStyles.columnGap || trackStyles.gap || "0") || 0;
            return Math.max(1, firstCard.getBoundingClientRect().width + trackGap);
        }

        function getClientCards() {
            return Array.from(track.children);
        }

        function announceVisibleClient() {
            if (!status) {
                return;
            }

            const cards = getClientCards();

            if (!cards.length) {
                status.textContent = "";
                return;
            }

            const card = cards[0];
            const image = card?.querySelector?.("img[alt]");
            const label = image?.getAttribute("alt")?.trim()
                || card?.getAttribute?.("aria-label")?.trim()
                || "";
            status.textContent = label
                ? "Marca visible: " + label + "."
                : "Marca siguiente visible.";
        }

        function clearAutoplay() {
            window.clearTimeout(autoplayTimer);
            autoplayTimer = 0;
        }

        function shouldPause() {
            return getClientCards().length < 2
                || pause?.hasAttribute("data-paused")
                || environment.reducedMotion.matches
                || document.hidden
                || !isVisible
                || isHovered
                || hasFocus
                || isStepping;
        }

        function syncAutoplay() {
            clearAutoplay();
            if (pause) pause.hidden = track.children.length < 2 || environment.reducedMotion.matches;
            const paused = shouldPause();
            root.classList.toggle("is-paused", paused);

            if (paused) {
                return;
            }

            autoplayTimer = window.setTimeout(() => {
                autoplayTimer = 0;
                stepClients(1, false);
            }, CLIENTS_STEP_DELAY);
        }

        function clearTransitionWork() {
            window.clearTimeout(transitionTimer);
            transitionTimer = 0;

            if (transitionFrame) {
                window.cancelAnimationFrame(transitionFrame);
                transitionFrame = 0;
            }
        }

        function finishStep(direction, movedCard, announce) {
            clearTransitionWork();

            if (direction > 0 && movedCard?.isConnected) {
                track.appendChild(movedCard);
            }

            trackStyle.transition = "none";
            trackStyle.transform = "translate3d(0, 0, 0)";
            void track.offsetWidth;
            trackStyle.transition = originalTransition;
            isStepping = false;
            root.classList.remove("is-stepping");

            if (announce) {
                announceVisibleClient();
            }

            syncAutoplay();
        }

        function stepClients(direction, announce) {
            const cards = getClientCards();

            if (isStepping || cards.length < 2) {
                return;
            }

            clearAutoplay();

            if (environment.reducedMotion.matches) {
                if (direction > 0) {
                    track.appendChild(cards[0]);
                } else {
                    track.insertBefore(cards[cards.length - 1], cards[0]);
                }

                if (announce) {
                    announceVisibleClient();
                }
                syncAutoplay();
                return;
            }

            isStepping = true;
            root.classList.add("is-stepping");
            const distance = getCardStep();
            const movedCard = direction > 0 ? cards[0] : cards[cards.length - 1];

            if (direction < 0) {
                trackStyle.transition = "none";
                track.insertBefore(movedCard, cards[0]);
                trackStyle.transform = "translate3d(-" + distance + "px, 0, 0)";
                void track.offsetWidth;
            }

            transitionFrame = window.requestAnimationFrame(() => {
                transitionFrame = 0;
                trackStyle.transition = "transform " + CLIENTS_STEP_DURATION + "ms " + CLIENTS_STEP_EASING;
                trackStyle.transform = direction > 0
                    ? "translate3d(-" + distance + "px, 0, 0)"
                    : "translate3d(0, 0, 0)";
            });

            transitionTimer = window.setTimeout(
                () => finishStep(direction, movedCard, announce),
                CLIENTS_STEP_DURATION + 80
            );
        }

        environment.listen(pause, "change", syncAutoplay);
        environment.listen(previousButton, "click", () => stepClients(-1, true));
        environment.listen(nextButton, "click", () => stepClients(1, true));
        environment.listen(root, "mouseenter", () => {
            isHovered = true;
            syncAutoplay();
        });
        environment.listen(root, "mouseleave", () => {
            isHovered = false;
            syncAutoplay();
        });
        environment.listen(root, "focusin", () => {
            hasFocus = true;
            syncAutoplay();
        });
        environment.listen(root, "focusout", (event) => {
            hasFocus = Boolean(event.relatedTarget && root.contains(event.relatedTarget));
            syncAutoplay();
        });
        environment.listen(document, "visibilitychange", syncAutoplay);
        environment.listenToMediaQuery(environment.reducedMotion, () => {
            clearTransitionWork();
            isStepping = false;
            root.classList.remove("is-stepping");
            trackStyle.transition = originalTransition;
            trackStyle.transform = originalTransform;
            syncAutoplay();
        });

        if (canObserve) {
            observer = new IntersectionObserver(
                (entries) => {
                    entries.forEach((entry) => {
                        isVisible = entry.isIntersecting;
                    });
                    syncAutoplay();
                },
                {
                    rootMargin: "180px 0px",
                    threshold: 0.08
                }
            );
            observer.observe(root);
        }

        syncAutoplay();

        return () => {
            observer?.disconnect();
            clearAutoplay();
            clearTransitionWork();
            track.replaceChildren(...originalCards);
            trackStyle.transition = originalTransition;
            trackStyle.transform = originalTransform;
            root.classList.remove("is-paused", "is-stepping");
        };
    }

    function createStaticMediaQuery() {
        return {
            matches: false,
            addEventListener: null,
            removeEventListener: null,
            addListener: null,
            removeListener: null
        };
    }

    function modulo(value, divisor) {
        if (!divisor) {
            return 0;
        }

        return ((value % divisor) + divisor) % divisor;
    }

})();
