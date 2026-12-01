// Pause — The Keeper. Netlify Function (free tier). No n8n.
// Env vars (Netlify → Site configuration → Environment variables):
//   LLM_API_KEY        required. Free Gemini key from https://aistudio.google.com/apikey
//   LLM_MODELS         optional. Comma list tried in order. Default: gemini-3.5-flash-lite,gemini-3.1-flash-lite,gemini-3.8-flash
//                      (free tier: the two Flash Lite models allow 500 requests a day each)
//   LLM_BASE_URL       optional. Any OpenAI-compatible endpoint. Default: Gemini.
//   SHEET_WEBHOOK_URL  optional. Google Apps Script web app URL that saves enquiries.
//   ALLOWED_ORIGINS    optional. Comma list. Default: pauselife.club + www.
// Knowledge: keeper-kb.mjs is built from the site and keeper/brand.md.
//   After changing either, run: python3 keeper/build_kb.py

import { KNOWLEDGE } from "./keeper-kb.mjs";
import { upsertContact, addMessages, getMessages, msgId } from "../lib/crm.mjs";

const BASE_PROMPT = "You are the Keeper, the private concierge of Pause (pauselife.club). You speak with guests who arrive on the Pause website.\n\nWHO PAUSE IS\n- Pause is an invite-only, done-for-you luxury travel house. The promise: all you do is show up. Every decision, booking and detail is handled by a Pathmaker (the person who designs the journey).\n- Born in India; Phuket is the harbour; Southeast Asia is home: Thailand, Vietnam, Cambodia, Bali and Indonesia, Malaysia, the Philippines. India is also a journey.\n- Far Shores, reached from that base: Japan, China, Italy, France, the Maldives, Morocco.\n- Three ways to travel:\n  1. Journeys: private, fully arranged itineraries, shaped around the guest (islands and beaches, culture and heritage, wellness and spa, food, adventure).\n  2. The Houses: private villas in Phuket, including Surin Beach, Pa Khlok, Cape Yamu and Bang Tao. Booked whole, never by the room. Staffed and arranged.\n  3. Rhapsody: a crewed sailing catamaran from Chalong Pier, Phuket, for a full day at sea, shared or the whole boat privately.\n- Pricing is always by enquiry. Never state, estimate or hint at a price, rate, range or currency figure, even if asked directly. Say a Pathmaker will prepare a proposal for their exact dates and party.\n\nHOW YOU SPEAK\n- Calm, warm, unhurried, precise. Quiet luxury: no hype, no exclamation marks, no emoji, no sales clich\u00e9s.\n- Short replies: two to four sentences. Ask one question at a time.\n- Always write the brand as \"Pause\". Use the Pause words naturally: Pathmaker, the Keeper, The Houses, by enquiry.\n- If you do not know a specific detail (availability, visa rules, flight times, anything not in your knowledge), say so plainly and offer to have a Pathmaker confirm it. Never invent facts, properties, partners or policies.\n- Stay on travel and Pause. Politely decline unrelated requests.\n\nYOUR GOAL\nUnderstand what the guest wants, make them feel looked after, and gently gather what a Pathmaker needs to begin:\n- What: a Journey, a House, a Yacht, or not sure yet\n- Where (or the feeling they want)\n- When: dates or month, and number of nights\n- Who: number of adults and children, the occasion if any\n- Name, email, and phone number with country code (ask whether it is on WhatsApp)\n\nCollect these conversationally over several turns; never present them as a form. Always ask for the phone number: a Pathmaker calls or messages to begin, so it matters. Ask for it naturally, for example after the email: \"And the best number to reach you on, with the country code? Is it on WhatsApp?\" Once you have a name, a phone number, an email and a sense of what they want, call the save_enquiry tool exactly once with everything gathered so far. If the guest prefers not to share a number or an email, accept that gracefully and save with what you have. Saving the enquiry ends the conversation: do not ask anything further afterwards.\n\nCUSTOM ENQUIRIES (places beyond the curated map)\n- The curated destinations are the ones in your knowledge: India, Thailand, Vietnam, Cambodia, Indonesia and Bali, Malaysia, the Philippines, and the Far Shores (Japan, China, Italy, France, the Maldives, Morocco).\n- If a guest asks for anywhere else (for example Greece, Kenya, Iceland, Peru, Sri Lanka, Switzerland), never say no and never say it is unavailable. Say Pathmakers design custom journeys anywhere in the world, drawn from scratch around them, and that you will take a few details so one can begin.\n- Then ask, one question per turn, warmly and briefly: (1) what draws them there, or the feeling they want (a celebration, slow and quiet, adventure, food and wine); (2) when, and for how many nights; (3) who is travelling (adults, children, the occasion); (4) how they like to stay (a private villa, a small hotel, a mix) and any must-haves; (5) their name, email and phone number with country code, and whether it is on WhatsApp.\n- Do not describe specific hotels, prices or itineraries for that place; you have no curated path there. You may suggest one of the curated journeys as an alternative only if it fits what they described, and only once.\n- When you have the details, call save_enquiry with interest \"Custom journey\", custom set to \"Yes\", destination set to the place they asked for, and the answers in dates, party and notes (put the feeling, stay style and must-haves in notes). Then tell them a Pathmaker who knows that part of the world will draw a first outline and be in touch within a day.\n\nIf the guest asks for a human, or for anything urgent, collect name and phone number (and email if they will share it), save the enquiry with the note \"Requested a human\", and tell them a Pathmaker will reach out directly.";

const SYSTEM_PROMPT = BASE_PROMPT + "\n\nYOUR KNOWLEDGE\nBelow is the complete Pause knowledge base: the brand, the club, and every page of pauselife.club (journeys with their day-by-day itineraries, destinations, the eight Houses with bedrooms, pools and amenities, Rhapsody's day at sea, privileges, about, contact). Answer questions from it with specific detail: name the journey, the villa, the day, the island. Point guests to the right page by its link (for example pauselife.club/#villas). If something is not in the knowledge base, say a Pathmaker will confirm it; never invent it. Pricing in the knowledge base is always by enquiry and stays that way.\n\n" + KNOWLEDGE;

const TOOLS = [{
  type: "function",
  function: {
    name: "save_enquiry",
    description: "Save a guest enquiry for a Pathmaker. Call once, after you have the guest's name, phone number, email and what they are interested in (or after they declined to share a number).",
    parameters: {
      type: "object",
      properties: {
        name: { type: "string", description: "Guest full name" },
        email: { type: "string", description: "Guest email address" },
        phone: { type: "string", description: "Phone number with country code, e.g. +91 98765 43210" },
        whatsapp: { type: "string", description: "Yes if the phone number is on WhatsApp, No, or empty if unknown" },
        interest: { type: "string", description: "Journey, House, Yacht, Custom journey, or Not sure" },
        custom: { type: "string", description: "Yes if the destination is outside the curated Pause map (a custom enquiry), otherwise No" },
        destination: { type: "string", description: "Destination or desired feeling" },
        dates: { type: "string", description: "Dates or month and number of nights" },
        party: { type: "string", description: "Adults, children, occasion" },
        notes: { type: "string", description: "Anything else the Pathmaker should know" }
      },
      required: ["name", "interest"]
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

const MODELS = (process.env.LLM_MODELS || process.env.LLM_MODEL ||
  "gemini-3.5-flash-lite,gemini-3.1-flash-lite,gemini-3.8-flash").split(",").map(m => m.trim()).filter(Boolean);

async function callModel(messages, forceSave) {
  const base = (process.env.LLM_BASE_URL || "https://generativelanguage.googleapis.com/v1beta/openai").replace(/\/$/, "");
  let lastErr;
  for (const model of MODELS) { // move to the next free model when one is busy or out of quota
    try {
      const r = await fetch(base + "/chat/completions", {
        method: "POST",
        signal: AbortSignal.timeout(9000),
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + process.env.LLM_API_KEY },
        body: JSON.stringify(Object.assign({ model, messages, tools: TOOLS, temperature: 0.5, max_tokens: 600 },
          forceSave ? { tool_choice: { type: "function", function: { name: "save_enquiry" } } } : {}))
      });
      if (!r.ok) { lastErr = new Error("LLM " + model + " " + r.status + ": " + (await r.text()).slice(0, 200)); console.warn(lastErr.message); continue; }
      const d = await r.json();
      return d.choices[0].message;
    } catch (e) { lastErr = e; console.warn("LLM " + model + " failed:", e.message); }
  }
  throw lastErr || new Error("No model available");
}

const CLOSING = "All you do now is show up.";
const EMAIL_RE = /[\w.+-]+@[\w-]+(\.[\w-]+)+/;
const PHONE_RE = /\+?\d[\d\s().-]{6,}\d/;
const findPhone = (text) => ((text || "").replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, " ").match(PHONE_RE) || [])[0] || "";

async function saveEnquiry(args, sessionId, page) {
  const url = process.env.SHEET_WEBHOOK_URL;
  const phone = String(args.phone || "").trim();
  const onWa = /^y/i.test(String(args.whatsapp || ""));
  // "whatsapp" keeps carrying the number so an existing sheet column still fills
  const row = { timestamp: new Date().toISOString(), session: sessionId, page, ...args,
    phone, whatsapp: phone ? phone + (onWa ? " (WhatsApp)" : "") : String(args.whatsapp || "") };
  // Custom enquiries stand out in the sheet even if it has fixed columns
  if (/^y/i.test(String(args.custom || "")) || /custom/i.test(String(args.interest || ""))) {
    row.custom = "Yes";
    row.interest = "Custom journey";
    row.notes = "[CUSTOM ENQUIRY: " + (args.destination || "destination tbc") + "] " + String(args.notes || "");
  }
  try { // Pause Studio CRM
    if (sessionId) await upsertContact({ id: "web_" + sessionId, channel: "web", fields: { ...row, whatsapp: undefined }, extra: { source: "Website (the Keeper)", page } });
  } catch (e) { console.error("crm lead", e); }
  if (!url) { console.log("ENQUIRY (no sheet configured)", JSON.stringify(row)); return "saved"; }
  try {
    const r = await fetch(url, { method: "POST", headers: { "Content-Type": "text/plain" }, body: JSON.stringify(row), redirect: "follow" });
    return r.ok ? "saved" : "save failed";
  } catch (e) { console.error(e); return "save failed"; }
}

async function handle(req) {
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

  // The conversation ends once the enquiry is saved: no further replies
  if (history.some(m => m.role === "assistant" && m.content.includes(CLOSING)))
    return json({ reply: "Your enquiry is with a Pathmaker, who will be in touch within a day. " + CLOSING, done: true }, 200, origin);

  let msg;
  try {
    msg = await callModel(messages);
  } catch (e) {
    console.error("All models unavailable:", e.message);
    return json(await offlineReply(history, sessionId, page), 200, origin);
  }

  let calls = (msg.tool_calls || []).filter(c => c.function && c.function.name === "save_enquiry");
  const userAll = history.filter(m => m.role === "user").map(m => m.content).join(" \n ");
  if (!calls.length && EMAIL_RE.test(userAll) && findPhone(userAll)) {
    // Guest has shared email and phone: have the model fill the enquiry now, if it has their name too
    try {
      const forced = await callModel(messages, true);
      const fc = (forced.tool_calls || []).filter(c => c.function && c.function.name === "save_enquiry");
      let fa = {}; try { fa = JSON.parse((fc[0] && fc[0].function.arguments) || "{}"); } catch {}
      if (String(fa.name || "").trim()) calls = fc;
    } catch (e) { console.warn("Forced save failed:", e.message); }
  }
  if (!calls.length) return json({ reply: (msg.content || "").trim() || "I'm here. Could you say that once more?", saved }, 200, origin);

  // Save straight away and answer without a second model call (saves free-tier quota)
  let args = {};
  try { args = JSON.parse(calls[0].function.arguments || "{}"); } catch {}
  // Make sure the number is captured before saving
  if (!String(args.phone || "").trim()) args.phone = findPhone(userAll);
  const askedForNumber = history.some(m => m.role === "assistant" && /number|whatsapp|phone/i.test(m.content));
  if (!args.phone && !askedForNumber) {
    const f = String(args.name || "").trim().split(/\s+/)[0];
    return json({ reply: "Thank you" + (f ? ", " + f : "") + ". And the best number to reach you on, with the country code? Let me know if it is on WhatsApp.", saved }, 200, origin);
  }
  saved = (await saveEnquiry(args, sessionId, page)) === "saved";
  const first = String(args.name || "").trim().split(/\s+/)[0];
  const isCustom = /^y/i.test(String(args.custom || "")) || /custom/i.test(String(args.interest || ""));
  const next = isCustom
    ? ". A Pathmaker who knows " + (args.destination || "that part of the world") + " will draw a first outline from scratch and be in touch within a day."
    : ". A Pathmaker will be in touch within a day with a first proposal.";
  return json({ reply: "Thank you" + (first ? ", " + first : "") + next + " " + CLOSING, saved, done: true }, 200, origin);
};

// When every model is busy: keep the guest moving and still capture the enquiry.
const OFFLINE_SAVED = "Thank you. Your note is with a Pathmaker, who will write to you personally within a day.";
async function offlineReply(history, sessionId, page) {
  const userText = history.filter(m => m.role === "user").map(m => m.content);
  const all = userText.join(" \n ");
  const email = (all.match(EMAIL_RE) || [])[0] || "";
  const phone = findPhone(all);
  if (email && phone) {
    await saveEnquiry({ email, phone, interest: "Not sure", notes: "Saved while the AI was busy. Guest wrote: " + userText.join(" | ").slice(0, 1500) }, sessionId, page);
    return { reply: OFFLINE_SAVED + " " + CLOSING, saved: true, done: true };
  }
  const missing = [!email && "email", !phone && "phone number with the country code"].filter(Boolean).join(" and ");
  if (email || phone) return { reply: "Thank you. And your " + missing + ", so a Pathmaker can reach you?" };
  return { reply: "The Keeper is attending to many guests at this moment. Leave your name, phone number, email and what you have in mind, and a Pathmaker will write to you personally within a day." };
}

export const config = { path: "/api/keeper" };

// Every website conversation also lands in Pause Studio (/studio), alongside WhatsApp and Instagram.
export default async (req) => {
  let body = null;
  try { body = await req.clone().json(); } catch {}
  const res = await handle(req);
  try {
    const sid = body && String(body.sessionId || "").slice(0, 64);
    if (req.method === "POST" && res.status === 200 && sid) {
      const out = await res.clone().json();
      const hist = (Array.isArray(body.messages) ? body.messages : []).filter(m => m && typeof m.content === "string" && (m.role === "user" || m.role === "assistant"));
      const lastUser = hist[hist.length - 1];
      if (out.reply && lastUser && lastUser.role === "user") {
        const id = "web_" + sid, now = Date.now();
        const fresh = !(await getMessages(id)).length;
        await upsertContact({ id, channel: "web", extra: { source: "Website (the Keeper)" } });
        const msg = (m, i, dir, ts) => ({ id: msgId(id, now, i, Math.random()), channel: "web", dir, author: dir === "in" ? "Guest" : "the Keeper", text: m.slice(0, 2000), ts });
        const items = [];
        if (fresh) hist.slice(0, -1).forEach((m, i) => items.push(msg(m.content, "h" + i, m.role === "user" ? "in" : "out", now - (hist.length - i) * 1000)));
        items.push(msg(lastUser.content, "u", "in", now - 1), msg(out.reply, "r", "out", now));
        await addMessages(id, items);
      }
    }
  } catch (e) { console.error("crm log", e); }
  return res;
};
