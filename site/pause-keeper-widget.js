/*
  Pause — The Keeper chat widget
  Talks to the Netlify function at /api/keeper (same site, no n8n).
  Usage on pauselife.club, just before </body>:
    <script src="/pause-keeper-widget.js" defer></script>
*/
(function () {
  "use strict";
  var cfg = window.PAUSE_KEEPER || {};
  var WEBHOOK = cfg.endpoint || "/api/keeper";
  var history = [];
  var GREETING = cfg.greeting ||
    "Good to have you here. I'm the Keeper. Tell me where you'd like to be, or how you'd like to feel, and I'll take it from there.";
  var CHIPS = cfg.chips || ["Plan a journey", "Stay in one of The Houses", "Charter Rhapsody", "Speak to a Pathmaker"];

  // Session id (kept per browser so the conversation survives page changes)
  var KEY = "pause_keeper_session";
  var sessionId;
  try { sessionId = localStorage.getItem(KEY); } catch (e) {}
  if (!sessionId) {
    sessionId = "pk-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10);
    try { localStorage.setItem(KEY, sessionId); } catch (e) {}
  }

  // Fonts (skipped if the site already loads them)
  if (!document.querySelector('link[href*="Cormorant+Garamond"]')) {
    var f = document.createElement("link");
    f.rel = "stylesheet";
    f.href = "https://fonts.googleapis.com/css2?family=Cormorant+Garamond:wght@500;600&family=Jost:wght@300;400;500&display=swap";
    document.head.appendChild(f);
  }

  var css = `
  .pk{--navy:${cfg.navy || "#0E1A2B"};--ivory:${cfg.ivory || "#F4EFE6"};--brass:${cfg.brass || "#B08D57"};
      --line:rgba(176,141,87,.35);position:fixed;right:24px;bottom:24px;z-index:2147483000;font-family:Jost,system-ui,sans-serif}
  .pk *{box-sizing:border-box}
  .pk-btn{display:flex;align-items:center;gap:10px;height:52px;padding:0 22px 0 18px;border-radius:999px;border:1px solid var(--brass);
      background:var(--navy);color:var(--ivory);font:500 14px/1 Jost,sans-serif;letter-spacing:.08em;text-transform:uppercase;cursor:pointer;
      box-shadow:0 12px 32px rgba(14,26,43,.28);transition:transform .25s ease}
  .pk-btn:hover{transform:translateY(-2px)}
  .pk-seal{width:22px;height:22px;border:1px solid var(--brass);border-radius:50%;display:grid;place-items:center}
  .pk-seal:before{content:"";width:6px;height:8px;border-left:2px solid var(--brass);border-right:2px solid var(--brass)}
  .pk-panel{position:absolute;right:0;bottom:68px;width:380px;max-width:calc(100vw - 32px);height:560px;max-height:calc(100vh - 120px);
      display:flex;flex-direction:column;background:var(--ivory);border:1px solid var(--line);border-radius:22px;overflow:hidden;
      box-shadow:0 24px 60px rgba(14,26,43,.30);opacity:0;transform:translateY(12px);pointer-events:none;transition:opacity .25s,transform .25s}
  .pk.open .pk-panel{opacity:1;transform:none;pointer-events:auto}
  .pk-head{background:var(--navy);color:var(--ivory);padding:18px 20px;display:flex;align-items:center;justify-content:space-between}
  .pk-title{font:600 22px/1.1 "Cormorant Garamond",serif;letter-spacing:.01em}
  .pk-sub{font:300 11px/1.4 Jost,sans-serif;letter-spacing:.16em;text-transform:uppercase;color:var(--brass);margin-top:4px}
  .pk-x{background:none;border:0;color:var(--ivory);font-size:22px;cursor:pointer;opacity:.7;line-height:1}
  .pk-x:hover{opacity:1}
  .pk-log{flex:1;overflow-y:auto;padding:20px 18px;display:flex;flex-direction:column;gap:12px}
  .pk-m{max-width:85%;padding:11px 15px;border-radius:16px;font:400 14.5px/1.55 Jost,sans-serif;white-space:pre-wrap;word-wrap:break-word}
  .pk-m.bot{align-self:flex-start;background:#fff;color:var(--navy);border:1px solid var(--line);border-bottom-left-radius:4px}
  .pk-m.me{align-self:flex-end;background:var(--navy);color:var(--ivory);border-bottom-right-radius:4px}
  .pk-m a{color:var(--brass)}
  .pk-dots{display:inline-flex;gap:4px}.pk-dots i{width:6px;height:6px;border-radius:50%;background:var(--brass);animation:pkb 1.2s infinite}
  .pk-dots i:nth-child(2){animation-delay:.15s}.pk-dots i:nth-child(3){animation-delay:.3s}
  @keyframes pkb{0%,80%,100%{opacity:.25}40%{opacity:1}}
  .pk-chips{display:flex;flex-wrap:wrap;gap:8px;padding:0 18px 12px}
  .pk-chip{border:1px solid var(--brass);background:transparent;color:var(--navy);border-radius:999px;padding:7px 13px;
      font:400 12.5px/1 Jost,sans-serif;cursor:pointer}
  .pk-chip:hover{background:var(--brass);color:var(--ivory)}
  .pk-form{display:flex;gap:8px;padding:12px;border-top:1px solid var(--line);background:var(--ivory)}
  .pk-in{flex:1;border:1px solid var(--line);border-radius:999px;padding:12px 16px;background:#fff;color:var(--navy);
      font:400 14px/1.2 Jost,sans-serif;outline:none}
  .pk-in:focus{border-color:var(--brass)}
  .pk-send{width:44px;height:44px;border-radius:50%;border:0;background:var(--navy);color:var(--ivory);cursor:pointer;font-size:16px}
  .pk-send:disabled{opacity:.4;cursor:default}
  .pk-foot{text-align:center;font:300 10px/1 Jost,sans-serif;letter-spacing:.14em;text-transform:uppercase;color:rgba(14,26,43,.45);padding:0 0 10px}
  @media (max-width:520px){.pk{right:16px;bottom:16px}.pk-panel{position:fixed;inset:auto 8px 84px 8px;width:auto;height:70vh}}
  `;
  var st = document.createElement("style");
  st.textContent = css;
  document.head.appendChild(st);

  var root = document.createElement("div");
  root.className = "pk";
  root.innerHTML =
    '<div class="pk-panel" role="dialog" aria-label="Chat with the Keeper">' +
      '<div class="pk-head"><div><div class="pk-title">The Keeper</div><div class="pk-sub">Pause &middot; By enquiry</div></div>' +
      '<button class="pk-x" aria-label="Close">&times;</button></div>' +
      '<div class="pk-log" aria-live="polite"></div>' +
      '<div class="pk-chips"></div>' +
      '<form class="pk-form"><input class="pk-in" placeholder="Write to the Keeper" autocomplete="off" maxlength="1000">' +
      '<button class="pk-send" type="submit" aria-label="Send">&rarr;</button></form>' +
      '<div class="pk-foot">All you do is show up</div>' +
    '</div>' +
    '<button class="pk-btn" aria-label="Open chat"><span class="pk-seal"></span>Ask the Keeper</button>';
  document.body.appendChild(root);

  var log = root.querySelector(".pk-log");
  var chips = root.querySelector(".pk-chips");
  var form = root.querySelector(".pk-form");
  var input = root.querySelector(".pk-in");
  var send = root.querySelector(".pk-send");
  var busy = false, started = false, done = false;
  try { done = sessionStorage.getItem("pause_keeper_done") === "1"; } catch (e) {}

  // Once the enquiry is saved, the conversation is closed
  function lock() {
    done = true;
    try { sessionStorage.setItem("pause_keeper_done", "1"); } catch (e) {}
    chips.innerHTML = "";
    input.value = ""; input.disabled = true; send.disabled = true;
    input.placeholder = "Your Pathmaker will be in touch";
  }

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function fmt(s) {
    return esc(s)
      .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
      .replace(/\*(.+?)\*/g, "$1")
      .replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener">$1</a>');
  }
  function add(text, who) {
    var d = document.createElement("div");
    d.className = "pk-m " + who;
    d.innerHTML = who === "bot" ? fmt(text) : esc(text);
    log.appendChild(d);
    log.scrollTop = log.scrollHeight;
    return d;
  }
  function renderChips() {
    chips.innerHTML = "";
    CHIPS.forEach(function (c) {
      var b = document.createElement("button");
      b.type = "button"; b.className = "pk-chip"; b.textContent = c;
      b.onclick = function () { ask(c); };
      chips.appendChild(b);
    });
  }

  function ask(text) {
    text = (text || "").trim();
    if (!text || busy || done) return;
    chips.innerHTML = "";
    add(text, "me");
    input.value = "";
    busy = true; send.disabled = true;
    var t = add("", "bot");
    t.innerHTML = '<span class="pk-dots"><i></i><i></i><i></i></span>';

    history.push({ role: "user", content: text });
    fetch(WEBHOOK, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId: sessionId, messages: history.slice(-24),
        page: location.pathname + location.hash })
    })
      .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(function (data) {
        var reply = (data && data.reply) || "I'm here. Could you say that once more?";
        if (!data.error) history.push({ role: "assistant", content: reply });
        else history.pop();
        t.innerHTML = fmt(reply);
        if (data && data.done) lock();
      })
      .catch(function () {
        history.pop();
        t.innerHTML = fmt("I've lost the thread for a moment. Please try again, or write to us and a Pathmaker will reply personally.");
      })
      .then(function () {
        busy = false;
        if (!done) { send.disabled = false; input.focus(); }
        log.scrollTop = log.scrollHeight;
      });
  }

  function open() {
    root.classList.add("open");
    if (!started) {
      started = true;
      if (done) { add("Your enquiry is with a Pathmaker, who will be in touch within a day. All you do now is show up.", "bot"); lock(); }
      else { add(GREETING, "bot"); history.push({ role: "assistant", content: GREETING }); renderChips(); }
    }
    if (!done) setTimeout(function () { input.focus(); }, 250);
  }
  function close() { root.classList.remove("open"); }

  root.querySelector(".pk-btn").onclick = function () {
    root.classList.contains("open") ? close() : open();
  };
  root.querySelector(".pk-x").onclick = close;
  form.onsubmit = function (e) { e.preventDefault(); ask(input.value); };
  document.addEventListener("keydown", function (e) { if (e.key === "Escape") close(); });

  // Let any button on the site open the chat: <a href="#keeper"> or data-open-keeper
  window.PauseKeeper = { open: open, close: close, ask: function (q) { open(); ask(q); } };
  document.addEventListener("click", function (e) {
    var a = e.target.closest && e.target.closest('[data-open-keeper],a[href="#keeper"]');
    if (a) { e.preventDefault(); open(); }
  });
})();
