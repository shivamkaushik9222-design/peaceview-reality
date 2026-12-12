(function () {
  const grid = document.getElementById("propertyGrid");
  const emptyMsg = document.getElementById("emptyMsg");
  const modal = document.getElementById("propModal");
  const nav = document.getElementById("nav");
  const pmMedia = document.getElementById("pmMedia");
  const pmMeta = document.getElementById("pmMeta");
  const pmClose = document.getElementById("pmClose");

  const ICONS = {
    Apartment:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="3" width="16" height="18" rx="1" /><path d="M9 7h.01M15 7h.01M9 11h.01M15 11h.01M9 15h.01M15 15h.01" /></svg>',
    Villa:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"><path d="M2 20h20" /><path d="M4 20V11l8-6 8 6v9" /><path d="M9 20v-5h6v5" /></svg>',
    Plot:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"><path d="M3 20h18" /><path d="M6 20V8l6-4 6 4v12" /><path d="M10 20v-4h4v4" /></svg>',
    Commercial:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="7" width="18" height="14" rx="1" /><path d="M8 7V3h8v4" /><path d="M7 12h2M15 12h2M7 16h2M15 16h2" /></svg>',
    default:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"><path d="M3 21V9l9-6 9 6v12" /><path d="M9 21v-6h6v6" /><path d="M9 10h.01M15 10h.01" /></svg>',
  };

  let byId = new Map();
  let loggedIn = false;

  /* ---------- Reveal animations (direction aware, scroll-linked fade) ---------- */
  const revealEls = [];
  const fadeTy = new WeakMap();
  let lastY = window.scrollY;
  let scrollDir = "down";
  let revealTicking = false;

  function clearFade(el) {
    if (el.classList.contains("is-scroll-fade")) el.classList.remove("is-scroll-fade");
    if (fadeTy.has(el)) {
      el.style.opacity = "";
      el.style.translate = "";
      fadeTy.delete(el);
    }
  }

  function applyRevealStates() {
    const vh = window.innerHeight;
    const reduceMotion =
      window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const fadeBand = Math.max(160, Math.min(260, vh * 0.26));
    const toShow = [];
    const toHide = [];

    for (let i = 0; i < revealEls.length; i++) {
      const el = revealEls[i];
      if (!el.isConnected) continue;
      const rect = el.getBoundingClientRect();
      const ty = fadeTy.get(el) || 0;
      const visible = el.classList.contains("is-visible");
      const layoutTop = rect.top - ty;
      const layoutBottom = rect.bottom - ty;
      const canExit = layoutTop + window.scrollY > vh;

      if (!visible) {
        if (rect.top < vh - 40 && rect.bottom > 40) toShow.push(el);
        continue;
      }
      if (layoutBottom < -60 || layoutTop > vh + 60) {
        toHide.push(el);
        continue;
      }

      const over = layoutBottom - vh;
      if (scrollDir === "up" && !reduceMotion && canExit && over > 0) {
        if (!el.classList.contains("is-scroll-fade")) {
          if (parseFloat(window.getComputedStyle(el).opacity) < 0.98) continue;
          el.classList.add("is-scroll-fade");
        }
        const progress = Math.min(over / fadeBand, 1);
        el.style.opacity = String(1 - progress);
        el.style.translate = "0 " + (progress * 24).toFixed(2) + "px";
        fadeTy.set(el, progress * 24);
      } else if (el.classList.contains("is-scroll-fade") || fadeTy.has(el)) {
        clearFade(el);
      }
    }

    for (let i = 0; i < toHide.length; i++) {
      clearFade(toHide[i]);
      toHide[i].classList.remove("is-visible");
      toHide[i].dataset.dir = scrollDir;
    }
    for (let i = 0; i < toShow.length; i++) {
      toShow[i].dataset.dir = scrollDir;
      void toShow[i].offsetWidth;
    }
    for (let i = 0; i < toShow.length; i++) {
      toShow[i].classList.add("is-visible");
    }
  }

  function handleRevealScroll() {
    const y = window.scrollY;
    if (y > lastY + 2) scrollDir = "down";
    else if (y < lastY - 2) scrollDir = "up";
    lastY = y;
    if (revealTicking) return;
    revealTicking = true;
    requestAnimationFrame(function () {
      revealTicking = false;
      applyRevealStates();
    });
  }

  window.addEventListener("scroll", handleRevealScroll, { passive: true });
  window.addEventListener("resize", function () {
    requestAnimationFrame(applyRevealStates);
  });

  function setupReveals(scope) {
    const root = scope || document;
    root.querySelectorAll(".reveal").forEach(function (el) {
      if (el.dataset.revealReady) return;
      el.dataset.revealReady = "1";
      if (!el.style.getPropertyValue("--rd")) {
        const siblings = el.parentElement
          ? Array.prototype.filter.call(el.parentElement.children, function (c) {
              return c.classList && c.classList.contains("reveal");
            })
          : [];
        const index = siblings.indexOf(el);
        el.style.setProperty("--rd", Math.min(index < 0 ? 0 : index, 6) * 74 + "ms");
      }
      revealEls.push(el);
    });
    applyRevealStates();
  }

  function esc(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function themeOf(p) {
    return /^v[1-6]$/.test(p.theme) ? p.theme : "v1";
  }

  function iconFor(type) {
    return ICONS[type] || ICONS.default;
  }

  function badgeLabel(badge) {
    return badge === "rent" ? "For Rent" : "For Sale";
  }

  function setText(id, value) {
    document.getElementById(id).textContent = value == null ? "" : String(value);
  }

  /* ---------- User state (shows Dashboard link if signed in) ---------- */
  async function loadMe() {
    try {
      const res = await fetch("/api/me", { credentials: "same-origin" });
      if (!res.ok) return;
      loggedIn = true;
      const navCta = document.getElementById("navCta");
      navCta.textContent = "Dashboard";
      navCta.setAttribute("href", "/app");
      const pmCta = document.getElementById("pmCta");
      pmCta.textContent = "Go to dashboard";
      pmCta.setAttribute("href", "/app");
    } catch (_) {}
  }

  /* ---------- Featured properties ---------- */
  async function loadProperties() {
    emptyMsg.hidden = false;
    emptyMsg.textContent = "Loading properties…";
    try {
      const res = await fetch("/api/properties", { credentials: "same-origin" });
      if (!res.ok) throw new Error("bad status");
      const data = await res.json();
      const list = Array.isArray(data.properties) ? data.properties : [];
      byId = new Map(list.map(function (p) { return [Number(p.id), p]; }));
      render(list);
    } catch (_) {
      grid.innerHTML = "";
      emptyMsg.hidden = false;
      emptyMsg.textContent = "Could not load properties right now. Please try again later.";
    }
  }

  function render(list) {
    if (!list.length) {
      grid.innerHTML = "";
      emptyMsg.hidden = false;
      emptyMsg.textContent = "No properties available yet. Please check back soon.";
      return;
    }
    emptyMsg.hidden = true;
    grid.innerHTML = list
      .map(function (p) {
        const theme = themeOf(p);
        const badge = p.badge === "rent" ? "rent" : "sale";
        return (
          '<article class="prop reveal" role="button" tabindex="0" data-id="' + Number(p.id) + '" aria-label="View ' + esc(p.title) + '">' +
            '<div class="prop-media ' + theme + '">' +
              '<span class="badge ' + badge + '">' + badgeLabel(p.badge) + "</span>" +
              iconFor(p.type) +
            "</div>" +
            '<div class="prop-body">' +
              '<p class="prop-price">' + esc(p.price) + "</p>" +
              "<h3>" + esc(p.title) + "</h3>" +
              '<p class="prop-loc">' + esc(p.location) + "</p>" +
              '<div class="prop-meta"><span>' + esc(p.beds) + "</span><span>" + esc(p.baths) + "</span><span>" + esc(p.area) + "</span></div>" +
            "</div>" +
          "</article>"
        );
      })
      .join("");
    setupReveals(grid);
  }

  /* ---------- Property modal ---------- */
  let lastFocused = null;

  function openProperty(id) {
    const p = byId.get(id);
    if (!p) return;
    lastFocused = document.activeElement;

    pmMedia.className = "modal-media " + themeOf(p);
    pmMedia.innerHTML = iconFor(p.type);

    setText("pmPrice", p.price);
    setText("pmTitle", p.title);
    setText("pmLoc", p.location);
    setText("pmDesc", p.description);

    const chips = [badgeLabel(p.badge), p.beds, p.baths, p.area, p.type].filter(Boolean);
    pmMeta.innerHTML = chips.map(function (v) { return "<span>" + esc(v) + "</span>"; }).join("");

    const pmCta = document.getElementById("pmCta");
    if (loggedIn) {
      pmCta.textContent = "Go to dashboard";
      pmCta.setAttribute("href", "/app");
    } else {
      pmCta.textContent = "Log in to buy";
      pmCta.setAttribute("href", "/login");
    }

    modal.classList.add("open");
    modal.setAttribute("aria-hidden", "false");
    document.body.style.overflow = "hidden";
    pmClose.focus();
  }

  function closeProperty() {
    modal.classList.remove("open");
    modal.setAttribute("aria-hidden", "true");
    document.body.style.overflow = "";
    if (lastFocused && typeof lastFocused.focus === "function") lastFocused.focus();
  }

  grid.addEventListener("click", function (e) {
    const card = e.target.closest(".prop");
    if (card) openProperty(Number(card.dataset.id));
  });

  grid.addEventListener("keydown", function (e) {
    if (e.key !== "Enter" && e.key !== " ") return;
    const card = e.target.closest(".prop");
    if (!card) return;
    e.preventDefault();
    openProperty(Number(card.dataset.id));
  });

  pmClose.addEventListener("click", closeProperty);
  modal.addEventListener("click", function (e) {
    if (e.target.closest("[data-close]")) closeProperty();
  });
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && modal.classList.contains("open")) closeProperty();
  });

  /* ---------- Nav shadow on scroll ---------- */
  function onScroll() {
    nav.classList.toggle("scrolled", window.scrollY > 8);
  }
  window.addEventListener("scroll", onScroll, { passive: true });
  onScroll();

  setupReveals(document);
  loadMe();
  loadProperties();
})();
