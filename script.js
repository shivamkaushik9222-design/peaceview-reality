const views = document.getElementById("views");
const loginPanel = document.getElementById("loginPanel");
const signupPanel = document.getElementById("signupPanel");

const REMEMBER_KEY = "nebula.rememberedEmail";
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/* ===== Google OAuth (real sign-in) =====
   Create a free "OAuth Client ID" (type: Web application) at
   https://console.cloud.google.com/apis/credentials
   then paste it below. Add these under "Authorized JavaScript origins":
     http://localhost:8000
     https://peaceviewpvtltd.netlify.app   (or your Netlify URL)
*/
const GOOGLE_CLIENT_ID = "690591289853-9ca7jmruipcq0k0b63ioi5n0pj14tl3g.apps.googleusercontent.com";

let activePanel = loginPanel;

/* ================= Theme toggle ================= */
const THEME_KEY = "nebula.theme";
const themeToggle = document.getElementById("themeToggle");
const root = document.documentElement;

function applyTheme(theme) {
  const dark = theme === "dark";
  root.setAttribute("data-theme", theme);
  themeToggle.setAttribute("aria-pressed", String(dark));
  themeToggle.setAttribute("aria-label", dark ? "Switch to light mode" : "Switch to dark mode");
}

(function initTheme() {
  let saved = null;
  try {
    saved = localStorage.getItem(THEME_KEY);
  } catch (_) {}
  applyTheme(saved === "dark" ? "dark" : "light");
})();

themeToggle.addEventListener("click", () => {
  const next = root.getAttribute("data-theme") === "dark" ? "light" : "dark";
  applyTheme(next);
  try {
    localStorage.setItem(THEME_KEY, next);
  } catch (_) {}
});

/* ================= Helpers ================= */
function setError(field, messageEl, message) {
  field.classList.toggle("invalid", Boolean(message));
  messageEl.textContent = message || "";
  return !message;
}

function setButtonState(btn, state) {
  btn.classList.remove("loading", "success");
  if (state) btn.classList.add(state);
  btn.disabled = state === "loading" || state === "success";
}

let noteTimers = new WeakMap();
function showNote(noteEl, message, ok = false) {
  clearTimeout(noteTimers.get(noteEl));
  noteEl.textContent = message;
  noteEl.classList.toggle("ok", ok);
  noteEl.classList.add("show");
  noteTimers.set(noteEl, setTimeout(() => noteEl.classList.remove("show"), 4000));
}
function hideNote(noteEl) {
  clearTimeout(noteTimers.get(noteEl));
  noteEl.classList.remove("show");
}

function toast(message) {
  const el = document.createElement("div");
  el.className = "toast";
  el.textContent = message;
  document.body.appendChild(el);
  requestAnimationFrame(() => el.classList.add("show"));
  setTimeout(() => {
    el.classList.remove("show");
    el.addEventListener("transitionend", () => el.remove(), { once: true });
  }, 2400);
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/* ================= Password visibility ================= */
document.querySelectorAll("[data-toggle]").forEach((btn) => {
  const input = document.getElementById(btn.dataset.toggle);
  btn.addEventListener("click", () => {
    const show = input.type === "password";
    input.type = show ? "text" : "password";
    btn.setAttribute("aria-pressed", String(show));
    btn.setAttribute("aria-label", show ? "Hide password" : "Show password");
  });
});

/* ================= View switching ================= */
const FOCUSABLE = "input, button, a, select, textarea, [tabindex]";

function setPanelInteractive(panel, on) {
  panel.querySelectorAll(FOCUSABLE).forEach((el) => {
    if (on) el.removeAttribute("tabindex");
    else el.setAttribute("tabindex", "-1");
  });
}

let firstHeight = true;
function syncHeight() {
  if (!activePanel) return;
  if (firstHeight) {
    views.style.transition = "none";
    views.style.height = activePanel.offsetHeight + "px";
    void views.offsetHeight;
    views.style.transition = "";
    firstHeight = false;
    return;
  }
  views.style.height = activePanel.offsetHeight + "px";
}

let panelObserver = null;
function observeActivePanel() {
  if (!window.ResizeObserver) return;
  if (!panelObserver) panelObserver = new ResizeObserver(() => syncHeight());
  panelObserver.disconnect();
  if (activePanel) panelObserver.observe(activePanel);
}

function switchTo(target) {
  if (target === activePanel) return;
  const from = activePanel;
  const forward = target === signupPanel;

  views.style.height = target.offsetHeight + "px";

  target.classList.add("active", forward ? "enter-right" : "enter-left");
  target.removeAttribute("aria-hidden");
  setPanelInteractive(target, true);

  void target.offsetWidth;

  target.classList.remove("enter-right", "enter-left");

  from.classList.remove("active");
  from.classList.add(forward ? "exit-left" : "exit-right");
  from.setAttribute("aria-hidden", "true");
  setPanelInteractive(from, false);

  setTimeout(() => from.classList.remove("exit-left", "exit-right"), 650);

  activePanel = target;
  observeActivePanel();
  setTimeout(syncHeight, 620);

  const firstInput = target.querySelector("input");
  if (firstInput) setTimeout(() => firstInput.focus({ preventScroll: true }), 320);
}

document.getElementById("toSignup").addEventListener("click", (e) => {
  e.preventDefault();
  switchTo(signupPanel);
});
document.getElementById("toLogin").addEventListener("click", (e) => {
  e.preventDefault();
  switchTo(loginPanel);
});

setPanelInteractive(signupPanel, false);
syncHeight();
observeActivePanel();
window.addEventListener("resize", syncHeight);
window.addEventListener("load", syncHeight);
if (document.fonts && document.fonts.ready) document.fonts.ready.then(syncHeight);

/* ================= Login form ================= */
const loginForm = document.getElementById("loginForm");
const emailInput = document.getElementById("email");
const passwordInput = document.getElementById("password");
const rememberInput = document.getElementById("remember");
const submitBtn = document.getElementById("submitBtn");
const formNote = document.getElementById("formNote");

const emailField = emailInput.closest("[data-field]");
const passwordField = passwordInput.closest("[data-field]");
const emailError = document.getElementById("emailError");
const passwordError = document.getElementById("passwordError");

function validateLoginEmail() {
  const value = emailInput.value.trim();
  if (!value) return setError(emailField, emailError, "Email is required.");
  if (!emailPattern.test(value)) return setError(emailField, emailError, "Enter a valid email address.");
  return setError(emailField, emailError, "");
}
function validateLoginPassword() {
  const value = passwordInput.value;
  if (!value) return setError(passwordField, passwordError, "Password is required.");
  if (value.length < 6) return setError(passwordField, passwordError, "Password must be at least 6 characters.");
  return setError(passwordField, passwordError, "");
}

emailInput.addEventListener("input", () => {
  if (emailField.classList.contains("invalid")) validateLoginEmail();
  hideNote(formNote);
});
passwordInput.addEventListener("input", () => {
  if (passwordField.classList.contains("invalid")) validateLoginPassword();
  hideNote(formNote);
});

/* Stop the browser from pre-filling saved logins into the page */
function clearLoginFields() {
  [emailInput, passwordInput].forEach((input) => {
    if (input.hasAttribute("readonly")) input.value = "";
  });
}

[emailInput, passwordInput].forEach((input) => {
  const unlock = () => {
    if (input.hasAttribute("readonly")) input.removeAttribute("readonly");
  };
  input.addEventListener("focus", unlock);
  input.addEventListener("pointerdown", unlock);
});

/* Reset the form when the page is restored, e.g. browser Back button */
function resetLoginForm() {
  loginForm.reset();
  emailInput.value = "";
  passwordInput.value = "";
  emailInput.setAttribute("readonly", "");
  passwordInput.setAttribute("readonly", "");
  setButtonState(submitBtn, null);
  hideNote(formNote);
  setError(emailField, emailError, "");
  setError(passwordField, passwordError, "");
  passwordInput.type = "password";
  const pwdToggle = document.querySelector('[data-toggle="password"]');
  if (pwdToggle) pwdToggle.setAttribute("aria-pressed", "false");
}

window.addEventListener("load", () => {
  clearLoginFields();
  resetLoginForm();
  handleGoogleRedirectReturn();
});
window.addEventListener("pageshow", () => {
  resetLoginForm();
  /* If we're returning from Google, let the handler finish the sign-in instead of logging out */
  let googleReturn = false;
  try {
    googleReturn = sessionStorage.getItem(GOOGLE_REDIRECT_KEY) === "1";
    if (googleReturn) sessionStorage.removeItem(GOOGLE_REDIRECT_KEY);
  } catch (_) {}
  if (googleReturn) return;
  /* Coming back here (Back button) ends the session so Forward needs a fresh login */
  api("/api/logout", null, "POST").catch(() => {});
});

/* Do not prefill or keep old remembered emails on this device */
(function clearRemembered() {
  try {
    localStorage.removeItem(REMEMBER_KEY);
  } catch (_) {}
})();

/* ================= API helper ================= */
async function api(pathname, payload, method = "POST") {
  const res = await fetch(pathname, {
    method,
    headers: payload ? { "Content-Type": "application/json" } : undefined,
    credentials: "same-origin",
    body: payload ? JSON.stringify(payload) : undefined,
  });
  let data = {};
  try {
    data = await res.json();
  } catch (_) {}
  return { res, data };
}

/* No automatic sign-in on page load — the user must log in each time. */

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  hideNote(formNote);

  const emailOk = validateLoginEmail();
  const passwordOk = validateLoginPassword();
  if (!emailOk || !passwordOk) {
    (emailOk ? passwordField : emailField).querySelector("input").focus();
    return;
  }

  setButtonState(submitBtn, "loading");
  const email = emailInput.value.trim();

  try {
    const { res, data } = await api("/api/login", {
      email,
      password: passwordInput.value,
      remember: rememberInput.checked,
    });

    if (!res.ok) {
      setButtonState(submitBtn, null);
      showNote(formNote, data.error || "Invalid email or password.");
      emailField.classList.add("invalid");
      passwordField.classList.add("invalid");
      setTimeout(() => {
        emailField.classList.remove("invalid");
        passwordField.classList.remove("invalid");
      }, 500);
      return;
    }

    setButtonState(submitBtn, "success");
    showNote(formNote, "Signed in successfully. Opening your dashboard…", true);

    /* Let the success tick show, then animate the card away before navigating */
    await wait(700);
    document.getElementById("card").classList.add("leaving");
    document.body.classList.add("page-leaving");

    await wait(800);
    window.location.assign("/app");
  } catch (_) {
    setButtonState(submitBtn, null);
    showNote(formNote, "Network error. Please check the server and try again.");
  }
});

/* ================= Sign up form ================= */
const signupForm = document.getElementById("signupForm");
const suName = document.getElementById("suName");
const suEmail = document.getElementById("suEmail");
const suPassword = document.getElementById("suPassword");
const suConfirm = document.getElementById("suConfirm");
const signupBtn = document.getElementById("signupBtn");
const signupNote = document.getElementById("signupNote");

const suNameField = suName.closest("[data-field]");
const suEmailField = suEmail.closest("[data-field]");
const suPasswordField = suPassword.closest("[data-field]");
const suConfirmField = suConfirm.closest("[data-field]");

const suNameError = document.getElementById("suNameError");
const suEmailError = document.getElementById("suEmailError");
const suPasswordError = document.getElementById("suPasswordError");
const suConfirmError = document.getElementById("suConfirmError");

const suTerms = document.getElementById("suTerms");
const consentField = document.getElementById("consentField");
const suTermsError = document.getElementById("suTermsError");
const pwStrength = document.getElementById("pwStrength");
const pwStrengthLabel = document.getElementById("pwStrengthLabel");

function validateName() {
  const value = suName.value.trim();
  if (!value) return setError(suNameField, suNameError, "Name is required.");
  if (value.length < 2) return setError(suNameField, suNameError, "Name is too short.");
  return setError(suNameField, suNameError, "");
}
function validateSuEmail() {
  const value = suEmail.value.trim();
  if (!value) return setError(suEmailField, suEmailError, "Email is required.");
  if (!emailPattern.test(value)) return setError(suEmailField, suEmailError, "Enter a valid email address.");
  return setError(suEmailField, suEmailError, "");
}
function validateSuPassword() {
  const value = suPassword.value;
  if (!value) return setError(suPasswordField, suPasswordError, "Password is required.");
  if (value.length < 6) return setError(suPasswordField, suPasswordError, "Password must be at least 6 characters.");
  return setError(suPasswordField, suPasswordError, "");
}
function validateConfirm() {
  const value = suConfirm.value;
  if (!value) return setError(suConfirmField, suConfirmError, "Please confirm your password.");
  if (value !== suPassword.value) return setError(suConfirmField, suConfirmError, "Passwords do not match.");
  return setError(suConfirmField, suConfirmError, "");
}
function validateTerms() {
  const ok = suTerms.checked;
  consentField.classList.toggle("invalid", !ok);
  suTermsError.textContent = ok ? "" : "Please accept the Terms and Privacy Policy.";
  return ok;
}

[
  [suName, validateName],
  [suEmail, validateSuEmail],
  [suPassword, validateSuPassword],
  [suConfirm, validateConfirm],
].forEach(([input, fn]) => {
  input.addEventListener("input", () => {
    if (input.closest("[data-field]").classList.contains("invalid")) fn();
    hideNote(signupNote);
  });
});

/* ================= Password strength ================= */
const strengthText = ["Password strength", "Weak", "Fair", "Good", "Strong"];

function scorePassword(pw) {
  let points = 0;
  if (pw.length >= 8) points++;
  if (pw.length >= 12) points++;
  if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) points++;
  if (/\d/.test(pw)) points++;
  if (/[^A-Za-z0-9]/.test(pw)) points++;
  return Math.min(4, points);
}

suPassword.addEventListener("input", () => {
  const value = suPassword.value;
  const score = value ? Math.max(1, scorePassword(value)) : 0;
  pwStrength.classList.toggle("show", value.length > 0);
  pwStrength.setAttribute("data-score", String(score));
  pwStrengthLabel.textContent = strengthText[score];
});

/* ================= Caps lock warnings ================= */
function watchCapsLock(input, warningEl) {
  if (!input || !warningEl) return;
  const update = (e) => {
    if (e.getModifierState) warningEl.classList.toggle("show", e.getModifierState("CapsLock"));
  };
  input.addEventListener("keydown", update);
  input.addEventListener("keyup", update);
  input.addEventListener("blur", () => warningEl.classList.remove("show"));
}
watchCapsLock(passwordInput, document.getElementById("passwordCaps"));
watchCapsLock(suPassword, document.getElementById("suPasswordCaps"));
watchCapsLock(suConfirm, document.getElementById("suConfirmCaps"));

/* ================= Consent ================= */
suTerms.addEventListener("change", () => {
  if (consentField.classList.contains("invalid")) validateTerms();
});

signupForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  hideNote(signupNote);

  const results = [
    [validateName(), suNameField, suName],
    [validateSuEmail(), suEmailField, suEmail],
    [validateSuPassword(), suPasswordField, suPassword],
    [validateConfirm(), suConfirmField, suConfirm],
    [validateTerms(), consentField, suTerms],
  ];
  const firstBad = results.find(([ok]) => !ok);
  if (firstBad) {
    firstBad[2].focus();
    return;
  }

  setButtonState(signupBtn, "loading");
  const payload = {
    name: suName.value.trim(),
    email: suEmail.value.trim(),
    password: suPassword.value,
  };

  try {
    const { res, data } = await api("/api/signup", payload);

    if (!res.ok) {
      setButtonState(signupBtn, null);
      showNote(signupNote, data.error || "Could not create your account.");
      if (res.status === 409) {
        suEmailField.classList.add("invalid");
        suEmailError.textContent = data.error || "This email is already registered.";
      }
      return;
    }

    setButtonState(signupBtn, "success");
    showNote(signupNote, "Account created! Taking you to sign in…", true);
    await wait(1300);

    setButtonState(signupBtn, null);
    const createdEmail = payload.email.toLowerCase();
    signupForm.reset();
    pwStrength.classList.remove("show");
    pwStrength.setAttribute("data-score", "0");
    pwStrengthLabel.textContent = strengthText[0];
    consentField.classList.remove("invalid");
    suTermsError.textContent = "";
    emailInput.value = createdEmail;
    passwordInput.value = "";
    switchTo(loginPanel);
    showNote(formNote, "Account created — please sign in.", true);
  } catch (_) {
    setButtonState(signupBtn, null);
    showNote(signupNote, "Network error. Please check the server and try again.");
  }
});

/* ================= Google sign-in (full-page redirect) ================= */
const GOOGLE_CLIENT_ID_KEY = "peaceview.googleClientId";
const GOOGLE_STATE_KEY = "peaceview.googleState";
const GOOGLE_REDIRECT_KEY = "peaceview.googleRedirect";

function getClientId() {
  const baked = GOOGLE_CLIENT_ID && !GOOGLE_CLIENT_ID.startsWith("PASTE_") ? GOOGLE_CLIENT_ID : "";
  if (baked) return baked;
  try {
    return localStorage.getItem(GOOGLE_CLIENT_ID_KEY) || "";
  } catch (_) {
    return "";
  }
}

function googleRedirectUri() {
  return window.location.origin + "/google";
}

function startGoogleLogin() {
  const id = getClientId();
  if (!id) {
    openGoogleSetup();
    return;
  }
  const state = Math.random().toString(36).slice(2) + Date.now().toString(36);
  try {
    sessionStorage.setItem(GOOGLE_STATE_KEY, state);
    sessionStorage.setItem(GOOGLE_REDIRECT_KEY, "1");
  } catch (_) {}
  const params = new URLSearchParams({
    client_id: id,
    redirect_uri: googleRedirectUri(),
    response_type: "token",
    scope: "openid email profile",
    state: state,
    prompt: "select_account",
  });
  window.location.assign("https://accounts.google.com/o/oauth2/v2/auth?" + params.toString());
}

function readOAuthHash() {
  const raw = window.location.hash ? window.location.hash.slice(1) : "";
  const out = {};
  if (!raw) return out;
  raw.split("&").forEach((pair) => {
    if (!pair) return;
    const idx = pair.indexOf("=");
    const key = idx === -1 ? pair : pair.slice(0, idx);
    const value = idx === -1 ? "" : pair.slice(idx + 1);
    out[decodeURIComponent(key)] = decodeURIComponent(value);
  });
  return out;
}

async function handleGoogleRedirectReturn() {
  const params = readOAuthHash();
  if (!params.access_token && !params.error) return false;
  try {
    history.replaceState(null, "", window.location.pathname + window.location.search);
  } catch (_) {}
  if (params.error) {
    toast("Google sign-in was cancelled.");
    return true;
  }
  let expected = "";
  try {
    expected = sessionStorage.getItem(GOOGLE_STATE_KEY) || "";
  } catch (_) {}
  if (expected && params.state !== expected) {
    toast("Google sign-in failed a security check. Please try again.");
    return true;
  }
  try {
    const { res, data } = await api("/api/google", { access_token: params.access_token });
    if (!res.ok) {
      toast(data.error || "Google sign-in failed. Please try again.");
      return true;
    }
    const user = data.user || {};
    showNote(formNote, "Signed in with Google as " + (user.email || "your account") + " 🎉", true);
    toast("Welcome, " + (user.name || user.email) + "!");
    setTimeout(() => window.location.assign("/app"), 700);
  } catch (err) {
    toast("Google sign-in failed. Please try again.");
  } finally {
    try {
      sessionStorage.removeItem(GOOGLE_STATE_KEY);
    } catch (_) {}
  }
  return true;
}

/* ================= Secondary actions ================= */
const googleBtn = document.getElementById("googleBtn");
googleBtn.addEventListener("click", () => {
  if (!getClientId()) {
    openGoogleSetup();
    return;
  }
  startGoogleLogin();
});

/* ================= Google setup modal ================= */
const gsetup = document.getElementById("gsetup");
const gClientInput = document.getElementById("gClientInput");
const gSetupError = document.getElementById("gSetupError");

function openGoogleSetup() {
  gSetupError.textContent = "";
  gClientInput.value = getClientId();
  gsetup.classList.add("open");
  gsetup.removeAttribute("aria-hidden");
  setTimeout(() => gClientInput.focus(), 60);
}
function closeGoogleSetup() {
  gsetup.classList.remove("open");
  gsetup.setAttribute("aria-hidden", "true");
}

document.getElementById("gSetupCancel").addEventListener("click", closeGoogleSetup);
gsetup.addEventListener("click", (e) => {
  if (e.target === gsetup) closeGoogleSetup();
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && gsetup.classList.contains("open")) closeGoogleSetup();
});
gClientInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    document.getElementById("gSetupSave").click();
  }
});
document.getElementById("gSetupSave").addEventListener("click", () => {
  const id = gClientInput.value.trim();
  if (!/\.apps\.googleusercontent\.com$/.test(id)) {
    gSetupError.textContent = "That doesn't look like a valid Client ID — it should end with '.apps.googleusercontent.com'.";
    return;
  }
  try {
    localStorage.setItem(GOOGLE_CLIENT_ID_KEY, id);
  } catch (_) {}
  closeGoogleSetup();
  startGoogleLogin();
});
document.getElementById("forgotLink").addEventListener("click", (e) => {
  e.preventDefault();
  const email = (emailInput.value || "").trim();
  const valid = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
  const url = "/reset" + (valid ? "?email=" + encodeURIComponent(email) : "");
  const win = window.open(url, "_blank");
  if (win) {
    try {
      win.opener = null;
    } catch (_) {}
  } else {
    window.location.assign(url);
  }
});

document.querySelectorAll(".consent-link, .foot-link").forEach((a) => {
  a.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    toast("This link is a demo.");
  });
});
