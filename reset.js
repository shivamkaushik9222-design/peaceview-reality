const form = document.getElementById("resetForm");
const emailInput = document.getElementById("email");
const codeInput = document.getElementById("code");
const passInput = document.getElementById("password");
const confirmInput = document.getElementById("confirm");
const note = document.getElementById("note");
const sendBtn = document.getElementById("sendCodeBtn");
const resetBtn = document.getElementById("resetBtn");

const emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const prefill = new URLSearchParams(location.search).get("email");
if (prefill) emailInput.value = prefill;

function setNote(msg, kind) {
  note.textContent = msg || "";
  note.className = "note" + (kind ? " " + kind : "");
}

async function post(pathname, payload) {
  const res = await fetch(pathname, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "same-origin",
    body: JSON.stringify(payload),
  });
  let data = {};
  try {
    data = await res.json();
  } catch (_) {}
  return { res, data };
}

sendBtn.addEventListener("click", async () => {
  const email = emailInput.value.trim().toLowerCase();
  if (!emailRe.test(email)) {
    setNote("Enter a valid email address.", "err");
    emailInput.focus();
    return;
  }
  const original = sendBtn.textContent;
  sendBtn.disabled = true;
  sendBtn.textContent = "Sending…";
  setNote("", "");
  try {
    const { res, data } = await post("/api/forgot", { email });
    if (!res.ok) {
      setNote(data.error || "Could not send the code.", "err");
    } else {
      setNote("Code sent! Check your email (and spam folder).", "ok");
      codeInput.focus();
    }
  } catch (_) {
    setNote("Network error. Please try again.", "err");
  } finally {
    sendBtn.disabled = false;
    sendBtn.textContent = original;
  }
});

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  const email = emailInput.value.trim().toLowerCase();
  const code = codeInput.value.replace(/\D/g, "");
  const password = passInput.value;
  const confirm = confirmInput.value;

  if (!emailRe.test(email)) return setNote("Enter a valid email address.", "err");
  if (!/^\d{6}$/.test(code)) return setNote("Enter the 6-digit code from your email.", "err");
  if (password.length < 6) return setNote("Password must be at least 6 characters.", "err");
  if (password !== confirm) return setNote("Passwords do not match.", "err");

  resetBtn.disabled = true;
  resetBtn.textContent = "Updating…";
  setNote("", "");
  try {
    const { res, data } = await post("/api/reset", { email, code, password });
    if (!res.ok) {
      setNote(data.error || "Could not reset the password.", "err");
      resetBtn.disabled = false;
      resetBtn.textContent = "Set new password";
      return;
    }
    setNote("Password updated! Redirecting to sign in…", "ok");
    setTimeout(() => location.assign("/login"), 1400);
  } catch (_) {
    setNote("Network error. Please try again.", "err");
    resetBtn.disabled = false;
    resetBtn.textContent = "Set new password";
  }
});
