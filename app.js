"use strict";

const userNameEl = document.getElementById("userName");
const userAvatarEl = document.getElementById("userAvatar");
const logoutBtn = document.getElementById("logoutBtn");

const searchForm = document.getElementById("searchForm");
const searchLocation = document.getElementById("searchLocation");
const searchType = document.getElementById("searchType");
const cards = Array.from(document.querySelectorAll(".prop"));
const emptyMsg = document.getElementById("emptyMsg");

const modal = document.getElementById("propModal");
const pmMedia = document.getElementById("pmMedia");
const pmPrice = document.getElementById("pmPrice");
const pmTitle = document.getElementById("pmTitle");
const pmLoc = document.getElementById("pmLoc");
const pmMeta = document.getElementById("pmMeta");
const pmDesc = document.getElementById("pmDesc");
const buyForm = document.getElementById("buyForm");
const buyNameInput = document.getElementById("buyName");
const buyPhoneInput = document.getElementById("buyPhone");
const buyMsgInput = document.getElementById("buyMsg");
const buyError = document.getElementById("buyError");
const buyBtn = document.getElementById("buyBtn");
const buySuccess = document.getElementById("buySuccess");
const buySuccessText = document.getElementById("buySuccessText");

let currentUser = null;
let activePropertyId = null;
let lastFocused = null;

async function api(pathname, method = "GET", body) {
  const options = { method, credentials: "same-origin" };
  if (body !== undefined) {
    options.headers = { "Content-Type": "application/json" };
    options.body = JSON.stringify(body);
  }
  return fetch(pathname, options);
}

/* Guard: only signed-in users should see this page */
(async function loadUser() {
  try {
    const res = await api("/api/me");
    if (!res.ok) {
      window.location.replace("/login");
      return;
    }
    const data = await res.json();
    currentUser = data.user || {};
    const name = currentUser.name || currentUser.email || "User";
    userNameEl.textContent = name;
    userAvatarEl.textContent = (name.trim()[0] || "U").toUpperCase();
    if (currentUser.name && !buyNameInput.value) buyNameInput.value = currentUser.name;
  } catch (_) {
    window.location.replace("/login");
  }
})();

/* If the dashboard is restored from the browser cache (Back/Forward), send to login */
window.addEventListener("pageshow", (event) => {
  if (event.persisted) window.location.replace("/login");
});

logoutBtn.addEventListener("click", async () => {
  logoutBtn.disabled = true;
  try {
    await api("/api/logout", "POST");
  } catch (_) {}
  window.location.replace("/login");
});

/* Property search filter */
searchForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const query = searchLocation.value.trim().toLowerCase();
  const type = searchType.value;
  let visible = 0;

  cards.forEach((card) => {
    const location = (card.dataset.location || "").toLowerCase();
    const cardType = card.dataset.type || "";
    const matches = (!query || location.includes(query)) && (!type || cardType === type);
    card.hidden = !matches;
    if (matches) visible += 1;
  });

  emptyMsg.hidden = visible !== 0;
  document.getElementById("properties").scrollIntoView({ behavior: "smooth", block: "start" });
});

/* Open property details + buy form */
async function openProperty(id) {
  buyError.textContent = "";
  try {
    const res = await api(`/api/properties/${id}`);
    if (!res.ok) return;
    const { property } = await res.json();
    activePropertyId = property.id;

    pmMedia.className = "modal-media " + (property.theme || "v1");
    pmPrice.textContent = property.price;
    pmTitle.textContent = property.title;
    pmLoc.textContent = property.location;

    pmMeta.innerHTML = "";
    [property.beds, property.baths, property.area].filter(Boolean).forEach((value) => {
      const span = document.createElement("span");
      span.textContent = value;
      pmMeta.appendChild(span);
    });

    pmDesc.textContent = property.description || "";

    buyForm.hidden = false;
    buySuccess.hidden = true;
    buyBtn.disabled = false;
    buyBtn.textContent = "Send buy request";
    buyMsgInput.value = "";

    lastFocused = document.activeElement;
    modal.classList.add("open");
    modal.setAttribute("aria-hidden", "false");
    document.body.classList.add("modal-open");
    window.setTimeout(() => buyNameInput.focus(), 60);
  } catch (_) {
    buyError.textContent = "Could not load this property. Please try again.";
  }
}

function closeModal() {
  modal.classList.remove("open");
  modal.setAttribute("aria-hidden", "true");
  document.body.classList.remove("modal-open");
  activePropertyId = null;
  if (lastFocused && typeof lastFocused.focus === "function") lastFocused.focus();
}

cards.forEach((card) => {
  card.addEventListener("click", () => openProperty(card.dataset.id));
  card.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      openProperty(card.dataset.id);
    }
  });
});

document.getElementById("pmClose").addEventListener("click", closeModal);
document.getElementById("buyDone").addEventListener("click", closeModal);

modal.addEventListener("click", (event) => {
  if (event.target === modal) closeModal();
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && modal.classList.contains("open")) closeModal();
});

/* Submit buy request */
buyForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!activePropertyId) return;
  buyError.textContent = "";

  const fullName = buyNameInput.value.trim();
  const digits = buyPhoneInput.value.replace(/[^\d]/g, "");

  if (fullName.length < 2) {
    buyError.textContent = "Please enter your full name.";
    buyNameInput.focus();
    return;
  }
  if (digits.length < 10 || digits.length > 15) {
    buyError.textContent = "Enter a valid phone number (10–15 digits).";
    buyPhoneInput.focus();
    return;
  }

  buyBtn.disabled = true;
  buyBtn.textContent = "Sending…";

  try {
    const res = await api(`/api/properties/${activePropertyId}/buy`, "POST", {
      fullName,
      phone: digits,
      message: buyMsgInput.value.trim(),
    });
    const data = await res.json().catch(() => ({}));

    if (!res.ok) {
      buyError.textContent = data.error || "Could not send your request. Please try again.";
      buyBtn.disabled = false;
      buyBtn.textContent = "Send buy request";
      return;
    }

    buySuccessText.textContent =
      `Reference #${data.order.id}. Our team will call you on ${digits} to complete the purchase of ` +
      `${data.order.propertyTitle} (${data.order.amount}).`;
    buyForm.hidden = true;
    buySuccess.hidden = false;
  } catch (_) {
    buyError.textContent = "Network error. Please try again.";
    buyBtn.disabled = false;
    buyBtn.textContent = "Send buy request";
  }
});

/* ---------- Reveal animations (same as homepage) ---------- */
(function () {
  const revealEls = [];
  let lastY = window.scrollY;
  let scrollDir = "down";
  let revealTicking = false;

  function applyRevealStates() {
    const vh = window.innerHeight;
    const toShow = [];
    const toHide = [];
    const toReverse = [];
    const toRestore = [];

    for (let i = 0; i < revealEls.length; i++) {
      const el = revealEls[i];
      if (!el.isConnected) continue;
      const rect = el.getBoundingClientRect();
      const visible = el.classList.contains("is-visible");
      const reversing = el.classList.contains("is-reversing");

      if (!visible) {
        if (rect.top < vh - 40 && rect.bottom > 40) toShow.push(el);
        continue;
      }
      if (rect.bottom < -60 || rect.top > vh + 60) {
        toHide.push(el);
      } else if (scrollDir === "up" && !reversing && rect.bottom > vh - 8 && rect.top < vh && rect.top + window.scrollY > vh) {
        toReverse.push(el);
      } else if (scrollDir === "down" && reversing && rect.bottom > 40 && rect.top < vh - 40) {
        toRestore.push(el);
      }
    }

    for (let i = 0; i < toHide.length; i++) {
      toHide[i].classList.remove("is-visible");
      toHide[i].classList.remove("is-reversing");
      toHide[i].dataset.dir = scrollDir;
    }
    for (let i = 0; i < toRestore.length; i++) {
      toRestore[i].classList.remove("is-reversing");
    }
    for (let i = 0; i < toShow.length; i++) {
      toShow[i].dataset.dir = scrollDir;
      void toShow[i].offsetWidth;
    }
    for (let i = 0; i < toShow.length; i++) {
      toShow[i].classList.add("is-visible");
    }
    for (let i = 0; i < toReverse.length; i++) {
      toReverse[i].classList.add("is-reversing");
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
        el.style.setProperty("--rd", Math.min(index < 0 ? 0 : index, 6) * 82 + "ms");
      }
      revealEls.push(el);
    });
    applyRevealStates();
  }

  setupReveals(document);
})();
