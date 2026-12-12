"use strict";

const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { createClient } = require("@libsql/client");
const nodemailer = require("nodemailer");

const PORT = Number(process.env.PORT) || 8000;
const ROOT = __dirname;

/* DB: use hosted Turso (libSQL) in production, local file for development */
const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, "data");
const LOCAL_DB_PATH = path.join(DATA_DIR, "peaceview.db");
const REMOTE_URL = process.env.TURSO_DATABASE_URL || process.env.LIBSQL_URL || "";
const IS_LOCAL = !REMOTE_URL;

if (IS_LOCAL) fs.mkdirSync(DATA_DIR, { recursive: true });

const db = REMOTE_URL
  ? createClient({ url: REMOTE_URL, authToken: process.env.TURSO_AUTH_TOKEN || undefined })
  : createClient({ url: `file:${LOCAL_DB_PATH}` });

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT,
    salt TEXT,
    provider TEXT NOT NULL DEFAULT 'local',
    google_sub TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );
  CREATE TABLE IF NOT EXISTS properties (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    price TEXT NOT NULL,
    city TEXT NOT NULL,
    location TEXT NOT NULL,
    type TEXT NOT NULL,
    beds TEXT,
    baths TEXT,
    area TEXT,
    badge TEXT NOT NULL DEFAULT 'sale',
    theme TEXT NOT NULL DEFAULT 'v1',
    description TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    property_id INTEGER NOT NULL,
    full_name TEXT NOT NULL,
    email TEXT NOT NULL,
    phone TEXT NOT NULL,
    message TEXT,
    amount TEXT,
    status TEXT NOT NULL DEFAULT 'pending',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (property_id) REFERENCES properties(id)
  );
  CREATE TABLE IF NOT EXISTS password_resets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT NOT NULL,
    code_hash TEXT NOT NULL,
    expires_at INTEGER NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
`;

/* ---------------- DB helpers ---------------- */
async function all(sql, args = []) {
  const res = await db.execute({ sql, args });
  return res.rows;
}

async function get(sql, args = []) {
  const res = await db.execute({ sql, args });
  return res.rows[0];
}

async function run(sql, args = []) {
  const res = await db.execute({ sql, args });
  return { lastInsertRowid: Number(res.lastInsertRowid || 0), changes: Number(res.rowsAffected || 0) };
}

/* ---------------- Helpers ---------------- */
const emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const SCRYPT = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

function hashPassword(password, salt = crypto.randomBytes(16).toString("hex")) {
  const hash = crypto.scryptSync(password, salt, 64, SCRYPT).toString("hex");
  return { salt, hash };
}

function verifyPassword(password, salt, hash) {
  if (!salt || !hash) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64, SCRYPT);
    const stored = Buffer.from(hash, "hex");
    return stored.length === derived.length && crypto.timingSafeEqual(stored, derived);
  } catch (_) {
    return false;
  }
}

/* ---------------- Password reset email ---------------- */
const RESET_SECRET = process.env.RESET_SECRET || "peaceview-reset-secret";
const DEV_MAIL = process.env.PV_DEV_MAIL === "1";

function hashCode(code, email) {
  return crypto.createHmac("sha256", RESET_SECRET).update(`${email}:${code}`).digest("hex");
}

function safeEqualHex(a, b) {
  const ba = Buffer.from(String(a), "hex");
  const bb = Buffer.from(String(b), "hex");
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

let mailer = null;
let mailerChecked = false;
function getMailer() {
  if (mailerChecked) return mailer;
  mailerChecked = true;
  const user = process.env.GMAIL_USER;
  const pass = (process.env.GMAIL_APP_PASS || "").replace(/\s+/g, "");
  if (!user || !pass) return null;
  try {
    mailer = nodemailer.createTransport({
      service: "gmail",
      auth: { user, pass },
      connectionTimeout: 8000,
      greetingTimeout: 8000,
      socketTimeout: 15000,
    });
  } catch (_) {
    mailer = null;
  }
  return mailer;
}

async function sendResetEmail(email, code) {
  const subject = "Your Peace View password reset code";
  const text =
    `Hello,\n\nYour password reset code is: ${code}\n\n` +
    `This code expires in 10 minutes. If you did not request it, you can ignore this email.\n\n` +
    `— Peace View Reality Pvt Ltd`;
  const html =
    `<div style="font-family:Arial,Helvetica,sans-serif;max-width:480px;margin:auto;color:#0f172a">` +
    `<h2 style="color:#059669;margin:0 0 12px">Peace View Reality</h2>` +
    `<p style="margin:0 0 8px">Your password reset code is:</p>` +
    `<p style="font-size:32px;font-weight:700;letter-spacing:8px;color:#065f46;margin:8px 0 16px">${code}</p>` +
    `<p style="margin:0 0 8px">This code expires in <strong>10 minutes</strong>.</p>` +
    `<p style="margin:0;color:#64748b">If you did not request it, you can safely ignore this email.</p>` +
    `</div>`;

  // 1) Brevo HTTP API (recommended on Render, where outbound SMTP is blocked)
  const brevoKey = process.env.BREVO_API_KEY;
  if (brevoKey) {
    const senderEmail = process.env.MAIL_FROM || process.env.GMAIL_FROM || process.env.GMAIL_USER;
    if (!senderEmail) {
      console.warn("Brevo configured but MAIL_FROM / GMAIL_USER missing.");
      return false;
    }
    const resp = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: {
        "api-key": brevoKey,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        sender: { name: "Peace View Reality", email: senderEmail },
        to: [{ email }],
        subject,
        htmlContent: html,
        textContent: text,
      }),
    });
    if (!resp.ok) {
      const info = await resp.text().catch(() => "");
      throw new Error(`Brevo ${resp.status}: ${info.slice(0, 300)}`);
    }
    return true;
  }

  // 2) Gmail SMTP (works locally; may be blocked on some hosts)
  const mail = getMailer();
  if (!mail) {
    if (DEV_MAIL) {
      console.log(`[dev] Password reset code for ${email}: ${code}`);
      return true;
    }
    console.warn("Reset email skipped: no BREVO_API_KEY and GMAIL_USER / GMAIL_APP_PASS not set.");
    return false;
  }
  const from = process.env.GMAIL_FROM || process.env.GMAIL_USER;
  await mail.sendMail({
    from: `"Peace View Reality" <${from}>`,
    to: email,
    subject,
    text,
    html,
  });
  return true;
}

function parseCookies(req) {
  const out = {};
  const header = req.headers.cookie || "";
  header.split(";").forEach((part) => {
    const i = part.indexOf("=");
    if (i > -1) {
      out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
    }
  });
  return out;
}

function isSecure(req) {
  return req.headers["x-forwarded-proto"] === "https" || Boolean(req.socket.encrypted);
}

function sessionCookie(token, maxAge, secure) {
  let cookie = `pv_session=${token}; Path=/; HttpOnly; SameSite=Lax`;
  if (secure) cookie += "; Secure";
  if (maxAge) cookie += `; Max-Age=${maxAge}`;
  return cookie;
}

function clearSessionCookie(secure) {
  return `pv_session=; Path=/; HttpOnly; SameSite=Lax${secure ? "; Secure" : ""}; Max-Age=0`;
}

async function createSession(userId, remember) {
  const token = crypto.randomBytes(32).toString("hex");
  const ttl = remember ? 30 * 24 * 60 * 60 * 1000 : 12 * 60 * 60 * 1000;
  await run("INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)", [
    token,
    userId,
    Date.now() + ttl,
  ]);
  return { token, maxAge: remember ? Math.floor(ttl / 1000) : null };
}

async function currentUser(req) {
  const token = parseCookies(req).pv_session;
  if (!token) return null;
  const row = await get(
    "SELECT s.expires_at AS expires, u.id, u.name, u.email, u.provider " +
      "FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ?",
    [token]
  );
  if (!row) return null;
  if (Number(row.expires) < Date.now()) {
    await run("DELETE FROM sessions WHERE token = ?", [token]);
    return null;
  }
  return publicUser(row);
}

function publicUser(row) {
  return { id: Number(row.id), name: row.name, email: row.email, provider: row.provider };
}

function publicProperty(row) {
  return {
    id: Number(row.id),
    title: row.title,
    price: row.price,
    city: row.city,
    location: row.location,
    type: row.type,
    beds: row.beds,
    baths: row.baths,
    area: row.area,
    badge: row.badge,
    theme: row.theme,
    description: row.description,
  };
}

function sendJson(res, status, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": "no-store",
    ...extraHeaders,
  });
  res.end(body);
}

function readJson(req, limit = 16 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(new Error("Payload too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (!chunks.length) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch (_) {
        reject(new Error("Invalid JSON"));
      }
    });
    req.on("error", reject);
  });
}

function clientIp(req) {
  const fwd = req.headers["x-forwarded-for"];
  if (typeof fwd === "string" && fwd.length) return fwd.split(",")[0].trim();
  return req.socket.remoteAddress || "unknown";
}

const buckets = new Map();
function rateLimit(ip, action, max = 30, windowMs = 15 * 60 * 1000) {
  const key = ip + ":" + action;
  const now = Date.now();
  const hits = (buckets.get(key) || []).filter((t) => now - t < windowMs);
  if (hits.length >= max) {
    buckets.set(key, hits);
    return false;
  }
  hits.push(now);
  buckets.set(key, hits);
  return true;
}

function sameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    return new URL(origin).host === req.headers.host;
  } catch (_) {
    return false;
  }
}

/* ---------------- API ---------------- */
async function handleApi(req, res, pathname) {
  if (!sameOrigin(req)) return sendJson(res, 403, { error: "Forbidden" });

  if (pathname === "/api/health" && req.method === "GET") {
    return sendJson(res, 200, { ok: true });
  }

  if (pathname === "/api/signup" && req.method === "POST") {
    if (!rateLimit(clientIp(req), "signup")) {
      return sendJson(res, 429, { error: "Too many attempts. Please try again later." });
    }
    const body = await readJson(req);
    const name = String(body.name || "").trim();
    const email = String(body.email || "").trim().toLowerCase();
    const password = String(body.password || "");

    if (name.length < 2 || name.length > 80) return sendJson(res, 400, { error: "Please enter your full name." });
    if (!emailRe.test(email) || email.length > 254) return sendJson(res, 400, { error: "Enter a valid email address." });
    if (password.length < 6) return sendJson(res, 400, { error: "Password must be at least 6 characters." });
    if (password.length > 200) return sendJson(res, 400, { error: "Password is too long." });

    const existing = await get("SELECT id FROM users WHERE email = ?", [email]);
    if (existing) return sendJson(res, 409, { error: "An account with this email already exists." });

    const { salt, hash } = hashPassword(password);
    const info = await run(
      "INSERT INTO users (name, email, password_hash, salt, provider) VALUES (?, ?, ?, ?, 'local')",
      [name, email, hash, salt]
    );

    return sendJson(res, 201, {
      user: { id: info.lastInsertRowid, name, email, provider: "local" },
    });
  }

  if (pathname === "/api/login" && req.method === "POST") {
    if (!rateLimit(clientIp(req), "login")) {
      return sendJson(res, 429, { error: "Too many attempts. Please try again later." });
    }
    const body = await readJson(req);
    const email = String(body.email || "").trim().toLowerCase();
    const password = String(body.password || "");
    const remember = Boolean(body.remember);

    if (!email || !password) return sendJson(res, 400, { error: "Email and password are required." });

    const user = await get("SELECT * FROM users WHERE email = ?", [email]);
    if (!user || !user.password_hash) {
      return sendJson(res, 401, { error: "Invalid email or password." });
    }
    if (!verifyPassword(password, user.salt, user.password_hash)) {
      return sendJson(res, 401, { error: "Invalid email or password." });
    }

    const { token, maxAge } = await createSession(user.id, remember);
    return sendJson(res, 200, { user: publicUser(user) }, { "Set-Cookie": sessionCookie(token, maxAge, isSecure(req)) });
  }

  if (pathname === "/api/google" && req.method === "POST") {
    const body = await readJson(req);
    const accessToken = String(body.access_token || "");
    if (!accessToken) return sendJson(res, 400, { error: "Missing Google access token." });

    let info;
    try {
      const gRes = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (!gRes.ok) return sendJson(res, 401, { error: "Could not verify your Google account." });
      info = await gRes.json();
    } catch (_) {
      return sendJson(res, 502, { error: "Could not reach Google. Please try again." });
    }

    const email = String(info.email || "").toLowerCase();
    if (!email) return sendJson(res, 401, { error: "Your Google account has no email address." });

    let user = await get("SELECT * FROM users WHERE email = ?", [email]);
    if (!user) {
      const name = String(info.name || email.split("@")[0]).slice(0, 80);
      const ins = await run(
        "INSERT INTO users (name, email, provider, google_sub) VALUES (?, ?, 'google', ?)",
        [name, email, String(info.sub || "")]
      );
      user = await get("SELECT * FROM users WHERE id = ?", [ins.lastInsertRowid]);
    } else if (!user.google_sub) {
      await run("UPDATE users SET google_sub = ? WHERE id = ?", [String(info.sub || ""), user.id]);
      user.google_sub = String(info.sub || "");
      if (!user.password_hash) user.provider = "google";
    }

    const { token, maxAge } = await createSession(user.id, true);
    return sendJson(res, 200, { user: publicUser(user) }, { "Set-Cookie": sessionCookie(token, maxAge, isSecure(req)) });
  }

  if (pathname === "/api/me" && req.method === "GET") {
    const user = await currentUser(req);
    if (!user) return sendJson(res, 401, { error: "Not signed in." });
    return sendJson(res, 200, { user });
  }

  if (pathname === "/api/logout" && req.method === "POST") {
    const token = parseCookies(req).pv_session;
    if (token) await run("DELETE FROM sessions WHERE token = ?", [token]);
    return sendJson(res, 200, { ok: true }, { "Set-Cookie": clearSessionCookie(isSecure(req)) });
  }

  if (pathname === "/api/properties" && req.method === "GET") {
    const rows = await all("SELECT * FROM properties ORDER BY id ASC");
    return sendJson(res, 200, { properties: rows.map(publicProperty) });
  }

  const propMatch = pathname.match(/^\/api\/properties\/(\d+)$/);
  if (propMatch && req.method === "GET") {
    const row = await get("SELECT * FROM properties WHERE id = ?", [Number(propMatch[1])]);
    if (!row) return sendJson(res, 404, { error: "Property not found." });
    return sendJson(res, 200, { property: publicProperty(row) });
  }

  const buyMatch = pathname.match(/^\/api\/properties\/(\d+)\/buy$/);
  if (buyMatch && req.method === "POST") {
    if (!rateLimit(clientIp(req), "buy", 20)) {
      return sendJson(res, 429, { error: "Too many requests. Please try again later." });
    }
    const user = await currentUser(req);
    if (!user) return sendJson(res, 401, { error: "Please sign in to continue." });

    const propertyId = Number(buyMatch[1]);
    const property = await get("SELECT * FROM properties WHERE id = ?", [propertyId]);
    if (!property) return sendJson(res, 404, { error: "Property not found." });

    const body = await readJson(req);
    const fullName = String(body.fullName || user.name || "").trim();
    const phone = String(body.phone || "").replace(/[^\d]/g, "");
    const message = String(body.message || "").trim();

    if (fullName.length < 2 || fullName.length > 80) {
      return sendJson(res, 400, { error: "Please enter your full name." });
    }
    if (phone.length < 10 || phone.length > 15) {
      return sendJson(res, 400, { error: "Enter a valid phone number." });
    }
    if (message.length > 500) {
      return sendJson(res, 400, { error: "Message is too long (max 500 characters)." });
    }

    const existing = await get(
      "SELECT id FROM orders WHERE user_id = ? AND property_id = ? AND status = 'pending'",
      [user.id, propertyId]
    );
    if (existing) {
      return sendJson(res, 409, { error: "You already have a pending request for this property." });
    }

    const info = await run(
      "INSERT INTO orders (user_id, property_id, full_name, email, phone, message, amount, status) " +
        "VALUES (?, ?, ?, ?, ?, ?, ?, 'pending')",
      [user.id, propertyId, fullName, user.email, phone, message, property.price]
    );

    return sendJson(res, 201, {
      order: {
        id: info.lastInsertRowid,
        propertyId,
        propertyTitle: property.title,
        amount: property.price,
        status: "pending",
      },
    });
  }

  if (pathname === "/api/orders" && req.method === "GET") {
    const user = await currentUser(req);
    if (!user) return sendJson(res, 401, { error: "Not signed in." });
    const rows = await all(
      "SELECT o.id, o.amount, o.status, o.created_at AS createdAt, " +
        "p.id AS propertyId, p.title AS propertyTitle " +
        "FROM orders o JOIN properties p ON p.id = o.property_id " +
        "WHERE o.user_id = ? ORDER BY o.id DESC",
      [user.id]
    );
    return sendJson(res, 200, { orders: rows });
  }

  if (pathname === "/api/forgot" && req.method === "POST") {
    if (!rateLimit(clientIp(req), "forgot", 6, 10 * 60 * 1000)) {
      return sendJson(res, 429, { error: "Too many requests. Please try again later." });
    }
    const body = await readJson(req);
    const email = String(body.email || "").trim().toLowerCase();
    if (!emailRe.test(email) || email.length > 254) {
      return sendJson(res, 400, { error: "Enter a valid email address." });
    }

    const user = await get("SELECT id FROM users WHERE email = ?", [email]);
    if (!user) return sendJson(res, 404, { error: "No account found with that email." });

    const code = String(crypto.randomInt(100000, 1000000));
    const expiresAt = Date.now() + 10 * 60 * 1000;
    await run("DELETE FROM password_resets WHERE email = ?", [email]);
    await run(
      "INSERT INTO password_resets (email, code_hash, expires_at) VALUES (?, ?, ?)",
      [email, hashCode(code, email), expiresAt]
    );

    let sent = false;
    try {
      sent = await sendResetEmail(email, code);
    } catch (err) {
      console.error("Reset email failed:", err.message);
      sent = false;
    }
    if (!sent) {
      await run("DELETE FROM password_resets WHERE email = ?", [email]);
      return sendJson(res, 503, { error: "Could not send the reset email right now. Please try again later." });
    }
    return sendJson(res, 200, { ok: true, message: "Reset code sent to your email." });
  }

  if (pathname === "/api/reset" && req.method === "POST") {
    if (!rateLimit(clientIp(req), "reset", 12, 15 * 60 * 1000)) {
      return sendJson(res, 429, { error: "Too many attempts. Please try again later." });
    }
    const body = await readJson(req);
    const email = String(body.email || "").trim().toLowerCase();
    const code = String(body.code || "").replace(/\D/g, "");
    const password = String(body.password || "");

    if (!emailRe.test(email) || email.length > 254) {
      return sendJson(res, 400, { error: "Enter a valid email address." });
    }
    if (!/^\d{6}$/.test(code)) {
      return sendJson(res, 400, { error: "Enter the 6-digit code from your email." });
    }
    if (password.length < 6) {
      return sendJson(res, 400, { error: "Password must be at least 6 characters." });
    }
    if (password.length > 200) {
      return sendJson(res, 400, { error: "Password is too long." });
    }

    const user = await get("SELECT * FROM users WHERE email = ?", [email]);
    const row = user
      ? await get("SELECT * FROM password_resets WHERE email = ? ORDER BY id DESC LIMIT 1", [email])
      : null;
    if (!user || !row) {
      return sendJson(res, 400, { error: "This reset code is invalid or has expired." });
    }
    if (Number(row.expires_at) < Date.now()) {
      await run("DELETE FROM password_resets WHERE email = ?", [email]);
      return sendJson(res, 400, { error: "This code has expired. Please request a new one." });
    }
    if (Number(row.attempts) >= 5) {
      await run("DELETE FROM password_resets WHERE email = ?", [email]);
      return sendJson(res, 429, { error: "Too many wrong attempts. Please request a new code." });
    }
    if (!safeEqualHex(hashCode(code, email), row.code_hash)) {
      await run("UPDATE password_resets SET attempts = attempts + 1 WHERE id = ?", [row.id]);
      return sendJson(res, 400, { error: "Incorrect code. Please check your email and try again." });
    }

    const { salt, hash } = hashPassword(password);
    await run("UPDATE users SET password_hash = ?, salt = ? WHERE id = ?", [hash, salt, user.id]);
    await run("DELETE FROM password_resets WHERE email = ?", [email]);
    await run("DELETE FROM sessions WHERE user_id = ?", [user.id]);
    return sendJson(res, 200, { ok: true, message: "Password updated. You can sign in now." });
  }

  return sendJson(res, 404, { error: "Not found." });
}

/* ---------------- Static files ---------------- */
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};

function isBlocked(relPath) {
  const p = path.posix.normalize(relPath);
  if (p.includes("..")) return true;
  if (p === "/server.js" || p === "/package.json" || p === "/package-lock.json") return true;
  if (p === "/data" || p.startsWith("/data/")) return true;
  if (path.posix.basename(p).startsWith(".")) return true;
  return false;
}

function serveStatic(req, res, pathname) {
  const relPath = pathname === "/" ? "/home.html" : pathname;
  if (isBlocked(relPath)) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Not found");
    return;
  }
  let full;
  try {
    full = path.join(ROOT, path.normalize(decodeURIComponent(relPath)));
  } catch (_) {
    res.writeHead(400); res.end("Bad request"); return;
  }
  if (!full.startsWith(ROOT + path.sep)) {
    res.writeHead(403); res.end("Forbidden"); return;
  }
  fs.readFile(full, (err, data) => {
    if (err) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Not found");
      return;
    }
    res.writeHead(200, {
      "Content-Type": MIME[path.extname(full).toLowerCase()] || "application/octet-stream",
      "Cache-Control": "no-cache",
      "X-Content-Type-Options": "nosniff",
    });
    if (req.method === "HEAD") res.end();
    else res.end(data);
  });
}

/* ---------------- Server ---------------- */
const server = http.createServer(async (req, res) => {
  let pathname;
  try {
    pathname = new URL(req.url, `http://${req.headers.host || "localhost"}`).pathname;
  } catch (_) {
    res.writeHead(400); res.end("Bad request"); return;
  }

  if (pathname.startsWith("/api/")) {
    try {
      await handleApi(req, res, pathname);
    } catch (err) {
      if (!res.headersSent) {
        sendJson(res, 400, { error: err.message === "Invalid JSON" ? "Invalid request." : "Request failed." });
      }
    }
    return;
  }

  if (req.method !== "GET" && req.method !== "HEAD") {
    res.writeHead(405, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Method not allowed");
    return;
  }

  if (pathname === "/login" || pathname === "/login.html") {
    serveStatic(req, res, "/index.html");
    return;
  }

  if (pathname === "/app" || pathname === "/app.html") {
    if (!(await currentUser(req))) {
      res.writeHead(302, { Location: "/login" });
      res.end();
      return;
    }
    serveStatic(req, res, "/app.html");
    return;
  }

  if (pathname === "/reset" || pathname === "/reset.html") {
    serveStatic(req, res, "/reset.html");
    return;
  }

  if (pathname === "/google" || pathname === "/google.html") {
    serveStatic(req, res, "/google-callback.html");
    return;
  }

  serveStatic(req, res, pathname);
});

/* ---------------- Seed ---------------- */
async function seedDemo() {
  const email = "demo@peaceview.app";
  const existing = await get("SELECT id FROM users WHERE email = ?", [email]);
  if (existing) return;
  const { salt, hash } = hashPassword("password123");
  await run(
    "INSERT INTO users (name, email, password_hash, salt, provider) VALUES (?, ?, ?, ?, 'local')",
    ["Demo User", email, hash, salt]
  );
}

async function seedProperties() {
  const countRow = await get("SELECT COUNT(*) AS n FROM properties");
  if (Number(countRow && countRow.n) > 0) return;

  const rows = [
    ["Green Meadows 3BHK", "₹ 78 L", "Pune", "Baner, Pune", "Apartment", "3 Beds", "2 Baths", "1250 sq.ft", "sale", "v1",
      "Spacious 3BHK apartment in Baner with modern amenities, covered parking and a park-facing balcony."],
    ["Palm Grove Villa", "₹ 2.4 Cr", "Pune", "Lonavala, Pune", "Villa", "4 Beds", "4 Baths", "2800 sq.ft", "sale", "v2",
      "A private 4BHK villa in Lonavala surrounded by greenery, with a landscaped garden and a swimming pool."],
    ["Skyline Residency 2BHK", "₹ 62 L", "Pune", "Kharadi, Pune", "Apartment", "2 Beds", "2 Baths", "980 sq.ft", "rent", "v3",
      "Bright 2BHK home in Kharadi close to the IT park, schools and shopping, available for rent."],
    ["Riverside Corner Plot", "₹ 35 L", "Nashik", "Nashik, Maharashtra", "Plot", "Corner", "East facing", "2400 sq.ft", "sale", "v4",
      "Clear-title corner plot near the river with easy road access, ideal for a farmhouse or bungalow."],
    ["Business Square Office", "₹ 1.1 Cr", "Pune", "Hinjewadi, Pune", "Commercial", "2 Cabins", "24 Seats", "1500 sq.ft", "sale", "v5",
      "Ready-to-move office space in Hinjewadi with two cabins, a meeting room and space for 24 workstations."],
    ["Lake View Penthouse", "₹ 3.2 Cr", "Mumbai", "Powai, Mumbai", "Apartment", "4 Beds", "3 Baths", "2100 sq.ft", "sale", "v6",
      "Premium 4BHK penthouse in Powai with lake views, a private terrace and premium fittings throughout."],
  ];

  const sql =
    "INSERT INTO properties (title, price, city, location, type, beds, baths, area, badge, theme, description) " +
    "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)";
  for (const r of rows) await run(sql, r);
}

/* ---------------- Start ---------------- */
async function main() {
  if (IS_LOCAL) {
    try {
      await db.execute("PRAGMA journal_mode = WAL");
    } catch (_) {}
  }
  await db.executeMultiple(SCHEMA);
  await run("DELETE FROM sessions WHERE expires_at < ?", [Date.now()]);
  await run("DELETE FROM password_resets WHERE expires_at < ?", [Date.now()]);
  await seedDemo();
  await seedProperties();

  server.listen(PORT, () => {
    console.log(`Peace View Reality server running at http://localhost:${PORT} (${IS_LOCAL ? "local file DB" : "Turso"})`);
  });
}

main().catch((err) => {
  console.error("Startup failed:", err);
  process.exit(1);
});
