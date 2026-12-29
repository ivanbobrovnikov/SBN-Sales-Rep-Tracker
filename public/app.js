// The deal-closed banner's styling travels WITH the page code, so it can't be left unstyled if an older style.css is served.
(function installBannerStyles() {
  if (document.getElementById("banner-css")) return;
  const style = document.createElement("style");
  style.id = "banner-css";
  style.textContent = `/* "Deal closed!" announcement on the leaderboard TV */
@keyframes dealSlide { from { transform: translateY(-120%); opacity: 0; } to { transform: translateY(0); opacity: 1; } }
.deal-banner { margin: 16px auto 0; max-width: 920px; padding: 18px 28px; border-radius: 16px; text-align: center;
  background: linear-gradient(90deg, #2FC585, #7CF0BE); color: #06122B; font-size: 30px; font-weight: 600; letter-spacing: 0.01em;
  box-shadow: 0 10px 34px rgba(0, 0, 0, 0.5); animation: dealSlide 0.45s ease-out; }`;
  document.head.appendChild(style);
})();

const REP_NAV_ICONS = {
  "me": `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></svg>`,
  "combined": `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/></svg>`,
  "audit": `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/></svg>`,
  "leaderboard": `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 4h8v5a4 4 0 0 1-8 0z"/><path d="M8 6H5a1 1 0 0 0-1 1c0 2.2 1.6 3.6 4 4M16 6h3a1 1 0 0 1 1 1c0 2.2-1.6 3.6-4 4M12 13v4M8 20h8M10 17h4"/></svg>`,
  "cleanup": `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l1.6 4.4L18 9l-4.4 1.6L12 15l-1.6-4.4L6 9l4.4-1.6z"/><path d="M18 15l.8 2.2L21 18l-2.2.8L18 21l-.8-2.2L15 18l2.2-.8z"/></svg>`,
  "find": `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>`,
  "settings": `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M12 3v2.2M12 18.8V21M3 12h2.2M18.8 12H21M5.6 5.6l1.6 1.6M16.8 16.8l1.6 1.6M18.4 5.6l-1.6 1.6M7.2 16.8l-1.6 1.6"/></svg>`,
};
// bottom-bar icon: a clean line icon, falling back to the old emoji for a tab that has none
function tabIcon(key, fallback) {
  const d = el("div", { class: "tab-icon" });
  if (REP_NAV_ICONS[key]) d.innerHTML = REP_NAV_ICONS[key]; else d.textContent = fallback || "\u2022";
  return d;
}

async function api(path, opts = {}) {
  const res = await fetch(path, {
    headers: { "Content-Type": "application/json" },
    credentials: "same-origin",
    ...opts,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) { const err = new Error(data.error || "Something went wrong."); err.data = data; err.status = res.status; throw err; }
  return data;
}

function money(n) { return "$" + (Math.round((n || 0) * 100) / 100).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  Object.entries(attrs).forEach(([k, v]) => {
    if (k === "text") node.textContent = v;
    else if (k === "onclick") node.addEventListener("click", v);
    else if (k === "class") node.className = v;
    else node.setAttribute(k, v);
  });
  children.forEach((c) => { if (c) node.appendChild(c); });
  return node;
}

function formatDateTime(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  return d.toLocaleString("en-US", { timeZone: "America/New_York", weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

let session = { loggedIn: false, needsSetup: false };
let currentTab = "combined";
let statsCache = null;

async function boot() {
  session = await api("/api/session");
  if (session.role === "team") currentTab = "find";             // a rep always starts on Find, where the day's work is
  render();
}

function stopLeaderboardPolling() {
  if (window._leaderboardInterval) { clearInterval(window._leaderboardInterval); window._leaderboardInterval = null; }
  if (window._rokuTimer) { clearInterval(window._rokuTimer); window._rokuTimer = null; }
}

function render() {
  stopLeaderboardPolling();
  const app = document.getElementById("app");
  app.innerHTML = "";
  document.querySelectorAll(".bottom-tabs").forEach((n) => n.remove());

  if (!session.loggedIn) {
    renderLogin(app);
    return;
  }

  if (session.role === "team") { renderTeamApp(app); return; }         // the sales team: Find, Combined, Audit (view only) and their own profile
  if (session.role === "va") { renderVAApp(app, false); return; }     // the VA only ever sees the call lists
  if (currentTab === "va") { renderVAApp(app, true); return; }        // the owner opening the VA screens from Settings

  if (currentTab === "leaderboard") {
    renderLeaderboard(app);
    return;
  }

  app.appendChild(el("div", { class: "header" }, [
    el("div", { class: "title oswald", text: "SBN Combined Rep Tracker" }),
  ]));

  const content = el("div", {});
  app.appendChild(content);
  renderPage(content);

  const bar = el("div", { class: "bottom-tabs" });
  [["combined", "Combined", "📊"], ["find", "Find", "🔎"], ["audit", "Audit", "🧾"], ["leaderboard", "Leaderboard", "🏆"], ["cleanup", "Cleanup", "🧹"], ["settings", "Settings", "⚙️"]].forEach(([key, label, icon]) => {
    bar.appendChild(el("button", {
      class: "bottom-tab" + (currentTab === key ? " active" : ""),
      onclick: () => { currentTab = key; render(); },
    }, [
      tabIcon(key, icon),
      el("div", { text: label }),
    ]));
  });
  document.body.appendChild(bar);
}


// ---------- Find an appointment and add an upsell (the sales team's whole screen; the owner has it as a tab too) ----------
const REP_NAME_KEY = "repName";
const whenText = (iso) => { const d = new Date(iso); return isNaN(d) ? "" : d.toLocaleString("en-US", { timeZone: "America/New_York", weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }); };
const STATUS_LABEL = { pending: "Booked", arrived: "Arrived", no_show: "No-show", unconfirmed: "Unconfirmed" };
async function renderFind(content) {
  let repName = localStorage.getItem(REP_NAME_KEY) || "", reps = [], locations = [], locationId = "", timer = null, seq = 0;
  const chip = (text, color) => el("span", { class: "rchip", style: color ? `color:${color};border-color:${color}` : "", text });
  const flash = el("div", { style: "font-size:14px;margin:0 0 10px;min-height:0" });
  const say = (text, color) => { flash.textContent = text; flash.style.color = color || "var(--sub)"; flash.style.padding = text ? "10px 12px" : "0"; flash.style.border = text ? "0.5px solid " + (color || "var(--border)") : "0"; flash.style.borderRadius = "10px"; clearTimeout(say.t); if (text) say.t = setTimeout(() => say(""), 9000); };
  const nameSel = el("select", { "aria-label": "Your name" });
  const fillNames = () => { nameSel.innerHTML = ""; const o0 = el("option", { value: "", text: "Choose your name" }); nameSel.appendChild(o0); reps.forEach((n) => { const o = el("option", { value: n, text: n }); if (n === repName) o.selected = true; nameSel.appendChild(o); }); if (!repName) o0.selected = true; };
  nameSel.addEventListener("change", () => { repName = nameSel.value; localStorage.setItem(REP_NAME_KEY, repName); loadMine(); runSearch(); });
  content.appendChild(el("div", { class: "card" }, [el("div", { class: "field", style: "margin:0" }, [el("label", { text: "Who are you?" }), nameSel])]));
  const mineBox = el("div");
  async function loadMine() {
    mineBox.innerHTML = "";
    if (!repName) return;
    try {
      const d = await api("/api/rep/my-upsells?name=" + encodeURIComponent(repName));
      if (!d.upsells.length) { mineBox.appendChild(el("div", { class: "card" }, [el("div", { class: "muted", text: "You haven't added an upsell yet today." })])); return; }
      const card = el("div", { class: "card", "data-part": "mine" }, [el("div", { class: "row" }, [el("div", { style: "font-weight:500", text: `Your upsells today (${d.upsells.length})` }), el("div", { class: "mono", style: "color:var(--green);font-weight:600;font-size:20px", text: money(d.total) })])]);
      d.upsells.forEach((u) => {
        const undo = u.canUndo ? el("button", { class: "ghost", "data-act": "undo", style: "font-size:12px;padding:5px 12px", text: "Undo", onclick: async () => {
          if (!confirm(`Remove the ${u.name} upsell (${money(u.price)})?`)) return;
          try { await api("/api/rep/upsell/undo", { method: "POST", body: JSON.stringify({ locationId: u.locationId, saleId: u.saleId, upsellId: u.upsellId, addedBy: repName }) }); say("Removed.", "var(--sub)"); await loadMine(); runSearch(); } catch (e) { say(e.message, "var(--red)"); }
        } }) : null;
        card.appendChild(el("div", { class: "row", style: "padding:9px 0 0;border-top:0.5px solid var(--border);margin-top:9px;align-items:flex-start" }, [el("div", { style: "min-width:0" }, [el("div", { style: "font-size:14.5px", text: `${u.name} · ${money(u.price)}` }), el("div", { class: "muted", style: "font-size:12px", text: `${u.car} · ${u.customerName} · ${u.locationName}` })]), undo]));
      });
      mineBox.appendChild(card);
    } catch (e) { /* the list is a nicety, never in the way */ }
  }
  const q = el("input", { type: "search", placeholder: "Customer name, car or phone number", "aria-label": "Search appointments", autocomplete: "off" });
  const chips = el("div", { style: "display:flex;gap:6px;flex-wrap:wrap;margin-top:10px" });
  const results = el("div");
  const drawChips = () => { chips.innerHTML = ""; [{ id: "", name: "All shops" }, ...locations].forEach((l) => chips.appendChild(el("button", { class: "tab-btn" + (locationId === l.id ? " active" : ""), "data-loc": l.name, style: "padding:7px 13px", text: l.name, onclick: () => { locationId = l.id; drawChips(); runSearch(); } }))); };
  async function runSearch() {
    const term = q.value.trim(), my = ++seq;
    results.innerHTML = "";
    if (term.length < 2) { results.appendChild(el("div", { class: "muted", style: "padding:6px 2px", text: "Type at least 2 letters of the customer's name, the car, or part of their phone number." })); return; }
    results.appendChild(el("div", { class: "muted", style: "padding:6px 2px", text: "Searching all shops…" }));
    let d; try { d = await api(`/api/rep/search?q=${encodeURIComponent(term)}${locationId ? "&locationId=" + encodeURIComponent(locationId) : ""}`); } catch (e) { if (my === seq) { results.innerHTML = ""; results.appendChild(el("div", { class: "notice err", text: e.message })); } return; }
    if (my !== seq) return;
    results.innerHTML = "";
    d.locations.filter((l) => l.problem).forEach((l) => results.appendChild(el("div", { class: "notice", style: "color:var(--warn);margin:0 0 8px", "data-part": "problem", text: l.problem + " Its appointments aren't in these results." })));
    if (!d.results.length) { results.appendChild(el("div", { class: "card" }, [el("div", { class: "muted", text: "No appointment found. Check the spelling, or try the car or the last digits of the phone number." })])); return; }
    d.results.forEach((a) => results.appendChild(resultCard(a)));
  }
  function resultCard(a) {
    const statusColor = a.status === "arrived" ? "var(--green)" : a.status === "no_show" ? "var(--red)" : "";
    const card = el("div", { class: "card", "data-part": "result", "data-id": a.id }, [
      el("div", { class: "row", style: "align-items:flex-start;gap:10px" }, [el("div", { style: "min-width:0" }, [el("div", { style: "font-weight:500;line-height:1.3", text: a.car }), el("div", { class: "muted", style: "font-size:13px;margin-top:2px", text: `${a.customerName || "No name"} · ${whenText(a.date)}${a.baseService ? " · " + a.baseService : ""}` })]), chip(STATUS_LABEL[a.status] || a.status, statusColor)]),
      el("div", { style: "display:flex;gap:6px;flex-wrap:wrap;margin-top:8px" }, [chip(a.locationName, "var(--cyan)"), chip(a.salesRepName ? "Rep: " + a.salesRepName : a.isOnlineBooking ? "Online booking, no rep" : a.isWalkIn ? "Walk-in" : "No rep")]),
    ]);
    (a.upsells || []).forEach((u) => card.appendChild(el("div", { class: "muted", style: "font-size:12.5px;margin-top:7px", "data-part": "upsell", text: `Upsell: ${u.name} · ${money(u.price)} · ${u.creditedTo}` })));
    const formBox = el("div");
    const toggle = el("button", { class: "ghost", "data-act": "add", style: "margin-top:10px;font-size:13px;padding:8px 14px", text: "+ Add upsell", onclick: () => { if (formBox.firstChild) { formBox.innerHTML = ""; toggle.textContent = "+ Add upsell"; return; } toggle.textContent = "Close"; formBox.appendChild(buildForm(a)); } });
    card.appendChild(toggle); card.appendChild(formBox);
    return card;
  }
  function buildForm(a) {
    const nameIn = el("input", { placeholder: "What was upsold? e.g. Ceramic coating", maxlength: "60", "aria-label": "What was upsold" });
    const priceIn = el("input", { type: "number", placeholder: "Price", inputmode: "decimal", step: "0.01", min: "0", "aria-label": "Upsell price" });
    const credit = el("select", { "aria-label": "Credit to" });
    reps.forEach((n) => { const o = el("option", { value: n, text: n }); if (n === repName) o.selected = true; credit.appendChild(o); });
    const note = el("div", { style: "font-size:13px;min-height:18px;margin-top:6px" });
    const btn = el("button", { class: "primary", "data-act": "submit", style: "margin-top:8px;width:100%", text: "Add upsell" });
    [nameIn, priceIn, credit].forEach((x) => x.addEventListener("input", () => { note.textContent = ""; }));      // a message about a mistake goes away as soon as they start fixing it
    btn.addEventListener("click", async () => {
      note.textContent = ""; const nm = nameIn.value.trim(), pr = parseFloat(priceIn.value);
      const bad = !repName ? "Choose your name at the top first." : !nm ? "Say what was upsold." : !(pr > 0) ? "Enter the upsell's price." : "";
      if (bad) { note.style.color = "var(--red)"; note.textContent = bad; return; }
      btn.disabled = true;
      try {
        const d = await api("/api/rep/upsell", { method: "POST", body: JSON.stringify({ locationId: a.locationId, saleId: a.id, name: nm, price: pr, creditName: credit.value || repName, addedBy: repName }) });
        say(`Added: ${nm} ${money(pr)}, credited to ${d.upsell.creditedTo}, on ${a.customerName || a.car} (${a.locationName}).`, "var(--green)");
        await loadMine(); await runSearch();
      } catch (e) { note.style.color = "var(--red)"; note.textContent = e.message; btn.disabled = false; }
    });
    return el("div", { style: "margin-top:10px;padding-top:10px;border-top:0.5px solid var(--border)", "data-part": "form" }, [
      el("div", { class: "field" }, [el("label", { text: "What was upsold" }), nameIn]), el("div", { class: "field" }, [el("label", { text: "Price" }), priceIn]),
      el("div", { class: "field", style: "margin-bottom:0" }, [el("label", { text: "Credit to" }), credit]), note, btn]);
  }
  q.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(runSearch, 300); });
  content.appendChild(flash); content.appendChild(mineBox);
  content.appendChild(el("div", { class: "card" }, [el("div", { class: "field", style: "margin:0" }, [el("label", { text: "Find the appointment" }), q]), chips]));
  content.appendChild(results);
  try { reps = (await api("/api/rep/reps")).reps; locations = await api("/api/rep/locations"); } catch (e) { /* the search still works without them */ }
  fillNames(); drawChips(); loadMine(); runSearch();
}
// The sales team's screen: just a title, a log out button, and Find.
// ---------- VA: call list, confirm tomorrow, results ----------
const VA_NAME_KEY = "vaName";
function renderVAApp(app, isOwner) {
  app.appendChild(el("div", { class: "header" }, [el("div", { class: "title oswald", style: "flex:1", text: "SBN VA" }),
    isOwner ? el("button", { class: "ghost", "data-act": "va-back", text: "Back", onclick: () => { currentTab = "settings"; render(); } }) : el("button", { class: "ghost", "data-act": "logout", text: "Log out", onclick: async () => { await api("/api/logout", { method: "POST" }); await boot(); } })]));
  const content = el("div"); app.appendChild(content);
  let tab = "dead"; const body = el("div"), counts = { dead: null, tomorrow: null };
  const name = el("input", { type: "text", "data-field": "va-name", placeholder: "Your name (so your calls are counted)", value: localStorage.getItem(VA_NAME_KEY) || "", "aria-label": "Your name" });
  name.addEventListener("input", () => localStorage.setItem(VA_NAME_KEY, name.value));
  const tabsEl = el("div", { class: "tabs", style: "margin:10px 0", role: "tablist" });
  const drawTabs = () => { tabsEl.innerHTML = ""; [["dead", `Call list${counts.dead == null ? "" : " (" + counts.dead + ")"}`], ["tomorrow", `Confirm tomorrow${counts.tomorrow == null ? "" : " (" + counts.tomorrow + ")"}`], ["results", "My results"]].forEach(([k, l]) => tabsEl.appendChild(el("button", { class: "tab-btn" + (tab === k ? " active" : ""), role: "tab", "data-va-tab": k, "aria-selected": String(tab === k), onclick: () => { tab = k; show(); }, text: l }))); };
  async function log(row, kind, outcome, note, callbackAt) {
    if (!name.value.trim()) { name.focus(); alert("Type your name first, so your calls are counted."); return; }
    try { await api("/api/va/call", { method: "POST", body: JSON.stringify({ locationId: row.locationId, saleId: row.saleId, kind, outcome, note, callbackAt, name: name.value.trim() }) }); await show(); } catch (e) { alert(e.message || "Couldn't save that."); }
  }
  const problem = (ps) => (ps || []).map((p) => el("div", { class: "notice err", "data-part": "va-problem", text: `${p.locationName} ${p.problem}, so its appointments aren't on this list.` }));
  function rowCard(r, kind) {
    const note = el("input", { type: "text", "data-field": "va-note", placeholder: "Note (optional)", value: (r.call && r.call.note) || "", style: "width:100%;margin:6px 0" });
    const btn = (label, outcome, cls, extra) => el("button", { class: cls || "ghost", "data-act": "va-" + outcome, style: "font-size:13px;padding:8px 12px;min-height:40px", text: label, onclick: () => log(r, kind, outcome, note.value, extra && extra()) });
    const later = el("select", { "data-field": "va-later", "aria-label": "Call back when", style: "min-height:40px;font-size:13px" }, [["2h", "In 2 hours"], ["1d", "Tomorrow"], ["3d", "In 3 days"], ["7d", "Next week"]].map(([v, l]) => el("option", { value: v, text: l })));
    const laterAt = () => new Date(Date.now() + { "2h": 7200000, "1d": 86400000, "3d": 259200000, "7d": 604800000 }[later.value]).toISOString();
    const when = kind === "dead" ? `${r.status === "no_show" ? "No-show" : "Cancelled"} \u00B7 ${whenText(r.date)}` : `Tomorrow \u00B7 ${new Date(r.date).toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" })}`;
    const c = r.call;
    return el("div", { class: "card", "data-part": "va-row", "data-kind": kind, "data-sale": r.saleId, style: "margin-bottom:10px" }, [
      el("div", { class: "row" }, [el("div", { style: "min-width:0;flex:1" }, [el("div", { style: "font-weight:600;font-size:16px;overflow-wrap:anywhere", text: r.customerName || "(no name)" }), el("div", { class: "muted", style: "font-size:12.5px", text: `${r.car}${r.service ? " \u00B7 " + r.service : ""}` })]), el("div", { class: "mono", style: "font-weight:700", text: money(r.price) })]),
      el("div", { class: "muted", style: "font-size:12.5px;margin:2px 0 6px", text: `${when} \u00B7 ${r.locationName}${r.salesRepName ? " \u00B7 " + r.salesRepName : ""}` }),
      el("div", { style: "display:flex;gap:8px;margin-bottom:4px" }, [r.phone ? el("a", { class: "va-btn va-call", "data-act": "va-call", href: "tel:" + r.phone, text: "\u260E " + r.phone }) : el("span", { class: "muted", text: "No phone on file" }), r.phone ? el("a", { class: "va-btn", "data-act": "va-text", href: "sms:" + r.phone, text: "Text" }) : null]),
      c && c.attempts ? el("div", { style: "font-size:12px;color:var(--amber)", "data-part": "va-history", text: `Called ${c.attempts} time${c.attempts === 1 ? "" : "s"}. Last: ${whenText(c.lastAt)} by ${c.lastBy}${c.outcome === "no_answer" ? " (no answer)" : c.outcome ? " (" + c.outcome.replace("_", " ") + ")" : ""}` }) : null,
      note,
      el("div", { style: "display:flex;gap:6px;flex-wrap:wrap;align-items:center" }, kind === "dead"
        ? [btn("No answer", "no_answer"), btn("Rebooked \u2713", "rebooked", "primary"), btn("Not interested", "not_interested"), el("span", { style: "display:flex;gap:4px" }, [later, btn("Call back later", "callback", "ghost", laterAt)])]
        : [btn("Confirmed \u2713", "confirmed", "primary"), btn("No answer", "no_answer"), btn("Wants to reschedule", "reschedule"), btn("Says cancel", "cancelled")])]);
  }
  async function show() {
    drawTabs(); body.innerHTML = ""; body.appendChild(el("div", { class: "muted", text: "Loading..." }));
    try {
      if (tab === "dead") { const d = await api("/api/va/dead"); counts.dead = d.rows.length; drawTabs(); body.innerHTML = ""; problem(d.problems).forEach((n) => body.appendChild(n));
        body.appendChild(el("div", { class: "muted", style: "font-size:13px;margin-bottom:8px", "data-part": "va-summary", text: `${d.rows.length} to call, worth ${money(d.value)} (${money(d.noShowValue)} in no-shows, ${money(d.cancelledValue)} in cancellations)${d.later ? ` \u00B7 ${d.later} set to call back later (${money(d.laterValue)})` : ""}. Never-called customers come first.` }));
        if (!d.rows.length) body.appendChild(el("div", { class: "card", style: "text-align:center;padding:24px", text: "Nobody left to call. Nice work." })); d.rows.forEach((r) => body.appendChild(rowCard(r, "dead"))); }
      else if (tab === "tomorrow") { const d = await api("/api/va/tomorrow"); counts.tomorrow = d.rows.length - d.confirmed; drawTabs(); body.innerHTML = ""; problem(d.problems).forEach((n) => body.appendChild(n));
        body.appendChild(el("div", { class: "muted", style: "font-size:13px;margin-bottom:8px", "data-part": "va-summary", text: `${d.rows.length} appointment${d.rows.length === 1 ? "" : "s"} tomorrow \u00B7 ${d.confirmed} confirmed \u00B7 ${d.rows.length - d.confirmed} still to confirm.` }));
        if (!d.rows.length) body.appendChild(el("div", { class: "card", style: "text-align:center;padding:24px", text: "No appointments tomorrow." }));
        d.rows.forEach((r) => { const card = rowCard(r, "confirm"); if (r.call && r.call.outcome === "confirmed") { card.style.opacity = "0.6"; card.appendChild(el("div", { style: "color:var(--green);font-size:12.5px;margin-top:6px", text: "Confirmed \u2713" })); } body.appendChild(card); }); }
      else { const d = await api("/api/va/results?days=7"), tile = (l, v, c) => el("div", { class: "metric" }, [el("div", { class: "metric-label", text: l }), el("div", { class: "metric-value mono", style: c ? "color:" + c : "", text: String(v) })]);
        body.innerHTML = ""; [["Today", d.today], ["Last 7 days", d.period]].forEach(([title, w]) => { body.appendChild(el("div", { style: "font-weight:600;margin:8px 0 6px", text: title }));
          body.appendChild(el("div", { class: "metric-grid", "data-part": "va-results" }, [tile("Calls", w.calls), tile("Reached", w.reached), tile("Rebooked", w.saved, "var(--green)"), tile("$ recovered", money(w.savedValue), "var(--green)"), tile("Confirm calls", w.confirmCalls), tile("Confirmed", w.confirmed)])); });
        if (d.period.byPerson.length > 1 || isOwner) body.appendChild(el("div", { class: "card", "data-part": "va-people", style: "padding:12px 14px" }, [el("div", { style: "font-weight:500;margin-bottom:6px", text: "By person (last 7 days)" }), ...d.period.byPerson.map((p) => el("div", { class: "row", style: "font-size:13px;padding:3px 0" }, [el("span", { text: p.name }), el("span", { class: "muted", text: `${p.calls} calls \u00B7 ${p.saved} rebooked \u00B7 ${money(p.savedValue)} \u00B7 ${p.confirmed} confirmed` })]))])); }
    } catch (e) { body.innerHTML = ""; body.appendChild(el("div", { class: "notice err", text: e.message || "Couldn't load that." })); }
  }
  content.appendChild(el("div", { class: "field" }, [name])); content.appendChild(tabsEl); content.appendChild(body); show();
  api("/api/va/tomorrow").then((d) => { counts.tomorrow = d.rows.length - d.confirmed; drawTabs(); }, () => {});      // both counts show as soon as the VA signs in
}
// Settings card: the owner turns on a separate password for the VA, and can open the VA's screens.
async function renderVAAccessCard(content) {
  const card = el("div", { class: "card", "data-part": "va-access" }); content.appendChild(card);
  async function draw(msg, ok) {
    card.innerHTML = ""; let on = false; try { on = (await api("/api/va-access")).enabled; } catch (e) { /* shown as off */ }
    const pw = el("input", { type: "password", placeholder: on ? "New VA password (signs the VA out)" : "Choose a VA password (6+ characters)", autocomplete: "new-password", "aria-label": "VA password" });
    const note = el("div", { class: "notice " + (ok ? "ok" : "err"), text: msg || "" });
    card.appendChild(el("div", { class: "row" }, [el("div", { style: "font-weight:500", text: "VA access" }), el("span", { class: "rchip", style: on ? "color:var(--green);border-color:var(--green)" : "", text: on ? "On" : "Off" })]));
    card.appendChild(el("div", { class: "muted", style: "margin:6px 0 10px", text: "The VA signs in with this password and sees only the call list (no-shows and cancellations from every shop), tomorrow's confirmations and their own results. They can't see pay, the audit or anything else." }));
    card.appendChild(el("div", { class: "field" }, [pw]));
    card.appendChild(el("div", { style: "display:flex;gap:8px;flex-wrap:wrap" }, [
      el("button", { class: "primary", "data-act": "va-set", style: "padding:10px 18px", text: on ? "Change VA password" : "Turn on", onclick: async () => { try { await api("/api/va-access", { method: "POST", body: JSON.stringify({ password: pw.value }) }); await draw("Saved. Give the VA this password.", true); } catch (e) { await draw(e.message || "Couldn't save that.", false); } } }),
      el("button", { class: "ghost", "data-act": "va-open", text: "Open the VA screens", onclick: () => { currentTab = "va"; render(); } }),
      on ? el("button", { class: "ghost", "data-act": "va-off", text: "Turn off", onclick: async () => { if (!confirm("Turn off VA access? The VA will be signed out.")) return; await api("/api/va-access", { method: "DELETE" }); await draw(); } }) : null].filter(Boolean)));
    card.appendChild(note);
  }
  await draw();
}

// ---------- The sales team's app: Find, Combined, Audit (all view-only) and their own profile ----------
function renderTeamApp(app) {
  if (!["find", "combined", "audit", "me"].includes(currentTab)) currentTab = "find";
  app.appendChild(el("div", { class: "header" }, [el("div", { class: "title oswald", style: "flex:1", text: "SBN Sales Team" }), el("button", { class: "ghost", "data-act": "logout", text: "Log out", onclick: async () => { await api("/api/logout", { method: "POST" }); await boot(); } })]));
  const content = el("div"); app.appendChild(content);
  if (currentTab === "combined") renderCombined(content); else if (currentTab === "audit") renderAudit(content); else if (currentTab === "me") renderMyProfile(content); else renderFind(content);
  const bar = el("div", { class: "bottom-tabs" });
  [["find", "Find", "\u2022"], ["combined", "Combined", "\u2022"], ["audit", "Audit", "\u2022"], ["me", "My profile", "\u2022"]].forEach(([key, label, icon]) => bar.appendChild(el("button", { class: "bottom-tab" + (currentTab === key ? " active" : ""), "data-tab": key, onclick: () => { currentTab = key; render(); } }, [tabIcon(key, icon), el("div", { text: label })])));
  document.body.appendChild(bar);
}
// My profile: pick your name, then change your own picture and the sound that plays on the TV when you close a deal
async function renderMyProfile(content) {
  const box = el("div", { class: "card", "data-part": "my-profile" }), body = el("div"), msg = el("div", { style: "font-size:12.5px;min-height:16px;margin:6px 0" });
  const say = (t, c) => { msg.textContent = t; msg.style.color = c || "var(--sub)"; };
  const nameSel = el("select", { "data-field": "me-name", style: "width:100%;margin-bottom:10px", "aria-label": "Your name" });
  box.appendChild(el("div", { style: "font-weight:600;margin-bottom:2px", text: "My profile" }));
  box.appendChild(el("div", { class: "muted", style: "font-size:12.5px;margin-bottom:10px", text: "Pick your name, then change your picture and the sound that plays on the TV when you close a deal." }));
  box.appendChild(nameSel); box.appendChild(msg); box.appendChild(body); content.appendChild(box);
  let reps = []; try { reps = (await api("/api/rep/reps")).reps || []; } catch (e) { say("Couldn't load the list of names.", "var(--red)"); return; }
  nameSel.appendChild(el("option", { value: "", text: "Choose your name..." })); reps.forEach((n) => nameSel.appendChild(el("option", { value: n, text: n })));
  const saved = localStorage.getItem(REP_NAME_KEY) || ""; if (reps.includes(saved)) nameSel.value = saved;
  async function load() {
    body.innerHTML = ""; say(""); const name = nameSel.value; if (!name) return; localStorage.setItem(REP_NAME_KEY, name);
    let p; try { p = await api("/api/me/profile?name=" + encodeURIComponent(name)); } catch (e) { say(e.message || "Couldn't load your profile.", "var(--red)"); return; }
    const initials = name.split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase();
    const pic = p.photoId ? el("img", { src: "/api/rep-photos/" + p.photoId, alt: name, "data-part": "my-photo", style: "width:84px;height:84px;border-radius:50%;object-fit:cover;flex:none" }) : el("div", { "data-part": "my-photo-none", style: "width:84px;height:84px;border-radius:50%;flex:none;background:var(--cardAlt);display:flex;align-items:center;justify-content:center;font-size:28px;font-weight:600", text: initials });
    const file = el("input", { type: "file", accept: "image/*", style: "display:none", "data-field": "me-photo-file" }), editor = el("div");
    file.addEventListener("change", () => { if (file.files[0]) openEditor(file.files[0]); file.value = ""; });
    body.appendChild(el("div", { style: "font-size:11px;letter-spacing:0.04em;margin:6px 0" , class: "muted", text: "MY PICTURE" }));
    body.appendChild(el("div", { class: "row", style: "gap:14px;align-items:center;justify-content:flex-start;flex-wrap:wrap" }, [pic, el("div", { style: "display:flex;gap:8px;flex-wrap:wrap" }, [el("button", { class: "primary", "data-act": "me-pick", text: p.photoId ? "Change picture" : "Add a picture", onclick: () => file.click() }), p.photoId ? el("button", { class: "ghost", "data-act": "me-remove", text: "Remove", onclick: async () => { try { await api("/api/me/photo?name=" + encodeURIComponent(name), { method: "DELETE" }); await load(); say("Picture removed.", "var(--green)"); } catch (e) { say(e.message, "var(--red)"); } } }) : null])]));
    body.appendChild(file); body.appendChild(editor);
    const sel = el("select", { "data-field": "me-sound", style: "width:100%;margin-bottom:8px" }, [el("option", { value: "default", text: "Use the TV's usual sound" }), ...Object.entries(DEAL_SOUNDS).map(([k, d]) => el("option", { value: k, text: d.name })), ...p.customSounds.map((s) => el("option", { value: "custom:" + s.id, text: s.name }))]);
    sel.value = p.sound; if (sel.value !== p.sound) sel.value = "default";
    sel.addEventListener("change", async () => { try { await api("/api/me/sound", { method: "PUT", body: JSON.stringify({ name, choice: sel.value }) }); say("Saved. The TV uses it from your next deal.", "var(--green)"); } catch (e) { say(e.message || "Couldn't save that.", "var(--red)"); } });
    body.appendChild(el("div", { class: "muted", style: "font-size:11px;letter-spacing:0.04em;margin:16px 0 6px", text: "MY DEAL SOUND" })); body.appendChild(sel);
    async function openEditor(f) {
      editor.innerHTML = ""; if (f.size > 25 * 1024 * 1024) { say("That picture is very large (over 25 MB). Pick a smaller one.", "var(--red)"); return; }
      let img; try { img = await createImageBitmap(f); } catch (e) { say("This browser couldn't read that picture. Try a JPEG or PNG.", "var(--red)"); return; }
      const w = img.width, h = img.height; if (Math.min(w, h) < 64) { say("That picture is too small (at least 64 pixels across).", "var(--red)"); return; }
      say(""); const st = { zoom: 1, px: 0, py: h > w ? -0.4 : 0 };
      const draw = (c, N) => { const x = c.getContext("2d"); x.clearRect(0, 0, N, N); x.save(); x.beginPath(); x.arc(N / 2, N / 2, N / 2, 0, Math.PI * 2); x.closePath(); x.clip(); const s = Math.min(w, h) / st.zoom; x.drawImage(img, (w - s) * (0.5 + st.px / 2), (h - s) * (0.5 + st.py / 2), s, s, 0, 0, N, N); x.restore(); };
      const prev = el("canvas", { width: "200", height: "200", "data-part": "me-preview", style: "width:140px;height:140px;flex:none;border-radius:50%;background:var(--cardAlt)" }); draw(prev, 200);
      const slider = (label, key, min, max) => { const i = el("input", { type: "range", min: String(min), max: String(max), step: "0.01", value: String(st[key]), style: "width:100%" }); i.addEventListener("input", () => { st[key] = Number(i.value); draw(prev, 200); }); return el("div", { style: "margin:4px 0" }, [el("div", { class: "muted", style: "font-size:11.5px", text: label }), i]); };
      editor.appendChild(el("div", { class: "row", style: "gap:14px;align-items:center;margin-top:10px;flex-wrap:wrap" }, [prev, el("div", { style: "flex:1;min-width:170px" }, [slider("Zoom in", "zoom", 1, 3), slider("Move left / right", "px", -1, 1), slider("Move up / down", "py", -1, 1)])]));
      editor.appendChild(el("div", { class: "row", style: "gap:8px;margin-top:8px;justify-content:flex-start" }, [el("button", { class: "primary", "data-act": "me-save-photo", text: "Save picture", onclick: async (ev) => { const b = ev.currentTarget; b.disabled = true; try { const out = document.createElement("canvas"); out.width = 168; out.height = 168; draw(out, 168); const blob = await new Promise((r) => out.toBlob(r, "image/png")); if (!blob || blob.size > 280 * 1024) throw new Error("That picture came out too large. Try a simpler one."); const r = await fetch("/api/me/photo?name=" + encodeURIComponent(name), { method: "PUT", headers: { "Content-Type": "image/png" }, body: blob, credentials: "same-origin" }); if (!r.ok) throw new Error(((await r.json().catch(() => ({}))).error) || "Couldn't save the picture."); await load(); say("Saved. The TV picks it up within about 15 seconds.", "var(--green)"); } catch (e) { say(e.message || "Couldn't save the picture.", "var(--red)"); b.disabled = false; } } }), el("button", { class: "ghost", text: "Cancel", onclick: () => { editor.innerHTML = ""; } })]));
    }
  }
  nameSel.addEventListener("change", load); await load();
}

function renderTeam(app) {
  app.appendChild(el("div", { class: "header" }, [el("div", { class: "title oswald", style: "flex:1", text: "SBN Sales Team" }), el("button", { class: "ghost", "data-act": "logout", text: "Log out", onclick: async () => { await api("/api/logout", { method: "POST" }); await boot(); } })]));
  const content = el("div"); app.appendChild(content); renderFind(content);
}
// Settings card: the owner turns on a separate password for the sales team.
async function renderTeamAccessCard(content) {
  const card = el("div", { class: "card", "data-part": "team-access" }); content.appendChild(card);
  async function draw(msg, ok) {
    card.innerHTML = ""; let on = false; try { on = (await api("/api/team-access")).enabled; } catch (e) { /* shown as off */ }
    const pw = el("input", { type: "password", placeholder: on ? "New team password (signs everyone out)" : "Choose a team password (6+ characters)", autocomplete: "new-password", "aria-label": "Team password" });
    const note = el("div", { class: "notice " + (ok ? "ok" : "err"), text: msg || "" });
    card.appendChild(el("div", { class: "row" }, [el("div", { style: "font-weight:500", text: "Sales team access" }), el("span", { class: "rchip", style: on ? "color:var(--green);border-color:var(--green)" : "", text: on ? "On" : "Off" })]));
    card.appendChild(el("div", { class: "muted", style: "margin:6px 0 10px", text: "Reps sign in with this password and pick their name. They can search appointments and add upsells, look at Combined and the Audit (view only, they can't edit a job or a commission), and change their own picture and deal sound. They can't reach Settings, Cleanup, the Leaderboard setup or the Roku TV." }));
    card.appendChild(el("div", { class: "field" }, [pw]));
    card.appendChild(el("div", { style: "display:flex;gap:8px;flex-wrap:wrap" }, [
      el("button", { class: "primary", "data-act": "team-set", style: "padding:10px 18px", text: on ? "Change team password" : "Turn on", onclick: async () => { try { await api("/api/team-access", { method: "POST", body: JSON.stringify({ password: pw.value }) }); await draw(on ? "Changed. Everyone signed in with the old one is signed out." : "On. Give your reps the address and this password.", true); } catch (e) { await draw(e.message, false); } } }),
      on ? el("button", { class: "ghost", "data-act": "team-off", text: "Turn off", onclick: async () => { if (!confirm("Turn off sales team access? Everyone signed in will be signed out.")) return; await api("/api/team-access", { method: "DELETE" }); await draw("Off.", true); } }) : null,
    ].filter(Boolean)));
    card.appendChild(note);
  }
  await draw();
}

function renderLogin(app) {
  const wrap = el("div", { style: "max-width:340px;margin:80px auto;padding:0 16px" });
  wrap.appendChild(el("div", { class: "title oswald", style: "margin-bottom:20px;text-align:center", text: "SBN Rep Tracker" }));
  const passInput = el("input", { type: "password", placeholder: session.needsSetup ? "Create a password" : "Password" });
  const notice = el("div", { class: "notice" });
  const submit = async () => {
    try {
      if (session.needsSetup) await api("/api/setup/owner-password", { method: "POST", body: JSON.stringify({ password: passInput.value }) });
      else await api("/api/login", { method: "POST", body: JSON.stringify({ password: passInput.value }) });
      await boot();                                   // ask the server who just signed in (the owner or the sales team), then draw the right screens
    } catch (e) {
      notice.textContent = e.message;
      notice.style.color = "var(--red)";
    }
  };
  passInput.addEventListener("keydown", (e) => { if (e.key === "Enter") submit(); });
  wrap.appendChild(el("div", { class: "field" }, [
    el("label", { text: session.needsSetup ? "Set a password for this tool" : "Password" }),
    passInput,
  ]));
  wrap.appendChild(el("button", { class: "primary", style: "width:100%", onclick: submit, text: session.needsSetup ? "Set password" : "Log in" }));
  wrap.appendChild(notice);
  app.appendChild(wrap);
}

function renderPage(content) {
  if (currentTab === "find") return renderFind(content);
  if (currentTab === "combined") return renderCombined(content);
  if (currentTab === "audit") return renderAudit(content);
  if (currentTab === "cleanup") return renderCleanup(content);
  if (currentTab === "settings") return renderSettings(content);
}

// Revenue for all locations together. It sits at the very bottom of Settings, closed, behind its OWN passcode (everyone shares the one login, so the login alone doesn't open it).
// While it is locked nothing about the numbers is on the page or sent to it.
function renderRevenueCard(content, embedded) {
  const box = embedded ? content : el("div", { class: "card", "data-part": "revenue-card" }), body = embedded ? content : el("div", { "data-part": "revenue-body", style: "display:none;margin-top:12px" });
  let open = false;
  const lockNow = () => api("/api/revenue/lock", { method: "POST" }).catch(() => {});
  const toggle = el("button", { class: "ghost", "data-act": "revenue-toggle", style: "width:100%;text-align:left;font-size:13px;color:var(--sub)", text: "\u{1F512} Revenue (passcode)", onclick: async () => { open = !open; body.style.display = open ? "block" : "none"; if (open) { await show(); box.scrollIntoView({ block: "start" }); } else { body.innerHTML = ""; lockNow(); } } });   // opened near the bottom of a long page, it scrolls itself into view instead of hiding behind the navigation bar
  if (!embedded) { box.appendChild(toggle); box.appendChild(body); content.appendChild(box); }
  const note = (t, c) => el("div", { "data-part": "revenue-msg", style: "font-size:13px;min-height:16px;margin-top:6px;color:" + (c || "var(--sub)"), text: t || "" });
  const field = (ph, key) => el("input", { type: "password", placeholder: ph, "data-field": key, autocomplete: "off", style: "width:100%;margin-bottom:8px" });
  async function show() {
    body.innerHTML = ""; let st; try { st = await api("/api/revenue/status"); } catch (e) { body.appendChild(note(e.message, "var(--red)")); return; }
    if (!st.set) return setupForm(); if (!st.unlocked) return lockedForm(st); return report();
  }
  function setupForm() {
    const p1 = field("Choose a passcode (6 or more characters)", "rev-new"), p2 = field("Type it again", "rev-new2"), m = note("");
    const go = async () => { if (p1.value !== p2.value) { m.textContent = "The two don't match."; m.style.color = "var(--red)"; return; } try { await api("/api/revenue/setup", { method: "POST", body: JSON.stringify({ passcode: p1.value }) }); await show(); } catch (e) { m.textContent = e.message; m.style.color = "var(--red)"; } };
    body.appendChild(el("div", { class: "muted", style: "font-size:13px;margin-bottom:8px", text: "Revenue for all your locations, behind a passcode only you know. Choose it now. Anyone who has this login will otherwise be able to." }));
    body.appendChild(p1); body.appendChild(p2); body.appendChild(el("button", { class: "primary", "data-act": "revenue-setup", text: "Set passcode", onclick: go })); body.appendChild(m);
  }
  function lockedForm(st) {
    const p = field("Passcode", "rev-pass"), m = note(st.waitMinutes > 0 ? `Too many wrong tries. Try again in ${st.waitMinutes} minute${st.waitMinutes === 1 ? "" : "s"}.` : "", "var(--red)");
    const go = async () => { m.textContent = ""; try { await api("/api/revenue/unlock", { method: "POST", body: JSON.stringify({ passcode: p.value }) }); await show(); } catch (e) { p.value = ""; m.textContent = e.message; m.style.color = "var(--red)"; } };
    p.addEventListener("keydown", (e) => { if (e.key === "Enter") go(); });
    body.appendChild(p); body.appendChild(el("button", { class: "primary", "data-act": "revenue-unlock", text: "Unlock", onclick: go })); body.appendChild(m);
  }
  async function report() {
    const todayET = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
    const per = el("select", { "data-field": "rev-period", style: "width:100%;margin-bottom:8px" }, [["day", "Day"], ["week", "Week"], ["month", "Month"], ["year", "Year"], ["custom", "Custom range"]].map(([v, t]) => el("option", { value: v, text: t })));
    per.value = "month";
    const date = el("input", { type: "date", value: todayET, "data-field": "rev-date", style: "width:100%;margin-bottom:8px" }), d1 = el("input", { type: "date", value: todayET.slice(0, 8) + "01", "data-field": "rev-start", style: "width:100%;margin-bottom:8px" }), d2 = el("input", { type: "date", value: todayET, "data-field": "rev-end", style: "width:100%;margin-bottom:8px" });
    const out = el("div", { "data-part": "revenue-out" }), fmt = (d) => new Date(d + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
    const sync = () => { const c = per.value === "custom"; date.style.display = c ? "none" : ""; d1.style.display = d2.style.display = c ? "" : "none"; }; sync();
    async function load() {
      out.innerHTML = ""; out.appendChild(el("div", { class: "muted", style: "font-size:13px", text: "Adding it up..." }));
      let r; try { r = await api(`/api/revenue/report?period=${per.value}&date=${date.value}&startDate=${d1.value}&endDate=${d2.value}`); } catch (e) { if (/Locked|passcode/i.test(e.message)) { await show(); return; } out.innerHTML = ""; out.appendChild(note(e.message, "var(--red)")); return; }
      out.innerHTML = "";
      const label = r.range ? (r.range.start === r.range.end ? fmt(r.range.start) : `${fmt(r.range.start)} to ${fmt(r.range.end)}`) : "";
      out.appendChild(el("div", { class: "muted", style: "font-size:12px;letter-spacing:0.04em", text: "TOTAL REVENUE, ALL LOCATIONS" + (label ? " \u00B7 " + label.toUpperCase() : "") }));
      out.appendChild(el("div", { "data-part": "revenue-total", style: "font-size:44px;font-weight:700;margin:6px 0 2px", text: money(r.total.revenue) }));
      out.appendChild(el("div", { class: "muted", style: "font-size:13px;margin-bottom:10px", text: `${r.total.paidJobs} paid job${r.total.paidJobs === 1 ? "" : "s"} \u00B7 ${money(r.total.upsellRevenue)} of it from upsells` }));
      if (r.projection && r.projection.locations) {
        const pj = r.projection, line = (t, v, cls) => el("div", { class: "row", "data-part": "projection-line", style: "padding:3px 0;gap:10px;align-items:baseline" }, [el("div", { class: cls || "", style: "flex:1;font-size:13px", text: t }), el("b", { style: "font-size:14px", text: v })]);
        out.appendChild(el("div", { "data-part": "projection", style: "margin:4px 0 14px;padding:14px;border:1px solid var(--line);border-radius:14px" }, [
          el("div", { class: "muted", style: "font-size:12px;letter-spacing:0.04em", text: "PROJECTED TOTAL, EVERYTHING BOOKED" + (label ? " \u00B7 " + label.toUpperCase() : "") }),
          el("div", { "data-part": "projection-total", style: "font-size:44px;font-weight:700;margin:6px 0 2px;color:var(--green)", text: money(pj.projected) }),
          el("div", { class: "muted", style: "font-size:13px;margin-bottom:8px", text: "Every job on the books: what is collected, every car that has arrived but isn't paid yet, and every job still to come." }),
          line("Collected so far", money(pj.collected)), line(`Arrived, not paid yet (${pj.arrivedUnpaidCount})`, money(pj.arrivedUnpaid)), line(`Still booked (${pj.pendingCount})`, money(pj.pending)),
          el("div", { class: "muted", style: "font-size:11.5px;margin-top:8px", text: "Cancelled, no-show and unconfirmed jobs aren't counted. Jobs still booked are counted in full, so if some don't show up it will come in lower. Base price plus upsells." }),
          pj.notUpdated ? el("div", { "data-part": "projection-partial", style: "font-size:12.5px;margin-top:6px;color:var(--warn)", text: `${pj.notUpdated} location${pj.notUpdated === 1 ? " hasn't" : "s haven't"} updated yet, so ${pj.notUpdated === 1 ? "it isn't" : "they aren't"} in this projection.` }) : null]));
      }
      r.locations.forEach((l) => out.appendChild(el("div", { class: "row", "data-part": "revenue-location", style: "padding:8px 0;border-top:1px solid var(--line);gap:10px;align-items:baseline" }, [el("div", { style: "flex:1;min-width:0" }, [el("div", { text: l.name }), el("div", { class: "muted", style: "font-size:12px;" + (l.ok ? "" : "color:var(--warn)"), text: l.ok ? `${l.paidJobs} paid job${l.paidJobs === 1 ? "" : "s"}${l.booked ? ` \u00B7 projected ${money(l.booked.projected)}` : " \u00B7 not in the projection yet"}` : l.error })]), el("b", { style: "font-size:18px", text: l.ok ? money(l.revenue) : "not counted" })])));
      if (r.partial) out.appendChild(el("div", { "data-part": "revenue-partial", style: "font-size:13px;margin-top:8px;color:var(--warn)", text: "A location didn't answer, so the total above doesn't include it." }));
      out.appendChild(el("div", { class: "muted", style: "font-size:11.5px;margin-top:10px", text: "Money actually collected: jobs marked paid (base price plus upsells), the same as each location's Dashboard." }));
    }
    per.addEventListener("change", () => { sync(); load(); }); [date, d1, d2].forEach((i) => i.addEventListener("change", load));
    const changeBox = el("div", { style: "display:none;margin-top:10px", "data-part": "revenue-change" }), cur = field("Current passcode", "rev-cur"), nw = field("New passcode (6 or more characters)", "rev-chg"), cm = note("");
    changeBox.appendChild(cur); changeBox.appendChild(nw); changeBox.appendChild(el("button", { class: "ghost", "data-act": "revenue-change-save", text: "Save new passcode", onclick: async () => { cm.textContent = ""; try { await api("/api/revenue/change", { method: "POST", body: JSON.stringify({ current: cur.value, passcode: nw.value }) }); cur.value = ""; nw.value = ""; cm.textContent = "Passcode changed."; cm.style.color = "var(--green)"; } catch (e) { cm.textContent = e.message; cm.style.color = "var(--red)"; } } })); changeBox.appendChild(cm);
    body.appendChild(per); body.appendChild(date); body.appendChild(d1); body.appendChild(d2); body.appendChild(out);
    body.appendChild(el("div", { class: "row", style: "gap:8px;margin-top:12px;justify-content:flex-start" }, [el("button", { class: "ghost", "data-act": "revenue-lock", text: "Lock now", onclick: async () => { await lockNow(); await show(); } }), el("button", { class: "ghost", "data-act": "revenue-change-open", text: "Change passcode", onclick: () => { changeBox.style.display = changeBox.style.display === "none" ? "block" : "none"; } })]));
    body.appendChild(changeBox); await load();
  }
  if (embedded) show();
}

// ---------- Owner access: the last thing on Settings. One passcode, then everything only the owner sees: the money feed from every shop, spend by manager, revenue, and adding reps. ----------
let ownerTab = "shops", ownerShop = "";   // ownerShop: "" = every shop, else one shop's id
function renderOwnerArea(content) {
  const box = el("div", { class: "card", "data-part": "owner-area" }), body = el("div", { "data-part": "owner-body", style: "display:none;margin-top:12px" });
  let open = false;
  const lockNow = () => api("/api/revenue/lock", { method: "POST" }).catch(() => {});
  const toggle = el("button", { class: "primary", "data-act": "owner-toggle", style: "width:100%;min-height:54px;font-size:16px;text-align:left;display:flex;justify-content:space-between;align-items:center", onclick: async () => { open = !open; body.style.display = open ? "block" : "none"; if (open) { await show(); box.scrollIntoView({ block: "start" }); } else { body.innerHTML = ""; lockNow(); } } }, [el("span", { text: "\u{1F512} Owner access" }), el("span", { text: "›" })]);
  box.appendChild(toggle); box.appendChild(body); content.appendChild(box);
  const note = (t, c) => el("div", { "data-part": "owner-msg", style: "font-size:13px;min-height:16px;margin-top:6px;color:" + (c || "var(--sub)"), text: t || "" });
  const field = (ph, key) => el("input", { type: "password", placeholder: ph, "data-field": key, autocomplete: "off", style: "width:100%;margin-bottom:8px" });
  async function show() {
    body.innerHTML = ""; let st; try { st = await api("/api/revenue/status"); } catch (e) { body.appendChild(note(e.message, "var(--red)")); return; }
    if (!st.set) return setupForm(); if (!st.unlocked) return lockedForm(st); return panel();
  }
  function setupForm() {
    const p1 = field("Choose a passcode (6 or more characters)", "owner-new"), p2 = field("Type it again", "owner-new2"), m = note("");
    const go = async () => { if (p1.value !== p2.value) { m.textContent = "The two don't match."; m.style.color = "var(--red)"; return; } try { await api("/api/revenue/setup", { method: "POST", body: JSON.stringify({ passcode: p1.value }) }); await show(); } catch (e) { m.textContent = e.message; m.style.color = "var(--red)"; } };
    body.appendChild(el("div", { class: "muted", style: "font-size:13px;margin-bottom:8px", text: "Everything only you should see lives here: revenue, the money from every shop, adding reps. Choose a passcode only you know. Anyone with this login can otherwise get in." }));
    body.appendChild(p1); body.appendChild(p2); body.appendChild(el("button", { class: "primary", "data-act": "owner-setup", text: "Set passcode", onclick: go })); body.appendChild(m);
  }
  function lockedForm(st) {
    const p = field("Owner passcode", "owner-pass"), m = note(st.waitMinutes > 0 ? `Too many wrong tries. Try again in ${st.waitMinutes} minute${st.waitMinutes === 1 ? "" : "s"}.` : "", "var(--red)");
    const go = async () => { m.textContent = ""; try { await api("/api/revenue/unlock", { method: "POST", body: JSON.stringify({ passcode: p.value }) }); await show(); } catch (e) { p.value = ""; m.textContent = e.message; m.style.color = "var(--red)"; } };
    p.addEventListener("keydown", (e) => { if (e.key === "Enter") go(); });
    body.appendChild(el("div", { style: "font-size:14px;font-weight:600;margin-bottom:8px", text: "Enter owner passcode" }));
    body.appendChild(p); body.appendChild(el("button", { class: "primary", "data-act": "owner-unlock", text: "Open", onclick: go })); body.appendChild(m);
    body.appendChild(el("div", { class: "muted", style: "font-size:12px;margin-top:8px", text: "Reps and managers never see this. The passcode is checked by the server, not just hidden on screen." }));
  }
  function panel() {
    body.innerHTML = "";
    body.appendChild(pushCard());
    const tabsBar = el("div", { "data-part": "owner-tabs", style: "display:flex;gap:6px;flex-wrap:wrap;margin-bottom:12px" }), pane = el("div", { "data-part": "owner-pane" });
    const tabs = [["shops", "By shop"], ["feed", "Money feed"], ["spend", "Spend by manager"], ["revenue", "Revenue"], ["reps", "Sales reps"]];
    let alertBadge = null;
    const setB = (n) => { if (alertBadge !== n) { alertBadge = n; const fb = tabsBar.querySelector("[data-act=owner-tab-feed]"); if (fb) { const old = fb.querySelector("span + span"); if (old) old.remove(); if (n) fb.appendChild(el("span", { style: "background:var(--red);color:#1a0505;border-radius:10px;padding:1px 7px;font-size:12px;margin-left:6px;font-weight:700", text: String(n) })); } } };
    const draw = () => {
      tabsBar.innerHTML = "";
      tabs.forEach(([k, t]) => { const b = el("button", { class: ownerTab === k ? "primary" : "ghost", "data-act": "owner-tab-" + k, style: "font-size:13px;padding:8px 12px", onclick: () => { ownerTab = k; draw(); } }, [el("span", { text: t })]); if (k === "feed" && alertBadge) b.appendChild(el("span", { style: "background:var(--red);color:#1a0505;border-radius:10px;padding:1px 7px;font-size:12px;margin-left:6px;font-weight:700", text: String(alertBadge) })); tabsBar.appendChild(b); });
      pane.innerHTML = "";
      if (ownerTab === "shops") shopsPane(pane, setB, (id) => { ownerShop = id; ownerTab = "feed"; draw(); }, show);
      else if (ownerTab === "feed" || ownerTab === "spend") moneyPane(pane, ownerTab, setB, show);
      else if (ownerTab === "revenue") renderRevenueCard(pane, true);
      else renderRepsCard(pane, true);
    };
    body.appendChild(tabsBar); body.appendChild(pane);
    body.appendChild(el("div", { style: "margin-top:14px" }, [el("button", { class: "ghost", "data-act": "owner-lock", text: "Lock now", onclick: async () => { await lockNow(); await show(); } })]));
    draw();
  }
}
// Turning on notifications for THIS phone. Works from the home-screen app (iPhone needs iOS 16.4+), and in Chrome on Android.
function pushCard() {
  const box = el("div", { "data-part": "push-card", style: "border:1px solid var(--border);border-radius:12px;padding:12px;margin-bottom:14px" }), msg = el("div", { "data-part": "push-msg", style: "font-size:13px;margin-top:8px;min-height:16px;color:var(--sub)" });
  const b64 = (k) => { const pad = "=".repeat((4 - (k.length % 4)) % 4), r = atob((k + pad).replace(/-/g, "+").replace(/_/g, "/")); return Uint8Array.from([...r].map((c) => c.charCodeAt(0))); };
  const say = (t, c) => { msg.textContent = t; msg.style.color = c || "var(--sub)"; };
  const supported = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  const row = el("div", { style: "display:flex;gap:8px;flex-wrap:wrap" });
  box.appendChild(el("div", { style: "font-weight:600;margin-bottom:2px", text: "Notifications on this phone" }));
  box.appendChild(el("div", { class: "muted", style: "font-size:12.5px;margin-bottom:8px", text: "Alerts for flagged expenses and deposits go to the phones you turn on here." }));
  box.appendChild(row); box.appendChild(msg);
  if (!supported) { say("This screen can't do notifications. On iPhone, open the tracker from its Home Screen icon (if it still won't, delete the icon and add it again from Safari). On Android use Chrome.", "var(--warn)"); return box; }
  const on = el("button", { class: "primary", "data-act": "push-on", text: "Turn on", onclick: async () => {
    try {
      say("Asking this phone...");
      const perm = await Notification.requestPermission(); if (perm !== "granted") return say("Notifications are blocked for this app. Allow them in the phone's Settings, then try again.", "var(--red)");
      const reg = await navigator.serviceWorker.register("/sw.js"); await navigator.serviceWorker.ready;
      const k = await api("/api/push/key"); let sub = await reg.pushManager.getSubscription(); if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(k.publicKey) });
      const r = await api("/api/push/subscribe", { method: "POST", body: JSON.stringify({ subscription: sub.toJSON(), device: navigator.userAgent.includes("iPhone") ? "iPhone" : navigator.userAgent.includes("Android") ? "Android" : "Computer" }) });
      say(`On. ${r.devices} phone${r.devices === 1 ? "" : "s"} will get alerts. Tap "Send test".`, "var(--green)");
    } catch (e) { say(e.message || "Couldn't turn on notifications.", "var(--red)"); }
  } });
  const test = el("button", { class: "ghost", "data-act": "push-test", text: "Send test", onclick: async () => { try { say("Sending..."); const r = await api("/api/push/test", { method: "POST" }); say(`Sent to ${r.sent} phone${r.sent === 1 ? "" : "s"}. It should buzz in a few seconds.`, "var(--green)"); } catch (e) { say(e.message, "var(--red)"); } } });
  row.appendChild(on); row.appendChild(test);
  return box;
}

// The money feed and spend-by-manager panes share one request.
async function shopsPane(pane, setBadge, pick, relock) {
  const days = Number(localStorage.getItem("ownerDays")) || 7;
  const range = el("select", { "data-field": "owner-days", style: "margin-bottom:10px" }, [[7, "Last 7 days"], [14, "Last 14 days"], [30, "Last 30 days"]].map(([v, t]) => el("option", { value: v, text: t })));
  range.value = String(days); range.addEventListener("change", () => { localStorage.setItem("ownerDays", range.value); pane.innerHTML = ""; shopsPane(pane, setBadge, pick, relock); });
  const out = el("div"); pane.appendChild(range); pane.appendChild(out); out.appendChild(el("div", { class: "muted", style: "font-size:13px", text: "Loading every shop..." }));
  // Revenue, Spent and Deposited all cover the same stretch: from this day N days ago through today (Eastern days).
  const eDay = (t) => new Date(t).toLocaleDateString("en-CA", { timeZone: "America/New_York" }), fromDay = eDay(Date.now() - days * 86400000), toDay = eDay(Date.now());
  let d, rv = null;
  try { [d, rv] = await Promise.all([api(`/api/owner/money-feed?days=${days}`), api(`/api/revenue/report?period=custom&startDate=${fromDay}&endDate=${toDay}`).catch(() => null)]); } catch (e) { if (/Locked|passcode/i.test(e.message)) return relock(); out.innerHTML = ""; out.appendChild(el("div", { style: "color:var(--red);font-size:13px", text: e.message })); return; }
  out.innerHTML = ""; setBadge(d.totals.needsLook);
  const revBy = {}; if (rv && rv.locations) rv.locations.forEach((x) => { if (x.ok) revBy[x.name] = x.revenue; });
  out.appendChild(el("div", { class: "muted", style: "font-size:12px;margin-bottom:8px", text: `Revenue, spent and deposited are all the last ${days} days (${fromDay} to ${toDay}). Revenue counts jobs dated in that stretch that are marked paid.` }));
  const grid = el("div", { style: "display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:12px" }); out.appendChild(grid);
  (d.locations || []).forEach((loc) => {
    const mine = d.entries.filter((e) => e.locationId === loc.id), look = mine.filter((e) => e.needsLook).length, prob = d.problems.find((p) => p.location === loc.name);
    let spent = 0, dep = 0; mine.forEach((e) => { if (e.type === "bankDeposit") dep += e.amount; else spent += e.amount; });
    const stat = (t, v, c) => el("div", {}, [el("div", { class: "muted", style: "font-size:11px", text: t }), el("div", { style: `font-size:17px;font-weight:700;color:${c || "inherit"}`, text: v })]);
    const latest = mine.slice(0, 3).map((e) => el("div", { style: "display:flex;justify-content:space-between;gap:8px;padding:8px 0;border-top:1px solid var(--border);font-size:13px" }, [
      el("div", { style: "min-width:0" }, [el("div", { style: "font-weight:600;overflow-wrap:anywhere", text: e.type === "bankDeposit" ? "Bank deposit" : (e.store || e.category) }), el("div", { class: "muted", style: "font-size:11.5px", text: `${e.by || "Unknown"}${e.flagged ? " \u00B7 flagged" : e.over ? " \u00B7 over your alert amount" : ""}` })]),
      el("div", { style: `font-weight:700;color:${e.needsLook ? "var(--red)" : e.type === "bankDeposit" ? "var(--cyan)" : "inherit"}`, text: money(e.amount) })]));
    const card = el("div", { "data-part": "shop-card", "data-shop": loc.name, style: `border:1px solid ${look ? "var(--red)" : "var(--border)"};border-radius:14px;padding:14px;display:flex;flex-direction:column;gap:8px` }, [
      el("div", { style: "display:flex;justify-content:space-between;align-items:center;gap:8px" }, [el("div", { style: "font-size:16px;font-weight:700", text: loc.name }), look ? el("span", { style: "background:var(--red);color:#1a0505;border-radius:10px;padding:1px 8px;font-size:12px;font-weight:700", text: `${look} to look at` }) : el("span", { style: "color:var(--green);font-size:12px", text: prob ? "" : "All clear" })]),
      prob ? el("div", { style: "font-size:12.5px;color:var(--warn)", text: prob.error }) : null,
      el("div", { style: "display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px" }, [stat("Revenue", revBy[loc.name] === undefined ? "n/a" : money(revBy[loc.name])), stat("Spent", money(spent), "var(--red)"), stat("Deposited", money(dep), "var(--cyan)")]),
      ...(latest.length ? latest : [el("div", { class: "muted", style: "font-size:13px;border-top:1px solid var(--border);padding-top:8px", text: "Nothing logged in this time." })]),
      el("button", { class: "ghost", "data-act": "shop-open", style: "text-align:left;font-size:13px", text: `See everything for ${loc.name} \u203A`, onclick: () => pick(loc.id) }),
    ]);
    grid.appendChild(card);
  });
}
// The shop chips that sit at the top of the Money feed and Spend tabs.
function shopChips(d, again) {
  const bar = el("div", { "data-part": "shop-chips", style: "display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px" });
  [["", "All shops"], ...(d.locations || []).map((l) => [l.id, l.name])].forEach(([id, t]) => bar.appendChild(el("button", { class: ownerShop === id ? "primary" : "ghost", "data-act": "shop-chip", style: "font-size:12.5px;padding:7px 11px", text: t, onclick: () => { ownerShop = id; again(); } })));
  return bar;
}
// Download every expense, cash received and bank deposit as a CSV (opens in Excel / Google Sheets). One shop or all of them, any date range.
function csvCard(d) {
  const etDay = (dt) => dt.toLocaleDateString("en-CA", { timeZone: "America/New_York" }), today = new Date(), t = etDay(today), [y, m] = t.split("-").map(Number);
  const pad = (n) => String(n).padStart(2, "0"), monthStart = `${y}-${pad(m)}-01`, lastMonthStart = m === 1 ? `${y - 1}-12-01` : `${y}-${pad(m - 1)}-01`, lastMonthEnd = etDay(new Date(Date.parse(monthStart + "T12:00:00Z") - 86400000)), ago30 = etDay(new Date(Date.now() - 30 * 86400000));
  const dateInput = (v, f) => el("input", { type: "date", value: v, "data-field": f, style: "min-height:44px;font-size:16px;padding:6px 10px;border-radius:10px;background:var(--bg);color:var(--text);border:1px solid var(--border);max-width:100%" });
  const from = dateInput(monthStart, "csv-from"), to = dateInput(t, "csv-to");
  const shop = el("select", { "data-field": "csv-shop", style: "min-height:44px;font-size:16px;padding:6px 10px;border-radius:10px;background:var(--bg);color:var(--text);border:1px solid var(--border)" }, [el("option", { value: "all", text: "All shops" }), ...(d.locations || []).map((l) => el("option", { value: l.id, text: l.name }))]);
  shop.value = ownerShop || "all";
  const status = el("div", { style: "font-size:13px;min-height:18px;margin-top:8px;line-height:1.4" });
  const preset = (label, a, b) => el("button", { class: "ghost", style: "padding:6px 10px;font-size:12.5px", text: label, onclick: () => { from.value = a; to.value = b; } });
  const btn = el("button", { class: "primary", "data-act": "csv-download", style: "width:100%;min-height:46px;margin-top:10px", text: "Download CSV", onclick: async () => {
    btn.disabled = true; status.style.color = "var(--sub)"; status.textContent = "Collecting every shop...";
    try {
      const r = await fetch(`/api/owner/money-csv?from=${from.value}&to=${to.value}&shop=${encodeURIComponent(shop.value)}`, { credentials: "same-origin" });
      if (!r.ok) { let msg = "Couldn't make the file."; try { msg = (await r.json()).error || msg; } catch (e) {} throw new Error(msg); }
      const blob = await r.blob(), name = (/filename="([^"]+)"/.exec(r.headers.get("Content-Disposition") || "") || [])[1] || "sbn-money.csv", n = r.headers.get("X-Row-Count");
      const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
      status.style.color = "var(--green)"; status.textContent = `Downloaded ${n} rows: ${name}`;
    } catch (e) { status.style.color = "var(--red)"; status.textContent = e.message; }
    btn.disabled = false;
  } });
  return el("details", { class: "card", "data-part": "csv-card", style: "margin:0 0 12px;padding:12px" }, [
    el("summary", { style: "cursor:pointer;font-weight:600;font-size:14px", text: "Download all the numbers (CSV)" }),
    el("div", { class: "muted", style: "font-size:12px;margin:8px 0", text: "Every expense, cash received and bank deposit, with who, which shop, category, receipt and flags. Opens in Excel or Google Sheets." }),
    el("div", { style: "display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px" }, [preset("This month", monthStart, t), preset("Last month", lastMonthStart, lastMonthEnd), preset("Last 30 days", ago30, t), preset("This year", `${y}-01-01`, t)]),
    el("div", { style: "display:flex;gap:8px;flex-wrap:wrap;align-items:center" }, [from, el("span", { class: "muted", text: "to" }), to]),
    el("div", { style: "margin-top:8px" }, [shop]), btn, status,
  ]);
}
async function moneyPane(pane, which, setBadge, relock) {
  const days = Number(localStorage.getItem("ownerDays")) || 7;
  const range = el("select", { "data-field": "owner-days", style: "margin-bottom:10px" }, [[7, "Last 7 days"], [14, "Last 14 days"], [30, "Last 30 days"]].map(([v, t]) => el("option", { value: v, text: t })));
  range.value = String(days); range.addEventListener("change", () => { localStorage.setItem("ownerDays", range.value); pane.innerHTML = ""; moneyPane(pane, which, setBadge, relock); });
  const out = el("div"); pane.appendChild(range); pane.appendChild(out); out.appendChild(el("div", { class: "muted", style: "font-size:13px", text: "Loading every shop..." }));
  let d; try { d = await api(`/api/owner/money-feed?days=${days}`); } catch (e) { if (/Locked|passcode/i.test(e.message)) return relock(); out.innerHTML = ""; out.appendChild(el("div", { style: "color:var(--red);font-size:13px", text: e.message })); return; }
  out.innerHTML = ""; setBadge(d.totals.needsLook);
  const again = () => { pane.innerHTML = ""; moneyPane(pane, which, setBadge, relock); };
  if (ownerShop && !(d.locations || []).some((l) => l.id === ownerShop)) ownerShop = "";
  if (ownerShop) { d.entries = d.entries.filter((e) => e.locationId === ownerShop); d.spend = d.spend.filter((x) => x.locationId === ownerShop); d.totals = { ...d.totals, spent: 0, deposited: 0, needsLook: d.entries.filter((e) => e.needsLook).length }; d.entries.forEach((e) => { if (e.type === "bankDeposit") d.totals.deposited += e.amount; else d.totals.spent += e.amount; }); }
  out.appendChild(shopChips(d, again));
  const sum = el("div", { style: "display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin-bottom:12px" }, [
    [`Spent (${d.days} days)`, money(d.totals.spent), "var(--red)"], [`Deposited`, money(d.totals.deposited), "var(--cyan)"], ["Needs a look", String(d.totals.needsLook), d.totals.needsLook ? "var(--red)" : "var(--green)"],
  ].map(([t, v, c]) => el("div", { style: "border:1px solid var(--border);border-radius:12px;padding:10px" }, [el("div", { class: "muted", style: "font-size:11.5px", text: t }), el("div", { style: `font-size:20px;font-weight:700;color:${c}`, text: v })])));
  out.appendChild(sum);
  out.appendChild(csvCard(d));
  d.problems.forEach((p) => out.appendChild(el("div", { style: "font-size:12.5px;color:var(--warn);margin-bottom:6px", text: `${p.location}: ${p.error}` })));
  if (which === "spend") {
    out.appendChild(el("div", { class: "muted", style: "font-size:12px;letter-spacing:0.04em;margin-bottom:6px", text: "SPEND BY MANAGER, CARD AND CASH, EVERY SHOP" }));
    if (!d.spend.length) out.appendChild(el("div", { class: "muted", style: "font-size:13px", text: "Nothing logged in this time." }));
    d.spend.forEach((x) => out.appendChild(el("div", { "data-part": "owner-spend-row", style: "display:flex;justify-content:space-between;gap:10px;padding:10px 0;border-top:1px solid var(--border)" }, [
      el("div", {}, [el("div", { style: "font-weight:600", text: x.name }), el("div", { class: "muted", style: "font-size:12px", text: `${x.location} · ${x.count} expense${x.count === 1 ? "" : "s"}${x.deposits ? ` · deposited ${money(x.deposits)}` : ""}` })]),
      el("div", { style: "text-align:right" }, [el("div", { style: "font-weight:700;font-size:16px", text: money(x.total) }), el("div", { class: "muted", style: "font-size:12px", text: `card ${money(x.card)} · cash ${money(x.cash)}` })]),
    ])));
    return;
  }
  const alertRow = el("div", { style: "display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:12px" });
  const amt = el("input", { type: "number", min: "1", value: String(d.threshold), "data-field": "owner-alert", style: "width:100px" }), am = el("span", { class: "muted", style: "font-size:12px" });
  alertRow.appendChild(el("span", { class: "muted", style: "font-size:13px", text: "Flag any expense of" })); alertRow.appendChild(amt); alertRow.appendChild(el("span", { class: "muted", style: "font-size:13px", text: "or more" }));
  alertRow.appendChild(el("button", { class: "ghost", style: "font-size:12.5px", text: "Save", onclick: async () => { try { await api("/api/owner/expense-alert", { method: "POST", body: JSON.stringify({ amount: amt.value }) }); am.textContent = "Saved."; pane.innerHTML = ""; moneyPane(pane, which, setBadge, relock); } catch (e) { am.textContent = e.message; am.style.color = "var(--red)"; } } })); alertRow.appendChild(am);
  out.appendChild(alertRow);
  out.appendChild(el("div", { class: "muted", style: "font-size:12px;letter-spacing:0.04em;margin-bottom:6px", text: "EXPENSES AND DEPOSITS, NEWEST FIRST" }));
  if (!d.entries.length) out.appendChild(el("div", { class: "muted", style: "font-size:13px", text: "Nothing logged in this time." }));
  d.entries.forEach((e) => {
    const isDep = e.type === "bankDeposit", look = e.needsLook, when = new Date(e.timestamp).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/New_York" });
    const title = isDep ? "Bank deposit" : `${e.store || e.category}${e.store ? " · " + e.category : ""}`;
    const tag = e.ocrStatus === "unreadable" ? "photo not readable, amount not checked" : e.ocrStatus === "old" ? "logged before amounts were checked" : "";
    const row = el("div", { "data-part": "owner-feed-row", style: `padding:10px;margin:0 -10px;border-top:1px solid ${look ? "var(--red)" : "var(--border)"};${look ? "background:rgba(255,138,122,0.10);border-radius:8px;" : ""}${e.reviewed ? "opacity:0.6;" : ""}` }, [
      el("div", { style: "display:flex;justify-content:space-between;gap:10px" }, [
        el("div", { style: "min-width:0" }, [el("div", { style: "font-weight:600;overflow-wrap:anywhere", text: title }), el("div", { class: "muted", style: "font-size:12px;overflow-wrap:anywhere", text: `${e.by || "Unknown"} · ${e.locationName} · ${when}${isDep ? "" : " · " + (e.type === "cardExpense" ? "card" : "cash")}${e.note ? " · " + e.note : ""}` })]),
        el("div", { style: `font-weight:700;font-size:16px;white-space:nowrap;color:${isDep ? "var(--cyan)" : "inherit"}`, text: money(e.amount) }),
      ]),
      e.flagged ? el("div", { style: "font-size:12.5px;color:var(--red);font-weight:600;margin-top:4px", text: "Flag: " + e.flagReason }) : null,
      e.over && !e.flagged ? el("div", { style: "font-size:12.5px;color:var(--warn);font-weight:600;margin-top:4px", text: `Over your ${money(d.threshold)} alert amount` }) : null,
      tag ? el("div", { class: "muted", style: "font-size:12px;margin-top:3px", text: tag }) : null,
      el("div", { style: "display:flex;gap:8px;margin-top:6px;flex-wrap:wrap" }, [
        e.receiptFile ? el("button", { type: "button", "data-act": "view-receipt", class: "ghost", style: "font-size:12.5px;padding:6px 10px;border:1px solid var(--border);border-radius:8px;color:var(--acc)", text: isDep ? "View slip" : "View receipt", onclick: () => showReceiptViewer(`/api/owner/receipt?locationId=${encodeURIComponent(e.locationId)}&file=${encodeURIComponent(e.receiptFile)}`, `${title} \u00B7 ${money(e.amount)}`) }) : null,
        (e.flagged || e.over) ? el("button", { class: "ghost", "data-act": "owner-reviewed", style: "font-size:12.5px;padding:6px 10px", text: e.reviewed ? "Mark not reviewed" : "Mark reviewed", onclick: async () => { try { await api("/api/owner/money-reviewed", { method: "POST", body: JSON.stringify({ locationId: e.locationId, id: e.id, reviewed: !e.reviewed }) }); pane.innerHTML = ""; moneyPane(pane, which, setBadge, relock); } catch (x) { if (/Locked|passcode/i.test(x.message)) relock(); } } }) : null,
      ]),
    ]);
    out.appendChild(row);
  });
}

// A receipt or bank slip opens INSIDE the app with a Back button. It used to open as a bare browser page, which in the installed app had no way back.
// The phone's own back gesture closes it too.
function showReceiptViewer(url, title) {
  document.querySelectorAll(".rcpt-viewer").forEach((n) => n.remove());
  const prevOverflow = document.body.style.overflow; let done = false, zoomed = false;
  const cleanup = () => { if (done) return; done = true; window.removeEventListener("popstate", cleanup); document.removeEventListener("keydown", onKey); ov.remove(); document.body.style.overflow = prevOverflow; };
  const back = () => { if (history.state && history.state.rcptViewer) history.back(); else cleanup(); };
  const onKey = (e) => { if (e.key === "Escape") back(); };
  const img = el("img", { src: url, alt: title || "Receipt", style: "max-width:100%;height:auto;display:block;margin:0 auto;cursor:zoom-in" });
  const msg = el("div", { class: "muted", style: "padding:30px 16px;text-align:center", text: "Loading..." });
  const scroller = el("div", { style: "flex:1;overflow:auto;-webkit-overflow-scrolling:touch;padding:10px;text-align:center" }, [msg]);
  img.onload = () => { msg.remove(); };
  img.onerror = () => { img.remove(); msg.style.color = "var(--red)"; msg.textContent = "The photo couldn't be loaded. Go back and try again."; };
  img.onclick = () => { zoomed = !zoomed; img.style.maxWidth = zoomed ? "none" : "100%"; img.style.width = zoomed ? "240%" : "auto"; img.style.cursor = zoomed ? "zoom-out" : "zoom-in"; };
  scroller.appendChild(img);
  const ov = el("div", { class: "rcpt-viewer", "data-part": "receipt-viewer", style: "position:fixed;inset:0;z-index:10000;background:var(--bg);display:flex;flex-direction:column" }, [
    el("div", { style: "display:flex;align-items:center;gap:12px;padding:10px 12px;border-bottom:1px solid var(--border);background:var(--panel)" }, [
      el("button", { class: "ghost", "data-act": "receipt-back", style: "min-height:44px;padding:8px 16px;font-size:15px;font-weight:600;white-space:nowrap;flex:none", text: "← Back", onclick: back }),
      el("div", { style: "min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600", text: title || "Receipt" }),
      el("div", { class: "muted", style: "margin-left:auto;font-size:12px;white-space:nowrap", text: "Tap to zoom" })]),
    scroller]);
  document.body.appendChild(ov); document.body.style.overflow = "hidden";
  try { history.pushState({ rcptViewer: 1 }, ""); window.addEventListener("popstate", cleanup); } catch (e) { /* the Back button still works */ }
  document.addEventListener("keydown", onKey);
}

// Add a sales rep ONCE and it is added to every shop. It sits under Revenue, behind the same passcode: everyone shares the one login here, and a rep's commission rates are pay.
function renderRepsCard(content, embedded) {
  const box = embedded ? content : el("div", { class: "card", "data-part": "reps-card" }), body = embedded ? content : el("div", { "data-part": "reps-body", style: "display:none;margin-top:12px" });
  let open = false;
  const lockNow = () => api("/api/revenue/lock", { method: "POST" }).catch(() => {});
  const toggle = el("button", { class: "ghost", "data-act": "reps-toggle", style: "width:100%;text-align:left;font-size:13px;color:var(--sub)", text: "\u{1F512} Add a sales rep to every shop (passcode)", onclick: async () => { open = !open; body.style.display = open ? "block" : "none"; if (open) { await show(); box.scrollIntoView({ block: "start" }); } else { body.innerHTML = ""; lockNow(); } } });   // opened near the bottom of a long page, it scrolls itself into view instead of hiding behind the navigation bar
  if (!embedded) { box.appendChild(toggle); box.appendChild(body); content.appendChild(box); }
  const note = (t, c) => el("div", { "data-part": "reps-msg", style: "font-size:13px;min-height:16px;margin-top:6px;color:" + (c || "var(--sub)"), text: t || "" });
  async function show() {
    body.innerHTML = ""; let st; try { st = await api("/api/revenue/status"); } catch (e) { body.appendChild(note(e.message, "var(--red)")); return; }
    if (!st.set) { body.appendChild(el("div", { class: "muted", style: "font-size:13px", text: "Choose the passcode first: open \u201CRevenue (passcode)\u201D above and set it. The same passcode protects this." })); return; }
    if (!st.unlocked) return lockedForm(st); return panel();
  }
  function lockedForm(st) {
    const p = el("input", { type: "password", placeholder: "Passcode", "data-field": "reps-pass", autocomplete: "off", style: "width:100%;margin-bottom:8px" }), m = note(st.waitMinutes > 0 ? `Too many wrong tries. Try again in ${st.waitMinutes} minute${st.waitMinutes === 1 ? "" : "s"}.` : "", "var(--red)");
    const go = async () => { m.textContent = ""; try { await api("/api/revenue/unlock", { method: "POST", body: JSON.stringify({ passcode: p.value }) }); await show(); } catch (e) { p.value = ""; m.textContent = e.message; m.style.color = "var(--red)"; } };
    p.addEventListener("keydown", (e) => { if (e.key === "Enter") go(); });
    body.appendChild(el("div", { class: "muted", style: "font-size:13px;margin-bottom:8px", text: "Add one rep here and they are added to all your shops at once, instead of going into each one." }));
    body.appendChild(p); body.appendChild(el("button", { class: "primary", "data-act": "reps-unlock", text: "Unlock", onclick: go })); body.appendChild(m);
  }
  async function panel() {
    body.innerHTML = ""; let ov;
    try { ov = await api("/api/reps/overview"); } catch (e) { if (/Locked|passcode/i.test(e.message)) return show(); body.appendChild(note(e.message, "var(--red)")); return; }
    const inp = (key, ph, type, extra) => el("input", { type: type || "text", placeholder: ph, "data-field": key, autocomplete: "off", style: "width:100%;margin-bottom:8px", ...(extra || {}) });
    const name = inp("reps-name", "Name"), ini = inp("reps-initials", "Initials used in titles (like JA)", "text", { maxlength: "5" }), pin = inp("reps-pin", "PIN the rep logs in with (4 to 12 digits)", "password", { inputmode: "numeric" });
    const r1 = inp("reps-rate", "Commission % during hours", "number", { step: "0.1", min: "0", max: "100" }), r2 = inp("reps-rate-after", "Commission % after hours", "number", { step: "0.1", min: "0", max: "100" }), phone = inp("reps-phone", "Phone (optional)", "tel");
    const out = el("div", { "data-part": "reps-result", style: "margin-top:8px" }), list = el("div", { "data-part": "reps-list", style: "margin-top:14px" });
    const checks = ov.locations.map((l) => { const cb = el("input", { type: "checkbox", "data-loc": l.id, style: "margin:0;width:18px;height:18px;flex:none" }); cb.checked = true; cb.addEventListener("change", paint); return { l, cb }; });
    const go = el("button", { class: "primary", "data-act": "reps-add", onclick: submit });
    function paint() { const n = checks.filter((c) => c.cb.checked).length; go.textContent = n ? `Add to ${n} shop${n === 1 ? "" : "s"}` : "Pick a shop"; go.disabled = !n; }
    async function submit() {
      out.innerHTML = ""; go.disabled = true;
      try {
        const r = await api("/api/reps/add", { method: "POST", body: JSON.stringify({ name: name.value, initials: ini.value, pin: pin.value, commissionRate: r1.value, afterHoursCommissionRate: r2.value, phone: phone.value, locationIds: checks.filter((c) => c.cb.checked).map((c) => c.l.id) }) });
        pin.value = "";
        out.appendChild(el("div", { "data-part": "reps-summary", style: "font-weight:600;margin-bottom:6px", text: [r.added ? `Added to ${r.added} shop${r.added === 1 ? "" : "s"}` : "", r.already ? `${r.already} already had them` : "", r.failed ? `${r.failed} need${r.failed === 1 ? "s" : ""} attention` : ""].filter(Boolean).join(" \u00B7 ") }));
        r.results.forEach((x) => out.appendChild(el("div", { "data-part": "reps-result-row", style: "font-size:13px;margin:3px 0;color:" + (x.ok ? "var(--green)" : "var(--red)"), text: x.ok ? `\u2713 ${x.location}: ${x.created ? "added" : "already there, left as it was"}${x.warning ? " (" + x.warning + ")" : ""}` : `\u2717 ${x.location}: ${x.error}` })));
        if (r.failed) out.appendChild(el("div", { class: "muted", style: "font-size:12px;margin-top:6px", text: "Fix what's listed, then press Add again. Shops that already have the rep are left alone, and keep the PIN they have." }));
        await refresh();
      } catch (e) { if (/Locked|passcode/i.test(e.message)) return show(); out.appendChild(note(e.message, "var(--red)")); }
      paint();
    }
    function prefill(rep, missing) {
      name.value = rep.name; ini.value = rep.initials || ""; r1.value = rep.commissionRate === null ? "" : rep.commissionRate; r2.value = rep.afterHoursCommissionRate === null ? "" : rep.afterHoursCommissionRate; pin.value = ""; out.innerHTML = "";
      const miss = new Set(missing.map((s) => s.id)); checks.forEach((c) => { c.cb.checked = miss.has(c.l.id); }); paint();
      out.appendChild(note(`Type ${rep.name}'s PIN for ${missing.map((s) => s.name).join(" and ")} (a PIN can't be copied between shops), then press Add.`)); pin.scrollIntoView({ block: "center" }); pin.focus();
    }
    async function refresh() {
      let o; try { o = await api("/api/reps/overview"); } catch (e) { return; }
      list.innerHTML = ""; list.appendChild(el("div", { class: "muted", style: "font-size:12px;letter-spacing:0.04em;margin-bottom:4px", text: "YOUR SALES REPS, SHOP BY SHOP" }));
      o.problems.forEach((p) => list.appendChild(el("div", { "data-part": "reps-problem", style: "font-size:12.5px;color:var(--warn);margin-bottom:4px", text: `${p.location}: ${p.error}` })));
      if (!o.reps.length) list.appendChild(el("div", { class: "muted", style: "font-size:12.5px", text: "No sales reps in any shop yet." }));
      o.reps.forEach((rep) => { const missing = rep.shops.filter((s) => s.present === false);
        list.appendChild(el("div", { "data-part": "reps-rep", style: "padding:8px 0;border-top:1px solid var(--line)" }, [
          el("div", { style: "display:flex;gap:8px;align-items:baseline" }, [el("b", { text: rep.name }), el("span", { class: "muted", style: "font-size:12px", text: [rep.initials ? `(${rep.initials})` : "", rep.commissionRate !== null ? `${rep.commissionRate}% / ${rep.afterHoursCommissionRate}% after hours` : ""].filter(Boolean).join(" \u00B7 ") })]),
          el("div", { style: "display:flex;gap:6px;flex-wrap:wrap;margin-top:5px" }, rep.shops.map((s) => el("span", { "data-part": "reps-chip", style: `font-size:12px;padding:2px 9px;border-radius:10px;border:1px solid var(--line);color:${s.present === true ? "var(--green)" : s.present === false ? "var(--warn)" : "var(--sub)"}`, text: `${s.present === true ? "\u2713" : s.present === false ? "\u2717" : "?"} ${s.name}` }))),
          missing.length ? el("button", { class: "ghost", "data-act": "reps-fill", style: "margin-top:6px;font-size:12px", text: `Add to ${missing.map((s) => s.name).join(", ")}`, onclick: () => prefill(rep, missing) }) : null,
        ]));
      });
    }
    body.appendChild(el("div", { class: "muted", style: "font-size:13px;margin-bottom:10px", text: "Add a rep once and they are created in every shop you tick. A shop that already has them is left exactly as it is." }));
    const lab = (t) => el("div", { class: "muted", style: "font-size:11.5px;margin:2px 0 3px", text: t });
    [["Name", name], ["Initials used in titles (like JA)", ini], ["PIN the rep logs in with (4 to 12 digits)", pin], ["Commission % during hours", r1], ["Commission % after hours", r2], ["Phone (optional)", phone]].forEach(([t, i]) => { body.appendChild(lab(t)); body.appendChild(i); });
    body.appendChild(el("div", { class: "muted", style: "font-size:12px;margin:2px 0 6px", text: "Add them to:" }));
    checks.forEach((c) => body.appendChild(el("div", { style: "display:flex;align-items:center;justify-content:flex-start;gap:10px;font-size:14px;margin:8px 0" }, [c.cb, el("span", { style: "cursor:pointer", text: c.l.name, onclick: () => { c.cb.checked = !c.cb.checked; paint(); } })])));
    body.appendChild(el("div", { style: "margin-top:10px" }, [go])); body.appendChild(out); body.appendChild(list);
    body.appendChild(el("button", { class: "ghost", "data-act": "reps-lock", style: "margin-top:12px", text: "Lock now", onclick: async () => { await lockNow(); await show(); } }));
    paint(); await refresh();
  }
  if (embedded) show();
}

async function renderSettings(content) {
  renderVAAccessCard(content);                  // the VA is the only separate login: reps and the owner share one login and see everything
  const list = el("div", { style: "margin-bottom:16px" });
  async function loadList() {
    const locs = await api("/api/locations");
    list.innerHTML = "";
    if (locs.length === 0) list.appendChild(el("div", { class: "muted", text: "No locations added yet." }));
    locs.forEach((loc) => {
      list.appendChild(el("div", { class: "card row" }, [
        el("div", {}, [
          el("div", { style: "font-weight:500", text: loc.name }),
          el("div", { class: "muted", style: "font-size:12px", text: loc.url }),
        ]),
        el("button", { class: "icon-danger", onclick: async () => { await api(`/api/locations/${loc.id}`, { method: "DELETE" }); statsCache = null; loadList(); }, text: "Remove" }),
      ]));
    });
  }

  const nameInput = el("input", { placeholder: "Location name (e.g. NJ, Philly, Sunrise)" });
  const urlInput = el("input", { placeholder: "https://your-tracker.up.railway.app" });
  const secretInput = el("input", { placeholder: "That location's CROSS_LOCATION_SECRET" });
  const notice = el("div", { class: "notice" });

  content.appendChild(el("div", { class: "muted", style: "margin-bottom:12px", text: "LOCATIONS BEING COMBINED" }));
  content.appendChild(list);
  content.appendChild(el("div", { class: "card" }, [
    el("div", { style: "font-weight:500;margin-bottom:10px", text: "Add a location" }),
    el("div", { class: "field" }, [el("label", { text: "Name" }), nameInput]),
    el("div", { class: "field" }, [el("label", { text: "Tracker URL" }), urlInput]),
    el("div", { class: "field" }, [el("label", { text: "Cross-location secret" }), secretInput]),
    el("div", { class: "muted", style: "font-size:11px;margin-bottom:10px", text: "This is that location's own CROSS_LOCATION_SECRET environment variable - not its GHL webhook secret." }),
    el("button", { class: "primary", onclick: async () => {
      if (!nameInput.value.trim() || !urlInput.value.trim() || !secretInput.value.trim()) { notice.textContent = "All three fields are required."; notice.style.color = "var(--red)"; return; }
      try {
        await api("/api/locations", { method: "POST", body: JSON.stringify({ name: nameInput.value, url: urlInput.value, secret: secretInput.value }) });
        nameInput.value = ""; urlInput.value = ""; secretInput.value = "";
        notice.textContent = "Added ✓"; notice.style.color = "var(--green)";
        statsCache = null;
        loadList();
      } catch (e) {
        notice.textContent = e.message; notice.style.color = "var(--red)";
      }
    }, text: "Add location" }),
    notice,
  ]));

  await loadList();

  // ---------- Sales Goals ----------
  content.appendChild(el("div", { class: "muted", style: "margin:24px 0 12px", text: "SALES GOALS" }));
  const goalsList = el("div", { style: "margin-bottom:16px" });
  const repSelect = el("select", {});
  const metricSelect = el("select", {}, [
    el("option", { value: "commission", text: "Commission ($)" }),
    el("option", { value: "value", text: "Closed value ($)" }),
    el("option", { value: "closes", text: "Number of closes" }),
  ]);
  const cadenceSelect = el("select", {}, [
    el("option", { value: "week", text: "Weekly" }),
    el("option", { value: "month", text: "Monthly" }),
  ]);
  const targetInput = el("input", { type: "number", placeholder: "Target" });
  const goalNotice = el("div", { class: "notice" });

  async function loadGoals() {
    // Pull real rep names from a broad stats fetch, so the dropdown can't have a typo
    // that silently fails to match anyone on the Combined page later.
    let repNames = [];
    try {
      const stats = await api("/api/combined/salesrep-stats?period=year&date=" + new Date().getFullYear() + "-01-01");
      repNames = stats.perRep.map((r) => r.name);
    } catch (e) { /* if stats can't load, the dropdown just stays empty - goal creation will still work once it can */ }
    repSelect.innerHTML = "";
    if (repNames.length === 0) repSelect.appendChild(el("option", { value: "", text: "No reps found yet" }));
    repNames.forEach((name) => repSelect.appendChild(el("option", { value: name, text: name })));

    const goals = await api("/api/goals");
    goalsList.innerHTML = "";
    if (goals.length === 0) goalsList.appendChild(el("div", { class: "muted", text: "No goals set yet." }));
    const metricLabel = { commission: "commission", value: "closed value", closes: "closes" };
    goals.forEach((g) => {
      goalsList.appendChild(el("div", { class: "card row" }, [
        el("span", { style: "font-size:13px", text: `${g.repName} — ${g.cadence === "week" ? "Weekly" : "Monthly"} ${metricLabel[g.metric]}: ${g.metric === "closes" ? g.target : money(g.target)}` }),
        el("button", { class: "icon-danger", onclick: async () => { await api(`/api/goals/${g.id}`, { method: "DELETE" }); loadGoals(); }, text: "Remove" }),
      ]));
    });
  }

  content.appendChild(goalsList);
  content.appendChild(el("div", { class: "card" }, [
    el("div", { style: "font-weight:500;margin-bottom:10px", text: "Set a goal" }),
    el("div", { class: "field" }, [el("label", { text: "Sales rep" }), repSelect]),
    el("div", { class: "field" }, [el("label", { text: "Metric" }), metricSelect]),
    el("div", { class: "field" }, [el("label", { text: "Cadence" }), cadenceSelect]),
    el("div", { class: "field" }, [el("label", { text: "Target" }), targetInput]),
    el("button", { class: "primary", onclick: async () => {
      if (!repSelect.value || !targetInput.value) { goalNotice.textContent = "Pick a rep and enter a target."; goalNotice.style.color = "var(--red)"; return; }
      try {
        await api("/api/goals", { method: "POST", body: JSON.stringify({ repName: repSelect.value, metric: metricSelect.value, cadence: cadenceSelect.value, target: targetInput.value }) });
        targetInput.value = "";
        goalNotice.textContent = "Saved ✓"; goalNotice.style.color = "var(--green)";
        loadGoals();
      } catch (e) { goalNotice.textContent = e.message; goalNotice.style.color = "var(--red)"; }
    }, text: "Set goal" }),
    goalNotice,
  ]));
  await loadGoals();

  // ---- Rep sounds ----
  content.appendChild(el("div", { class: "muted", style: "margin:24px 0 12px", text: "REP SOUNDS" }));
  const repSoundsBox = el("div", { class: "card" });
  content.appendChild(repSoundsBox);
  async function loadRepSounds() {
    let reps = [], assigned = [], sounds = [];
    try {
      const r = await api("/api/combined/salesreps"), seen = new Map();
      r.locations.forEach((l) => (l.salesReps || []).forEach((s) => { const k = repKeyOf(s.name); if (k && !seen.has(k)) seen.set(k, String(s.name).trim().replace(/\s+/g, " ")); }));   // the same person at two locations is one rep
      reps = Array.from(seen.values()).sort((x, y) => x.localeCompare(y));
    } catch (e) { /* locations unreachable: the list just stays empty */ }
    try { assigned = await api("/api/rep-sounds"); } catch (e) { /* none yet */ }
    try { sounds = await api("/api/sounds"); } catch (e) { /* none yet */ }
    const choiceOf = (name) => { const a = assigned.find((x) => x.key === repKeyOf(name)); if (!a) return "default"; if (DEAL_SOUNDS[a.choice]) return a.choice; return sounds.some((s) => "custom:" + s.id === a.choice) ? a.choice : "default"; };
    while (repSoundsBox.firstChild) repSoundsBox.removeChild(repSoundsBox.firstChild);
    repSoundsBox.appendChild(el("div", { class: "muted", style: "font-size:12.5px;margin-bottom:12px", text: "When a rep closes a deal, their sound plays on the leaderboard instead of the usual one. Reps left on Default use whatever each screen is set to. A screen set to Off stays silent." }));
    if (reps.length === 0) repSoundsBox.appendChild(el("div", { class: "muted", text: "No reps found yet. They show up here once your locations are connected and have sales reps." }));
    reps.forEach((name) => {
      const sel = el("select", { style: "flex:1;min-width:150px" });
      sel.appendChild(el("option", { value: "default", text: "Default (the screen's choice)" }));
      Object.entries(DEAL_SOUNDS).forEach(([k, d]) => sel.appendChild(el("option", { value: k, text: d.name })));
      if (sounds.length) { const g = document.createElement("optgroup"); g.label = "My sounds"; sounds.forEach((s) => g.appendChild(el("option", { value: "custom:" + s.id, text: "🎵 " + s.name }))); sel.appendChild(g); }
      sel.value = choiceOf(name);
      let saved = sel.value;
      const status = el("span", { style: "font-size:11.5px;min-width:64px;text-align:right" });
      const play = el("button", { class: "ghost", style: "padding:2px 10px", title: "Hear it", text: "▶", onclick: () => wakeDealAudio(() => previewRepSound(sel.value)) });
      const showPlay = () => { play.style.visibility = sel.value === "default" ? "hidden" : "visible"; };
      showPlay();
      sel.addEventListener("change", async () => {
        try {
          await api("/api/rep-sounds", { method: "PUT", body: JSON.stringify({ name, choice: sel.value }) });
          saved = sel.value; status.textContent = "Saved ✓"; status.style.color = "var(--green)"; showPlay();
          if (sel.value !== "default") wakeDealAudio(() => previewRepSound(sel.value));   // so you hear what you just chose
        } catch (e) { sel.value = saved; showPlay(); status.textContent = "Not saved"; status.style.color = "var(--red)"; }
      });
      repSoundsBox.appendChild(el("div", { style: "margin-bottom:12px" }, [
        el("div", { style: "font-size:13px;margin-bottom:4px", text: name }),
        el("div", { class: "row", style: "gap:6px;align-items:center" }, [sel, play, status]),
      ]));
    });
    if (reps.length && sounds.length === 0) repSoundsBox.appendChild(el("div", { class: "muted", style: "font-size:11.5px", text: "Want your own sounds in this list? Add them from the 🔊 panel on the Leaderboard (bottom-right)." }));
  }
  loadRepSounds();

  // ---- Rep photos ----
  content.appendChild(el("div", { class: "muted", style: "margin:24px 0 12px", text: "REP PHOTOS" }));
  const photosBox = el("div", { class: "card" });
  content.appendChild(photosBox);
  const initialsOf = (name) => { const w = String(name).trim().split(/\s+/).filter(Boolean).map((x) => Array.from(x)[0]); return (w.length > 1 ? w[0] + w[w.length - 1] : (w[0] || "?")).toUpperCase(); };
  // `msg` is shown AFTER the list is redrawn (a message written before the redraw would land on the old, discarded copy)
  async function loadRepPhotos(msg) {
    let reps = [], photos = [];
    try {
      const r = await api("/api/combined/salesreps"), seen = new Map();
      r.locations.forEach((l) => (l.salesReps || []).forEach((s) => { const k = repKeyOf(s.name); if (k && !seen.has(k)) seen.set(k, String(s.name).trim().replace(/\s+/g, " ")); }));
      reps = Array.from(seen.values()).sort((x, y) => x.localeCompare(y));
    } catch (e) { /* locations unreachable: the list just stays empty */ }
    try { photos = await api("/api/rep-photos"); } catch (e) { /* none yet */ }
    while (photosBox.firstChild) photosBox.removeChild(photosBox.firstChild);
    const note = el("div", { style: "font-size:12.5px;min-height:16px;margin-bottom:10px", class: "muted" });
    const say = (text, color) => { note.textContent = text; note.style.color = color || "var(--sub)"; };
    photosBox.appendChild(el("div", { class: "muted", style: "font-size:12.5px;margin-bottom:10px", text: "A photo for each rep, shown in the circle next to their name on the Roku TV (a rep without one shows their initials). Pick a picture, line their face up in the circle, and save. The TV picks up changes within about 15 seconds." }));
    photosBox.appendChild(note);
    if (reps.length === 0) photosBox.appendChild(el("div", { class: "muted", text: "No reps found yet. They show up here once your locations are connected and have sales reps." }));
    reps.forEach((name) => {
      const mine = photos.find((p) => p.key === repKeyOf(name));
      const holder = el("div");
      const fileInput = el("input", { type: "file", accept: "image/*", style: "display:none" });
      const thumb = mine
        ? el("img", { src: "/api/rep-photos/" + mine.id, alt: name, style: "width:56px;height:56px;border-radius:50%;object-fit:cover;flex:none" })
        : el("div", { style: "width:56px;height:56px;border-radius:50%;background:var(--panel);display:flex;align-items:center;justify-content:center;font-weight:600;flex:none", text: initialsOf(name) });
      const head = el("div", { class: "row", style: "gap:12px;align-items:center" }, [thumb, el("div", { style: "flex:1;font-size:14px", text: name }),
        el("button", { class: "ghost", text: mine ? "Change" : "Add photo", onclick: () => fileInput.click() })]);
      if (mine) head.appendChild(el("button", { class: "ghost", text: "Remove", onclick: async () => {
        if (!confirm(`Remove ${name}'s photo? The TV goes back to showing their initials.`)) return;
        try { await api("/api/rep-photos?name=" + encodeURIComponent(name), { method: "DELETE" }); await loadRepPhotos({ text: `Removed ${name}'s photo.`, color: "var(--amber)" }); } catch (e) { say(e.message || "Couldn't remove it.", "var(--red)"); }
      } }));
      fileInput.addEventListener("change", () => { const f = fileInput.files && fileInput.files[0]; if (f) openPhotoEditor(holder, name, f, say); fileInput.value = ""; });
      photosBox.appendChild(el("div", { style: "margin-bottom:14px" }, [head, fileInput, holder]));
    });
    if (msg) say(msg.text, msg.color);
  }
  // The editor: shows the picture in the circle it will have on the TV, with sliders to zoom and move it. The result is cut into a circle and shrunk to a
  // small PNG here in the browser before it is sent, so what the tracker stores is always tiny.
  async function openPhotoEditor(holder, name, file, say) {
    while (holder.firstChild) holder.removeChild(holder.firstChild);
    if (file.size > 25 * 1024 * 1024) { say("That picture is very large (over 25 MB). Pick a smaller one.", "var(--red)"); return; }
    let img;
    try { img = await createImageBitmap(file); } catch (e) {
      try { img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = URL.createObjectURL(file); }); }
      catch (e2) { say("This browser couldn't read that picture. Try a JPEG or PNG.", "var(--red)"); return; }
    }
    const w = img.width, h = img.height;
    if (!w || !h || Math.min(w, h) < 64) { say("That picture is too small (it needs to be at least 64 pixels across).", "var(--red)"); return; }
    say("", "var(--sub)");
    const state = { zoom: 1, px: 0, py: h > w ? -0.4 : 0 };      // a tall picture starts a little toward the top, where faces usually are
    const draw = (canvas, N) => {
      const ctx = canvas.getContext("2d"); ctx.clearRect(0, 0, N, N); ctx.save(); ctx.beginPath(); ctx.arc(N / 2, N / 2, N / 2, 0, Math.PI * 2); ctx.closePath(); ctx.clip();
      const s = Math.min(w, h) / state.zoom, x0 = (w - s) * (0.5 + state.px / 2), y0 = (h - s) * (0.5 + state.py / 2);
      ctx.drawImage(img, x0, y0, s, s, 0, 0, N, N); ctx.restore();
    };
    const preview = el("canvas", { width: "200", height: "200", style: "width:160px;height:160px;flex:none;border-radius:50%;background:var(--panel)" });
    draw(preview, 200);
    const slider = (label, key, min, max) => {
      const input = el("input", { type: "range", min: String(min), max: String(max), step: "0.01", value: String(state[key]), style: "width:100%", "data-slider": key });
      input.addEventListener("input", () => { state[key] = Number(input.value); draw(preview, 200); });
      return el("div", { style: "margin:4px 0" }, [el("div", { class: "muted", style: "font-size:11.5px", text: label }), input]);
    };
    const buttons = el("div", { class: "row", style: "gap:8px;margin-top:8px" }, [
      el("button", { class: "primary", text: "Save photo", onclick: async (ev) => {
        const btn = ev.currentTarget; btn.disabled = true;
        try {
          const out = document.createElement("canvas"); out.width = 168; out.height = 168; draw(out, 168);
          const blob = await new Promise((res) => out.toBlob(res, "image/png"));
          if (!blob || blob.size > 280 * 1024) throw new Error("That picture came out too large. Try a simpler one.");
          const r = await fetch("/api/rep-photos?name=" + encodeURIComponent(name), { method: "PUT", headers: { "Content-Type": "image/png" }, body: blob, credentials: "same-origin" });
          if (!r.ok) { const d = await r.json().catch(() => ({})); throw new Error(d.error || "Couldn't save the photo."); }
          await loadRepPhotos({ text: `Saved ✓ ${name}'s photo. The TV picks it up within about 15 seconds.`, color: "var(--green)" });
        } catch (e) { say(e.message || "Couldn't save the photo.", "var(--red)"); btn.disabled = false; }
      } }),
      el("button", { class: "ghost", text: "Cancel", onclick: () => { while (holder.firstChild) holder.removeChild(holder.firstChild); say("", "var(--sub)"); } }),
    ]);
    holder.appendChild(el("div", { class: "row", style: "gap:14px;align-items:center;margin-top:10px;flex-wrap:wrap" }, [preview, el("div", { style: "flex:1;min-width:180px" }, [slider("Zoom in", "zoom", 1, 4), slider("Move left or right", "px", -1, 1), slider("Move up or down", "py", -1, 1)])]));
    holder.appendChild(buttons);
  }
  loadRepPhotos();

  // ---- Roku TV ----
  content.appendChild(el("div", { class: "muted", style: "margin:24px 0 12px", text: "ROKU TV" }));
  const rokuBox = el("div", { class: "card" });
  content.appendChild(rokuBox);
  // `msg` is a message to show AFTER the box has been redrawn (a message written before the redraw would land on the old, discarded copy)
  async function loadRoku(msg) {
    let tv, sounds = [];
    try { tv = await api("/api/tv"); } catch (e) { rokuBox.textContent = "Couldn't load the Roku settings."; return; }
    try { sounds = await api("/api/sounds"); } catch (e) { /* none yet */ }
    while (rokuBox.firstChild) rokuBox.removeChild(rokuBox.firstChild);
    const note = el("div", { style: "font-size:12.5px;margin-top:8px;min-height:16px", class: "muted" });
    const say = (text, color) => { note.textContent = text; note.style.color = color || "var(--sub)"; };
    rokuBox.appendChild(el("div", { class: "muted", style: "font-size:12.5px;margin-bottom:12px", text: "Show the leaderboard on a Roku TV with its own small app: the same ranking, the same Deal closed banners and the same sounds. After the one-time setup below it needs no computer, phone or cable." }));
    rokuBox.appendChild(el("div", { style: "font-size:13px;margin-bottom:10px", text: tv.hasKey ? `A Roku app is set up (made ${formatDateTime(tv.createdAt)}). Downloading a new one replaces it, so the old one stops working.` : "No Roku app is set up yet." }));
    rokuBox.appendChild(el("button", { class: "primary", text: "Download the Roku app", onclick: async () => {
      if (tv.hasKey && !confirm("This makes a NEW app and cancels the old one: the app on your Roku stops working until you install the new one. Continue?")) return;
      say("Building the app...");
      try {
        const res = await fetch("/api/tv/package", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}", credentials: "same-origin" });
        if (!res.ok) { const d = await res.json().catch(() => ({})); throw new Error(d.error || "Couldn't build the app."); }
        const url = URL.createObjectURL(await res.blob());
        const link = document.createElement("a"); link.href = url; link.download = "SBN-Leaderboard-Roku.zip"; document.body.appendChild(link); link.click(); link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 10000);
        await loadRoku({ text: "Downloaded SBN-Leaderboard-Roku.zip ✓ Now follow the steps below to put it on your Roku.", color: "var(--green)" });
      } catch (e) { say(e.message || "Couldn't build the app.", "var(--red)"); }
    } }));
    rokuBox.appendChild(note);

    // is the TV alive, and what does it say it is doing (its model, which sound it tried, whether that worked)
    if (window._rokuTimer) { clearInterval(window._rokuTimer); window._rokuTimer = null; }
    if (tv.hasKey) {
      const ago = (iso) => { const s = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 1000)); return s < 60 ? `${s} second${s === 1 ? "" : "s"} ago` : s < 3600 ? `${Math.round(s / 60)} minute${Math.round(s / 60) === 1 ? "" : "s"} ago` : `${Math.round(s / 3600)} hour${Math.round(s / 3600) === 1 ? "" : "s"} ago`; };
      const statusLine = el("div", { style: "font-size:13px;margin:14px 0 2px" });
      const speedLine = el("div", { style: "font-size:12px;margin:0 0 6px" });
      const reportsBox = el("div", { style: "margin:4px 0 2px" });
      const paintStatus = (st) => {
        const fresh = st.lastSeenAt && Date.now() - Date.parse(st.lastSeenAt) < 45000;
        statusLine.textContent = st.lastSeenAt ? `${fresh ? "●" : "○"} The TV checked in ${ago(st.lastSeenAt)}` : "○ The TV hasn't checked in yet (it checks every 15 seconds once the app is open)";
        statusLine.style.color = fresh ? "var(--green)" : "var(--amber)";
        // how long your shops are taking to answer (a slow shop is the usual reason a TV shows an empty or old board)
        const f = st.feed || {}, secs = (ms) => (ms / 1000).toFixed(1) + " s";
        if (f.lastMs === null || f.lastMs === undefined) { speedLine.textContent = ""; }
        else if (f.slowestMs >= 6000 || f.staleServed > 0) { speedLine.textContent = `Your shops answered in ${secs(f.lastMs)} last time and in ${secs(f.slowestMs)} at their slowest, so the TV sometimes shows numbers one refresh old. If this stays slow, check which shop is slow.`; speedLine.style.color = "var(--amber)"; }
        else { speedLine.textContent = `Your shops answered in ${secs(f.lastMs)} last time (slowest ${secs(f.slowestMs)}).`; speedLine.style.color = "var(--sub)"; }
        while (reportsBox.firstChild) reportsBox.removeChild(reportsBox.firstChild);
        if (st.reports && st.reports.length) {
          reportsBox.appendChild(el("div", { class: "muted", style: "font-size:11px;letter-spacing:0.04em;margin-bottom:4px", text: "WHAT THE TV REPORTS (NEWEST FIRST)" }));
          st.reports.forEach((r) => reportsBox.appendChild(el("div", { style: "font-size:11.5px;margin-bottom:2px;color:" + (/error|fail|timeout/.test(r.event) ? "var(--amber)" : "var(--sub)") }, [
            el("span", { class: "muted", text: new Date(r.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit", second: "2-digit" }) + "  " }), el("span", { style: "font-weight:600", text: r.event + "  " }), el("span", { text: r.detail })])));
        }
      };
      paintStatus(tv);
      rokuBox.appendChild(statusLine);
      rokuBox.appendChild(speedLine);
      // which sound to test: any built-in one, or one of your own that is ready for the Roku
      const testSel = el("select", { style: "width:100%;margin:10px 0 8px" });
      Object.entries(DEAL_SOUNDS).forEach(([k, d]) => testSel.appendChild(el("option", { value: k, text: "Test sound: " + d.name })));
      sounds.filter((s) => s.tvReady).forEach((s) => testSel.appendChild(el("option", { value: "custom:" + s.id, text: "Test sound: 🎵 " + s.name })));
      rokuBox.appendChild(testSel);
      rokuBox.appendChild(el("button", { class: "ghost", text: "Play a test sound on the TV", onclick: async () => {
        try { await api("/api/tv/test-sound", { method: "POST", body: JSON.stringify({ key: testSel.value }) }); say("Asked the TV to play a test sound. It picks that up within about 15 seconds: look for a blue banner and listen. Then see what the TV reports below.", "var(--green)"); } catch (e) { say(e.message || "Couldn't ask the TV.", "var(--red)"); }
      } }));
      // all six one after another, far enough apart (the TV checks every 15 seconds) that it sees each one separately
      const allBtn = el("button", { class: "ghost", style: "margin-left:8px", text: "Test all six built-in sounds", onclick: async () => {
        allBtn.disabled = true;
        const keys = Object.keys(DEAL_SOUNDS), gap = window.TV_TEST_GAP_MS || 18000;
        try {
          for (let i = 0; i < keys.length; i++) {
            if (!document.body.contains(note)) return;          // you left this page: stop
            say(`Testing ${i + 1} of ${keys.length}: ${DEAL_SOUNDS[keys[i]].name}. Listen for it, and watch the list below. This takes about two minutes: keep this page open.`, "var(--green)");
            await api("/api/tv/test-sound", { method: "POST", body: JSON.stringify({ key: keys[i] }) });
            if (i < keys.length - 1) await new Promise((r) => setTimeout(r, gap));
          }
          say("All six have been sent. Each should show sound_ok in the list below once the TV has played it. Tell me which ones did not.", "var(--green)");
        } catch (e) { say(e.message || "Couldn't ask the TV.", "var(--red)"); } finally { allBtn.disabled = false; }
      } });
      rokuBox.appendChild(allBtn);
      rokuBox.appendChild(reportsBox);
      window._rokuTimer = setInterval(async () => {
        if (!document.body.contains(statusLine)) { clearInterval(window._rokuTimer); window._rokuTimer = null; return; }
        try { paintStatus(await api("/api/tv")); } catch (e) { /* offline for a moment */ }
      }, 8000);
    }

    // the sound the TV plays for a deal when the rep has none of their own, and how loud
    const ready = sounds.filter((s) => s.tvReady);
    const sel = el("select", { style: "width:100%;margin-bottom:8px" });
    const opt = (v, t) => el("option", { value: v, text: t });
    sel.appendChild(opt("random", "Random 🎲 (all sounds)"));
    Object.entries(DEAL_SOUNDS).forEach(([k, d]) => sel.appendChild(opt(k, d.name)));
    if (ready.length) { const g = document.createElement("optgroup"); g.label = "My sounds (ready for the Roku)"; g.appendChild(opt("custom-random", "Random: just my sounds 🎲")); ready.forEach((s) => g.appendChild(opt("custom:" + s.id, "🎵 " + s.name))); sel.appendChild(g); }
    sel.appendChild(opt("off", "Off (silent)"));
    sel.value = tv.settings.defaultSound; if (sel.value !== tv.settings.defaultSound) sel.value = "random";
    const vol = el("select", { style: "width:100%;margin-bottom:8px" }, [opt("low", "Volume: low"), opt("medium", "Volume: medium"), opt("high", "Volume: high")]);
    vol.value = tv.settings.volume;
    const saveSetting = async (body) => { try { await api("/api/tv/settings", { method: "PUT", body: JSON.stringify(body) }); say("Saved ✓", "var(--green)"); } catch (e) { loadRoku({ text: e.message || "Not saved.", color: "var(--red)" }); } };
    sel.addEventListener("change", () => saveSetting({ defaultSound: sel.value }));
    vol.addEventListener("change", () => saveSetting({ volume: vol.value }));
    // what the TV shows: one set of options, shared with the menu on the TV itself (press * on the remote)
    const LAYOUT_NAMES = { classic: "Classic board", podium: "Podium", race: "Race to the goal", scoreboard: "Scoreboard", month: "This month (total closed)", spotlight: "Spotlight", rings: "Goal rings", feed: "Live feed", cards: "The team", ambient: "Ambient (dim, top three)" };
    const dsp = tv.display || {}, saveDisplay = (d) => saveSetting({ display: d });
    const pick = (key, choices) => { const s = el("select", { "data-field": "tv-" + key, style: "width:100%;margin-bottom:8px" }, choices.map(([v, t]) => opt(String(v), t))); s.value = String(dsp[key]); s.addEventListener("change", () => saveDisplay({ [key]: typeof choices[0][0] === "number" ? Number(s.value) : s.value })); return s; };
    const yesNo = (key, label) => { const s = el("select", { "data-field": "tv-" + key, style: "width:100%;margin-bottom:8px" }, [opt("on", label + ": on"), opt("off", label + ": off")]); s.value = dsp[key] === false ? "off" : "on"; s.addEventListener("change", () => saveDisplay({ [key]: s.value === "on" })); return s; };
    rokuBox.appendChild(el("div", { class: "muted", style: "font-size:11px;letter-spacing:0.04em;margin:14px 0 4px", text: "WHAT THE TV SHOWS" }));
    rokuBox.appendChild(el("div", { class: "muted", style: "font-size:11.5px;margin-bottom:6px", text: "Pick the layout, or let the TV rotate through the ones you tick. You can change all of this from the TV too: press the * button on the Roku remote." }));
    rokuBox.appendChild(pick("layout", Object.entries(LAYOUT_NAMES)));
    rokuBox.appendChild(yesNo("rotate", "Rotate between layouts"));
    rokuBox.appendChild(pick("rotateSeconds", [[15, "Rotate every 15 seconds"], [30, "Rotate every 30 seconds"], [60, "Rotate every minute"], [120, "Rotate every 2 minutes"]]));
    const inRot = new Set(dsp.layouts || Object.keys(LAYOUT_NAMES)), boxes = el("div", { "data-field": "tv-layouts", style: "display:grid;grid-template-columns:1fr 1fr;gap:4px 12px;margin-bottom:10px" });
    Object.entries(LAYOUT_NAMES).forEach(([id, name]) => { const cb = el("input", { type: "checkbox", "data-layout": id }); cb.checked = inRot.has(id); cb.addEventListener("change", () => { const list = Array.from(boxes.querySelectorAll("input")).filter((x) => x.checked).map((x) => x.getAttribute("data-layout")); if (!list.length) { cb.checked = true; say("Keep at least one layout in the rotation.", "var(--red)"); return; } saveDisplay({ layouts: list }); }); boxes.appendChild(el("label", { style: "display:flex;gap:8px;align-items:center;font-size:13px" }, [cb, el("span", { text: name })])); });
    rokuBox.appendChild(el("div", { class: "muted", style: "font-size:11.5px;margin-bottom:4px", text: "In the rotation:" })); rokuBox.appendChild(boxes);
    rokuBox.appendChild(yesNo("photos", "Rep photos")); rokuBox.appendChild(yesNo("commission", "Show commission")); rokuBox.appendChild(yesNo("banner", "Deal closed banner")); rokuBox.appendChild(yesNo("sound", "Sound"));
    rokuBox.appendChild(pick("textSize", [["normal", "Text size: normal"], ["large", "Text size: large"]]));
    rokuBox.appendChild(el("div", { class: "muted", style: "font-size:11px;letter-spacing:0.04em;margin:14px 0 4px", text: "SOUND ON THE TV" }));
    rokuBox.appendChild(el("div", { class: "muted", style: "font-size:11.5px;margin-bottom:6px", text: "Reps with their own sound (see REP SOUNDS above) get theirs. Everyone else gets this. Off keeps the TV silent." }));
    rokuBox.appendChild(sel); rokuBox.appendChild(vol);
    // some TVs are silent with one way of playing sounds and fine with the other
    const method = el("select", { style: "width:100%;margin-bottom:8px" }, [opt("auto", "Try both ways (recommended)"), opt("player", "Audio player only"), opt("effects", "Sound-effects player only")]);
    method.value = tv.settings.soundMethod || "auto";
    method.addEventListener("change", () => saveSetting({ soundMethod: method.value }));
    rokuBox.appendChild(el("div", { class: "muted", style: "font-size:11px;letter-spacing:0.04em;margin:14px 0 4px", text: "HOW THE TV PLAYS SOUNDS" }));
    rokuBox.appendChild(el("div", { class: "muted", style: "font-size:11.5px;margin-bottom:6px", text: "If you can't hear anything, press Play a test sound on the TV, then try the other choices here. The volume above only applies to the sound-effects player." }));
    rokuBox.appendChild(method);
    // confetti is the one effect that could look choppy on a basic Roku, so it has an off switch
    const confetti = el("select", { style: "width:100%;margin-bottom:8px" }, [opt("on", "Confetti: on"), opt("off", "Confetti: off")]);
    confetti.value = tv.settings.confetti === false ? "off" : "on";
    confetti.addEventListener("change", () => saveSetting({ confetti: confetti.value === "on" }));
    rokuBox.appendChild(el("div", { class: "muted", style: "font-size:11px;letter-spacing:0.04em;margin:14px 0 4px", text: "CONFETTI" }));
    rokuBox.appendChild(el("div", { class: "muted", style: "font-size:11.5px;margin-bottom:6px", text: "Confetti falls across the TV with every Deal closed banner. If your TV ever looks choppy while it falls, turn it off." }));
    rokuBox.appendChild(confetti);

    // CELEBRATIONS BY DEAL SIZE: the bigger the deal, the bigger the banner (and a sound of your choice). Each size has where it starts, how long it stays on screen, and a Test button.
    const cel = tv.celebrate || { enabled: false, thresholds: [500, 1000, 2000], seconds: [9, 12, 15, 20], sounds: ["", "", "", ""] }, TIER_NAMES = ["Standard", "Big deal", "Huge deal", "Monster deal"], dollars = (n) => "$" + Number(n).toLocaleString("en-US");
    const saveCel = (patch) => saveSetting({ celebrate: patch }), celBox = el("div", { "data-part": "celebrate" });
    rokuBox.appendChild(el("div", { class: "muted", style: "font-size:11px;letter-spacing:0.04em;margin:14px 0 4px", text: "CELEBRATIONS BY DEAL SIZE" }));
    rokuBox.appendChild(el("div", { class: "muted", style: "font-size:11.5px;margin-bottom:6px", text: "The bigger the deal, the bigger and bolder the banner on the TV, and you can pick a different sound for each size. Standard is every deal under the first amount. This needs the newest Roku app (version 1.4): download it again below and install it once. Press Test on the TV for each size, and turn this on when you like them. Until then every deal keeps the original green banner." }));
    const onOff = el("select", { "data-field": "cel-enabled", style: "width:100%;margin-bottom:8px" }, [opt("off", "Celebrations by size: off (every deal keeps the original green banner)"), opt("on", "Celebrations by size: on")]); onOff.value = cel.enabled === true ? "on" : "off"; onOff.addEventListener("change", () => saveCel({ enabled: onOff.value === "on" })); rokuBox.appendChild(onOff);
    const secOpts = [5, 7, 9, 12, 15, 20, 25, 30], soundSelect = (i) => {
      const s = el("select", { "data-field": "cel-sound-" + i, style: "width:100%" });
      s.appendChild(opt("", "Same as others")); s.appendChild(opt("off", "Silent for this size")); s.appendChild(opt("random", "Random (all sounds)"));
      Object.entries(DEAL_SOUNDS).forEach(([k, d]) => s.appendChild(opt(k, d.name)));
      if (ready.length) { const g = document.createElement("optgroup"); g.label = "My sounds (ready for the Roku)"; g.appendChild(opt("custom-random", "Random: just my sounds")); ready.forEach((x) => g.appendChild(opt("custom:" + x.id, x.name))); s.appendChild(g); }
      s.value = cel.sounds[i] || ""; if (s.value !== (cel.sounds[i] || "")) s.value = "";
      s.addEventListener("change", () => { const list = cel.sounds.slice(); list[i] = s.value; cel.sounds = list; saveCel({ sounds: list }); }); return s;
    };
    const amountInputs = [];
    TIER_NAMES.forEach((nm, i) => {
      const secs = el("select", { "data-field": "cel-seconds-" + i, style: "width:100%" }); const have = secOpts.includes(cel.seconds[i]) ? secOpts : secOpts.concat([cel.seconds[i]]).sort((x, y) => x - y); have.forEach((n) => secs.appendChild(opt(String(n), n + " seconds"))); secs.value = String(cel.seconds[i]);
      secs.addEventListener("change", () => { const list = cel.seconds.slice(); list[i] = Number(secs.value); cel.seconds = list; saveCel({ seconds: list }); });
      const head = el("div", { style: "display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:8px" });
      head.appendChild(el("b", { style: "font-size:15px", text: nm }));
      if (i === 0) head.appendChild(el("span", { class: "muted", "data-part": "cel-range-0", style: "font-size:13px", text: "every deal under " + dollars(cel.thresholds[0]) }));
      else { const inp = el("input", { type: "text", inputmode: "numeric", "data-field": "cel-threshold-" + i, "aria-label": nm + " starts at", value: String(cel.thresholds[i - 1]), style: "width:110px;font-size:16px" }); amountInputs.push(inp);
        inp.addEventListener("change", () => { const vals = amountInputs.map((x) => Number(String(x.value).replace(/[^0-9]/g, ""))); if (vals.some((v) => !Number.isInteger(v) || v < 1) || !(vals[0] < vals[1] && vals[1] < vals[2])) { say("Each amount has to be a whole number of dollars, bigger than the one before it.", "var(--red)"); amountInputs.forEach((x, k) => { x.value = String(cel.thresholds[k]); }); return; } cel.thresholds = vals; const r0 = celBox.querySelector('[data-part="cel-range-0"]'); if (r0) r0.textContent = "every deal under " + dollars(vals[0]); saveCel({ thresholds: vals }); });
        head.appendChild(el("span", { class: "muted", style: "font-size:13px", text: "starts at $" })); head.appendChild(inp); }
      const test = el("button", { class: "ghost", "data-act": "cel-test-" + i, style: "margin-left:auto", text: "Test on the TV", onclick: async () => { try { const r = await api("/api/tv/test-celebration", { method: "POST", body: JSON.stringify({ tier: i }) }); say("Asked the TV to show a " + nm + " celebration (" + dollars(r.dollars) + "). It picks that up within about 15 seconds.", "var(--green)"); } catch (e) { say(e.message || "Couldn't ask the TV.", "var(--red)"); } } });
      head.appendChild(test);
      celBox.appendChild(el("div", { "data-part": "cel-tier", "data-tier": String(i), style: "border:1px solid var(--line);border-radius:12px;padding:12px;margin-bottom:10px" }, [head,
        el("div", { style: "display:grid;grid-template-columns:1fr 1fr;gap:8px" }, [el("div", {}, [el("div", { class: "muted", style: "font-size:11.5px;margin-bottom:3px", text: "Stays on screen" }), secs]), el("div", {}, [el("div", { class: "muted", style: "font-size:11.5px;margin-bottom:3px", text: "Sound" }), i === 0 ? el("div", { class: "muted", style: "font-size:13px;padding:8px 0", text: "Normal (the rep's own, or the default)" }) : soundSelect(i)])])]));
    });
    rokuBox.appendChild(celBox);

    // the owner's own sounds need a Roku copy; this makes it for the ones uploaded before the Roku app existed
    if (sounds.length) {
      const waiting = sounds.filter((s) => !s.tvReady);
      rokuBox.appendChild(el("div", { class: "muted", style: "font-size:12.5px;margin-top:6px", text: `${ready.length} of your ${sounds.length} own sounds ${ready.length === 1 ? "is" : "are"} ready for the Roku.` }));
      if (waiting.length) {
        const prog = el("div", { class: "muted", style: "font-size:12px;margin-top:6px;min-height:16px" });
        rokuBox.appendChild(el("button", { class: "ghost", style: "margin-top:8px", text: `Get my ${waiting.length} other sound${waiting.length === 1 ? "" : "s"} ready for the Roku`, onclick: async () => {
          const ctx = dealAudioContext();
          if (!ctx) { prog.textContent = "This browser can't prepare sounds."; return; }
          let done = 0, failed = 0;
          for (const s of waiting) {
            prog.textContent = `Preparing ${done + failed + 1} of ${waiting.length}: ${s.name}...`;
            let ok = false;
            try { const r = await fetch(`/api/sounds/${s.id}/file`, { credentials: "same-origin" }); ok = await prepareForRoku(s.id, await decodeDealAudio(ctx, await r.arrayBuffer())); } catch (e) { ok = false; }
            if (ok) done += 1; else failed += 1;
          }
          await loadRoku({ text: failed ? `${done} ready. ${failed} couldn't be converted (this browser couldn't read the file).` : `All ${done} are ready for the Roku ✓`, color: failed ? "var(--amber)" : "var(--green)" });
        } }));
        rokuBox.appendChild(prog);
      }
    }

    // the one-time setup on the Roku
    rokuBox.appendChild(el("div", { class: "muted", style: "font-size:11px;letter-spacing:0.04em;margin:16px 0 6px", text: "PUTTING THE APP ON YOUR ROKU (ONE TIME, ABOUT 10 MINUTES)" }));
    const steps = [
      "Press Download the Roku app above and keep the file it saves (SBN-Leaderboard-Roku.zip).",
      "On the Roku remote press, quickly: Home three times, Up twice, Right, Left, Right, Left, Right. The Roku's Developer Settings screen appears.",
      "Write down the IP address it shows. Choose Enable installer and restart, accept the agreement, and make up a password (write it down). The Roku restarts.",
      "On this computer (on the same Wi-Fi as the Roku) open a new browser tab and go to http://THE-IP-ADDRESS. Sign in with the username rokudev and your password.",
      "Press Upload, choose the zip file, then Install. The leaderboard starts on the TV.",
    ];
    steps.forEach((t, i) => rokuBox.appendChild(el("div", { style: "font-size:12.5px;margin-bottom:5px;display:flex;gap:8px" }, [el("span", { class: "muted", style: "min-width:18px", text: `${i + 1}.` }), el("span", { text: t })])));
    rokuBox.appendChild(el("div", { class: "muted", style: "font-size:11.5px;margin-top:8px", text: "A Roku can hold only one app installed this way at a time. If the power goes out, open SBN Leaderboard from the Roku home screen again. If a TV's power-saving setting turns it off after a few hours, switch that off in the TV's settings." }));
    if (tv.hasKey) rokuBox.appendChild(el("button", { class: "icon-danger", style: "margin-top:12px", text: "Turn the Roku app off", onclick: async () => {
      if (!confirm("Turn the Roku app off? The leaderboard on your Roku stops working until you download and install a new app.")) return;
      try { await api("/api/tv/key", { method: "DELETE" }); await loadRoku({ text: "The Roku app is turned off.", color: "var(--amber)" }); } catch (e) { say(e.message || "Couldn't do that.", "var(--red)"); }
    } }));
    if (msg) say(msg.text, msg.color);
  }
  loadRoku();

  // ---- Password ----
  content.appendChild(el("div", { class: "muted", style: "margin:24px 0 12px", text: "PASSWORD" }));
  const pwWarn = el("div", { style: "display:none;font-size:12.5px;color:var(--amber);border:0.5px solid var(--amber);border-radius:8px;padding:8px 10px;margin-bottom:12px", text: "⚠ The RESET_OWNER_PASSWORD variable is still set in Railway. While it's there, it puts that password back every time this tool restarts, undoing what you set here. Delete it in Railway → Variables." });
  const pwCurrent = el("input", { type: "password", placeholder: "Current password", autocomplete: "current-password" });
  const pwNew = el("input", { type: "password", placeholder: "New password (at least 4 characters)", autocomplete: "new-password" });
  const pwNew2 = el("input", { type: "password", placeholder: "New password again", autocomplete: "new-password" });
  const pwOthers = el("input", { type: "checkbox", style: "width:auto;margin-right:8px" });
  const pwNotice = el("div", { class: "notice" });
  content.appendChild(el("div", { class: "card" }, [
    pwWarn,
    el("div", { class: "field" }, [el("label", { text: "Current password" }), pwCurrent]),
    el("div", { class: "field" }, [el("label", { text: "New password" }), pwNew]),
    el("div", { class: "field" }, [el("label", { text: "New password again" }), pwNew2]),
    el("label", { style: "display:flex;align-items:center;font-size:13px;margin:4px 0 12px;cursor:pointer" }, [pwOthers, el("span", { text: "Also log out every other device (the leaderboard TV will need to log in again)" })]),
    el("button", { class: "primary", onclick: async () => {
      const bad = (t) => { pwNotice.textContent = t; pwNotice.style.color = "var(--red)"; };
      if (!pwCurrent.value) return bad("Enter your current password.");
      if (pwNew.value.length < 4) return bad("The new password must be at least 4 characters.");
      if (pwNew.value !== pwNew2.value) return bad("The two new passwords don't match.");
      try {
        const r = await api("/api/change-password", { method: "POST", body: JSON.stringify({ currentPassword: pwCurrent.value, newPassword: pwNew.value, logOutOthers: pwOthers.checked }) });
        pwCurrent.value = ""; pwNew.value = ""; pwNew2.value = ""; pwOthers.checked = false;
        pwNotice.textContent = "Password changed ✓" + (r.loggedOutOthers ? " Every other device has been logged out." : " Devices that are already logged in stay logged in."); pwNotice.style.color = "var(--green)";
      } catch (e) { bad(e.message); }
    }, text: "Change password" }),
    pwNotice,
  ]));
  api("/api/password-status").then((s) => { if (s.resetVariableSet) pwWarn.style.display = "block"; }).catch(() => {});
  renderOwnerArea(content);                       // the last thing on the page, closed and locked: money feed, spend by manager, revenue and adding reps, all behind one passcode
}

// Does each shop's card total match Clover's? Pick a day; each shop answers with Clover's total next to its own. Numbers only. The owner's phone also gets an alert when a day doesn't match.
function renderCloverCheck(content) {
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" }), box = el("div", { class: "card", "data-part": "clover-card" }), out = el("div", { "data-part": "clover-out", style: "margin-top:10px" });
  const dateIn = el("input", { type: "date", value: today, max: today, "data-field": "clover-date", style: "min-height:40px;font-size:15px" });
  const go = el("button", { class: "primary", "data-act": "clover-check", text: "Check", onclick: run, style: "min-height:40px" }), usd = (n) => "$" + (Math.round((n || 0) * 100) / 100).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  box.appendChild(el("div", { style: "font-weight:600;margin-bottom:4px", text: "Does the card money match Clover?" }));
  box.appendChild(el("div", { class: "muted", style: "font-size:13px;margin-bottom:10px", text: "Each shop compares the card total in its tracker with Clover's total for the day. You also get a phone alert when a day is off: tonight's totals in the evening, and yesterday's again the next morning." }));
  box.appendChild(el("div", { style: "display:flex;gap:8px;align-items:center;flex-wrap:wrap" }, [dateIn, go])); box.appendChild(out); content.appendChild(box);
  async function run() {
    go.disabled = true; go.textContent = "Asking the shops..."; out.innerHTML = "";
    let r; try { r = await api("/api/clover-check?date=" + encodeURIComponent(dateIn.value || today)); } catch (e) { out.appendChild(el("div", { style: "color:var(--red);font-size:13px", text: e.message })); go.disabled = false; go.textContent = "Check"; return; }
    go.disabled = false; go.textContent = "Check";
    r.shops.forEach((s) => {
      const color = s.state === "matches" ? "var(--green)" : s.state === "differs" ? "var(--red)" : "var(--warn)";
      const head = s.state === "matches" ? "\u2713 Matches" : s.state === "differs" ? `Off by ${usd(Math.abs(s.diff))}` : s.state === "not-connected" ? "Clover not connected yet" : s.state === "error" ? "Clover problem" : "Can't reach the shop";
      const row = el("div", { "data-part": "clover-shop", "data-state": s.state, style: "padding:10px 0;border-top:1px solid var(--line)" }, [el("div", { style: "display:flex;gap:8px;align-items:baseline;flex-wrap:wrap" }, [el("b", { text: s.name }), el("span", { style: `font-size:13px;color:${color}`, text: head })])]);
      if (s.clover) row.appendChild(el("div", { class: "muted", style: "font-size:12.5px;margin-top:4px", text: `Clover ${usd(s.clover.net)} \u00B7 tracker ${usd(s.tracker.cardTotal)} (${s.tracker.jobs} card job${s.tracker.jobs === 1 ? "" : "s"}, ${s.clover.cardCount} Clover payment${s.clover.cardCount === 1 ? "" : "s"})` }));
      if (s.error) row.appendChild(el("div", { class: "muted", style: "font-size:12.5px;margin-top:4px", text: s.error }));
      if (s.state === "not-connected") row.appendChild(el("div", { class: "muted", style: "font-size:12px;margin-top:4px", text: `Open ${s.name}'s tracker \u2192 More \u2192 Cash & Expenses \u2192 Connect.` }));
      out.appendChild(row);
    });
  }
}

// Is every shop lined up with GHL? One card for all of them. Each shop compares its own jobs with GHL (read-only); a shop that isn't connected to GHL's API can't be checked, and says so.
function renderGhlAlignment(content) {
  const box = el("div", { class: "card", "data-part": "align-card" }), out = el("div", { "data-part": "align-out", style: "margin-top:10px" });
  const KIND = { rescheduled: "no-show or cancelled here, rescheduled in GHL", "cancelled-here-live-there": "cancelled here by a person, live in GHL", "cancelled-in-ghl": "cancelled in GHL, still live here", time: "different time in GHL", "noshow-in-ghl": "no-show in GHL, still pending here" };
  const when = (iso) => (iso ? new Date(iso).toLocaleString("en-US", { timeZone: "America/New_York", weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "none");
  const go = el("button", { class: "primary", "data-act": "align-check", text: "Check every shop against GHL", onclick: run });
  box.appendChild(el("div", { style: "font-weight:600;margin-bottom:4px", text: "Is every shop lined up with GHL?" }));
  box.appendChild(el("div", { class: "muted", style: "font-size:13px;margin-bottom:10px", text: "Each shop compares its jobs with GHL's own record of the appointments and lists where they disagree: a no-show GHL moved to a new day, a cancel that never arrived, a different time. Looking changes nothing." }));
  box.appendChild(go); box.appendChild(out); content.appendChild(box);
  async function run() {
    go.disabled = true; go.textContent = "Checking every shop (up to a minute)..."; out.innerHTML = "";
    let r; try { r = await api("/api/ghl-alignment"); } catch (e) { out.appendChild(el("div", { style: "color:var(--red);font-size:13px", text: e.message })); go.disabled = false; go.textContent = "Check every shop against GHL"; return; }
    go.disabled = false; go.textContent = "Check every shop again";
    const n = (s) => r.shops.filter((x) => x.state === s).length;
    out.appendChild(el("div", { "data-part": "align-summary", style: "font-weight:600;margin-bottom:8px", text: `${r.shops.length} shop${r.shops.length === 1 ? "" : "s"}: ${n("matches")} match${n("matches") === 1 ? "es" : ""} GHL${n("differs") ? `, ${n("differs")} ${n("differs") === 1 ? "has" : "have"} differences` : ""}${n("not-connected") ? `, ${n("not-connected")} can't be checked (not connected to GHL)` : ""}${n("unreachable") ? `, ${n("unreachable")} couldn't be reached` : ""}` }));
    r.shops.forEach((s) => {
      const color = s.state === "matches" ? "var(--green)" : s.state === "differs" ? "var(--warn)" : "var(--red)";
      const head = s.state === "matches" ? `\u2713 Lined up with GHL (${s.checked} customer${s.checked === 1 ? "" : "s"} compared)` : s.state === "differs" ? `${s.total} difference${s.total === 1 ? "" : "s"} (${s.checked} customer${s.checked === 1 ? "" : "s"} compared)` : s.state === "not-connected" ? "Not connected to GHL's API: this shop cannot be compared or kept lined up" : s.error;
      const sh = el("div", { "data-part": "align-shop", "data-state": s.state, style: "padding:10px 0;border-top:1px solid var(--line)" }, [
        el("div", { style: "display:flex;gap:8px;align-items:baseline" }, [el("b", { text: s.name }), el("span", { style: `font-size:13px;color:${color}`, text: head })]),
      ]);
      if (s.state === "not-connected") sh.appendChild(el("div", { class: "muted", style: "font-size:12.5px;margin-top:4px", text: "In Railway, open this shop's service and add GHL_API_TOKEN and GHL_LOCATION_ID under Variables. Until then it only knows what GHL's messages tell it, and GHL doesn't send one when a no-show is moved." }));
      if (s.state === "differs") {
        sh.appendChild(el("div", { class: "muted", style: "font-size:12.5px;margin-top:4px", text: Object.entries(s.byKind).map(([k, c]) => `${c} ${KIND[k] || k}`).join(" \u00B7 ") }));
        s.rows.forEach((d) => sh.appendChild(el("div", { "data-part": "align-row", style: "font-size:12.5px;margin-top:6px" }, [el("div", { text: [d.customer, (d.car || "").slice(0, 44)].filter(Boolean).join(" \u00B7 ") }), el("div", { class: "muted", style: "font-size:12px", text: `Here: ${String(d.trackerStatus).replace("_", "-")}, ${when(d.trackerDate)}  \u2192  GHL: ${String(d.ghlStatus || "?").toLowerCase()}, ${when(d.ghlDate)}` })])));
        if (s.total > s.rows.length) sh.appendChild(el("div", { class: "muted", style: "font-size:12px;margin-top:6px", text: `...and ${s.total - s.rows.length} more. Open ${s.name} \u2192 Cleanup \u2192 Compare with GHL for the whole list.` }));
        const fix = el("button", { class: "ghost", "data-act": "align-fix", style: "margin-top:8px", text: `Run ${s.name}'s GHL check now`, onclick: async () => { fix.disabled = true; fix.textContent = "Fixing..."; try { await api("/api/ghl-heal", { method: "POST", body: JSON.stringify({ locationId: s.id }) }); } catch (e) { fix.textContent = e.message; return; } run(); } });
        sh.appendChild(fix); sh.appendChild(el("div", { class: "muted", style: "font-size:11.5px;margin-top:4px", text: "That moves rescheduled no-shows and fixes times. A cancel or a person's decision is made in that shop's Cleanup tab." }));
      }
      if (s.state === "matches" || s.state === "differs") sh.appendChild(el("div", { class: "muted", "data-part": "align-auto", style: "font-size:11.5px;margin-top:4px" + (s.everyMinutes > 0 ? "" : ";color:var(--warn)"), text: s.everyMinutes > 0 ? `It also checks by itself every ${s.everyMinutes} minutes${s.lastAutomatic ? ` (last: ${when(s.lastAutomatic)})` : ""}.` : "The automatic check is switched off on this shop (GHL_CHECK_MINUTES is 0)." }));
      out.appendChild(sh);
    });
  }
}

// The "why are prices missing" card at the top of Cleanup: per location, how many jobs with a rep have no price and why, and whether that shop's live link to GHL is connected.
async function renderPriceHealth(content) {
  const card = el("div", { class: "card", "data-part": "price-health" });
  content.appendChild(card);
  let r; try { r = await api("/api/combined/price-health"); } catch (e) { return; }
  const total = r.locations.reduce((t, l) => t + (l.ok ? l.total : 0), 0), unlinked = r.locations.filter((l) => l.ok && !l.configured);
  card.appendChild(el("div", { style: "font-weight:700;margin-bottom:4px;" + (total || unlinked.length ? "color:var(--warn)" : "color:var(--green)"), "data-part": "price-headline", text: total ? `${total} job${total === 1 ? "" : "s"} with a rep and no price across your locations` : "\u2713 Every job with a rep has a price" }));
  r.locations.forEach((l) => {
    const row = el("div", { "data-part": "price-location", style: "border-top:1px solid var(--border);padding:8px 0" });
    if (!l.ok) { row.appendChild(el("div", { style: "font-weight:600", text: l.name })); row.appendChild(el("div", { class: "muted", style: "font-size:12px", text: l.old ? "Needs the latest tracker update before it can report this." : (l.error || "Couldn't be reached") })); card.appendChild(row); return; }
    row.appendChild(el("div", { class: "row", style: "align-items:baseline;gap:8px" }, [el("div", { style: "font-weight:600;flex:1", text: l.name }), el("div", { style: "font-size:13px", text: l.total ? `${l.total} without a price (${l.upcoming} upcoming)` : "all priced" })]));
    if (l.none) row.appendChild(el("div", { class: "muted", style: "font-size:12px", text: `${l.none}: no price is written in any title it has received` }));
    if (l.unsure) row.appendChild(el("div", { class: "muted", style: "font-size:12px", text: `${l.unsure}: a number is written but it can't be told to be the price` }));
    row.appendChild(el("div", { "data-part": l.configured ? "ghl-linked" : "ghl-unlinked", style: "font-size:12px;" + (l.configured ? "color:var(--green)" : "color:var(--warn);font-weight:600"), text: l.configured ? `Live link to GHL: connected${l.lastRunAt ? ", last check " + formatDateTime(l.lastRunAt) : ""}` : "Live link to GHL: NOT SET UP. A price typed into the title in GHL after the booking can never reach this shop. Add GHL_API_TOKEN and GHL_LOCATION_ID in that shop's Railway Variables." }));
    if (l.examples && l.examples.length) {
      const list = el("div", { style: "display:none;margin-top:4px" }), toggle = el("button", { class: "ghost", "data-act": "price-toggle", style: "font-size:11.5px;padding:3px 9px;margin-top:6px", text: "Show these jobs", onclick: () => { const open = list.style.display !== "none"; list.style.display = open ? "none" : ""; toggle.textContent = open ? "Show these jobs" : "Hide these jobs"; } });
      l.examples.forEach((x) => list.appendChild(el("div", { "data-part": "price-row", style: "padding:6px 0;border-top:0.5px solid var(--border)" }, [el("div", { style: "font-size:12.5px;word-break:break-word", text: x.car || "(no title)" }), el("div", { class: "muted", style: "font-size:11px", text: `${formatDateTime(x.date)} \u00B7 ${x.repName || "no rep"} \u00B7 ${x.kind === "unsure" ? "a number is written, can't tell if it's the price" : "no price written"}` })])));
      row.appendChild(toggle); row.appendChild(list);
    }
    card.appendChild(row);
  });
}
let cleanupTab = "Online bookings";
async function renderCleanup(content) {
  renderGhlAlignment(content);
  renderCloverCheck(content);
  renderPriceHealth(content);
  const body = el("div");
  // Suspected reschedules (a booking whose customer already has an earlier unfinished one for the same car) and the
  // ones already left out. The button works at that booking's own location.
  let pendingMsg = null;
  async function flip(c, fields, okText, ask) {
    if (ask && !confirm(ask)) return;
    const key = Object.keys(fields)[0];
    try {
      const res = await api("/api/combined/job-edit", { method: "POST", body: JSON.stringify({ locationId: c.locationId, saleId: c.saleId, ...fields }) });
      pendingMsg = (!res.applied || !res.applied.includes(key))
        ? { ok: false, text: `${c.locationName} needs the latest tracker update before this can be used there.` }
        : { ok: true, text: okText };
    } catch (e) { pendingMsg = { ok: false, text: e.message || "Couldn't change that." }; }
    load();
  }
  // Merge two bookings of the same customer into one job (the earlier one is kept). Can't be undone from here.
  async function mergeCand(c) {
    if (!confirm(`Merge these into ONE job?\n\nKept: the EARLIER job (${c.earlier.car}, ${formatDateTime(c.earlier.date)}), with its original closing time, rep and history, moved to the new appointment day.\nRemoved: the newer duplicate shown here.\n\nThis can't be undone from the app. Edit History at ${c.locationName} records it.`)) return;
    try {
      await api("/api/combined/job-merge", { method: "POST", body: JSON.stringify({ locationId: c.locationId, saleId: c.saleId, earlierId: c.earlier.id }) });
      pendingMsg = { ok: true, text: "Merged into one job. It keeps its original closing time." };
    } catch (e) { pendingMsg = { ok: false, text: e.message || "Couldn't merge these." }; }
    load();
  }
  function renderRescheduleSections(data) {
    const cands = data.possibleReschedules || [], left = data.leftOut || [], merged = data.recentMerges || [];
    if (cands.length > 0) {
      body.appendChild(el("div", { class: "card", style: "border-color:var(--amber)" }, [
        el("div", { class: "muted", style: "margin-bottom:6px", text: `LOOKS LIKE A RESCHEDULE: counted as a new close (${cands.length})` }),
        el("div", { class: "muted", style: "font-size:11.5px;margin-bottom:4px", text: "Each booking below belongs to a customer who already had an earlier, unfinished booking for the same car. That usually means a reschedule that got counted as a new sale. Choose what's true:" }),
        el("div", { class: "muted", style: "font-size:11.5px;margin-bottom:8px;line-height:1.5" }, [
          el("div", { text: "• Reschedule: don't count: keeps both jobs, takes the new one off closing activity. The rep is still paid when the client shows up." }),
          el("div", { text: "• Merge into one job: combines the two into the earlier job, which keeps its original closing time." }),
          el("div", { text: "• Not a reschedule: it's a real new sale. Stop suggesting it." }),
        ]),
        ...cands.map((c) => el("div", { style: "padding:8px 0;border-top:0.5px solid var(--border)" }, [
          el("div", { class: "row", style: "align-items:flex-start" }, [
            el("div", {}, [
              el("div", { style: "font-weight:500", text: c.car }),
              el("div", { class: "muted", style: "font-size:11.5px", text: `${c.repName}${c.customerName ? " · " + c.customerName : ""} · ${c.locationName}` }),
              el("div", { class: "muted", style: "font-size:11.5px", text: `NEW, counted as a close: closed ${formatDateTime(c.closedAt)} · car scheduled ${formatDateTime(c.date)}` }),
              el("div", { style: "font-size:11.5px;color:var(--amber)", text: `EARLIER, same customer and car: ${c.earlier.car} · ${formatDateTime(c.earlier.date)} · ${c.earlier.status}` }),
            ]),
            el("div", { class: "mono", style: "color:var(--amber)", text: money(c.basePrice) }),
          ]),
          el("div", { style: "display:flex;gap:8px;margin-top:6px;flex-wrap:wrap" }, [
            el("button", { class: "primary", style: "font-size:12px;padding:6px 12px", text: "↻ Reschedule: don't count", onclick: () => flip(c, { isReschedule: true }, "Left out of closing activity. It's still paid when the client shows up.", "Mark this as a reschedule?\n\nIt will be left out of the closing numbers (the Audit tab, the leaderboard, Combined and Statistics), because it's the same deal moved to a new day, not a new sale.\n\nBoth jobs stay. It stays fully in Payroll: the rep is still paid commission when the client shows up. You can undo this any time.") }),
            c.canMerge === false ? null : el("button", { class: "ghost", style: "font-size:12px", text: "Merge into one job", onclick: () => mergeCand(c) }),
            el("button", { class: "ghost", style: "font-size:12px", text: "Not a reschedule", onclick: () => flip(c, { rescheduleDismissed: true }, "Kept as a real new close. It won't be suggested again.", "Keep this as a real new close? It won't be suggested again.") }),
          ]),
          c.canMerge === false ? el("div", { class: "muted", style: "font-size:11px;margin-top:4px", text: "This one has already arrived or been paid, so it can't be merged. Use the first button." }) : null,
        ])),
      ]));
    }
    if (left.length > 0) {
      const n = left.length;
      const list = el("div", { style: "display:none;margin-top:6px" }, left.map((c) => el("div", { class: "row", style: "padding:6px 0;border-top:0.5px solid var(--border);align-items:flex-start" }, [
        el("div", {}, [
          el("div", { text: c.car }),
          el("div", { class: "muted", style: "font-size:11px", text: `${c.repName}${c.customerName ? " · " + c.customerName : ""} · ${c.locationName} · closed ${formatDateTime(c.closedAt)}${c.auto ? " · flagged automatically (" + autoWhy(c) + ")" : ""}` }),
        ]),
        el("div", { style: "text-align:right" }, [
          el("div", { class: "mono", style: "color:var(--amber)", text: money(c.basePrice) }),
          el("button", { class: "ghost", style: "font-size:11px;padding:3px 9px;margin-top:4px", text: "Count as a close", onclick: () => flip(c, { isReschedule: false }, "Counted as a close again.") }),
        ]),
      ])));
      const label = (open) => `${open ? "▾" : "▸"} ↻ ${n} rescheduled booking${n !== 1 ? "s" : ""} left out of closing activity (still paid when the client shows)`;
      const toggle = el("button", { class: "ghost", style: "width:100%;text-align:left;font-size:12px;color:var(--amber)", text: label(false), onclick: () => {
        const open = list.style.display !== "none";
        list.style.display = open ? "none" : "block";
        toggle.textContent = label(!open);
      } });
      body.appendChild(el("div", { class: "card" }, [toggle, list]));
    }
    if (merged.length > 0) {
      const n = merged.length;
      const list = el("div", { style: "display:none;margin-top:6px" }, [
        el("div", { class: "muted", style: "font-size:11px;margin-bottom:4px", text: "A merge keeps the older job (with its original closing time) and removes the newer duplicate. This list is just a record." },),
        ...merged.map((m) => el("div", { style: "padding:6px 0;border-top:0.5px solid var(--border)" }, [
          el("div", { style: "font-size:12.5px", text: `${m.car || "(job)"}${m.customerName ? " · " + m.customerName : ""} · ${m.locationName}` }),
          el("div", { class: "muted", style: "font-size:11px", text: `Moved from ${m.fromDate} to ${m.toDate} · merged ${formatDateTime(m.mergedAt)} by ${m.actor || "unknown"}` }),
        ])),
      ]);
      const label = (open) => `${open ? "▾" : "▸"} ${n} job${n !== 1 ? "s" : ""} merged in the last 2 weeks`;
      const toggle = el("button", { class: "ghost", style: "width:100%;text-align:left;font-size:12px", text: label(false), onclick: () => {
        const open = list.style.display !== "none";
        list.style.display = open ? "none" : "block";
        toggle.textContent = label(!open);
      } });
      body.appendChild(el("div", { class: "card" }, [toggle, list]));
    }
  }

  let latestCleanupRequestId = 0;
  async function load() {
    const thisRequestId = ++latestCleanupRequestId;
    const data = await api("/api/combined/cleanup-list");
    if (thisRequestId !== latestCleanupRequestId) return;
    body.innerHTML = "";
    if (pendingMsg) { body.appendChild(el("div", { class: "notice " + (pendingMsg.ok ? "ok" : "err"), text: pendingMsg.text })); pendingMsg = null; }
    if (data.errors.length > 0) {
      body.appendChild(el("div", { class: "card", style: "border-color:var(--red)" }, [
        el("div", { style: "color:var(--red);font-size:12.5px", text: `Couldn't reach: ${data.errors.map((e) => `${e.locationName} (${e.error})`).join(", ")}` }),
      ]));
    }
    renderRescheduleSections(data);
    if (data.jobs.length === 0) { body.appendChild(el("div", { class: "muted", text: "Nothing needs cleanup across any location." })); return; }
    // One long list is split by what each job needs. A job missing two things shows in both sections, each with only that section's controls.
    const fixCall = async (j, fix, notice) => {
      try { await api("/api/combined/cleanup-fix", { method: "POST", body: JSON.stringify({ locationId: j.locationId, saleId: j.id, ...fix }) }); load(); }
      catch (e) { if (notice) { notice.textContent = e.message; notice.style.color = "var(--red)"; } }
    };
    const head = (j, why, extra) => [
      el("div", { class: "row", style: "margin-bottom:8px" }, [
        el("div", {}, [
          el("div", { style: "font-weight:500", text: j.car }),
          el("div", { class: "muted", style: "font-size:12px", text: `${formatDateTime(j.date)}${j.customerName ? " · " + j.customerName : ""}` }),
        ]),
        el("span", { class: "pill", text: j.locationName }),
      ]),
      el("div", { class: "muted", style: "font-size:11.5px;margin-bottom:8px", text: why }),
      extra || null,
    ];
    const staffOf = (j) => ((data.staff || {})[j.locationId] || []);
    const repsOf = (j) => ((data.reps || {})[j.locationId] || []);
    // Each kind of fix is its own clickable tab along the top; an online booking only ever shows in the Online bookings tab, price or not.
    const tabs = [];
    const section = (title, sub, jobs, rowFn) => tabs.push({ title, sub, jobs, rowFn });
    const notOnline = data.jobs.filter((j) => !j.isOnlineBooking);
    // ---- Online bookings (all of them, with or without a price) ----
    section("Online bookings", "Booked online, so no rep. Fill in a missing price or service here.", data.jobs.filter((j) => j.isOnlineBooking), (j) => {
      const notice = el("span", { class: "muted", style: "font-size:11px" });
      const priceInput = el("input", { type: "number", placeholder: "Base price", value: j.basePrice || j.titlePrice || "", style: `max-width:110px;${j.missingPrice ? "" : "display:none"}` });
      const sel = el("select", { style: `max-width:150px;${j.missingService ? "" : "display:none"}` }, [el("option", { value: "", text: "Service..." }), ...["Window Tint", "Ceramic Coating", "PPF"].map((v) => el("option", { value: v, text: v }))]);
      const save = el("button", { class: "primary", style: `font-size:12px;padding:6px 12px;${j.missingPrice || j.missingService ? "" : "display:none"}`, onclick: () => { const fix = {}; if (j.missingPrice && priceInput.value) fix.basePrice = priceInput.value; if (j.missingService && sel.value) fix.baseService = sel.value; if (!Object.keys(fix).length) { notice.textContent = "Nothing to save."; notice.style.color = "var(--red)"; return; } fixCall(j, fix, notice); }, text: "Save" });
      return el("div", { class: "card" }, [...head(j, [j.missingPrice ? "Missing price" : null, j.missingService ? "Missing service" : null].filter(Boolean).join(" · ") || "Online booking", null), el("div", { style: "display:flex;gap:8px;flex-wrap:wrap;align-items:center" }, [priceInput, sel, save, notice])]);
    });
    // ---- Price needed ----
    section("Price needed", "Nothing in the title gave a price. Type it and save.", notOnline.filter((j) => j.missingPrice), (j) => {
      const priceInput = el("input", { type: "number", placeholder: "Base price", value: j.basePrice || j.titlePrice || "", style: "max-width:110px" });
      const notice = el("span", { class: "muted", style: "font-size:11px" });
      const save = el("button", { class: "primary", style: "font-size:12px;padding:6px 12px", onclick: () => { if (!priceInput.value) { notice.textContent = "Type a price."; notice.style.color = "var(--red)"; return; } fixCall(j, { basePrice: priceInput.value }, notice); }, text: "Save" });
      return el("div", { class: "card" }, [...head(j, j.titlePrice ? `The title says $${Number(j.titlePrice).toFixed(2)}. It's filled in, so you can just save.` : "Missing price", null), el("div", { style: "display:flex;gap:8px;flex-wrap:wrap;align-items:center" }, [priceInput, save, notice])]);
    });
    // ---- Rep / tech needed ----
    section("Rep or tech needed", "Pick the sales rep, or mark it a walk-in (and pick who closed it), or an online booking.", notOnline.filter((j) => j.missingRep), (j) => {
      const notice = el("span", { class: "muted", style: "font-size:11px" });
      const repSel = el("select", { style: "max-width:170px" }, [el("option", { value: "", text: "Sales rep..." }), ...repsOf(j).map((r) => el("option", { value: r.id, text: r.name }))]);
      const repBtn = el("button", { class: "primary", style: "font-size:12px;padding:6px 12px", onclick: () => { if (!repSel.value) { notice.textContent = "Pick a rep."; notice.style.color = "var(--red)"; return; } fixCall(j, { salesRepId: repSel.value }, notice); }, text: "Assign rep" });
      const wiSel = el("select", { style: "max-width:190px" }, [el("option", { value: "", text: `Walk-in closed by (${j.locationName})...` }), ...staffOf(j).map((p) => el("option", { value: p.type + ":" + p.id, text: p.name + (p.type === "manager" ? " (manager)" : "") }))]);
      const wiBtn = el("button", { class: "ghost", style: "font-size:12px", onclick: () => { if (!wiSel.value) { notice.textContent = "Pick who closed the walk-in first."; notice.style.color = "var(--red)"; return; } const [t, id] = wiSel.value.split(":"); fixCall(j, { walkInClosedByType: t, walkInClosedById: id }, notice); }, text: "Mark walk-in" });
      const onBtn = el("button", { class: "ghost", style: "font-size:12px", onclick: () => fixCall(j, { isOnlineBooking: true }, notice), text: "Mark online booking" });
      return el("div", { class: "card" }, [...head(j, "No sales rep, walk-in or online-booking flag", null),
        el("div", { style: "display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:8px" }, [repSel, repBtn]),
        el("div", { style: "display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:8px" }, [wiSel, wiBtn]),
        el("div", { style: "display:flex;gap:8px;flex-wrap:wrap;align-items:center" }, [onBtn, notice])]);
    });
    // ---- Walk-ins with nobody picked ----
    section("Walk-in: who closed it?", "Already marked walk-in, but no one at the shop is picked as the closer.", notOnline.filter((j) => j.missingCloser && !j.missingRep), (j) => {
      const notice = el("span", { class: "muted", style: "font-size:11px" });
      const wiSel = el("select", { style: "max-width:220px" }, [el("option", { value: "", text: `Closed by (${j.locationName})...` }), ...staffOf(j).map((p) => el("option", { value: p.type + ":" + p.id, text: p.name + (p.type === "manager" ? " (manager)" : "") }))]);
      const save = el("button", { class: "primary", style: "font-size:12px;padding:6px 12px", onclick: () => { if (!wiSel.value) { notice.textContent = "Pick a name."; notice.style.color = "var(--red)"; return; } const [t, id] = wiSel.value.split(":"); fixCall(j, { walkInClosedByType: t, walkInClosedById: id }, notice); }, text: "Save" });
      return el("div", { class: "card" }, [...head(j, "Walk-in with no closer", null), el("div", { style: "display:flex;gap:8px;flex-wrap:wrap;align-items:center" }, [wiSel, save, notice])]);
    });
    // ---- Service needed ----
    section("Service needed", "Tint, coating or PPF.", notOnline.filter((j) => j.missingService), (j) => {
      const notice = el("span", { class: "muted", style: "font-size:11px" });
      const sel = el("select", { style: "max-width:150px" }, [el("option", { value: "", text: "Service..." }), ...["Window Tint", "Ceramic Coating", "PPF"].map((v) => el("option", { value: v, text: v }))]);
      const save = el("button", { class: "primary", style: "font-size:12px;padding:6px 12px", onclick: () => { if (!sel.value) { notice.textContent = "Pick a service."; notice.style.color = "var(--red)"; return; } fixCall(j, { baseService: sel.value }, notice); }, text: "Save" });
      return el("div", { class: "card" }, [...head(j, "Missing service", null), el("div", { style: "display:flex;gap:8px;flex-wrap:wrap;align-items:center" }, [sel, save, notice])]);
    });
    if (!tabs.some((t) => t.title === cleanupTab)) cleanupTab = (tabs.find((t) => t.jobs.length) || tabs[0]).title;
    const bar = el("div", { style: "display:flex;gap:6px;flex-wrap:wrap;margin:0 0 12px" });
    tabs.forEach((t) => bar.appendChild(el("button", { class: t.title === cleanupTab ? "primary" : "ghost", style: "font-size:12.5px;padding:7px 12px", onclick: () => { cleanupTab = t.title; load(); }, text: `${t.title} (${t.jobs.length})` })));
    body.appendChild(bar);
    const cur = tabs.find((t) => t.title === cleanupTab);
    body.appendChild(el("div", { class: "muted", style: "font-size:11.5px;margin-bottom:8px", text: cur.sub }));
    if (!cur.jobs.length) body.appendChild(el("div", { class: "muted", text: "Nothing here." }));
    cur.jobs.forEach((j) => body.appendChild(cur.rowFn(j)));
  }
  content.appendChild(el("div", { class: "muted", style: "margin-bottom:14px", text: "Every job across every location missing a price, service, or sales rep / walk-in flag. Fixing one here applies directly to that location's own tracker, just like fixing it there. Prices are filled in by themselves from the title (like $644-$50), even for jobs already done, so a job only shows up here for a price when its title has none." }));
  content.appendChild(body);
  await load();
}

// Today's calendar date in Eastern time. The shops run on Eastern, but toISOString() is UTC,
// which rolls over to "tomorrow" around 8pm Eastern - so a picker built on it opened the Day
// view on an empty future date every evening.
// Why a booking was flagged as a reschedule automatically (the shop says which rule did it).
function autoWhy(c) {
  if (c.autoReason === "rebooked-right-after") return "re-booked right after the earlier booking ended. It keeps its original close time";
  if (c.autoReason === "rebooked-after-miss") return "re-booked after a missed appointment. It keeps its original close time";
  if (c.autoReason === "second-appointment") return "a second appointment for the same car while the first is still booked. The first one carries the close";
  if (c.autoReason === "same-day-rebook") return "a same-day re-booking of a no-show";
  return "the title says rescheduled";
}
function easternToday() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

// Pay periods are 14 days, Thursday through Wednesday, repeating every two weeks - the same
// schedule the shops' own Payroll uses. It's anchored on a Wednesday that ENDS a period (Aug 26,
// 2026), so Sep 24 - Oct 7 is followed by Oct 8 - Oct 21, then Oct 22 - Nov 4, and so on. A
// period rolls over at the end of its last day, Eastern time.
const PAY_PERIOD_END_ANCHOR = "2026-08-26";
const DAY_MS = 86400000;
const noonMs = (ymd) => Date.parse(ymd + "T12:00:00Z"); // noon sidesteps any day-boundary or DST ambiguity
const toYmd = (ms) => new Date(ms).toISOString().slice(0, 10);
function shiftYmd(ymd, days) { return toYmd(noonMs(ymd) + days * DAY_MS); }
function payPeriodEndFor(ymd) {
  const daysFromAnchor = Math.round((noonMs(ymd) - noonMs(PAY_PERIOD_END_ANCHOR)) / DAY_MS);
  return shiftYmd(PAY_PERIOD_END_ANCHOR, Math.ceil(daysFromAnchor / 14) * 14);
}
const MONTH_ABBR = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function prettyRange(startYmd, endYmd) {
  const fmt = (ymd, withYear) => { const [y, m, d] = ymd.split("-").map(Number); return `${MONTH_ABBR[m - 1]} ${d}${withYear ? `, ${y}` : ""}`; };
  return startYmd.slice(0, 4) === endYmd.slice(0, 4) ? `${fmt(startYmd)} – ${fmt(endYmd, true)}` : `${fmt(startYmd, true)} – ${fmt(endYmd, true)}`;
}

function renderSimplePeriodPicker(onChange, initialPeriod = "payperiod") {
  let period = initialPeriod;
  const today = easternToday();
  let payEnd = payPeriodEndFor(today);
  const dayInput = el("input", { type: "date", value: today, style: "display:none" });
  const weekInput = el("input", { type: "date", value: today, style: "display:none" });
  const monthInput = el("input", { type: "month", value: today.slice(0, 7), style: "display:none" });
  const yearInput = el("input", { type: "number", value: today.slice(0, 4), style: "display:none;max-width:100px" });

  // Pay period: the period containing today, with back/forward arrows (never past the current one).
  const payLabel = el("span", { style: "font-size:13px;flex:1;text-align:center" });
  const payPrev = el("button", { class: "ghost", text: "◀", "aria-label": "Previous pay period" });
  const payNext = el("button", { class: "ghost", text: "▶", "aria-label": "Next pay period" });
  const payWrap = el("div", { style: "display:flex;gap:8px;align-items:center" }, [payPrev, payLabel, payNext]);
  function renderPayLabel() {
    const currentEnd = payPeriodEndFor(easternToday());
    payLabel.textContent = prettyRange(shiftYmd(payEnd, -13), payEnd) + (payEnd === currentEnd ? " · current" : "");
    payNext.disabled = payEnd >= currentEnd;
  }
  renderPayLabel();

  // Custom starts out on the current pay period so it opens on something meaningful.
  const customStart = el("input", { type: "date", value: shiftYmd(payEnd, -13), style: "max-width:150px" });
  const customEnd = el("input", { type: "date", value: payEnd, style: "max-width:150px" });
  const customWrap = el("div", { style: "display:none;gap:8px;align-items:center;flex-wrap:wrap" }, [
    el("span", { class: "muted", style: "font-size:12px", text: "From" }), customStart, el("span", { class: "muted", style: "font-size:12px", text: "to" }), customEnd,
  ]);
  const customNotice = el("div", { class: "muted", style: "display:none;font-size:12px;margin-top:6px" });

  function currentParams() {
    if (period === "payperiod") return { period: "payperiod", date: payEnd };
    if (period === "day") return { period, date: dayInput.value };
    if (period === "week") return { period, date: weekInput.value };
    if (period === "year") return { period, date: `${yearInput.value}-01-01` };
    if (period === "custom") return { period, startDate: customStart.value, endDate: customEnd.value };
    return { period: "month", month: monthInput.value };
  }
  function fire() { onChange(currentParams()); }

  // A custom range is checked before it's sent: a backwards or half-empty range used to come
  // back as a blank "No sales rep activity" with no clue why.
  function fireCustom() {
    const problem = !customStart.value || !customEnd.value ? "Pick both dates." : customStart.value > customEnd.value ? "The end date is before the start date." : null;
    customNotice.style.display = "";
    customNotice.textContent = problem || `Showing ${prettyRange(customStart.value, customEnd.value)}`;
    customNotice.style.color = problem ? "var(--red)" : "var(--muted)";
    if (!problem) fire();
  }

  function showFor(p) {
    dayInput.style.display = p === "day" ? "" : "none";
    weekInput.style.display = p === "week" ? "" : "none";
    monthInput.style.display = p === "month" ? "" : "none";
    yearInput.style.display = p === "year" ? "" : "none";
    payWrap.style.display = p === "payperiod" ? "flex" : "none";
    customWrap.style.display = p === "custom" ? "flex" : "none";
    customNotice.style.display = p === "custom" ? "" : "none";
  }
  const tabs = el("div", { style: "display:flex;gap:6px;margin-bottom:8px;flex-wrap:wrap" });
  [["payperiod", "Pay period"], ["day", "Day"], ["week", "Week"], ["month", "Month"], ["year", "Year"], ["custom", "Custom"]].forEach(([p, label]) => {
    const btn = el("button", { class: "tab-btn" + (p === period ? " active" : ""), text: label });
    btn.addEventListener("click", () => {
      period = p;
      Array.from(tabs.children).forEach((c) => c.classList.remove("active"));
      showFor(p);
      btn.classList.add("active");
      if (p === "payperiod") renderPayLabel();
      if (p === "custom") fireCustom(); else fire(); // Custom now loads straight away too, instead of waiting for a date change
    });
    tabs.appendChild(btn);
  });
  payPrev.addEventListener("click", () => { payEnd = shiftYmd(payEnd, -14); renderPayLabel(); fire(); });
  payNext.addEventListener("click", () => { if (payEnd < payPeriodEndFor(easternToday())) { payEnd = shiftYmd(payEnd, 14); renderPayLabel(); fire(); } });
  [dayInput, weekInput, monthInput, yearInput].forEach((inp) => inp.addEventListener("change", fire));
  [customStart, customEnd].forEach((inp) => inp.addEventListener("change", () => { if (period === "custom") fireCustom(); }));
  const wrap = el("div", { class: "field", style: "max-width:400px" }, [
    el("label", { text: "Time period" }), tabs, dayInput, weekInput, monthInput, yearInput, payWrap, customWrap, customNotice,
  ]);
  showFor(period);
  return { el: wrap, getParams: currentParams };
}

// Deals CLOSED and cars ARRIVED are two genuinely different questions, so Combined shows both
// side by side, exactly like the leaderboard: what a rep closed in the period (by close date, no
// matter what day the car comes in) and what actually arrived in the period (by appointment
// date - the cars that earn real commission, matching each shop's own Payroll).
function renderGoalProgress(rep, goal) {
  if (!goal) return null;
  // Closes and value goals count deals actually closed in the period; commission goals count
  // real commission from cars that showed.
  const current = goal.metric === "commission" ? rep.actualCommission : goal.metric === "value" ? rep.closing.value : rep.closing.count;
  const pct = Math.min(100, Math.round((current / goal.target) * 100));
  const displayCurrent = goal.metric === "closes" ? current : money(current);
  const displayTarget = goal.metric === "closes" ? goal.target : money(goal.target);
  return el("div", { style: "margin-top:8px;padding-top:8px;border-top:0.5px solid var(--border)" }, [
    el("div", { class: "row", style: "margin-bottom:4px" }, [
      el("span", { class: "muted", style: "font-size:11px", text: `${goal.cadence === "week" ? "Weekly" : "Monthly"} goal` }),
      el("span", { class: "muted", style: "font-size:11px", text: `${displayCurrent} / ${displayTarget}` }),
    ]),
    el("div", { style: "background:var(--panel);border-radius:6px;height:10px;overflow:hidden" }, [
      el("div", { style: `background:${pct >= 100 ? "var(--green)" : "var(--cyan)"};height:100%;width:${pct}%` }),
    ]),
  ]);
}

function renderRepCard(rep, showLocationBreakdown, goal) {
  const detailWrap = el("div", { style: "display:none;margin-top:10px" });
  const sectionLabel = (text, extra) => el("div", { class: "muted", style: `font-size:10.5px;font-weight:600;margin:8px 0 4px;${extra || ""}`, text });
  function buildDetail() {
    detailWrap.innerHTML = "";
    if (showLocationBreakdown && rep.closing.closes.length > 0) {
      const byLoc = {};
      rep.closing.closes.forEach((c) => { const l = (byLoc[c.locationName] = byLoc[c.locationName] || { count: 0, value: 0 }); l.count += 1; l.value += c.basePrice; });
      detailWrap.appendChild(sectionLabel("CLOSED BY LOCATION"));
      Object.entries(byLoc).forEach(([name, l]) => detailWrap.appendChild(el("div", { class: "row", style: "font-size:12px;margin-bottom:3px" }, [
        el("span", { text: `${name} — ${l.count} closed` }), el("span", { class: "mono", text: money(l.value) }),
      ])));
    }
    if (showLocationBreakdown && rep.byLocation.length > 0) {
      detailWrap.appendChild(sectionLabel("APPOINTMENTS BY LOCATION"));
      rep.byLocation.forEach((l) => detailWrap.appendChild(el("div", { class: "row", style: "font-size:12px;margin-bottom:3px" }, [
        el("span", { text: `${l.locationName} — ${l.closeCount} appointment${l.closeCount !== 1 ? "s" : ""}, ${l.arrivedCount} arrived` }),
        el("span", { class: "mono", text: money(l.closedValue) }),
      ])));
    }
    const services = Object.entries(rep.byService || {});
    if (services.length > 0) {
      detailWrap.appendChild(sectionLabel("BY SERVICE"));
      services.forEach(([svc, count]) => detailWrap.appendChild(el("div", { class: "row", style: "font-size:12px;margin-bottom:3px" }, [
        el("span", { text: svc }), el("span", { class: "mono", text: count }),
      ])));
    }
    if (rep.byDayOfWeek) {
      detailWrap.appendChild(sectionLabel("BY DAY OF WEEK"));
      const maxCount = Math.max(1, ...rep.byDayOfWeek.map((d) => d.count));
      rep.byDayOfWeek.forEach((d) => {
        detailWrap.appendChild(el("div", { style: "display:flex;align-items:center;gap:8px;margin-bottom:2px" }, [
          el("span", { class: "muted", style: "font-size:11px;width:70px", text: d.day.slice(0, 3) }),
          el("div", { style: "flex:1;background:var(--panel);border-radius:4px;height:12px;position:relative" }, [
            el("div", { style: `background:var(--cyan);height:100%;border-radius:4px;width:${(d.count / maxCount) * 100}%` }),
          ]),
          el("span", { class: "mono", style: "font-size:11px;width:20px;text-align:right", text: d.count }),
        ]));
      });
    }
    if (rep.possibleDuplicates && rep.possibleDuplicates.length > 0) {
      detailWrap.appendChild(sectionLabel("⚠ POSSIBLE DUPLICATES", "color:var(--red)"));
      rep.possibleDuplicates.forEach((dup) => {
        detailWrap.appendChild(el("div", { style: "font-size:11.5px;margin-bottom:6px;color:var(--red)" }, [
          el("div", { text: dup.customerName }),
          ...dup.entries.map((e) => el("div", { class: "muted", style: "font-size:10.5px;margin-left:8px", text: `${e.locationName} — ${e.car} — ${money(e.basePrice)} — ${formatDateTime(e.date)}` })),
        ]));
      });
    }
    const statusColorFor = (st) => (st === "arrived" ? "var(--green)" : st === "no_show" ? "var(--red)" : "var(--sub)");

    // Every deal closed in the period, with when it was closed and when the car comes in.
    detailWrap.appendChild(sectionLabel(`CLOSED IN THIS PERIOD (${rep.closing.closes.length})`));
    if (rep.closing.closes.length === 0) detailWrap.appendChild(el("div", { class: "muted", style: "font-size:11.5px", text: "Nothing closed in this period." }));
    rep.closing.closes.forEach((c) => {
      const commText = c.status === "arrived" ? `+${money(c.commissionAmount)} earned` : `${money(c.commissionAmount)} if it shows`;
      detailWrap.appendChild(el("div", { style: "margin-bottom:6px" }, [
        el("div", { class: "row", style: "font-size:11.5px" }, [
          el("div", {}, [el("span", { text: c.car }), showLocationBreakdown ? el("span", { class: "muted", text: ` · ${c.locationName}` }) : null]),
          el("div", { style: "text-align:right" }, [
            el("span", { class: "mono", text: money(c.basePrice) }),
            el("span", { style: `color:${statusColorFor(c.status)};margin-left:6px;font-size:10px`, text: c.status }),
          ]),
        ]),
        el("div", { class: "muted", style: "font-size:10.5px", text: `Closed ${formatDateTime(c.closedAt)} · ${c.duringHours ? "in-hours" : "after-hours"} · car scheduled ${formatDateTime(c.date)} · ${commText}` }),
      ]));
    });

    // Every appointment landing in the period - the arrivals are what earn real commission.
    detailWrap.appendChild(sectionLabel(`APPOINTMENTS IN THIS PERIOD (${rep.closes.length})`));
    if (rep.closes.length === 0) detailWrap.appendChild(el("div", { class: "muted", style: "font-size:11.5px", text: "No appointments in this period." }));
    rep.closes.forEach((c) => {
      detailWrap.appendChild(el("div", { class: "row", style: "font-size:11.5px;margin-bottom:3px" }, [
        el("div", {}, [
          el("span", { text: c.car }),
          showLocationBreakdown ? el("span", { class: "muted", text: ` · ${c.locationName}` }) : null,
          c.isReschedule ? el("span", { style: "color:var(--amber);font-size:10px;margin-left:6px", text: "↻ reschedule" }) : null,
        ]),
        el("div", { style: "text-align:right" }, [
          el("span", { class: "mono", text: money(c.basePrice) }),
          el("span", { style: `color:${statusColorFor(c.status)};margin-left:6px;font-size:10px`, text: c.status }),
          c.status === "arrived" ? el("span", { class: "mono", style: "color:var(--green);margin-left:6px;font-size:10.5px", text: `+${money(c.commissionAmount)}` }) : null,
        ]),
      ]));
    });
  }
  buildDetail();
  const toggleBtn = el("button", { class: "ghost", style: "width:100%;text-align:left;font-size:12px;margin-top:6px", onclick: () => {
    const showing = detailWrap.style.display !== "none";
    detailWrap.style.display = showing ? "none" : "block";
    toggleBtn.textContent = showing ? "▸ See full breakdown" : "▾ Hide breakdown";
  } }, [el("span", { text: "▸ See full breakdown" })]);

  const avgPerDeal = rep.closing.count ? rep.closing.value / rep.closing.count : 0;
  const statBlock = (label, big, bigColor, caption, sub, subLabel, subColor, extraStyle) => el("div", { style: `flex:1;min-width:130px;${extraStyle || ""}` }, [
    el("div", { class: "muted", style: "font-size:10.5px;letter-spacing:0.03em", text: label }),
    el("div", { class: "mono", style: `font-size:22px;font-weight:600;color:${bigColor};margin-top:2px`, text: big }),
    el("div", { class: "muted", style: "font-size:11px", text: caption }),
    el("div", { class: "mono", style: `font-size:16px;font-weight:600;color:${subColor};margin-top:4px`, text: sub }),
    el("div", { class: "muted", style: "font-size:10.5px", text: subLabel }),
  ]);

  return el("div", { class: "card" }, [
    el("div", { style: "font-weight:500;font-size:16px;margin-bottom:8px", text: rep.name }),
    el("div", { style: "display:flex;gap:16px;flex-wrap:wrap" }, [
      statBlock("CLOSED", `${rep.closing.count}`, "var(--cyan)", rep.closing.count ? `deal${rep.closing.count !== 1 ? "s" : ""} · avg ${money(avgPerDeal)}` : "no deals closed", money(rep.closing.value), "closed value", "var(--amber)", "border-right:1px solid var(--border);padding-right:12px"),
      statBlock("ARRIVED", `${rep.arrivedCount}`, "var(--amber)", `car${rep.arrivedCount !== 1 ? "s" : ""} that showed`, money(rep.actualCommission), "actual commission", "var(--green)"),
    ]),
    el("div", { class: "muted", style: "font-size:12px;margin-top:8px", text: rep.closeCount > 0
      ? `${rep.closeCount} appointment${rep.closeCount !== 1 ? "s" : ""} in this period · ${rep.arrivedCount} arrived, ${rep.noShowCount} no-show, ${rep.pendingCount} pending · ${Math.round(rep.noShowRate)}% no-show rate`
      : "No appointments landing in this period" }),
    rep.closeCount > 0 && rep.projectedCommission !== rep.actualCommission ? el("div", { class: "muted", style: "font-size:11px", text: `${money(rep.projectedCommission)} commission if everyone scheduled shows` }) : null,
    rep.daysSinceLastClose !== null ? el("div", { style: `font-size:11.5px;margin-top:2px;color:${rep.daysSinceLastClose > 7 ? "var(--red)" : "var(--muted)"}`, text: `Last close: ${rep.daysSinceLastClose} day${rep.daysSinceLastClose !== 1 ? "s" : ""} ago` }) : null,
    renderGoalProgress(rep, goal),
    toggleBtn, detailWrap,
  ]);
}

async function renderCombined(content) {
  const picker = renderSimplePeriodPicker((params) => load(params));
  const locationTabs = el("div", { style: "display:flex;gap:6px;margin-bottom:14px;flex-wrap:wrap" });
  const body = el("div");
  let activeLocationFilter = "combined"; // "combined" or a location name

  let goalsCache = [];
  let closedCache = null;
  let currentPeriodType = "month";
  let latestRequestId = 0;

  async function load(params) {
    const p = params || picker.getParams();
    const thisRequestId = ++latestRequestId;
    const qs = new URLSearchParams(p).toString();
    let newStats, newClosed, newGoals;
    try {
      // Two views of the same period, fetched together: what's scheduled to land in it
      // (matches Payroll) and what was actually closed in it (matches the leaderboard).
      [newStats, newClosed, newGoals] = await Promise.all([
        api(`/api/combined/salesrep-stats?${qs}`),
        api(`/api/combined/salesrep-stats?${qs}&dateBasis=closed`),
        api("/api/goals"),
      ]);
    } catch (e) {
      if (thisRequestId !== latestRequestId) return;
      body.innerHTML = "";
      body.appendChild(el("div", { class: "card", style: "border-color:var(--red)" }, [
        el("div", { style: "color:var(--red);font-size:12.5px", text: `Couldn't load: ${e.message || "something went wrong"}. Change the period or reload to try again.` }),
      ]));
      return;
    }
    // If a newer request has started since this one began, a faster response already
    // rendered more current data - discard this now-stale result instead of overwriting it.
    if (thisRequestId !== latestRequestId) return;
    currentPeriodType = p.period;
    statsCache = newStats;
    closedCache = newClosed;
    goalsCache = newGoals;
    renderLocationTabs();
    renderBody();
  }

  function goalFor(repName) {
    // Goals only exist as weekly or monthly - only shown when actually viewing that
    // matching period, since a goal's progress doesn't mean anything against a different range.
    if (currentPeriodType !== "week" && currentPeriodType !== "month") return null;
    return goalsCache.find((g) => g.repName === repName && g.cadence === currentPeriodType);
  }

  function renderLocationTabs() {
    locationTabs.innerHTML = "";
    const options = [["combined", "Combined"], ...statsCache.locationsQueried.map((name) => [name, name])];
    options.forEach(([key, label]) => {
      locationTabs.appendChild(el("button", {
        class: "tab-btn" + (activeLocationFilter === key ? " active" : ""),
        onclick: () => { activeLocationFilter = key; renderLocationTabs(); renderBody(); },
        text: label,
      }));
    });
  }

  const sum = (list, f) => list.reduce((a, x) => a + f(x), 0);
  const dayNames = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

  // Appointment-side numbers worked out from a list of appointments - used for a single
  // location, and for a rep who closed deals but has no appointment landing in the period.
  function apptViewFrom(name, closes) {
    const arrived = closes.filter((c) => c.status === "arrived");
    const noShow = closes.filter((c) => c.status === "no_show");
    const pending = closes.filter((c) => c.status !== "arrived" && c.status !== "no_show");
    const closedValue = sum(closes, (c) => c.basePrice);
    const byService = {};
    closes.forEach((c) => { const k = c.baseService || "(not set)"; byService[k] = (byService[k] || 0) + 1; });
    const byDayOfWeek = dayNames.map((d) => ({ day: d, count: 0 }));
    closes.forEach((c) => { const d = new Date(c.closedAt); if (!isNaN(d.getTime())) byDayOfWeek[d.getUTCDay()].count += 1; });
    return {
      name, closeCount: closes.length, closedValue, avgDealSize: closes.length ? closedValue / closes.length : 0,
      arrivedCount: arrived.length, noShowCount: noShow.length, pendingCount: pending.length,
      noShowRate: (arrived.length + noShow.length) > 0 ? (noShow.length / (arrived.length + noShow.length)) * 100 : 0,
      actualCommission: sum(arrived, (c) => c.commissionAmount || 0), projectedCommission: sum(closes, (c) => c.commissionAmount || 0),
      byLocation: [], byService, byDayOfWeek, daysSinceLastClose: null, possibleDuplicates: [], closes,
    };
  }

  // One entry per rep who has ANYTHING in the period at the chosen location - a deal closed
  // (even for a car coming in next month) or a car arriving (even from an old deal).
  function buildViews() {
    const loc = activeLocationFilter === "combined" ? null : activeLocationFilter;
    const inLoc = (c) => !loc || c.locationName === loc;
    const names = [...new Set([...statsCache.perRep.map((r) => r.name), ...closedCache.perRep.map((r) => r.name)])];
    const views = [];
    names.forEach((name) => {
      const a = statsCache.perRep.find((r) => r.name === name);
      const c = closedCache.perRep.find((r) => r.name === name);
      const apptCloses = (a ? a.closes : []).filter(inLoc);
      const closedCloses = (c ? c.closes : []).filter(inLoc);
      if (apptCloses.length === 0 && closedCloses.length === 0) return;
      const view = !loc && a ? { ...a } : apptViewFrom(name, apptCloses);
      view.closing = { count: closedCloses.length, value: sum(closedCloses, (x) => x.basePrice), projectedCommission: sum(closedCloses, (x) => x.commissionAmount || 0), closes: closedCloses };
      if (view.daysSinceLastClose === null || view.daysSinceLastClose === undefined) {
        const latest = closedCloses.map((x) => new Date(x.closedAt).getTime()).filter((t) => !isNaN(t)).sort((x, y) => y - x)[0];
        view.daysSinceLastClose = latest ? Math.floor((Date.now() - latest) / 86400000) : null;
      }
      views.push(view);
    });
    // Same order as the leaderboard: biggest closed value, then most deals, then commission.
    return views.sort((x, y) => y.closing.value - x.closing.value || y.closing.count - x.closing.count || y.actualCommission - x.actualCommission || x.name.localeCompare(y.name));
  }

  function renderBody() {
    body.innerHTML = "";
    const errs = [...statsCache.errors, ...closedCache.errors].filter((e, i, all) => all.findIndex((x) => x.locationName === e.locationName) === i);
    if (errs.length > 0) {
      body.appendChild(el("div", { class: "card", style: "border-color:var(--red)" }, [
        el("div", { style: "color:var(--red);font-size:12.5px", text: `Couldn't reach: ${errs.map((e) => `${e.locationName} (${e.error})`).join(", ")}` }),
        el("div", { class: "muted", style: "font-size:10.5px;margin-top:4px", text: "Numbers below don't include this location until it's reachable again." }),
      ]));
    }
    const views = buildViews();
    if (views.length === 0) { body.appendChild(el("div", { class: "muted", text: "No sales rep activity in this period." })); return; }

    const totalDeals = sum(views, (v) => v.closing.count);
    const totalClosedValue = sum(views, (v) => v.closing.value);
    const totalArrived = sum(views, (v) => v.arrivedCount);
    const totalCommission = sum(views, (v) => v.actualCommission);
    body.appendChild(el("div", { class: "metric-grid" }, [
      el("div", { class: "metric" }, [el("div", { class: "metric-label", text: "Deals closed" }), el("div", { class: "metric-value", style: "color:var(--cyan)", text: totalDeals })]),
      el("div", { class: "metric" }, [el("div", { class: "metric-label", text: "Closed value" }), el("div", { class: "metric-value", style: "color:var(--amber)", text: money(totalClosedValue) })]),
      el("div", { class: "metric" }, [el("div", { class: "metric-label", text: "Cars arrived" }), el("div", { class: "metric-value", text: totalArrived })]),
      el("div", { class: "metric" }, [el("div", { class: "metric-label", text: "Commission earned" }), el("div", { class: "metric-value", style: "color:var(--green)", text: money(totalCommission) })]),
    ]));
    body.appendChild(el("div", { class: "muted", style: "font-size:11px;margin:-8px 0 14px", text: "Closed = deals closed in this period, whatever day the car comes in. Arrived = cars that showed in this period and the commission they earned (matches each shop's Payroll)." }));
    views.forEach((v) => body.appendChild(renderRepCard(v, activeLocationFilter === "combined", goalFor(v.name))));
  }

  content.appendChild(picker.el);
  content.appendChild(locationTabs);
  content.appendChild(body);
  await load();
}

// ---------- Audit: every deal closed in a period, car by car - and fixable ----------
// Eastern wall-clock time as "YYYY-MM-DDTHH:mm": the format a datetime-local box wants, and what the
// shops read back as Eastern time.
function etWall(iso) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}
const AUDIT_SERVICES = ["Window Tint", "Ceramic Coating", "PPF"];
const AUDIT_STATUSES = [["pending", "Pending"], ["arrived", "Arrived"], ["no_show", "No-show"], ["cancelled", "Cancelled"]];
const AUDIT_SELECT_STYLE = "max-width:100%;background:var(--panel);border:0.5px solid var(--border);border-radius:7px;color:var(--text);padding:6px 8px;font-size:13px";

async function renderAudit(content) {
  const picker = renderSimplePeriodPicker((params) => load(params), "day");
  const flash = el("div", { class: "notice", style: "margin:0 0 10px" });
  const locationTabs = el("div", { style: "display:flex;gap:6px;margin-bottom:14px;flex-wrap:wrap" });
  const addWrap = el("div");
  const body = el("div");
  let data = null, repsInfo = [], activeLocation = "combined", latestRequestId = 0, lastParams = null;

  const say = (text, ok = true) => { flash.className = "notice " + (ok ? "ok" : "err"); flash.textContent = text; };
  const repsFor = (locationId) => repsInfo.find((l) => l.locationId === locationId) || { salesReps: [] };
  const fieldRow = (label, control) => el("div", { style: "display:flex;gap:8px;align-items:center;margin-bottom:6px;flex-wrap:wrap" }, [el("span", { class: "muted", style: "font-size:11.5px;min-width:118px", text: label }), control]);
  const sum = (list, f) => list.reduce((a, x) => a + f(x), 0);

  async function loadReps() { try { repsInfo = (await api("/api/combined/salesreps")).locations; } catch (e) { repsInfo = []; } }

  async function load(params) {
    const p = params || lastParams || picker.getParams();
    lastParams = p;
    const thisId = ++latestRequestId;
    let fresh;
    try {
      fresh = await api(`/api/combined/salesrep-stats?${new URLSearchParams(p).toString()}&dateBasis=closed`);
    } catch (e) {
      if (thisId !== latestRequestId) return;
      body.innerHTML = "";
      body.appendChild(el("div", { class: "card", style: "border-color:var(--red)" }, [el("div", { style: "color:var(--red);font-size:12.5px", text: `Couldn't load: ${e.message || "something went wrong"}. Change the period or reload to try again.` })]));
      return;
    }
    if (thisId !== latestRequestId) return; // a newer request already won - drop this stale answer
    data = fresh;
    renderLocationTabs();
    renderBody();
  }

  function renderLocationTabs() {
    locationTabs.innerHTML = "";
    [["combined", "All locations"], ...data.locationsQueried.map((n) => [n, n])].forEach(([key, label]) => {
      locationTabs.appendChild(el("button", { class: "tab-btn" + (activeLocation === key ? " active" : ""), onclick: () => { activeLocation = key; renderLocationTabs(); renderBody(); }, text: label }));
    });
  }

  function closesInView() {
    const rows = [];
    data.perRep.forEach((r) => r.closes.forEach((c) => { if (activeLocation === "combined" || c.locationName === activeLocation) rows.push({ ...c, repName: r.name }); }));
    return rows;
  }

  function renderBody() {
    body.innerHTML = "";
    if (data.errors && data.errors.length > 0) {
      body.appendChild(el("div", { class: "card", style: "border-color:var(--red)" }, [
        el("div", { style: "color:var(--red);font-size:12.5px", text: `Couldn't reach: ${data.errors.map((e) => `${e.locationName} (${e.error})`).join(", ")}` }),
        el("div", { class: "muted", style: "font-size:10.5px;margin-top:4px", text: "Those closes aren't in the list below until it's reachable again." }),
      ]));
    }
    const rows = closesInView();
    body.appendChild(el("div", { class: "metric-grid" }, [
      ["Deals closed", rows.length, "var(--cyan)"], ["Closed value", money(sum(rows, (c) => c.basePrice)), "var(--amber)"],
      ["Commission if all show", money(sum(rows, (c) => c.commissionAmount || 0)), "var(--green)"],
      ["Earned so far", money(sum(rows.filter((c) => c.status === "arrived"), (c) => c.commissionAmount || 0)), "var(--green)"],
    ].map(([label, value, color]) => el("div", { class: "metric" }, [el("div", { class: "metric-label", text: label }), el("div", { class: "metric-value", style: `color:${color}`, text: value })]))));
    body.appendChild(el("div", { class: "muted", style: "font-size:11px;margin:-8px 0 14px", text: "Every deal closed in this period, by when it was closed, whatever day the car comes in. Tap Edit on any line to fix it, or ↻ if it's really a reschedule (it stays paid when the client shows). Jobs with no sales rep are in Cleanup." }));
    if (rows.length === 0) { body.appendChild(el("div", { class: "muted", text: "Nothing closed in this period." })); const l = renderLeftOut(); if (l) body.appendChild(l); return; }

    const byRep = {};
    rows.forEach((c) => { (byRep[c.repName] = byRep[c.repName] || []).push(c); });
    Object.entries(byRep)
      .map(([name, list]) => ({ name, list: list.sort((a, b) => (a.closedAt < b.closedAt ? -1 : 1)), value: sum(list, (c) => c.basePrice) }))
      .sort((a, b) => b.value - a.value || b.list.length - a.list.length || a.name.localeCompare(b.name))
      .forEach((g) => body.appendChild(renderGroup(g)));
    const leftEl = renderLeftOut();
    if (leftEl) body.appendChild(leftEl);
  }

  // Marks (or un-marks) a booking as a reschedule at its own location. The shop says which fields it applied, so a
  // location that hasn't been updated yet (it would silently ignore this) gets a clear message instead.
  async function setSameDayExempt(c, flag) {
    if (flag && !confirm("Count this as a close anyway?\n\nIt is a same-day booking that didn't show on time, so it is normally not counted. Use this only if you know it should count (for example the customer did come in and nobody marked it).")) return;
    try {
      const res = await api("/api/combined/job-edit", { method: "POST", body: JSON.stringify({ locationId: c.locationId, saleId: c.id, sameDayExempt: flag }) });
      if (!res.applied || !res.applied.includes("sameDayExempt")) { say(`${c.locationName} needs the latest tracker update before this can be used there.`, false); return; }
      await load(); say(flag ? "Counted as a close." : "Left out again.");
    } catch (e) { say(e.message || "Couldn't change that.", false); }
  }
  async function setReschedule(c, flag) {
    if (!confirm(flag ? "Mark this as a reschedule?\n\nIt will be left out of the closing numbers (this tab, the leaderboard, Combined and Statistics), because it's the same deal moved to a new day, not a new sale.\n\nIt stays fully in Payroll: the rep is still paid commission when the client shows up. You can undo this any time." : "Count this as a close again?")) return;
    try {
      const res = await api("/api/combined/job-edit", { method: "POST", body: JSON.stringify({ locationId: c.locationId, saleId: c.id, isReschedule: flag }) });
      if (!res.applied || !res.applied.includes("isReschedule")) { say(`${c.locationName} needs the latest tracker update before this can be used there.`, false); return; }
      await load();
      say(flag ? "Left out of closing activity. It's still paid when the client shows up." : "Counted as a close again.");
    } catch (e) { say(e.message || "Couldn't change that.", false); }
  }

  // The bookings marked as reschedules in this period, so nothing is ever hidden without a way back.
  function renderLeftOut() {
    const left = (data.leftOut || []).filter((x) => activeLocation === "combined" || x.locationName === activeLocation);
    if (left.length === 0) return null;
    const n = left.length;
    const nSD = left.filter((c) => c.kind === "same-day").length, nRe = n - nSD;
    const label = (open) => `${open ? "▾" : "▸"} ↻ ${n} booking${n !== 1 ? "s" : ""} left out of closing activity: ${[nRe ? `${nRe} rescheduled (still paid when the client shows)` : "", nSD ? `${nSD} same-day with no deposit that didn't show (counts again if the customer does)` : ""].filter(Boolean).join(", ")}`;
    const list = el("div", { "data-part": "left-out-list", style: "display:none;margin-top:8px" }, left.map((c) => el("div", { "data-kind": c.kind || "reschedule", style: "padding:8px 0;border-top:0.5px solid var(--border)" }, [
      el("div", { class: "row", style: "align-items:flex-start" }, [
        el("div", {}, [
          el("div", { style: "font-size:13px;font-weight:500", text: c.car }),
          el("div", { class: "muted", style: "font-size:11px", text: [c.repName, c.customerName, c.locationName].filter(Boolean).join(" · ") }),
          el("div", { class: "muted", style: "font-size:10.5px", text: `Closed ${formatDateTime(c.closedAt)} · car scheduled ${formatDateTime(c.date)}` }),
          c.kind === "same-day" ? el("div", { style: "font-size:10.5px;color:var(--amber)", text: "Same-day booking with no deposit that didn't show, so it isn't counted as a close (with a deposit taken it would be). Still a no-show for the VA to call, and still paid if they show. It counts again when the customer shows." }) : c.auto ? el("div", { style: "font-size:10.5px;color:var(--amber)", text: "Flagged automatically: " + autoWhy(c) }) : null,
        ]),
        el("div", { class: "mono", style: "font-size:13px", text: money(c.basePrice) }),
      ]),
      c.kind === "same-day" ? el("button", { class: "ghost", "data-act": "count-anyway", style: "font-size:11px;padding:3px 9px;margin-top:6px", text: "Count it anyway", onclick: () => setSameDayExempt(c, true) }) : el("button", { class: "ghost", style: "font-size:11px;padding:3px 9px;margin-top:6px", text: "Count as a close", onclick: () => setReschedule(c, false) }),
    ])));
    const toggle = el("button", { class: "ghost", style: "width:100%;text-align:left;font-size:12px;color:var(--amber)", text: label(false), onclick: () => {
      const open = list.style.display !== "none";
      list.style.display = open ? "none" : "block";
      toggle.textContent = label(!open);
    } });
    return el("div", { class: "card" }, [toggle, list]);
  }

  function renderGroup(g) {
    const rowsWrap = el("div");
    g.list.forEach((c) => rowsWrap.appendChild(renderRow(c)));
    const projected = sum(g.list, (c) => c.commissionAmount || 0);
    const earned = sum(g.list.filter((c) => c.status === "arrived"), (c) => c.commissionAmount || 0);
    const toggle = el("button", { class: "ghost", style: "font-size:11px;padding:3px 9px", text: "Hide", onclick: () => {
      const hidden = rowsWrap.style.display === "none";
      rowsWrap.style.display = hidden ? "" : "none";
      toggle.textContent = hidden ? "Hide" : "Show";
    } });
    return el("div", { class: "card" }, [
      el("div", { class: "row" }, [
        el("div", {}, [
          el("div", { style: "font-weight:500;font-size:16px", text: g.name }),
          el("div", { class: "muted", style: "font-size:12px", text: `${g.list.length} deal${g.list.length !== 1 ? "s" : ""} closed · ${money(g.value)} · ${money(projected)} if all show · ${money(earned)} earned` }),
        ]),
        toggle,
      ]),
      rowsWrap,
    ]);
  }

  function renderRow(c) {
    const slot = el("div");
    const statusColor = c.isUpsell ? "var(--cyan)" : c.status === "arrived" ? "var(--green)" : c.status === "no_show" ? "var(--red)" : "var(--sub)";
    const commText = c.isUpsell ? "upsell: counts on the leaderboard, no commission" : c.status === "arrived" ? `+${money(c.commissionAmount)} earned` : c.status === "no_show" ? "no-show, earns nothing" : c.status === "cancelled" ? "cancelled" : `${money(c.commissionAmount)} if it shows`;
    const editBtn = c.isUpsell || session.role !== "owner" ? null : el("button", { class: "ghost", style: "font-size:11px;padding:3px 9px", text: "Edit", onclick: () => {
      if (slot.firstChild) { slot.innerHTML = ""; return; }
      buildEditor(c, slot);
    } });
    return el("div", { style: "padding:9px 0;border-top:0.5px solid var(--border);margin-top:8px" }, [
      el("div", { class: "row", style: "align-items:flex-start" }, [
        el("div", {}, [
          el("div", { style: "font-size:13.5px;font-weight:500", text: c.car }),
          el("div", { class: "muted", style: "font-size:11.5px", text: [c.customerName, c.locationName].filter(Boolean).join(" · ") }),
        ]),
        el("div", { style: "text-align:right" }, [
          el("div", { class: "mono", style: "font-size:14px", text: money(c.basePrice) }),
          el("div", { style: `font-size:10.5px;color:${statusColor}`, text: c.status }),
        ]),
      ]),
      el("div", { class: "muted", style: "font-size:11px;margin-top:3px", text: `Closed ${formatDateTime(c.closedAt)} · ${c.duringHours ? "in-hours" : "after-hours"} · car scheduled ${formatDateTime(c.date)} · ${commText}` }),
      el("div", { style: "margin-top:6px;display:flex;gap:8px;flex-wrap:wrap" }, [
        editBtn,
        session.role === "owner" ? el("button", { class: "ghost", style: "font-size:11px;padding:3px 9px", text: "↻ Reschedule: don't count", onclick: () => setReschedule(c, true) }) : null,
      ]),
      slot,
    ]);
  }

  function buildEditor(c, slot) {
    const info = repsFor(c.locationId);
    const panel = el("div", { style: "margin-top:8px;padding:10px 12px;background:var(--panel);border:0.5px solid var(--border);border-radius:8px" });
    slot.appendChild(panel);
    if (info.needsUpdate) {
      panel.appendChild(el("div", { style: "color:var(--red);font-size:12.5px", text: `${c.locationName} needs the latest tracker update before jobs can be edited from here.` }));
      return;
    }
    const closedIn = el("input", { type: "datetime-local", value: etWall(c.closedAt), style: "max-width:210px" });
    const dateIn = el("input", { type: "datetime-local", value: etWall(c.date), style: "max-width:210px" });
    const carIn = el("input", { type: "text", value: c.car, style: "max-width:100%" });
    const priceIn = el("input", { type: "number", step: "0.01", min: "0", value: c.basePrice, style: "max-width:130px" });
    const svcOptions = [...new Set([...AUDIT_SERVICES, c.baseService].filter(Boolean))];
    const svcIn = el("select", { style: AUDIT_SELECT_STYLE }, [el("option", { value: "", text: "(not set)" }), ...svcOptions.map((v) => el("option", { value: v, text: v }))]);
    svcIn.value = c.baseService || "";
    const statusIn = el("select", { style: AUDIT_SELECT_STYLE }, AUDIT_STATUSES.map(([v, t]) => el("option", { value: v, text: t })));
    statusIn.value = c.status;
    const currentRep = info.salesReps.find((r) => r.name === c.repName);
    const repIn = el("select", { style: AUDIT_SELECT_STYLE }, [
      ...(currentRep ? [] : [el("option", { value: "", text: `${c.repName} (unchanged)` })]),
      ...info.salesReps.map((r) => el("option", { value: r.id, text: r.name })),
      el("option", { value: "__walkin__", text: "Walk-in (no rep commission)" }),
      el("option", { value: "__online__", text: "Online booking (no rep)" }),
    ]);
    repIn.value = currentRep ? currentRep.id : "";
    const msg = el("div", { style: "font-size:12px;margin-top:6px" });
    const saveBtn = el("button", { class: "primary", text: "Save", onclick: async () => {
      const changes = {};
      if (closedIn.value && closedIn.value !== etWall(c.closedAt)) changes.closedAt = closedIn.value;
      if (dateIn.value && dateIn.value !== etWall(c.date)) changes.date = dateIn.value;
      if (carIn.value.trim() && carIn.value.trim() !== c.car) changes.car = carIn.value.trim();
      if (priceIn.value !== "" && parseFloat(priceIn.value) !== c.basePrice) changes.basePrice = priceIn.value;
      if (svcIn.value && svcIn.value !== (c.baseService || "")) changes.baseService = svcIn.value;
      if (statusIn.value !== c.status) changes.status = statusIn.value;
      if (repIn.value && repIn.value !== (currentRep ? currentRep.id : "")) {
        if (repIn.value === "__walkin__") changes.isWalkIn = true;
        else if (repIn.value === "__online__") changes.isOnlineBooking = true;
        else changes.salesRepId = repIn.value;
      }
      if (Object.keys(changes).length === 0) { msg.style.color = "var(--sub)"; msg.textContent = "Nothing changed."; return; }
      saveBtn.disabled = true; msg.style.color = "var(--sub)"; msg.textContent = "Saving…";
      try {
        await api("/api/combined/job-edit", { method: "POST", body: JSON.stringify({ locationId: c.locationId, saleId: c.id, ...changes }) });
        await load();
        const stillHere = closesInView().some((x) => x.id === c.id && x.locationId === c.locationId);
        say(stillHere ? "Saved." : "Saved. That job no longer falls in this view; check its new date, rep or status.");
      } catch (e) {
        saveBtn.disabled = false; msg.style.color = "var(--red)"; msg.textContent = e.message || "Couldn't save.";
      }
    } });
    panel.appendChild(el("div", { class: "muted", style: "font-size:11px;margin-bottom:8px", text: "Times are Eastern. Changing the closing time changes which day it counts on and whether the in-hours or after-hours rate applies." }));
    panel.appendChild(fieldRow("Closed at", closedIn));
    panel.appendChild(fieldRow("Car scheduled", dateIn));
    panel.appendChild(fieldRow("Title", carIn));
    panel.appendChild(fieldRow("Price", priceIn));
    panel.appendChild(fieldRow("Service", svcIn));
    panel.appendChild(fieldRow("Sales rep", repIn));
    panel.appendChild(fieldRow("Status", statusIn));
    panel.appendChild(el("div", { style: "display:flex;gap:8px;margin-top:8px" }, [saveBtn, el("button", { class: "ghost", text: "Cancel", onclick: () => { slot.innerHTML = ""; } })]));
    panel.appendChild(msg);
  }

  function toggleAddForm() {
    if (addWrap.firstChild) { addWrap.innerHTML = ""; return; }
    if (repsInfo.length === 0) { say("Couldn't load your locations just now. Reload and try again.", false); return; }
    const card = el("div", { class: "card" });
    const locSel = el("select", { style: AUDIT_SELECT_STYLE }, repsInfo.map((l) => el("option", { value: l.locationId, text: l.locationName })));
    const customerIn = el("input", { type: "text", placeholder: "Customer name", style: "max-width:100%" });
    const carIn = el("input", { type: "text", placeholder: "Car / title, e.g. FK 2020 Tesla Model 3 Full Tint", style: "max-width:100%" });
    const apptIn = el("input", { type: "datetime-local", style: "max-width:210px" });
    const closedIn = el("input", { type: "datetime-local", value: etWall(new Date().toISOString()), style: "max-width:210px" });
    const priceIn = el("input", { type: "number", step: "0.01", min: "0", placeholder: "0.00", style: "max-width:130px" });
    const svcSel = el("select", { style: AUDIT_SELECT_STYLE }, [el("option", { value: "", text: "(not set)" }), ...AUDIT_SERVICES.map((v) => el("option", { value: v, text: v }))]);
    const statusSel = el("select", { style: AUDIT_SELECT_STYLE }, [["pending", "Pending"], ["arrived", "Arrived"], ["no_show", "No-show"]].map(([v, t]) => el("option", { value: v, text: t })));
    const repSel = el("select", { style: AUDIT_SELECT_STYLE });
    const msg = el("div", { style: "font-size:12px;margin-top:8px" });
    const extra = el("div", { style: "margin-top:6px" });
    function fillReps() {
      const info = repsFor(locSel.value);
      repSel.innerHTML = "";
      [el("option", { value: "", text: "Choose a sales rep…" }), ...info.salesReps.map((r) => el("option", { value: r.id, text: r.name })),
        el("option", { value: "__walkin__", text: "Walk-in (no rep commission)" }), el("option", { value: "__online__", text: "Online booking (no rep)" })].forEach((o) => repSel.appendChild(o));
      msg.style.color = "var(--red)";
      msg.textContent = info.needsUpdate ? `${info.locationName} needs the latest tracker update before jobs can be added from here.` : "";
    }
    locSel.addEventListener("change", fillReps);
    fillReps();
    const bad = (t) => { msg.style.color = "var(--red)"; msg.textContent = t; };
    async function submit(force) {
      extra.innerHTML = "";
      if (!carIn.value.trim()) return bad("Enter the car / title.");
      if (!apptIn.value) return bad("Enter the appointment date and time.");
      if (!repSel.value) return bad("Choose a sales rep, or Walk-in / Online booking.");
      const payload = { locationId: locSel.value, customerName: customerIn.value.trim(), car: carIn.value.trim(), date: apptIn.value, closedAt: closedIn.value || undefined, basePrice: priceIn.value, baseService: svcSel.value, status: statusSel.value, force: !!force };
      if (repSel.value === "__walkin__") payload.isWalkIn = true; else if (repSel.value === "__online__") payload.isOnlineBooking = true; else payload.salesRepId = repSel.value;
      msg.style.color = "var(--sub)"; msg.textContent = "Adding…";
      try {
        const res = await api("/api/combined/job-add", { method: "POST", body: JSON.stringify(payload) });
        addWrap.innerHTML = "";
        await load();
        const inView = closesInView().some((x) => x.id === res.id);
        say(inView ? "Added. It's in the list below." : "Added. Its closing time falls outside this period, so switch the period to see it.");
      } catch (e) {
        if (e.data && e.data.duplicate) {
          bad(e.message);
          extra.appendChild(el("button", { class: "ghost", text: "Add anyway", onclick: () => submit(true) }));
        } else bad(e.message || "Couldn't add that job.");
      }
    }
    card.appendChild(el("div", { style: "font-weight:500;margin-bottom:4px", text: "Add a missing job" }));
    card.appendChild(el("div", { class: "muted", style: "font-size:11px;margin-bottom:10px", text: "Only for a job that never reached the tracker. Set the closing time to when the deal was actually closed; that decides the day it counts on and the commission rate." }));
    card.appendChild(fieldRow("Location", locSel));
    card.appendChild(fieldRow("Customer", customerIn));
    card.appendChild(fieldRow("Title", carIn));
    card.appendChild(fieldRow("Car scheduled", apptIn));
    card.appendChild(fieldRow("Closed at", closedIn));
    card.appendChild(fieldRow("Price", priceIn));
    card.appendChild(fieldRow("Service", svcSel));
    card.appendChild(fieldRow("Sales rep", repSel));
    card.appendChild(fieldRow("Status", statusSel));
    card.appendChild(el("div", { style: "display:flex;gap:8px;margin-top:8px" }, [el("button", { class: "primary", text: "Add job", onclick: () => submit(false) }), el("button", { class: "ghost", text: "Cancel", onclick: () => { addWrap.innerHTML = ""; } })]));
    card.appendChild(msg);
    card.appendChild(extra);
    addWrap.appendChild(card);
  }

  content.appendChild(picker.el);
  content.appendChild(locationTabs);
  if (session.role === "owner") content.appendChild(el("div", { style: "margin-bottom:12px" }, [el("button", { class: "ghost", text: "＋ Add a missing job", onclick: toggleAddForm })]));
  if (session.role === "owner") content.appendChild(addWrap);
  content.appendChild(flash);
  content.appendChild(body);
  await Promise.all([loadReps(), load()]);
}

// ---- DEAL SOUNDS: DATA START ----
// The funny sound that plays when a "Deal closed!" banner pops up. Made in the browser from simple tones and noise, so there are no audio files to
// host, load, or worry about owning. Each voice is one sound layered on the others: type (a wave shape, or "noise"), when it starts (at), how long it lasts
// (dur), how loud (gain), its pitch (freq, sliding to freqEnd), an optional wobble (vibrato), an optional band-pass "nasal" filter, and decay (rings out like a bell).
// Each sound also has a level that evens out how loud it is next to the others (worked out from the rendered audio), so "Random" never blasts one and whispers the next.
const DEAL_SOUNDS = {
  chaching: { name: "Cha-ching 💰", level: 1.86, voices: [
    { type: "noise", at: 0, dur: 0.07, gain: 0.5, bandpass: 2800 },
    { type: "triangle", at: 0.08, dur: 1.0, gain: 0.4, freq: 2093, decay: true },
    { type: "triangle", at: 0.16, dur: 1.2, gain: 0.32, freq: 2637, decay: true },
    { type: "sine", at: 0.08, dur: 0.9, gain: 0.15, freq: 4186, decay: true },
  ] },
  airhorn: { name: "Air horn 📯", level: 0.69, voices: [
    ...[0, 0.32].flatMap((at) => [
      { type: "sawtooth", at, dur: 0.26, gain: 0.26, freq: 466, freqEnd: 440 },
      { type: "sawtooth", at, dur: 0.26, gain: 0.26, freq: 474, freqEnd: 446 },
      { type: "square", at, dur: 0.26, gain: 0.1, freq: 932 },
    ]),
    { type: "sawtooth", at: 0.64, dur: 0.8, gain: 0.26, freq: 466, freqEnd: 420 },
    { type: "sawtooth", at: 0.64, dur: 0.8, gain: 0.26, freq: 474, freqEnd: 426 },
    { type: "square", at: 0.64, dur: 0.8, gain: 0.1, freq: 932, freqEnd: 840 },
  ] },
  kazoo: { name: "Kazoo fanfare 🎺", level: 1.79, voices: [[523, 0, 0.13], [659, 0.15, 0.13], [784, 0.3, 0.13], [1047, 0.45, 0.55]].map(([freq, at, dur]) => (
    { type: "sawtooth", at, dur, gain: 0.22, freq, vibrato: { rate: 24, depth: 9 }, bandpass: 1400 })) },
  boing: { name: "Boing 🪀", level: 0.45, voices: [
    { type: "sine", at: 0, dur: 0.28, gain: 0.5, freq: 160, freqEnd: 820, vibrato: { rate: 16, depth: 45 } },
    { type: "sine", at: 0.26, dur: 0.5, gain: 0.45, freq: 820, freqEnd: 240, vibrato: { rate: 14, depth: 55 } },
  ] },
  party: { name: "Party horn 🎉", level: 1.22, voices: [
    { type: "square", at: 0, dur: 0.18, gain: 0.18, freq: 740, freqEnd: 1180, bandpass: 1800 },
    ...[523, 659, 784, 1047].map((freq) => ({ type: "triangle", at: 0.24, dur: 0.75, gain: 0.12, freq, release: 0.25 })),   // a held "ta-da" chord
  ] },
  duck: { name: "Duck quack 🦆", level: 1.48, voices: [0, 0.3].map((at) => (
    { type: "sawtooth", at, dur: 0.17, gain: 0.4, freq: 760, freqEnd: 300, bandpass: 1200, vibrato: { rate: 38, depth: 25 } })) },
};
const DEAL_VOLUMES = { low: 0.25, medium: 0.55, high: 0.95 };
// ---- DEAL SOUNDS: DATA END ----

// ---- DEAL SOUNDS: CUSTOM LEVEL START ----
// Sounds the owner uploads come in at every loudness there is, so each one gets a level that brings it to the same average loudness as the built-in
// sounds (without its loudest moment ever passing 92% of full scale at HIGH volume). Silence at the start and end is ignored when measuring.
const MAX_CUSTOM_SECONDS = 12;
const CUSTOM_TARGET_RMS = 0.0708;
function customSoundLevel(channels) {
  const n = channels[0].length;
  let peak = 0, first = -1, last = -1;
  for (let i = 0; i < n; i++) {
    let m = 0;
    for (let c = 0; c < channels.length; c++) { const v = Math.abs(channels[c][i]); if (v > m) m = v; }
    if (m > peak) peak = m;
    if (m > 0.002) { if (first < 0) first = i; last = i; }
  }
  if (first < 0) return { silent: true, level: 1, peak, rms: 0 };
  let sum = 0, count = 0;
  for (let i = first; i <= last; i++) for (let c = 0; c < channels.length; c++) { sum += channels[c][i] * channels[c][i]; count += 1; }
  const rms = Math.sqrt(sum / count);
  const level = Math.max(0.05, Math.min(CUSTOM_TARGET_RMS / (rms * DEAL_VOLUMES.medium), 0.92 / (DEAL_VOLUMES.high * peak), 8));   // loudness is matched AT MEDIUM volume, like the built-in sounds
  return { silent: false, level, peak, rms };
}
// ---- DEAL SOUNDS: CUSTOM LEVEL END ----

// ---- DEAL SOUNDS: ROKU WAV START ----
// The Roku plays WAV files, so each of the owner's own sounds also gets a Roku copy: a 16-bit mono WAV at 22,050 Hz, brought to the same loudness as the
// built-in sounds (so one clip never blasts while another whispers) and never longer than the limit. The browser makes it, because a browser can read
// any audio format; the tracker only checks it and keeps it.
const TV_WAV_RATE = 22050, TV_TARGET_RMS = 0.14, TV_PEAK_CAP = 0.92;
function makeTvWav(channels, srcRate) {
  const total = channels[0].length, seconds = Math.min(total / srcRate, MAX_CUSTOM_SECONDS), n = Math.floor(seconds * TV_WAV_RATE);
  const mono = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const pos = i * srcRate / TV_WAV_RATE, i0 = Math.floor(pos), f = pos - i0;
    let s = 0;
    for (let c = 0; c < channels.length; c++) { const d = channels[c], x = d[i0] || 0, y = d[Math.min(i0 + 1, d.length - 1)] || 0; s += x + (y - x) * f; }
    mono[i] = s / channels.length;
  }
  let peak = 0, first = -1, last = -1;
  for (let i = 0; i < n; i++) { const m = Math.abs(mono[i]); if (m > peak) peak = m; if (m > 0.002) { if (first < 0) first = i; last = i; } }
  if (first < 0) return { silent: true, bytes: null };
  let sum = 0;
  for (let i = first; i <= last; i++) sum += mono[i] * mono[i];
  const rms = Math.sqrt(sum / (last - first + 1)), gain = Math.max(0.05, Math.min(TV_TARGET_RMS / rms, TV_PEAK_CAP / peak, 8));
  const fade = Math.min(Math.round(0.008 * TV_WAV_RATE), n >> 1);
  const bytes = new Uint8Array(44 + n * 2), v = new DataView(bytes.buffer);
  const tag = (o, str) => { for (let i = 0; i < str.length; i++) bytes[o + i] = str.charCodeAt(i); };
  tag(0, "RIFF"); v.setUint32(4, 36 + n * 2, true); tag(8, "WAVE"); tag(12, "fmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, TV_WAV_RATE, true); v.setUint32(28, TV_WAV_RATE * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); tag(36, "data"); v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) {
    let x = mono[i] * gain;
    if (i < fade) x *= i / fade; else if (n - 1 - i < fade) x *= (n - 1 - i) / fade;       // a few thousandths of a second of fade at each end, so there is no click
    v.setInt16(44 + i * 2, Math.max(-32768, Math.min(32767, Math.round(x * 32767))), true);
  }
  return { silent: false, bytes, gain };
}
// ---- DEAL SOUNDS: ROKU WAV END ----
// Makes the Roku copy of an already-decoded sound and sends it to the tracker. true if the tracker accepted it.
async function prepareForRoku(id, audioBuffer) {
  try {
    const channels = [];
    for (let c = 0; c < audioBuffer.numberOfChannels; c++) channels.push(audioBuffer.getChannelData(c));
    const w = makeTvWav(channels, audioBuffer.sampleRate);
    if (!w.bytes) return false;
    const r = await fetch(`/api/sounds/${id}/tv-wav`, { method: "PUT", headers: { "Content-Type": "audio/wav" }, body: w.bytes, credentials: "same-origin" });
    return r.ok;
  } catch (e) { return false; }
}

// Browsers refuse to play sound until the person has tapped or clicked the page once, so the sound system is only woken up by a tap.
let dealAudio = null;
const dealCustom = { list: [], buffers: new Map(), pending: new Map(), current: null };   // the owner's own sounds: the list, the ones ready to play, the ones being fetched, the one playing now
const dealRepSounds = new Map();                 // each rep's own sound: rep name (lowercase, single spaces) -> "chaching" ... or "custom:<id>"; reps not in here use the screen's choice
const repKeyOf = (name) => String(name || "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().toLowerCase();
function applyRepSoundList(list) { dealRepSounds.clear(); list.forEach((r) => dealRepSounds.set(r.key, r.choice)); }
// The sound a rep is set to, or null (use the screen's choice) if they have none, or theirs has since been deleted.
function repChoiceFor(repName) {
  const c = dealRepSounds.get(repKeyOf(repName));
  if (!c) return null;
  if (DEAL_SOUNDS[c]) return c;
  return c.indexOf("custom:") === 0 && dealCustom.list.some((s) => "custom:" + s.id === c) ? c : null;
}
// Wakes the sound system (this needs a tap) and then runs `then`. Used by Settings, outside the leaderboard.
function wakeDealAudio(then) {
  const ctx = dealAudioContext();
  if (!ctx) return;
  const done = () => { if (ctx.state === "running" && then) then(); };
  if (ctx.state === "running") { done(); return; }
  Promise.resolve(ctx.resume()).then(done, done);
}
async function previewRepSound(choice) {
  if (choice.indexOf("custom:") === 0) await loadCustomBuffer(choice.slice(7));
  playDealSound(choice, loadDealSoundPrefs().volume);
}
function dealAudioContext() {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  if (!dealAudio) { try { dealAudio = new AC(); } catch (e) { return null; } }
  return dealAudio;
}
function loadDealSoundPrefs() {
  let choice = "random", volume = "medium";
  try {
    const c = localStorage.getItem("dealSoundChoice"), v = localStorage.getItem("dealSoundVolume");
    if (c && (c === "off" || c === "random" || c === "custom-random" || DEAL_SOUNDS[c] || /^custom:[a-f0-9]{16}$/.test(c))) choice = c;
    if (v && DEAL_VOLUMES[v] != null) volume = v;
  } catch (e) { /* storage blocked: the defaults are fine */ }
  return { choice, volume };
}
function saveDealSoundPrefs(p) { try { localStorage.setItem("dealSoundChoice", p.choice); localStorage.setItem("dealSoundVolume", p.volume); } catch (e) { /* nothing to do */ } }
const readDealFile = (file) => file.arrayBuffer ? file.arrayBuffer() : new Promise((resolve, reject) => { const fr = new FileReader(); fr.onload = () => resolve(fr.result); fr.onerror = reject; fr.readAsArrayBuffer(file); });
function decodeDealAudio(ctx, arrayBuffer) {     // works with both the promise and the older callback form of decodeAudioData
  return new Promise((resolve, reject) => { try { const p = ctx.decodeAudioData(arrayBuffer, resolve, reject); if (p && typeof p.then === "function") p.then(resolve, reject); } catch (e) { reject(e); } });
}
function analyseCustomBuffer(buf) {
  const limit = Math.min(buf.length, Math.floor(MAX_CUSTOM_SECONDS * buf.sampleRate)), channels = [];
  for (let c = 0; c < buf.numberOfChannels; c++) { const ch = buf.getChannelData(c); channels.push(ch.subarray ? ch.subarray(0, limit) : ch.slice(0, limit)); }
  return customSoundLevel(channels);
}
// Fetches one of the owner's sounds and gets it ready to play (needs the sound system awake, i.e. after the first tap).
function loadCustomBuffer(id) {
  if (dealCustom.buffers.has(id)) return Promise.resolve(dealCustom.buffers.get(id));
  if (dealCustom.pending.has(id)) return dealCustom.pending.get(id);
  const ctx = dealAudio;
  if (!ctx) return Promise.resolve(null);
  const p = (async () => {
    try {
      const r = await fetch(`/api/sounds/${id}/file`, { credentials: "same-origin" });
      if (!r.ok) return null;
      const buf = await decodeDealAudio(ctx, await r.arrayBuffer());
      const info = analyseCustomBuffer(buf);
      if (info.silent) return null;
      const entry = { buffer: buf, level: info.level, seconds: buf.duration };
      dealCustom.buffers.set(id, entry);
      return entry;
    } catch (e) { return null; } finally { dealCustom.pending.delete(id); }
  })();
  dealCustom.pending.set(id, p);
  return p;
}
function stopCustomPlayback() {
  const c = dealCustom.current;
  if (!c) return;
  dealCustom.current = null;
  try { c.src.stop(); } catch (e) { /* it had already finished */ }
}
function playCustomSound(id, volumeKey) {
  const ctx = dealAudio, entry = dealCustom.buffers.get(id);
  if (!ctx || ctx.state !== "running" || !entry) return false;
  stopCustomPlayback();                           // a new banner cuts off a clip that is still playing
  const t0 = ctx.currentTime + 0.02, dur = Math.min(entry.seconds, MAX_CUSTOM_SECONDS);
  const vol = (DEAL_VOLUMES[volumeKey] != null ? DEAL_VOLUMES[volumeKey] : DEAL_VOLUMES.medium) * entry.level;
  const g = ctx.createGain();
  g.gain.setValueAtTime(vol, t0);
  if (entry.seconds > MAX_CUSTOM_SECONDS) { g.gain.setValueAtTime(vol, t0 + dur - 0.4); g.gain.linearRampToValueAtTime(0.0001, t0 + dur); }   // never longer than the limit: fade out at the end
  g.connect(ctx.destination);
  const src = ctx.createBufferSource();
  src.buffer = entry.buffer; src.connect(g);
  src.start(t0); src.stop(t0 + dur + 0.05);
  dealCustom.current = { src, g };
  src.onended = () => { try { g.disconnect(); } catch (e) { /* already gone */ } if (dealCustom.current && dealCustom.current.src === src) dealCustom.current = null; };
  return true;
}
// Plays one sound if the browser has allowed sound; returns which one played, or false.
function playDealSound(choice, volumeKey) {
  const ctx = dealAudioContext();
  if (!ctx || ctx.state !== "running") return false;
  stopCustomPlayback();
  const builtIn = Object.keys(DEAL_SOUNDS);
  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
  const customReady = dealCustom.list.filter((s) => dealCustom.buffers.has(s.id)).map((s) => "custom:" + s.id);
  let key = choice;
  if (choice === "random") key = pick(builtIn.concat(customReady));            // Random includes the owner's own sounds
  else if (choice === "custom-random") key = customReady.length ? pick(customReady) : pick(builtIn);
  if (typeof key === "string" && key.indexOf("custom:") === 0) {
    if (playCustomSound(key.slice(7), volumeKey)) return key;
    loadCustomBuffer(key.slice(7));               // not ready yet (or it was deleted): get it for next time, and play a built-in this once so the banner is never silent
    key = pick(builtIn);
  }
  const def = DEAL_SOUNDS[key];
  if (!def) return false;
  const master = ctx.createGain();
  master.gain.value = (DEAL_VOLUMES[volumeKey] != null ? DEAL_VOLUMES[volumeKey] : DEAL_VOLUMES.medium) * (def.level || 1);
  master.connect(ctx.destination);
  const t0 = ctx.currentTime + 0.02;
  let last = 0;
  def.voices.forEach((v) => {
    const start = t0 + v.at, end = start + v.dur, attack = v.attack || 0.01, release = v.release || 0.08;
    last = Math.max(last, v.at + v.dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, start);
    g.gain.linearRampToValueAtTime(v.gain, start + attack);
    if (v.decay) g.gain.exponentialRampToValueAtTime(0.0001, end);                        // bells ring out
    else { g.gain.setValueAtTime(v.gain, Math.max(start + attack, end - release)); g.gain.linearRampToValueAtTime(0.0001, end); }
    let src;
    if (v.type === "noise") {
      const len = Math.max(1, Math.ceil(ctx.sampleRate * v.dur));
      const buf = ctx.createBuffer(1, len, ctx.sampleRate), data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      src = ctx.createBufferSource(); src.buffer = buf;
    } else {
      src = ctx.createOscillator(); src.type = v.type;
      src.frequency.setValueAtTime(v.freq, start);
      if (v.freqEnd) src.frequency.exponentialRampToValueAtTime(v.freqEnd, end);
      if (v.vibrato) {
        const lfo = ctx.createOscillator(), lfoGain = ctx.createGain();
        lfo.frequency.value = v.vibrato.rate; lfoGain.gain.value = v.vibrato.depth;
        lfo.connect(lfoGain); lfoGain.connect(src.frequency);
        lfo.start(start); lfo.stop(end + 0.05);
      }
    }
    if (v.bandpass) { const f = ctx.createBiquadFilter(); f.type = "bandpass"; f.frequency.value = v.bandpass; src.connect(f); f.connect(g); } else src.connect(g);
    g.connect(master);
    src.start(start); src.stop(end + 0.05);
  });
  setTimeout(() => { try { master.disconnect(); } catch (e) { /* already gone */ } }, (last + 0.4) * 1000);
  return key;
}

async function renderLeaderboard(app) {
  const wrap = el("div", { style: "background:var(--bg);min-height:100vh;padding:32px 40px" });
  const exitBtn = el("button", { class: "ghost", style: "position:fixed;top:16px;right:16px;z-index:10", onclick: () => { currentTab = "combined"; render(); }, text: "✕ Exit" });
  const clockEl = el("div", { class: "muted mono", style: "font-size:15px" });
  const header = el("div", { style: "display:flex;justify-content:space-between;align-items:baseline;margin-bottom:28px" }, [
    el("div", {}, [
      el("div", { class: "oswald", style: "font-size:34px;font-weight:600;color:var(--chrome);letter-spacing:0.02em", text: "TODAY'S LEADERBOARD" }),
      el("div", { class: "muted", style: "font-size:14px;margin-top:4px", text: "All locations combined \u00B7 ranked by total value closed today" }),
    ]),
    clockEl,
  ]);
  const list = el("div", {});
  const errorBanner = el("div", {});
  wrap.appendChild(exitBtn);
  wrap.appendChild(header);
  wrap.appendChild(errorBanner);
  wrap.appendChild(list);
  app.appendChild(wrap);
  // Where "Deal closed!" announcements slide in, above everything else on the TV.
  const bannerLayer = el("div", { style: "position:fixed;top:0;left:0;right:0;z-index:20;pointer-events:none;padding:0 24px" });
  wrap.appendChild(bannerLayer);

  // ---- the deal sound: its on-screen control, bottom-right ----
  const soundPrefs = loadDealSoundPrefs();
  const soundSupported = !!(window.AudioContext || window.webkitAudioContext);
  const clearKids = (node) => { while (node.firstChild) node.removeChild(node.firstChild); };
  const soundHint = el("div", { style: "display:none;font-size:12.5px;color:var(--amber);background:var(--panel);border:0.5px solid var(--amber);border-radius:8px;padding:6px 10px;max-width:300px;text-align:right", text: "🔇 Tap anywhere once to turn the deal sound on (browsers need one tap)" });
  const soundPanel = el("div", { style: "display:none;background:var(--panel);border:0.5px solid var(--border);border-radius:10px;padding:12px;width:290px;max-height:70vh;overflow-y:auto" });
  const soundBtn = el("button", { class: "ghost", style: "font-size:13px" });
  const choiceSel = el("select", { style: "width:100%;margin-bottom:8px" });
  const volumeSel = el("select", { style: "width:100%;margin-bottom:8px" }, [el("option", { value: "low", text: "Volume: low" }), el("option", { value: "medium", text: "Volume: medium" }), el("option", { value: "high", text: "Volume: high" })]);
  const testBtn = el("button", { class: "ghost", style: "width:100%", text: "▶ Test the sound" });
  const customList = el("div", { style: "margin-top:6px" });
  const customStatus = el("div", { style: "font-size:11.5px;margin-top:6px;min-height:14px;color:var(--sub)" });
  const fileInput = el("input", { type: "file", accept: "audio/*,.mp3,.wav,.ogg,.m4a,.aac,.webm,.flac", style: "display:none" });
  const addBtn = el("button", { class: "ghost", style: "width:100%", text: "➕ Add my own sound…" });
  volumeSel.value = soundPrefs.volume;
  const audioRunning = () => !!(dealAudio && dealAudio.state === "running");
  const customNameOf = (choice) => { const s = dealCustom.list.find((x) => "custom:" + x.id === choice); return s ? s.name : null; };
  function choiceLabel() {
    const c = soundPrefs.choice;
    if (c === "random") return "Random 🎲";
    if (c === "custom-random") return "Random: my sounds 🎲";
    if (c.indexOf("custom:") === 0) return "🎵 " + (customNameOf(c) || "my sound");
    return DEAL_SOUNDS[c].name;
  }
  function rebuildChoiceOptions() {
    clearKids(choiceSel);
    const opt = (v, t) => el("option", { value: v, text: t });
    choiceSel.appendChild(opt("random", "Random 🎲 (all sounds)"));
    Object.entries(DEAL_SOUNDS).forEach(([k, d]) => choiceSel.appendChild(opt(k, d.name)));
    if (dealCustom.list.length) {
      const g = document.createElement("optgroup"); g.label = "My sounds";
      g.appendChild(opt("custom-random", "Random: just my sounds 🎲"));
      dealCustom.list.forEach((s) => g.appendChild(opt("custom:" + s.id, "🎵 " + s.name)));
      choiceSel.appendChild(g);
    }
    choiceSel.appendChild(opt("off", "Off (silent)"));
    choiceSel.value = soundPrefs.choice;
  }
  function refreshSoundUi() {
    const on = soundPrefs.choice !== "off";
    soundBtn.textContent = !on ? "🔇 Deal sound: off" : `🔊 Deal sound: ${choiceLabel()}`;
    soundHint.style.display = on && !audioRunning() ? "block" : "none";
  }
  function say(text, color) { customStatus.textContent = text; customStatus.style.color = color || "var(--sub)"; }
  // Gets the sounds that might be needed ready ahead of time, so the first banner after a tap isn't waiting on a download.
  function prefetchCustom() {
    if (!dealAudio) return;
    const c = soundPrefs.choice;
    const ids = new Set(c.indexOf("custom:") === 0 ? [c.slice(7)] : (c === "random" || c === "custom-random") ? dealCustom.list.map((s) => s.id) : []);
    dealRepSounds.forEach((choice) => { if (choice.indexOf("custom:") === 0) ids.add(choice.slice(7)); });   // and the clips any rep is set to
    ids.forEach((id) => loadCustomBuffer(id));
  }
  // Wakes the sound up (needs a tap), then runs `then` once it is awake.
  function wakeSound(then) {
    const ctx = dealAudioContext();
    if (!ctx) return;
    const done = () => { refreshSoundUi(); if (audioRunning()) { prefetchCustom(); if (then) then(); } };
    if (ctx.state === "running") { done(); return; }
    Promise.resolve(ctx.resume()).then(done, done);
  }
  async function preview() {
    if (soundPrefs.choice === "off") return;       // "Off" means silent, including Test
    if (soundPrefs.choice.indexOf("custom:") === 0) await loadCustomBuffer(soundPrefs.choice.slice(7));
    else if (soundPrefs.choice === "custom-random") await Promise.all(dealCustom.list.map((s) => loadCustomBuffer(s.id)));
    playDealSound(soundPrefs.choice, soundPrefs.volume);
  }
  function renderCustomList() {
    clearKids(customList);
    if (!dealCustom.list.length) { customList.appendChild(el("div", { class: "muted", style: "font-size:12px", text: "No sounds of your own yet." })); return; }
    dealCustom.list.forEach((s) => customList.appendChild(el("div", { class: "row", style: "gap:6px;margin-bottom:4px;align-items:center" }, [
      el("span", { style: "flex:1;font-size:12.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap", text: "🎵 " + s.name }),
      el("button", { class: "ghost", style: "padding:2px 8px;font-size:12px", title: "Play it", text: "▶", onclick: () => wakeSound(async () => { await loadCustomBuffer(s.id); playCustomSound(s.id, soundPrefs.volume); }) }),
      el("button", { class: "ghost", style: "padding:2px 8px;font-size:12px", title: "Delete it", text: "🗑", onclick: async () => {
        if (!confirm(`Delete “${s.name}”?`)) return;
        try { await api(`/api/sounds/${s.id}`, { method: "DELETE" }); say(`Deleted “${s.name}”.`); await refreshCustomSounds(); } catch (e) { say(e.message || "Couldn't delete that.", "var(--red)"); }
      } }),
    ])));
  }
  function applyCustomList(list) {
    const sig = (l) => JSON.stringify(l.map((s) => [s.id, s.name]));
    const changed = sig(list) !== sig(dealCustom.list);
    dealCustom.list = list;
    Array.from(dealCustom.buffers.keys()).forEach((id) => { if (!list.some((s) => s.id === id)) dealCustom.buffers.delete(id); });
    const c = soundPrefs.choice;
    if ((c.indexOf("custom:") === 0 && !list.some((s) => "custom:" + s.id === c)) || (c === "custom-random" && !list.length)) { soundPrefs.choice = "random"; saveDealSoundPrefs(soundPrefs); }   // the sound it was set to is gone
    if (changed) { rebuildChoiceOptions(); renderCustomList(); }
    refreshSoundUi();
    prefetchCustom();
  }
  async function refreshCustomSounds() {
    try { applyCustomList(await api("/api/sounds")); } catch (e) { /* offline for a moment: keep what we have */ }
  }
  async function refreshRepSounds() {
    try { applyRepSoundList(await api("/api/rep-sounds")); prefetchCustom(); } catch (e) { /* offline for a moment: keep what we have */ }
  }
  const refreshAllSounds = () => refreshCustomSounds().then(refreshRepSounds);   // the list of clips first, so a rep's choice can be checked against it
  async function addCustomSound(file) {
    const bad = "var(--red)";
    if (!file) return;
    if (file.size === 0) return say("That file is empty.", bad);
    if (file.size > 3 * 1024 * 1024) return say(`That file is ${(file.size / 1048576).toFixed(1)} MB. Please keep it under 3 MB.`, bad);
    const ctx = dealAudioContext();
    if (!ctx) return say("This browser can't play custom sounds.", bad);
    say("Checking the sound…");
    let buf;
    try { buf = await decodeDealAudio(ctx, await readDealFile(file)); } catch (e) { return say("That file couldn't be read as sound. Try an MP3 or WAV.", bad); }
    if (buf.duration > MAX_CUSTOM_SECONDS + 0.05) return say(`That clip is ${buf.duration.toFixed(1)} seconds long. Please use one under ${MAX_CUSTOM_SECONDS} seconds, so it finishes before the banner goes away.`, bad);
    const info = analyseCustomBuffer(buf);
    if (info.silent) return say("That clip is silent.", bad);
    say("Saving…");
    const name = file.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim().slice(0, 40) || "My sound";
    let saved;
    try {
      const r = await fetch(`/api/sounds?name=${encodeURIComponent(name)}`, { method: "POST", headers: { "Content-Type": file.type || "application/octet-stream" }, body: file });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) return say(d.error || "Couldn't save that sound.", bad);
      saved = d;
    } catch (e) { return say("Couldn't save that sound. Check the connection and try again.", bad); }
    dealCustom.buffers.set(saved.id, { buffer: buf, level: info.level, seconds: buf.duration });   // already decoded: no need to fetch it again
    dealCustom.list = dealCustom.list.concat([saved]);
    soundPrefs.choice = "custom:" + saved.id; saveDealSoundPrefs(soundPrefs);
    rebuildChoiceOptions(); renderCustomList(); refreshSoundUi();
    say(`Added “${saved.name}” ✓ and switched to it.`, "var(--green)");
    wakeSound(() => playCustomSound(saved.id, soundPrefs.volume));
    prepareForRoku(saved.id, buf).then((ok) => {                    // and its Roku copy, quietly in the background
      if (!ok) return;
      const entry = dealCustom.list.find((x) => x.id === saved.id);
      if (entry) entry.tvReady = true;
      say(`Added “${saved.name}” ✓ and switched to it. It's ready for the Roku too.`, "var(--green)");
    });
  }
  rebuildChoiceOptions(); renderCustomList();
  choiceSel.addEventListener("change", () => { soundPrefs.choice = choiceSel.value; saveDealSoundPrefs(soundPrefs); refreshSoundUi(); if (soundPrefs.choice !== "off") wakeSound(preview); });
  volumeSel.addEventListener("change", () => { soundPrefs.volume = volumeSel.value; saveDealSoundPrefs(soundPrefs); wakeSound(preview); });
  testBtn.addEventListener("click", () => wakeSound(preview));
  addBtn.addEventListener("click", () => fileInput.click());
  fileInput.addEventListener("change", () => { const f = fileInput.files && fileInput.files[0]; fileInput.value = ""; addCustomSound(f); });
  soundBtn.addEventListener("click", () => { soundPanel.style.display = soundPanel.style.display === "none" ? "block" : "none"; });
  soundPanel.appendChild(choiceSel); soundPanel.appendChild(volumeSel); soundPanel.appendChild(testBtn);
  soundPanel.appendChild(el("div", { style: "margin-top:12px;border-top:0.5px solid var(--border);padding-top:10px" }, [
    el("div", { class: "muted", style: "font-size:11px;letter-spacing:0.04em;margin-bottom:4px", text: "MY OWN SOUNDS" }),
    customList, addBtn, fileInput, customStatus,
    el("div", { class: "muted", style: `font-size:11px;margin-top:4px`, text: `MP3, WAV, OGG or M4A · up to ${MAX_CUSTOM_SECONDS} seconds · 3 MB. Saved on the server, so every screen can use them.` }),
  ]));
  soundPanel.appendChild(el("div", { class: "muted", style: "font-size:11px;margin-top:10px", text: "Plays each time a Deal closed banner pops up. Which sound is chosen is saved on this screen." }));
  const unlockEvents = ["pointerdown", "keydown", "touchstart", "click"];
  function unlockSound() {
    if (!wrap.isConnected) { unlockEvents.forEach((e) => document.removeEventListener(e, unlockSound, true)); return; }
    if (soundPrefs.choice !== "off") wakeSound();
  }
  if (soundSupported) {
    unlockEvents.forEach((e) => document.addEventListener(e, unlockSound, true));
    wrap.appendChild(el("div", { style: "position:fixed;right:16px;bottom:16px;z-index:25;display:flex;flex-direction:column;align-items:flex-end;gap:8px" }, [soundPanel, soundHint, soundBtn]));
    refreshSoundUi();
    refreshAllSounds();
  }
  // The sound for a deal: the rep's own if they have one, otherwise this screen's choice. A screen set to Off stays silent for everyone.
  function playBannerSound(repName) {
    if (!soundSupported || soundPrefs.choice === "off") return;
    const choice = repChoiceFor(repName) || soundPrefs.choice;
    if (!playDealSound(choice, soundPrefs.volume)) refreshSoundUi();   // not allowed to play yet: the "tap once" note stays up
  }

  function tickClock() {
    clockEl.textContent = new Date().toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit", second: "2-digit" });
  }
  tickClock();
  const clockInterval = setInterval(tickClock, 1000);

  const medalFor = (rank) => rank === 0 ? "🥇" : rank === 1 ? "🥈" : rank === 2 ? "🥉" : null;

  // ---- "Deal closed!" banner ----
  // Announces a deal in front of the whole sales office the moment it shows up. Only a genuinely FRESH close counts:
  // whatever is already on the board when the TV opens (or reloads) is just the starting point, and anything closed
  // more than ~20 minutes ago - a bulk import, the owner correcting a closing time, a job added after the fact - is
  // never announced. A close with no price yet waits until it has one, so the banner never says "$0".
  const FRESH_MS = 20 * 60 * 1000;
  const seenCloses = new Set();
  const bannerQueue = [];
  let baselineTaken = false, bannerBusy = false;
  function showNextBanner() {
    if (bannerBusy || bannerQueue.length === 0) return;
    bannerBusy = true;
    const c = bannerQueue.shift();
    const more = bannerQueue.length;
    const node = el("div", { class: "deal-banner" }, [
      el("div", { style: "font-size:15px;letter-spacing:0.14em;opacity:0.9", text: "🔔 DEAL CLOSED" }),
      el("div", { text: `${c.repName} just closed ${money(c.basePrice)}` }),
      el("div", { style: "font-size:18px;font-weight:400;opacity:0.95", text: [c.baseService || c.car, c.locationName].filter(Boolean).join(" · ") + (more ? `   (+${more} more)` : "") }),
    ]);
    bannerLayer.appendChild(node);
    playBannerSound(c.repName);        // the funny sound, once for each banner that pops up (the rep's own if they have one)
    setTimeout(() => { node.remove(); bannerBusy = false; showNextBanner(); }, window.DEAL_BANNER_MS || 9000);
  }
  function announceNewCloses(closingData) {
    const all = closingData.perRep.flatMap((r) => r.closes.map((c) => ({ ...c, repName: r.name })));
    const keyOf = (c) => `${c.locationId}:${c.id}`;
    if (!baselineTaken) { all.forEach((c) => seenCloses.add(keyOf(c))); baselineTaken = true; return; }
    all.filter((c) => !seenCloses.has(keyOf(c))).forEach((c) => {
      if (!(Date.now() - Date.parse(c.closedAt) <= FRESH_MS)) { seenCloses.add(keyOf(c)); return; } // old or undated: quietly noted
      if (!(c.basePrice > 0)) return; // fresh but no price yet: check again on the next refresh
      seenCloses.add(keyOf(c));
      bannerQueue.push(c);
    });
    showNextBanner();
  }

  let latestLeaderboardRequestId = 0;
  async function load() {
    if (soundSupported) refreshAllSounds();        // sounds (and which rep has which) changed from another device show up here within a refresh or two
    const thisRequestId = ++latestLeaderboardRequestId;
    let closingData, arrivalData;
    try {
      const todayEastern = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
      // Two genuinely different questions, fetched separately: what they're closing
      // today (regardless of when it's scheduled), and what's actually arrived today
      // (real commission, only counting cars physically at the shop).
      [closingData, arrivalData] = await Promise.all([
        api(`/api/combined/salesrep-stats?period=day&date=${todayEastern}&dateBasis=closed`),
        api(`/api/combined/salesrep-stats?period=day&date=${todayEastern}`),
      ]);
    } catch (e) {
      if (thisRequestId !== latestLeaderboardRequestId) return;
      errorBanner.innerHTML = "";
      errorBanner.appendChild(el("div", { style: "color:var(--red);font-size:16px;margin-bottom:20px", text: "Couldn't load — retrying..." }));
      return;
    }
    if (thisRequestId !== latestLeaderboardRequestId) return;
    announceNewCloses(closingData);
    errorBanner.innerHTML = "";
    const allErrors = [...closingData.errors, ...arrivalData.errors];
    if (allErrors.length > 0) {
      errorBanner.appendChild(el("div", { style: "color:var(--red);font-size:14px;margin-bottom:16px", text: `Not reachable right now: ${[...new Set(allErrors.map((e) => e.locationName))].join(", ")}` }));
    }

    // Merge both by rep name into one row each - every rep who appears in either list
    // gets a row, defaulting to zero on whichever side they have no activity on.
    const byName = {};
    closingData.perRep.forEach((r) => { byName[r.name] = byName[r.name] || {}; byName[r.name].closing = r; });
    arrivalData.perRep.forEach((r) => { byName[r.name] = byName[r.name] || {}; byName[r.name].arrival = r; });
    const merged = Object.entries(byName).map(([name, { closing, arrival }]) => ({
      name,
      closeCount: closing ? closing.closeCount : 0,
      closedValue: closing ? closing.closedValue : 0,
      arrivedCount: arrival ? arrival.arrivedCount : 0,
      actualCommission: arrival ? arrival.actualCommission : 0,
    }));
    // Ranked by the total VALUE they closed today - not by commission, and not by how many deals.
    // A tie on value goes to whoever closed more deals. Anyone with nothing closed today (only
    // cars arriving from earlier deals) sorts below everyone who closed, ordered among themselves
    // by what actually showed.
    const ranked = merged.sort((a, b) =>
      b.closedValue - a.closedValue || b.closeCount - a.closeCount || b.actualCommission - a.actualCommission || a.name.localeCompare(b.name));

    list.innerHTML = "";
    if (ranked.length === 0) {
      list.appendChild(el("div", { class: "muted", style: "font-size:20px;text-align:center;margin-top:60px", text: "No activity yet today." }));
      return;
    }
    ranked.forEach((rep, i) => {
      const medal = medalFor(i);
      list.appendChild(el("div", {
        style: `display:flex;flex-wrap:wrap;align-items:center;gap:12px 24px;padding:20px 24px;margin-bottom:12px;background:${i === 0 ? "var(--cardAlt)" : "var(--card)"};border:0.5px solid ${i === 0 ? "var(--amber)" : "var(--border)"};border-radius:14px`,
      }, [
        el("div", { class: "mono", style: "font-size:32px;font-weight:600;color:var(--muted);width:56px;text-align:center", text: medal || `#${i + 1}` }),
        el("div", { style: "flex:1 1 120px;min-width:0", }, [
          el("div", { class: "oswald", style: "font-size:26px;font-weight:600;color:var(--text)", text: rep.name }),
        ]),
        el("div", { style: "text-align:center;width:180px;max-width:100%;border-right:1px solid var(--border);padding-right:20px" }, [
          el("div", { class: "muted", style: "font-size:11px;letter-spacing:0.03em", text: "CLOSING TODAY" }),
          el("div", { class: "mono", style: "font-size:24px;font-weight:600;color:var(--cyan);margin-top:2px", text: money(rep.closedValue) }),
          el("div", { class: "mono", style: "font-size:15px;color:var(--chrome)", text: `${rep.closeCount} deal${rep.closeCount !== 1 ? "s" : ""}` }),
        ]),
        el("div", { style: "text-align:right;width:200px;max-width:100%" }, [
          el("div", { class: "muted", style: "font-size:11px;letter-spacing:0.03em", text: "ARRIVED TODAY" }),
          el("div", { class: "mono", style: "font-size:24px;font-weight:600;color:var(--amber);margin-top:2px", text: `${rep.arrivedCount}` }),
          el("div", { class: "mono", style: "font-size:18px;font-weight:600;color:var(--green)", text: money(rep.actualCommission) }),
        ]),
      ]));
    });
  }

  await load();
  window._leaderboardInterval = setInterval(load, window.LEADERBOARD_POLL_MS || 15000);

  // Clean up the clock interval if the user navigates away - the main render() already
  // clears _leaderboardInterval, this just also stops the once-a-second clock tick.
  exitBtn.addEventListener("click", () => { clearInterval(clockInterval); unlockEvents.forEach((e) => document.removeEventListener(e, unlockSound, true)); stopCustomPlayback(); });
}

boot();
