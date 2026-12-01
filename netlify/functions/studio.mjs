// Pause Studio API: login, inbox, thread, update a lead, reply on WhatsApp / Instagram.
// Env: STUDIO_PASSWORD (required). Optional: STUDIO_SECRET, WA_TOKEN, WA_PHONE_NUMBER_ID, IG_TOKEN.
import { STAGES, WINDOW_MS, listContacts, getContact, getMessages, updateContact, addMessages, msgId,
  signToken, checkToken, checkPassword, sendWhatsApp, sendInstagram, igToken, igConnection, json } from "../lib/crm.mjs";

export default async (req) => {
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  let b;
  try { b = await req.json(); } catch { return json({ error: "Bad JSON" }, 400); }

  if (b.action === "login") {
    if (!process.env.STUDIO_PASSWORD) return json({ error: "Set STUDIO_PASSWORD in Netlify first." }, 500);
    if (!checkPassword(b.password)) { await new Promise((r) => setTimeout(r, 800)); return json({ error: "Wrong password" }, 401); }
    return json({ token: signToken() });
  }

  const tok = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!checkToken(tok)) return json({ error: "Signed out" }, 401);

  switch (b.action) {
    case "list":
      { const ig = await igConnection();
      return json({ contacts: await listContacts(), stages: STAGES, igUsername: (ig && ig.username) || "",
        connected: { whatsapp: !!(process.env.WA_TOKEN && process.env.WA_PHONE_NUMBER_ID), instagram: !!(await igToken()) } }); }

    case "igSubscribe": {
      // Switch on Instagram message webhooks for the connected account (business token + IG_ID)
      const tok = await igToken();
      const ig = await igConnection();
      const igId = (ig && ig.igId) || process.env.IG_ID;
      if (!tok || !igId) return json({ error: "IG_TOKEN and IG_ID are needed first." }, 400);
      const v = process.env.META_API_VERSION || "v23.0";
      const r = await fetch(`https://graph.facebook.com/${v}/${igId}/subscribed_apps?subscribed_fields=messages`, { method: "POST", headers: { Authorization: "Bearer " + tok } });
      const d = await r.json().catch(() => ({}));
      const who = await fetch(`https://graph.facebook.com/${v}/${igId}?fields=username`, { headers: { Authorization: "Bearer " + tok } }).then((x) => x.json()).catch(() => ({}));
      return json({ status: r.status, result: d, username: who.username || null, lookupError: who.error ? who.error.message : null });
    }

    case "igConnectUrl": {
      // Meta's Unified login: the account owner grants access; no change of business ownership
      if (!process.env.META_APP_ID || !process.env.IG_CONFIG_ID) return json({ error: "Set META_APP_ID and IG_CONFIG_ID in Netlify first." }, 500);
      const redirect = "https://pauselife.club/api/meta-connect";
      const url = `https://www.facebook.com/${process.env.META_API_VERSION || "v23.0"}/dialog/oauth?client_id=${process.env.META_APP_ID}` +
        `&redirect_uri=${encodeURIComponent(redirect)}&config_id=${process.env.IG_CONFIG_ID}&response_type=code&override_default_response_type=true` +
        `&state=${encodeURIComponent(signToken(1 / 24))}`;
      return json({ url });
    }

    case "thread": {
      const c = await getContact(b.id);
      if (!c) return json({ error: "Not found" }, 404);
      return json({ contact: c, messages: await getMessages(b.id) });
    }

    case "update": {
      const c = await updateContact(b.id, b.patch || {});
      return c ? json({ contact: c }) : json({ error: "Not found" }, 404);
    }

    case "reply": {
      const c = await getContact(b.id);
      if (!c) return json({ error: "Not found" }, 404);
      const text = String(b.text || "").trim().slice(0, 4000);
      if (!text) return json({ error: "Empty message" }, 400);
      const ch = b.channel;
      const lastIn = (c.lastInbound || {})[ch] || 0;
      if (ch !== "note" && Date.now() - lastIn > WINDOW_MS)
        return json({ error: "More than 24 hours since this guest last wrote on " + ch + ". Meta only allows a free reply within 24 hours; reach them by email or phone instead." }, 400);
      try {
        let extId = "";
        if (ch === "whatsapp") extId = await sendWhatsApp(c.waId || c.phone, text);
        else if (ch === "instagram") extId = await sendInstagram(c.igId, text);
        else if (ch !== "note") return json({ error: "Can't reply on " + ch }, 400);
        const ts = Date.now();
        await addMessages(c.id, [{ id: extId || msgId(c.id, ch, ts, text), channel: ch, dir: ch === "note" ? "note" : "out", author: "you", text, ts }]);
        await updateContact(c.id, { read: true });
        return json({ ok: true, messages: await getMessages(c.id) });
      } catch (e) {
        return json({ error: e.message }, 502);
      }
    }
  }
  return json({ error: "Unknown action" }, 400);
};

export const config = { path: "/api/studio" };
