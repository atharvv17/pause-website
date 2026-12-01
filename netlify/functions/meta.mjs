// Meta webhook: WhatsApp Cloud API + Instagram messages flow into Pause Studio.
// Callback URL: https://pauselife.club/api/meta
// Env: META_VERIFY_TOKEN (you choose it, paste the same in Meta), META_APP_SECRET (from the Meta app), IG_TOKEN (for usernames).
import crypto from "node:crypto";
import { upsertContact, addMessages, igProfile, getContact, json } from "../lib/crm.mjs";

function validSignature(raw, header) {
  const secret = process.env.META_APP_SECRET;
  if (!secret) return false;
  const want = "sha256=" + crypto.createHmac("sha256", secret).update(raw).digest("hex");
  const got = String(header || "");
  return got.length === want.length && crypto.timingSafeEqual(Buffer.from(got), Buffer.from(want));
}

function waText(m) {
  if (m.type === "text") return m.text && m.text.body || "";
  if (m.type === "button") return m.button && m.button.text || "[button]";
  if (m.type === "interactive") { const i = m.interactive || {}; return (i.button_reply && i.button_reply.title) || (i.list_reply && i.list_reply.title) || "[reply]"; }
  const cap = m[m.type] && m[m.type].caption;
  return "[" + m.type + "]" + (cap ? " " + cap : "");
}

export default async (req) => {
  const url = new URL(req.url);

  // Meta's one-time verification when you add the callback URL
  if (req.method === "GET") {
    const ok = url.searchParams.get("hub.mode") === "subscribe" && process.env.META_VERIFY_TOKEN &&
      url.searchParams.get("hub.verify_token") === process.env.META_VERIFY_TOKEN;
    return ok ? new Response(url.searchParams.get("hub.challenge") || "", { status: 200 }) : new Response("Forbidden", { status: 403 });
  }
  if (req.method !== "POST") return new Response("POST only", { status: 405 });

  const raw = await req.text();
  if (!validSignature(raw, req.headers.get("x-hub-signature-256"))) return new Response("Bad signature", { status: 401 });
  let body; try { body = JSON.parse(raw); } catch { return new Response("Bad JSON", { status: 400 }); }

  try {
    if (body.object === "whatsapp_business_account") {
      for (const e of body.entry || []) for (const ch of e.changes || []) {
        const v = ch.value || {};
        const names = Object.fromEntries((v.contacts || []).map((c) => [c.wa_id, c.profile && c.profile.name]));
        for (const m of v.messages || []) {
          const waId = m.from;
          const c = await upsertContact({ id: "wa_" + waId, channel: "whatsapp", phone: "+" + waId,
            soft: { name: names[waId] || "" }, extra: { waId } });
          await addMessages(c.id, [{ id: m.id, channel: "whatsapp", dir: "in", author: names[waId] || "Guest", text: waText(m), ts: Number(m.timestamp) * 1000 || Date.now() }]);
        }
      }
    } else if (body.object === "instagram") {
      // Messenger-style (entry[].messaging[]) and Unified-login style (entry[].changes[] with field "messages")
      const events = [];
      for (const e of body.entry || []) {
        for (const ev of e.messaging || []) events.push(ev);
        for (const ch of e.changes || []) if (ch.field === "messages" && ch.value) events.push(ch.value);
      }
      if (body.sample && body.sample.field === "messages" && body.sample.value) events.push(body.sample.value); // Meta dashboard test
      for (const ev of events) {
        const msg = ev.message;
        if (!msg || msg.is_deleted) continue;
        const echo = !!msg.is_echo; // sent from the Pause Instagram app itself
        const igsid = echo ? ev.recipient.id : ev.sender.id;
        let existing = await getContact("ig_" + igsid);
        let extra = { igId: igsid };
        if (!existing || !existing.igUsername) {
          const p = await igProfile(igsid);
          if (p.username) extra.igUsername = p.username;
          if (p.name) extra._name = p.name;
        }
        const soft = { name: extra._name || "" }; delete extra._name;
        const c = await upsertContact({ id: "ig_" + igsid, channel: "instagram", soft, extra });
        const text = msg.text || ((msg.attachments || []).map((a) => "[" + a.type + "]").join(" ")) || "[message]";
        await addMessages(c.id, [{ id: msg.mid, channel: "instagram", dir: echo ? "out" : "in",
          author: echo ? "you (Instagram app)" : (c.igUsername ? "@" + c.igUsername : "Guest"), text, ts: (Number(ev.timestamp) < 1e12 ? Number(ev.timestamp) * 1000 : Number(ev.timestamp)) || Date.now() }]);
      }
    }
  } catch (err) {
    console.error("meta webhook", err); // still 200 so Meta doesn't retry endlessly
  }
  return json({ ok: true });
};

export const config = { path: "/api/meta" };
