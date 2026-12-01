// Instagram connection for Pause Studio (Meta "Unified login").
// The Pause Instagram owner opens Connect Instagram in the Studio, logs in, and Meta returns here with a code.
// We exchange it for a permanent Business Integration System User token, find the Instagram account,
// subscribe it to message webhooks, and keep the connection in storage (the token never leaves the server).
import { checkToken, saveIgConnection } from "../lib/crm.mjs";

const V = () => process.env.META_API_VERSION || "v25.0";
const page = (title, body, ok) => new Response(`<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="robots" content="noindex">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#141F4D;color:#F3EEE2;font:400 15px/1.6 Jost,system-ui,sans-serif;text-align:center}
h1{font:600 34px/1.1 'Cormorant Garamond',Georgia,serif;margin:0 0 10px}p{max-width:440px;margin:0 auto 20px;opacity:.85}
a{display:inline-block;padding:12px 22px;border-radius:999px;background:#AD8B4F;color:#141F4D;text-decoration:none;letter-spacing:.1em;text-transform:uppercase;font-size:12px}</style></head>
<body><div><h1>${title}</h1><p>${body}</p><a href="/studio/">Back to Pause Studio</a></div></body></html>`,
  { status: ok ? 200 : 400, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
const esc = (s) => String(s || "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export default async (req) => {
  const u = new URL(req.url);
  const code = u.searchParams.get("code");
  if (u.searchParams.get("error")) return page("Not connected", "Instagram access was not granted: " + esc(u.searchParams.get("error_description") || u.searchParams.get("error")), false);
  if (!code) return page("Not connected", "No authorisation code came back from Meta.", false);
  if (!checkToken(u.searchParams.get("state"))) return page("Link expired", "Start again from Connect Instagram in the Studio.", false);
  if (!process.env.META_APP_ID || !process.env.META_APP_SECRET) return page("Not connected", "META_APP_ID or META_APP_SECRET is missing in Netlify.", false);

  try {
    const redirect = "https://pauselife.club/api/meta-connect";
    const tr = await fetch(`https://graph.facebook.com/${V()}/oauth/access_token?client_id=${process.env.META_APP_ID}` +
      `&client_secret=${process.env.META_APP_SECRET}&redirect_uri=${encodeURIComponent(redirect)}&code=${encodeURIComponent(code)}`);
    const t = await tr.json();
    if (!tr.ok || !t.access_token) throw new Error((t.error && t.error.message) || "token exchange failed");
    const token = t.access_token;

    const ar = await fetch(`https://graph.facebook.com/${V()}/me/assigned_instagram_accounts?fields=id,username`, { headers: { Authorization: "Bearer " + token } });
    const a = await ar.json();
    const acct = (a.data || [])[0];
    if (!acct) throw new Error("No Instagram account was shared. " + ((a.error && a.error.message) || ""));

    const sr = await fetch(`https://graph.facebook.com/${V()}/${acct.id}/subscribed_apps?subscribed_fields=messages`, { method: "POST", headers: { Authorization: "Bearer " + token } });
    const sub = await sr.json().catch(() => ({}));

    await saveIgConnection({ token, igId: acct.id, username: acct.username || "", connectedAt: Date.now(), subscribed: !!(sub && sub.success) });
    return page("Instagram connected", "@" + esc(acct.username || acct.id) + " now flows into Pause Studio." +
      (sub && sub.success ? "" : " Message webhooks could not be switched on automatically: " + esc((sub.error && sub.error.message) || "unknown")), true);
  } catch (e) {
    console.error("meta-connect", e);
    return page("Not connected", esc(e.message), false);
  }
};

export const config = { path: "/api/meta-connect" };
