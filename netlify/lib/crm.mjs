// Pause Studio CRM — shared storage (Netlify Blobs, free) and helpers.
// One contact per guest, one message thread per contact, across web (Keeper), WhatsApp and Instagram.
import { getStore } from "@netlify/blobs";
import crypto from "node:crypto";

export const STAGES = ["New", "Qualifying", "Proposal sent", "Won", "On trip", "Past", "Lost"];
export const WINDOW_MS = 24 * 60 * 60 * 1000; // Meta allows free-form replies for 24h after the guest's last message

let _store;
export function useStore(s) { _store = s; } // tests inject an in-memory store
function store() { return _store || (_store = getStore({ name: "pause-crm", consistency: "strong" })); }

const getJSON = async (k, fallback) => { const v = await store().get(k, { type: "json" }); return v == null ? fallback : v; };
const setJSON = (k, v) => store().setJSON(k, v);

export const digits = (p) => String(p || "").replace(/\D/g, "");
const samePhone = (a, b) => { a = digits(a); b = digits(b); return a.length >= 8 && b.length >= 8 && a.slice(-10) === b.slice(-10); };

// ---------- index (summaries for the inbox list) ----------
async function getIndex() { return getJSON("index", {}); }
function summary(c) {
  return { id: c.id, name: c.name || "", email: c.email || "", phone: c.phone || "", igUsername: c.igUsername || "",
    channels: c.channels || [], stage: c.stage, unread: c.unread || 0, last: c.last || null,
    lastInbound: c.lastInbound || {}, interest: c.interest || "", destination: c.destination || "",
    updatedAt: c.updatedAt, createdAt: c.createdAt };
}
async function writeContact(c) {
  c.updatedAt = Date.now();
  await setJSON("c/" + c.id, c);
  const idx = await getIndex();
  idx[c.id] = summary(c);
  await setJSON("index", idx);
  return c;
}

export async function listContacts() {
  const idx = await getIndex();
  return Object.values(idx).sort((a, b) => ((b.last && b.last.ts) || b.updatedAt || 0) - ((a.last && a.last.ts) || a.updatedAt || 0));
}
export const getContact = (id) => getJSON("c/" + id, null);
export const getMessages = (id) => getJSON("m/" + id, []);

// Find an existing contact for this guest: same channel id first, then the same phone number
async function findContact({ id, phone }) {
  if (id) { const c = await getContact(id); if (c) return c; }
  if (phone) {
    const idx = await getIndex();
    const hit = Object.values(idx).find((s) => samePhone(s.phone, phone));
    if (hit) return getContact(hit.id);
  }
  return null;
}

const FIELDS = ["name", "email", "phone", "interest", "destination", "dates", "party", "custom"];
function mergeFields(c, f) {
  for (const k of FIELDS) if (f[k] && String(f[k]).trim()) c[k] = String(f[k]).trim().slice(0, 300);
  if (f.notes && String(f.notes).trim()) {
    const n = String(f.notes).trim().slice(0, 2000);
    if (!(c.enquiryNotes || "").includes(n)) c.enquiryNotes = ((c.enquiryNotes ? c.enquiryNotes + "\n" : "") + n).slice(-4000);
  }
}

export async function upsertContact({ id, channel, phone, fields = {}, soft = {}, extra = {} }) {
  let c = await findContact({ id, phone });
  const now = Date.now();
  if (!c) c = { id, stage: "New", channels: [], createdAt: now, unread: 0, lastInbound: {}, notes: "" };
  if (channel && !c.channels.includes(channel)) c.channels.push(channel);
  if (phone && !c.phone) c.phone = phone;
  mergeFields(c, fields);
  for (const k in soft) if (soft[k] && !c[k]) c[k] = String(soft[k]).slice(0, 300); // e.g. a WhatsApp profile name never overwrites a real one
  Object.assign(c, extra);
  return writeContact(c);
}

// Append messages to a contact's thread (deduplicated by message id)
export async function addMessages(contactId, msgs) {
  const thread = await getMessages(contactId);
  const seen = new Set(thread.map((m) => m.id));
  const fresh = msgs.filter((m) => !seen.has(m.id));
  if (!fresh.length) return thread;
  thread.push(...fresh);
  thread.sort((a, b) => a.ts - b.ts);
  await setJSON("m/" + contactId, thread.slice(-500));
  const c = await getContact(contactId);
  if (c) {
    const last = thread[thread.length - 1];
    c.last = { text: last.text.slice(0, 140), ts: last.ts, dir: last.dir, channel: last.channel };
    for (const m of fresh) if (m.dir === "in") {
      c.lastInbound = c.lastInbound || {};
      c.lastInbound[m.channel] = Math.max(c.lastInbound[m.channel] || 0, m.ts);
      c.unread = (c.unread || 0) + 1;
    }
    await writeContact(c);
  }
  return thread;
}

export async function updateContact(id, patch) {
  const c = await getContact(id);
  if (!c) return null;
  const allowed = ["name", "email", "phone", "stage", "notes", "interest", "destination", "dates", "party", "value", "owner"];
  for (const k of allowed) if (k in patch) c[k] = String(patch[k] ?? "").slice(0, k === "notes" ? 8000 : 300);
  if (patch.stage && !STAGES.includes(patch.stage)) c.stage = "New";
  if (patch.read) c.unread = 0;
  return writeContact(c);
}

export const msgId = (...parts) => crypto.createHash("sha1").update(parts.join("|")).digest("hex").slice(0, 16);

// ---------- Studio login (password in env, signed token) ----------
function secret() {
  return process.env.STUDIO_SECRET || crypto.createHash("sha256").update("pause-studio:" + (process.env.STUDIO_PASSWORD || "")).digest("hex");
}
export function signToken(days = 30) {
  const exp = Date.now() + days * 864e5;
  const sig = crypto.createHmac("sha256", secret()).update(String(exp)).digest("hex");
  return exp + "." + sig;
}
export function checkToken(tok) {
  const [exp, sig] = String(tok || "").split(".");
  if (!exp || !sig || Number(exp) < Date.now()) return false;
  const want = crypto.createHmac("sha256", secret()).update(exp).digest("hex");
  return sig.length === want.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(want));
}
export function checkPassword(pw) {
  const real = process.env.STUDIO_PASSWORD || "";
  if (!real) return false;
  const a = crypto.createHash("sha256").update(String(pw || "")).digest();
  const b = crypto.createHash("sha256").update(real).digest();
  return crypto.timingSafeEqual(a, b);
}

// ---------- Meta (WhatsApp Cloud API + Instagram API) ----------
const V = () => process.env.META_API_VERSION || "v23.0";

// Instagram tokens last 60 days; ig-refresh.mjs renews weekly and keeps the latest one in storage
export async function igToken() {
  const conn = await getJSON("ig_conn", null); // set by /api/meta-connect (Unified login)
  if (conn && conn.token) return conn.token;
  const saved = await getJSON("ig_token", null);
  return (saved && saved.token) || process.env.IG_TOKEN || "";
}
export const igConnection = () => getJSON("ig_conn", null);
export async function saveIgConnection(c) { await setJSON("ig_conn", c); }
export async function refreshIgToken() {
  const cur = await igToken();
  if (!cur) return "no token";
  if (!cur.startsWith("IG")) return "system-user token, never expires";
  const r = await fetch("https://graph.instagram.com/refresh_access_token?grant_type=ig_refresh_token&access_token=" + encodeURIComponent(cur));
  const d = await r.json().catch(() => ({}));
  if (!r.ok || !d.access_token) throw new Error("Instagram token refresh failed: " + ((d.error && d.error.message) || r.status));
  await setJSON("ig_token", { token: d.access_token, refreshedAt: Date.now(), expiresIn: d.expires_in });
  return "refreshed";
}

export async function sendWhatsApp(to, text) {
  if (!process.env.WA_TOKEN || !process.env.WA_PHONE_NUMBER_ID) throw new Error("WhatsApp isn't connected yet (WA_TOKEN / WA_PHONE_NUMBER_ID missing).");
  const r = await fetch(`https://graph.facebook.com/${V()}/${process.env.WA_PHONE_NUMBER_ID}/messages`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + process.env.WA_TOKEN },
    body: JSON.stringify({ messaging_product: "whatsapp", recipient_type: "individual", to: digits(to), type: "text", text: { body: text, preview_url: true } })
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error("WhatsApp: " + ((d.error && d.error.message) || r.status));
  return (d.messages && d.messages[0] && d.messages[0].id) || "";
}

export async function sendInstagram(igsid, text) {
  const tok = await igToken();
  if (!tok) throw new Error("Instagram isn't connected yet (IG_TOKEN missing).");
  const igLogin = tok.startsWith("IG");
  const conn = await igConnection();
  const igId = (conn && conn.igId) || process.env.IG_ID;
  if (!igLogin && !igId) throw new Error("Instagram isn't connected yet. Use Connect Instagram in the Studio.");
  const url = igLogin ? `https://graph.instagram.com/${V()}/me/messages` : `https://graph.facebook.com/${V()}/${igId}/messages`;
  const r = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + tok },
    body: JSON.stringify({ recipient: { id: igsid }, message: { text } })
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error("Instagram: " + ((d.error && d.error.message) || r.status));
  return d.message_id || "";
}

export async function igProfile(igsid) {
  const tok = await igToken();
  if (!tok) return {};
  try {
    const host = tok.startsWith("IG") ? "graph.instagram.com" : "graph.facebook.com";
    const r = await fetch(`https://${host}/${V()}/${igsid}?fields=name,username`, { headers: { Authorization: "Bearer " + tok } });
    return r.ok ? await r.json() : {};
  } catch { return {}; }
}

export function json(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...headers } });
}
