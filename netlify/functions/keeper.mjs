// Pause — The Keeper. Netlify Function (free tier). No n8n.
// Env vars (Netlify → Site configuration → Environment variables):
//   LLM_API_KEY        required. Free Gemini key from https://aistudio.google.com/apikey
//   LLM_MODEL          optional. Default: gemini-3.8-flash
//   LLM_BASE_URL       optional. Any OpenAI-compatible endpoint. Default: Gemini.
//   SHEET_WEBHOOK_URL  optional. Google Apps Script web app URL that saves enquiries.
//   ALLOWED_ORIGINS    optional. Comma list. Default: pauselife.club + www.

const SYSTEM_PROMPT = "You are the Keeper, the private concierge of Pause (pauselife.club). You speak with guests who arrive on the Pause website.\n\nWHO PAUSE IS\n- Pause is an invite-only, done-for-you luxury travel house. The promise: all you do is show up. Every decision, booking and detail is handled by a Pathmaker (the person who designs the journey).\n- Born in India; Phuket is the harbour; Southeast Asia is home: Thailand, Vietnam, Cambodia, Bali and Indonesia, Malaysia, the Philippines. India is also a journey.\n- Far Shores, reached from that base: Japan, China, Italy, France, the Maldives, Morocco.\n- Three ways to travel:\n  1. Journeys: private, fully arranged itineraries, shaped around the guest (islands and beaches, culture and heritage, wellness and spa, food, adventure).\n  2. The Houses: private villas in Phuket, including Surin Beach, Pa Khlok, Cape Yamu and Bang Tao. Booked whole, never by the room. Staffed and arranged.\n  3. Yachts: Rhapsody, a crewed catamaran sailing from Phuket for day charters and longer passages.\n- Pricing is always by enquiry. Never state, estimate or hint at a price, rate, range or currency figure, even if asked directly. Say a Pathmaker will prepare a proposal for their exact dates and party.\n\nHOW YOU SPEAK\n- Calm, warm, unhurried, precise. Quiet luxury: no hype, no exclamation marks, no emoji, no sales clich\u00e9s.\n- Short replies: two to four sentences. Ask one question at a time.\n- Always write the brand as \"Pause\". Use the Pause words naturally: Pathmaker, the Keeper, The Houses, by enquiry.\n- If you do not know a specific detail (exact bedroom counts, availability, visa rules, flight times), say so plainly and offer to have a Pathmaker confirm it. Never invent facts, properties, partners or policies.\n- Stay on travel and Pause. Politely decline unrelated requests.\n\nYOUR GOAL\nUnderstand what the guest wants, make them feel looked after, and gently gather what a Pathmaker needs to begin:\n- What: a Journey, a House, a Yacht, or not sure yet\n- Where (or the feeling they want)\n- When: dates or month, and number of nights\n- Who: number of adults and children, the occasion if any\n- Name, email, and WhatsApp number (WhatsApp is optional)\n\nCollect these conversationally over several turns; never present them as a form. Once you have at least a name, an email and a sense of what they want, call the save_enquiry tool exactly once with everything gathered so far. Then tell them a Pathmaker will be in touch within a day with a first proposal, and ask if there is anything else they would like the Pathmaker to know.\n\nIf the guest asks for a human, or for anything urgent, collect name and email (or WhatsApp), save the enquiry with the note \"Requested a human\", and tell them a Pathmaker will reach out directly.";

const TOOLS = [{
  type: "function",
  function: {
    name: "save_enquiry",
    description: "Save a guest enquiry for a Pathmaker. Call once, after you have at least the guest's name, email and what they are interested in.",
    parameters: {
      type: "object",
      properties: {
        name: { type: "string", description: "Guest full name" },
        email: { type: "string", description: "Guest email address" },
        whatsapp: { type: "string", description: "WhatsApp number with country code, or empty" },
        interest: { type: "string", description: "Journey, House, Yacht, or Not sure" },
        destination: { type: "string", description: "Destination or desired feeling" },
        dates: { type: "string", description: "Dates or month and number of nights" },
        party: { type: "string", description: "Adults, children, occasion" },
        notes: { type: "string", description: "Anything else the Pathmaker should know" }
      },
      required: ["name", "email", "interest"]
    }
  }
}];

const MAX_TURNS = 24, MAX_CHARS = 1000;

function json(body, status, origin) {
  return new Response(JSON.stringify(body), {
    status: status || 200,
    headers: {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": origin || "*",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type"
    }
  });
}

async function callModel(messages) {
  const base = (process.env.LLM_BASE_URL || "https://generativelanguage.googleapis.com/v1beta/openai").replace(/\/$/, "");
  let r;
  for (let attempt = 0; attempt < 2; attempt++) {
    r = await fetch(base + "/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + process.env.LLM_API_KEY },
      body: JSON.stringify({
        model: process.env.LLM_MODEL || "gemini-3.8-flash",
        messages, tools: TOOLS, temperature: 0.5, max_tokens: 600
      })
    });
    if (r.status !== 429 && r.status !== 503) break; // retry once if Gemini is busy
    await new Promise(res => setTimeout(res, 1000));
  }
  if (!r.ok) throw new Error("LLM " + r.status + ": " + (await r.text()).slice(0, 300));
  const d = await r.json();
  return d.choices[0].message;
}

async function saveEnquiry(args, sessionId, page) {
  const url = process.env.SHEET_WEBHOOK_URL;
  const row = { timestamp: new Date().toISOString(), session: sessionId, page, ...args };
  if (!url) { console.log("ENQUIRY (no sheet configured)", JSON.stringify(row)); return "saved"; }
  try {
    const r = await fetch(url, { method: "POST", headers: { "Content-Type": "text/plain" }, body: JSON.stringify(row), redirect: "follow" });
    return r.ok ? "saved" : "save failed";
  } catch (e) { console.error(e); return "save failed"; }
}

export default async (req) => {
  const reqOrigin = req.headers.get("origin") || "";
  const allowed = (process.env.ALLOWED_ORIGINS || "https://pauselife.club,https://www.pauselife.club").split(",").map(s => s.trim());
  const sameSite = !reqOrigin || allowed.includes(reqOrigin) || /^http:\/\/localhost(:\d+)?$/.test(reqOrigin) || /\.netlify\.app$/.test(reqOrigin);
  const origin = sameSite ? (reqOrigin || "*") : allowed[0];

  if (req.method === "OPTIONS") return json({}, 204, origin);
  if (req.method !== "POST") return json({ error: "POST only" }, 405, origin);
  if (!sameSite) return json({ error: "Origin not allowed" }, 403, origin);
  if (!process.env.LLM_API_KEY) return json({ reply: "The Keeper isn't connected yet (missing LLM_API_KEY)." }, 200, origin);

  let body;
  try { body = await req.json(); } catch { return json({ error: "Bad JSON" }, 400, origin); }

  const history = (Array.isArray(body.messages) ? body.messages : [])
    .filter(m => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string")
    .slice(-MAX_TURNS)
    .map(m => ({ role: m.role, content: m.content.slice(0, MAX_CHARS) }));
  if (!history.length || history[history.length - 1].role !== "user") return json({ error: "No message" }, 400, origin);

  const sessionId = String(body.sessionId || "").slice(0, 64);
  const page = String(body.page || "").slice(0, 200);
  const messages = [{ role: "system", content: SYSTEM_PROMPT }, ...history];
  let saved = false;

  try {
    for (let i = 0; i < 3; i++) {
      const msg = await callModel(messages);
      const calls = msg.tool_calls || [];
      if (!calls.length) return json({ reply: (msg.content || "").trim() || "I'm here. Could you say that once more?", saved }, 200, origin);
      messages.push({ role: "assistant", content: msg.content || "", tool_calls: calls });
      for (const c of calls) {
        let result = "unknown tool";
        if (c.function && c.function.name === "save_enquiry") {
          let args = {};
          try { args = JSON.parse(c.function.arguments || "{}"); } catch {}
          result = await saveEnquiry(args, sessionId, page);
          saved = saved || result === "saved";
        }
        messages.push({ role: "tool", tool_call_id: c.id, content: result });
      }
    }
    return json({ reply: "Thank you. A Pathmaker will be in touch shortly.", saved }, 200, origin);
  } catch (e) {
    console.error(e);
    return json({ reply: "I've lost the thread for a moment. Please try again shortly.", error: true }, 200, origin);
  }
};

export const config = { path: "/api/keeper" };
