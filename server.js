const express = require("express");
const cookieParser = require("cookie-parser");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const app = express();
app.set("trust proxy", 1);                  // behind the host's proxy, so a sign-in attempt is counted against the real visitor, not the proxy
app.use(express.json());
app.use(cookieParser());
app.use(express.static(path.join(__dirname, "public")));

const PORT = process.env.PORT || 3400;
const SESSION_SECRET = process.env.SESSION_SECRET || "change-me-session";
const OWNER_PASSWORD_HASH_ENV = process.env.OWNER_PASSWORD_HASH || "";
const DATA_DIR = process.env.DATA_DIR || __dirname;
const DATA_FILE = path.join(DATA_DIR, "data.json");

function hash(s) {
  return crypto.createHash("sha256").update(String(s)).digest("hex");
}
function newId() {
  return crypto.randomBytes(8).toString("hex");
}
function loadDB() {
  if (!fs.existsSync(DATA_FILE)) {
    const fresh = { locations: [], goals: [], ownerPasswordHash: OWNER_PASSWORD_HASH_ENV || null };
    fs.writeFileSync(DATA_FILE, JSON.stringify(fresh, null, 2));
    return fresh;
  }
  const db = JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
  if (!db.locations) db.locations = [];
  if (!db.goals) db.goals = [];
  if (!db.sounds) db.sounds = [];
  if (!db.repSounds) db.repSounds = [];
  if (!db.repPhotos) db.repPhotos = [];
  if (!db.tv) db.tv = { keyHash: null, createdAt: null, settings: { defaultSound: "random", volume: "medium" } };
  if (!db.tv.settings) db.tv.settings = { defaultSound: "random", volume: "medium" };
  if (!db.tv.settings.soundMethod) db.tv.settings.soundMethod = "auto";
  if (db.tv.settings.confetti === undefined) db.tv.settings.confetti = true;
  if (!db.tv.reports) db.tv.reports = [];
  if (!db.tv.test) db.tv.test = { seq: 0, sound: null };
  if (db.ownerPasswordHash === undefined) db.ownerPasswordHash = OWNER_PASSWORD_HASH_ENV || null;
  return db;
}
function saveDB(db) {
  fs.writeFileSync(DATA_FILE, JSON.stringify(db, null, 2));
}

// Logins signed before this moment are no longer accepted. Zero (the normal state) cuts nobody off; "Change password" can set it to log every other device out.
let sessionsValidAfter = 0;
try { sessionsValidAfter = Number(loadDB().sessionsValidAfter) || 0; } catch (e) { sessionsValidAfter = 0; }

// ---------- Auth: the owner password opens everything. A separate SALES TEAM password (set by the owner in Settings) opens only the Find-and-upsell screen. ----------
function signSession(role) {
  const payload = JSON.stringify({ role: role === "team" ? "team" : role === "va" ? "va" : "owner", ts: Date.now() });
  const sig = crypto.createHmac("sha256", SESSION_SECRET).update(payload).digest("hex");
  return Buffer.from(payload).toString("base64") + "." + sig;
}
// "owner", "team", or null. Older logins (made before roles existed) are owner logins.
function sessionRole(token) {
  if (!token || typeof token !== "string") return null;
  const [payloadB64, sig] = token.split(".");
  if (!payloadB64 || !sig) return null;
  const payload = Buffer.from(payloadB64, "base64").toString("utf8");
  const expectedSig = crypto.createHmac("sha256", SESSION_SECRET).update(payload).digest("hex");
  if (sig !== expectedSig) return null;
  let p; try { p = JSON.parse(payload); } catch (e) { return null; }
  if (sessionsValidAfter > 0 && !(p.ts >= sessionsValidAfter)) return null;
  if (p.role === "team") {
    const db = loadDB();
    if (!db.teamPassword || !(p.ts >= (db.teamValidAfter || 0)) || Date.now() - p.ts > 30 * 86400000) return null;      // team logins last 30 days, and stop when that password is changed or turned off
    return "team";
  }
  if (p.role === "va") {
    const db = loadDB();
    if (!db.vaPassword || !(p.ts >= (db.vaValidAfter || 0)) || Date.now() - p.ts > 30 * 86400000) return null;                    // VA logins last 30 days, and stop when that password is changed or turned off
    return "va";
  }
  return "owner";
}
function verifySession(token) { return sessionRole(token) === "owner"; }
function requireOwner(req, res, next) {
  const role = sessionRole(req.cookies.session);
  if (!role) return res.status(401).json({ error: "Not logged in." });
  if (role !== "owner") return res.status(403).json({ error: "That's for the owner only." });
  next();
}
function requireTeam(req, res, next) {
  const role = sessionRole(req.cookies.session);
  if (!role) return res.status(401).json({ error: "Not logged in." });
  if (role !== "owner" && role !== "team") return res.status(403).json({ error: "That's not part of your access." });          // the VA has their own screens and must never reach Find or the upsell routes
  req.role = role; next();
}
const teamHash = (pw, salt) => { salt = salt || crypto.randomBytes(16).toString("hex"); return { salt, hash: crypto.scryptSync(String(pw), salt, 64).toString("hex") }; };
const teamOk = (pw, rec) => { if (!rec || typeof pw !== "string") return false; const a = Buffer.from(teamHash(pw, rec.salt).hash, "hex"), b = Buffer.from(rec.hash, "hex"); return a.length === b.length && crypto.timingSafeEqual(a, b); };
const loginTries = new Map(), MAX_TRIES = 8, TRY_WINDOW = 15 * 60 * 1000;      // too many wrong passwords from one place: wait 15 minutes
const tooManyTries = (ip) => { const t = (loginTries.get(ip) || []).filter((x) => Date.now() - x < TRY_WINDOW); loginTries.set(ip, t); return t.length >= MAX_TRIES; };

app.get("/api/session", (req, res) => {
  const db = loadDB();
  const role = sessionRole(req.cookies.session);
  res.json({ loggedIn: !!role, role, needsSetup: !db.ownerPasswordHash });
});

app.post("/api/setup/owner-password", (req, res) => {
  const db = loadDB();
  if (db.ownerPasswordHash) return res.status(400).json({ error: "Already set up." });
  const { password } = req.body;
  if (!password || password.length < 4) return res.status(400).json({ error: "Password must be at least 4 characters." });
  db.ownerPasswordHash = hash(password);
  saveDB(db);
  res.cookie("session", signSession(), { httpOnly: true, maxAge: 365 * 24 * 60 * 60 * 1000, sameSite: "lax" });
  res.json({ ok: true });
});

app.post("/api/login", (req, res) => {
  const db = loadDB(), ip = req.ip;
  if (tooManyTries(ip)) return res.status(429).json({ error: "Too many wrong tries. Wait 15 minutes and try again." });
  const { password } = req.body || {};
  if (db.ownerPasswordHash && hash(password) === db.ownerPasswordHash) {
    loginTries.delete(ip);
    res.cookie("session", signSession("owner"), { httpOnly: true, maxAge: 365 * 24 * 60 * 60 * 1000, sameSite: "lax" });
    return res.json({ ok: true, role: "owner" });
  }
  if (db.teamPassword && teamOk(password, db.teamPassword)) {
    loginTries.delete(ip);
    res.cookie("session", signSession("team"), { httpOnly: true, maxAge: 30 * 24 * 60 * 60 * 1000, sameSite: "lax" });
    return res.json({ ok: true, role: "team" });
  }
  if (db.vaPassword && teamOk(password, db.vaPassword)) {
    loginTries.delete(ip);
    res.cookie("session", signSession("va"), { httpOnly: true, maxAge: 30 * 24 * 60 * 60 * 1000, sameSite: "lax" });
    return res.json({ ok: true, role: "va" });
  }
  const t = loginTries.get(ip) || []; t.push(Date.now()); loginTries.set(ip, t);
  res.status(401).json({ error: "Wrong password." });
});

app.post("/api/logout", (req, res) => {
  res.clearCookie("session");
  res.json({ ok: true });
});

// ---------- Location management ----------
app.get("/api/locations", requireOwner, (req, res) => {
  const db = loadDB();
  res.json(db.locations.map((l) => ({ id: l.id, name: l.name, url: l.url })));
});

app.post("/api/locations", requireOwner, (req, res) => {
  const db = loadDB();
  const { name, url, secret } = req.body;
  if (!name || !url || !secret) return res.status(400).json({ error: "Name, URL, and secret are all required." });
  const sameUrl = (u) => String(u).trim().toLowerCase().replace(/\/+$/, "");
  const twin = db.locations.find((l) => sameUrl(l.url) === sameUrl(url));
  if (twin) return res.status(400).json({ error: `That tracker is already added as "${twin.name}". Adding it twice would show every close twice.` });
  const entry = { id: newId(), name: name.trim(), url: url.trim().replace(/\/$/, ""), secret: secret.trim() };
  db.locations.push(entry);
  saveDB(db);
  res.json({ ok: true, id: entry.id });
});

app.delete("/api/locations/:id", requireOwner, (req, res) => {
  const db = loadDB();
  db.locations = db.locations.filter((l) => l.id !== req.params.id);
  saveDB(db);
  res.json({ ok: true });
});

// ---------- Goals - one per rep per cadence, matched by rep name across locations ----------
app.get("/api/goals", requireTeam, (req, res) => {
  const db = loadDB();
  res.json(db.goals);
});

app.post("/api/goals", requireOwner, (req, res) => {
  const db = loadDB();
  const { repName, metric, cadence, target } = req.body;
  if (!repName || !["commission", "closes", "value"].includes(metric) || !["week", "month"].includes(cadence) || !target) {
    return res.status(400).json({ error: "Rep, metric, cadence, and a real target are all required." });
  }
  // Only one active goal per rep+cadence+metric - setting a new one replaces the old.
  db.goals = db.goals.filter((g) => !(g.repName === repName && g.cadence === cadence && g.metric === metric));
  const goal = { id: newId(), repName, metric, cadence, target: parseFloat(target) };
  db.goals.push(goal);
  saveDB(db);
  res.json({ ok: true, goal });
});

app.delete("/api/goals/:id", requireOwner, (req, res) => {
  const db = loadDB();
  db.goals = db.goals.filter((g) => g.id !== req.params.id);
  saveDB(db);
  res.json({ ok: true });
});

// ---------- Combined stats - fetches raw close records from every configured location
// and computes everything from them here, so each real tracker's own endpoint stays simple.
async function fetchLocationCloses(loc, qs) {
  const r = await fetch(`${loc.url}/api/cross-location/salesrep-closes?secret=${encodeURIComponent(loc.secret)}&${qs}`, { signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

function periodQueryString(query) {
  const period = query.period || "month";
  const params = { period };
  if (query.date) params.date = query.date;
  if (query.month) params.month = query.month;
  if (query.startDate) { params.startDate = query.startDate; params.endDate = query.endDate; }
  if (query.dateBasis === "closed") params.dateBasis = "closed";
  return new URLSearchParams(params).toString();
}

// The combined sales rep numbers, lifted out of the route so the TV feed uses exactly the numbers the web leaderboard uses.
async function buildCombinedStats(db, query) {
  const qs = periodQueryString(query);
  const results = [];
  const errors = [];
  await Promise.all(db.locations.map(async (loc) => {
    try {
      const data = await fetchLocationCloses(loc, qs);
      results.push({ locationId: loc.id, locationName: loc.name, perRep: data.perRep || [], leftOut: data.leftOut || [] });
    } catch (e) {
      errors.push({ locationId: loc.id, locationName: loc.name, error: e.message || "Unreachable" });
    }
  }));

  // Merge by rep name into one big list of closes, tagged with which location each came from.
  const byRep = {};
  results.forEach((loc) => {
    loc.perRep.forEach((r) => {
      if (!byRep[r.name]) byRep[r.name] = { name: r.name, closes: [] };
      r.closes.forEach((c) => byRep[r.name].closes.push({ ...c, locationId: loc.locationId, locationName: loc.locationName }));
    });
  });

  const dayNames = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

  const perRep = Object.values(byRep).map((rep) => {
    const closes = rep.closes;
    const arrived = closes.filter((c) => c.status === "arrived");
    const noShow = closes.filter((c) => c.status === "no_show");
    const pending = closes.filter((c) => c.status !== "arrived" && c.status !== "no_show" && !c.isUpsell);
    const closedValue = closes.reduce((a, c) => a + c.basePrice, 0);
    const avgDealSize = closes.length ? closedValue / closes.length : 0;
    const duringHoursCount = closes.filter((c) => c.duringHours).length;
    const afterHoursCount = closes.length - duringHoursCount;

    // Commission needs each close's own location's rate, since rates can differ by
    // location - looked up from that location's perRep entry for this rep name.
    const rateFor = (locId, duringHours) => {
      const loc = results.find((l) => l.locationId === locId);
      const repAtLoc = loc ? loc.perRep.find((r) => r.name === rep.name) : null;
      if (!repAtLoc) return 0;
      return duringHours ? repAtLoc.commissionRate : repAtLoc.afterHoursCommissionRate;
    };
    let actualCommission = 0, projectedCommission = 0;
    closes.forEach((c) => {
      const rate = c.isUpsell ? 0 : rateFor(c.locationId, c.duringHours);      // an upsell counts toward closed value and deals, never commission
      const amt = c.basePrice * (rate / 100);
      c.commissionAmount = amt; // attached per-close so the frontend never has to approximate when filtering to one location
      projectedCommission += amt;
      if (c.status === "arrived") actualCommission += amt;
    });

    // By location
    const byLocation = {};
    closes.forEach((c) => {
      if (!byLocation[c.locationName]) byLocation[c.locationName] = { locationName: c.locationName, closeCount: 0, closedValue: 0, arrivedCount: 0 };
      byLocation[c.locationName].closeCount += 1;
      byLocation[c.locationName].closedValue += c.basePrice;
      if (c.status === "arrived") byLocation[c.locationName].arrivedCount += 1;
    });

    // By service
    const byService = {};
    closes.forEach((c) => {
      const key = c.baseService || "(not set)";
      byService[key] = (byService[key] || 0) + 1;
    });

    // By day of week (using closedAt - when the deal was actually closed)
    const byDayOfWeek = dayNames.map((name) => ({ day: name, count: 0 }));
    closes.forEach((c) => {
      const d = new Date(c.closedAt);
      if (!isNaN(d.getTime())) byDayOfWeek[d.getUTCDay()].count += 1;
    });

    // Days since last close
    const sorted = [...closes].sort((a, b) => (a.closedAt < b.closedAt ? 1 : -1));
    const lastCloseAt = sorted.length ? sorted[0].closedAt : null;
    const daysSinceLastClose = lastCloseAt ? Math.floor((Date.now() - new Date(lastCloseAt).getTime()) / (1000 * 60 * 60 * 24)) : null;

    // Possible duplicates: same customer name closed at more than one location within
    // the period - very likely one person mistakenly counted twice, or worth a glance.
    const byCustomer = {};
    closes.forEach((c) => { (byCustomer[(c.customerName || "").trim().toLowerCase()] = byCustomer[(c.customerName || "").trim().toLowerCase()] || []).push(c); });
    const possibleDuplicates = Object.values(byCustomer)
      .filter((group) => group.length > 1 && new Set(group.map((c) => c.locationName)).size > 1)
      .map((group) => ({ customerName: group[0].customerName, entries: group.map((c) => ({ car: c.car, locationName: c.locationName, date: c.date, basePrice: c.basePrice })) }));

    return {
      name: rep.name, closeCount: closes.length, closedValue, avgDealSize,
      arrivedCount: arrived.length, noShowCount: noShow.length, pendingCount: pending.length,
      noShowRate: (arrived.length + noShow.length) > 0 ? (noShow.length / (arrived.length + noShow.length)) * 100 : 0,
      actualCommission, projectedCommission, duringHoursCount, afterHoursCount,
      byLocation: Object.values(byLocation), byService, byDayOfWeek,
      daysSinceLastClose, possibleDuplicates,
      closes: closes.sort((a, b) => (a.closedAt < b.closedAt ? 1 : -1)),
    };
  }).sort((a, b) => b.closeCount - a.closeCount);

  // Bookings the owner marked as reschedules are kept out of the closing numbers; they come through here so the
  // Audit tab can list them and offer an undo.
  const leftOut = results.flatMap((l) => (l.leftOut || []).map((x) => ({ ...x, locationId: l.locationId, locationName: l.locationName })));
  return { perRep, errors, locationsQueried: results.map((r) => r.locationName), leftOut };
}
app.get("/api/combined/salesrep-stats", requireTeam, async (req, res) => res.json(await buildCombinedStats(loadDB(), req.query)));

// ---------- Combined Cleanup ----------
app.get("/api/combined/cleanup-list", requireOwner, async (req, res) => {
  const db = loadDB();
  const all = [];
  const possibleReschedules = [], leftOut = [], recentMerges = [];
  const errors = [], staff = {}, reps = {};
  await Promise.all(db.locations.map(async (loc) => {
    try {
      const r = await fetch(`${loc.url}/api/cross-location/cleanup-list?secret=${encodeURIComponent(loc.secret)}`, { signal: AbortSignal.timeout(10000) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const data = await r.json();
      staff[loc.id] = data.staff || []; reps[loc.id] = data.reps || [];
      (data.jobs || []).forEach((j) => all.push({ ...j, locationId: loc.id, locationName: loc.name }));
      (data.possibleReschedules || []).forEach((j) => possibleReschedules.push({ ...j, locationId: loc.id, locationName: loc.name }));
      (data.leftOut || []).forEach((j) => leftOut.push({ ...j, locationId: loc.id, locationName: loc.name }));
      (data.recentMerges || []).forEach((j) => recentMerges.push({ ...j, locationId: loc.id, locationName: loc.name }));
    } catch (e) {
      errors.push({ locationName: loc.name, error: e.message || "Unreachable" });
    }
  }));
  res.json({ jobs: all.sort((a, b) => (a.date < b.date ? 1 : -1)), errors, staff, reps, possibleReschedules: possibleReschedules.sort((a, b) => (a.closedAt < b.closedAt ? 1 : -1)), leftOut: leftOut.sort((a, b) => (a.closedAt < b.closedAt ? 1 : -1)), recentMerges: recentMerges.sort((a, b) => (a.mergedAt < b.mergedAt ? 1 : -1)) });
});

// Why prices are missing, per location: how many jobs with a rep have no price, whether a price was ever written, and whether that shop's live link to GHL is connected (without it a price typed into the title in GHL after the booking can never arrive).
app.get("/api/combined/price-health", requireOwner, async (req, res) => {
  const db = loadDB(), out = [];
  await Promise.all(db.locations.map(async (loc) => {
    try {
      const r = await fetch(`${loc.url}/api/cross-location/price-health?secret=${encodeURIComponent(loc.secret)}`, { signal: AbortSignal.timeout(10000) });
      if (r.status === 404) { out.push({ locationId: loc.id, name: loc.name, ok: false, old: true }); return; }          // that shop has not been updated yet
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      out.push({ locationId: loc.id, name: loc.name, ok: true, ...(await r.json()) });
    } catch (e) { out.push({ locationId: loc.id, name: loc.name, ok: false, error: e.message || "Unreachable" }); }
  }));
  res.json({ locations: db.locations.map((l) => out.find((o) => o.locationId === l.id)).filter(Boolean) });
});

app.post("/api/combined/cleanup-fix", requireOwner, async (req, res) => {
  const db = loadDB();
  const { locationId, saleId, ...fix } = req.body;
  const loc = db.locations.find((l) => l.id === locationId);
  if (!loc) return res.status(404).json({ error: "Location not found." });
  try {
    const r = await fetch(`${loc.url}/api/cross-location/cleanup-fix?secret=${encodeURIComponent(loc.secret)}`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ saleId, ...fix }), signal: AbortSignal.timeout(10000),
    });
    if (!r.ok) { const err = await r.json().catch(() => ({})); return res.status(r.status).json({ error: err.error || `HTTP ${r.status}` }); }
    res.json({ ok: true });
  } catch (e) {
    res.status(502).json({ error: e.message || "Couldn't reach that location." });
  }
});

// ---------- Editing and adding jobs at a location ----------
// Calls one of a location's cross-location endpoints and reports back plainly. A location that hasn't
// been updated yet doesn't have these endpoints at all, which comes back as a web page rather than
// JSON - so that gets a clear "needs the update" message instead of a confusing failure.
async function callLocation(loc, path, body) {
  const url = `${loc.url}${path}${path.includes("?") ? "&" : "?"}secret=${encodeURIComponent(loc.secret)}`;
  const r = await fetch(url, { method: body ? "POST" : "GET", headers: { "Content-Type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(10000) });
  let data = null;
  try { data = await r.json(); } catch (e) {}
  // Not JSON and either "not found" or a normal page = this isn't our API (an older tracker). A 5xx page is just an outage.
  return { status: r.status, ok: r.ok, data, notOurApi: data === null && (r.status === 404 || r.ok) };
}
const NEEDS_UPDATE = (name) => `${name} needs the latest tracker update before jobs can be edited from here.`;

app.get("/api/combined/salesreps", requireTeam, async (req, res) => {
  const db = loadDB();
  const out = await Promise.all(db.locations.map(async (loc) => {
    const base = { locationId: loc.id, locationName: loc.name, salesReps: [] };
    try {
      const r = await callLocation(loc, "/api/cross-location/salesreps");
      if (r.notOurApi) return { ...base, needsUpdate: true };
      if (!r.ok) return { ...base, error: (r.data && r.data.error) || `HTTP ${r.status}` };
      return { ...base, salesReps: r.data.salesReps || [] };
    } catch (e) { return { ...base, error: e.message || "Unreachable" }; }
  }));
  res.json({ locations: out });
});

async function proxyWrite(req, res, path) {
  const db = loadDB();
  const { locationId, ...rest } = req.body;
  const loc = db.locations.find((l) => l.id === locationId);
  if (!loc) return res.status(404).json({ error: "Location not found." });
  try {
    const r = await callLocation(loc, path, rest);
    if (r.notOurApi) return res.status(409).json({ error: NEEDS_UPDATE(loc.name), needsUpdate: true });
    if (!r.ok) return res.status(r.status).json(r.data || { error: `HTTP ${r.status}` });
    res.json(r.data || { ok: true });
  } catch (e) {
    res.status(502).json({ error: e.message || "Couldn't reach that location." });
  }
}
app.post("/api/combined/job-edit", requireOwner, (req, res) => proxyWrite(req, res, "/api/cross-location/job-edit"));
app.post("/api/combined/job-add", requireOwner, (req, res) => proxyWrite(req, res, "/api/cross-location/job-add"));
app.post("/api/combined/job-merge", requireOwner, (req, res) => proxyWrite(req, res, "/api/cross-location/job-merge"));

// ---------- Change password (Settings) ----------
// Needs the CURRENT password even though you're logged in, so a phone left unlocked can't be used to lock you out. After 5 wrong tries it refuses for 15 minutes.
const pwTries = { count: 0, lockedUntil: 0 };
app.post("/api/change-password", requireOwner, (req, res) => {
  const now = Date.now();
  if (pwTries.lockedUntil > now) return res.status(429).json({ error: "Too many wrong tries. Wait a few minutes and try again." });
  const { currentPassword, newPassword, logOutOthers } = req.body || {};
  if (typeof currentPassword !== "string" || typeof newPassword !== "string") return res.status(400).json({ error: "Enter your current password and a new one." });
  const db = loadDB();
  if (!db.ownerPasswordHash || hash(currentPassword) !== db.ownerPasswordHash) {
    pwTries.count += 1;
    if (pwTries.count >= 5) { pwTries.lockedUntil = now + 15 * 60 * 1000; pwTries.count = 0; }
    return res.status(401).json({ error: "The current password isn't right." });
  }
  pwTries.count = 0;
  if (newPassword.length < 4) return res.status(400).json({ error: "The new password must be at least 4 characters." });
  if (newPassword === currentPassword) return res.status(400).json({ error: "The new password must be different from the current one." });
  db.ownerPasswordHash = hash(newPassword);
  const others = logOutOthers === true;
  if (others) { sessionsValidAfter = Date.now(); db.sessionsValidAfter = sessionsValidAfter; }   // every login made before this moment stops working
  saveDB(db);
  res.cookie("session", signSession(), { httpOnly: true, maxAge: 365 * 24 * 60 * 60 * 1000, sameSite: "lax" });   // this device stays logged in
  res.json({ ok: true, loggedOutOthers: others });
});
// Lets Settings warn when the Railway recovery variable is still set (it would overwrite the password on every restart). Never reveals its value.
app.get("/api/password-status", requireOwner, (req, res) => {
  res.json({ resetVariableSet: !!process.env.RESET_OWNER_PASSWORD });
});

// Password recovery that leaves all your data alone. Only someone with access to the hosting
// account can set environment variables, so this can't be triggered from the website:
// set RESET_OWNER_PASSWORD, let it redeploy, log in with that password, then DELETE the
// variable (otherwise it re-applies on every restart). Locations and goals are untouched.
if (process.env.RESET_OWNER_PASSWORD) {
  const pw = String(process.env.RESET_OWNER_PASSWORD).trim();
  if (pw.length >= 4) {
    const db = loadDB();
    db.ownerPasswordHash = hash(pw);
    saveDB(db);
    console.log("Owner password was reset from RESET_OWNER_PASSWORD. Remove that variable now so it doesn't re-apply on every restart.");
  } else {
    console.log("RESET_OWNER_PASSWORD is shorter than 4 characters - ignored.");
  }
}


// ---------- Custom deal sounds ----------
// Sounds the owner adds for the leaderboard's "Deal closed!" banner. The files live in the data folder (so every screen, including the TV, gets them);
// only the owner can add, hear-list or delete them. A file is accepted only if its first bytes really are audio, whatever its name says.
const SOUNDS_DIR = path.join(DATA_DIR, "sounds");
const MAX_SOUND_BYTES = 3 * 1024 * 1024;
const MAX_SOUNDS = 20;
function detectAudio(b) {
  if (!Buffer.isBuffer(b) || b.length < 12) return null;
  const ascii = (a, z) => b.toString("latin1", a, z);
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WAVE") return { mime: "audio/wav", ext: "wav" };
  if (ascii(0, 4) === "OggS") return { mime: "audio/ogg", ext: "ogg" };
  if (ascii(0, 4) === "fLaC") return { mime: "audio/flac", ext: "flac" };
  if (ascii(4, 8) === "ftyp") return { mime: "audio/mp4", ext: "m4a" };
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return { mime: "audio/webm", ext: "webm" };
  if (ascii(0, 3) === "ID3") return { mime: "audio/mpeg", ext: "mp3" };
  if (b[0] === 0xff && (b[1] & 0xe0) === 0xe0) {                 // a frame header: MP3 (layer bits set) or raw AAC (layer bits zero)
    if ((b[1] & 0x06) === 0) return { mime: "audio/aac", ext: "aac" };
    if ((b[1] & 0x18) !== 0x08) return { mime: "audio/mpeg", ext: "mp3" };
  }
  return null;
}
const publicSound = (s) => ({ id: s.id, name: s.name, mime: s.mime, size: s.size, addedAt: s.addedAt, tvReady: !!s.tvWav });
app.get("/api/sounds", requireOwner, (req, res) => {
  res.json(loadDB().sounds.map(publicSound));
});
app.post("/api/sounds", requireOwner, express.raw({ type: () => true, limit: MAX_SOUND_BYTES }), (req, res) => {
  const body = req.body;
  if (!Buffer.isBuffer(body) || body.length === 0) return res.status(400).json({ error: "No sound was received." });
  const kind = detectAudio(body);
  if (!kind) return res.status(400).json({ error: "That doesn't look like an audio file. Use an MP3, WAV, OGG or M4A." });
  const db = loadDB();
  if (db.sounds.length >= MAX_SOUNDS) return res.status(400).json({ error: `You already have ${MAX_SOUNDS} sounds. Delete one first.` });
  const name = String(req.query.name || "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/[<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 40) || "My sound";   // tabs and line breaks count as spaces; < and > are dropped
  const id = newId();
  try {
    fs.mkdirSync(SOUNDS_DIR, { recursive: true });
    fs.writeFileSync(path.join(SOUNDS_DIR, `${id}.${kind.ext}`), body);
  } catch (e) { return res.status(500).json({ error: "Couldn't save that sound on the server." }); }
  const sound = { id, name, mime: kind.mime, ext: kind.ext, size: body.length, addedAt: new Date().toISOString() };
  db.sounds.push(sound);
  saveDB(db);
  res.json(publicSound(sound));
});
app.get("/api/sounds/:id/file", requireOwner, (req, res) => {
  if (!/^[a-f0-9]{16}$/.test(req.params.id)) return res.status(404).json({ error: "Sound not found." });
  const sound = loadDB().sounds.find((s) => s.id === req.params.id);
  const file = sound && path.join(SOUNDS_DIR, `${sound.id}.${sound.ext}`);
  if (!sound || !fs.existsSync(file)) return res.status(404).json({ error: "Sound not found." });
  res.set({ "Content-Type": sound.mime, "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; sandbox", "Cache-Control": "private, max-age=86400" });
  res.send(fs.readFileSync(file));
});
app.delete("/api/sounds/:id", requireOwner, (req, res) => {
  if (!/^[a-f0-9]{16}$/.test(req.params.id)) return res.status(404).json({ error: "Sound not found." });
  const db = loadDB();
  const sound = db.sounds.find((s) => s.id === req.params.id);
  if (!sound) return res.status(404).json({ error: "Sound not found." });
  db.sounds = db.sounds.filter((s) => s.id !== sound.id);
  db.repSounds = db.repSounds.filter((r) => r.choice !== "custom:" + sound.id);   // a rep set to this sound goes back to the default
  saveDB(db);
  try { fs.unlinkSync(path.join(SOUNDS_DIR, `${sound.id}.${sound.ext}`)); } catch (e) { /* the record is gone; a missing file is fine */ }
  try { fs.unlinkSync(path.join(SOUNDS_DIR, `${sound.id}.tv.wav`)); } catch (e) { /* it may never have had a Roku copy */ }
  res.json({ ok: true });
});

// ---------- A sound for each rep ----------
// When a rep closes a deal, THEIR sound plays on the leaderboard instead of the screen's usual one. A rep is matched by name (ignoring capitals and extra
// spaces), so the same person at two locations is one rep. The choice is a built-in sound, or one of the owner's own uploaded sounds. Reps with
// nothing set ("default") use whatever each screen is set to.
const BUILTIN_SOUND_KEYS = ["chaching", "airhorn", "kazoo", "boing", "party", "duck"];   // must match the built-in sounds on the leaderboard (a test checks that they do)
const MAX_REP_SOUNDS = 200;
const repKey = (name) => String(name || "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().toLowerCase();
const repDisplayName = (name) => String(name || "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/[<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 60);
app.get("/api/rep-sounds", requireOwner, (req, res) => {
  res.json(loadDB().repSounds.map((r) => ({ key: r.key, name: r.name, choice: r.choice })));
});
app.put("/api/rep-sounds", requireOwner, (req, res) => {
  const { name, choice } = req.body || {};
  const display = repDisplayName(name), key = repKey(display);
  if (typeof name !== "string" || !key) return res.status(400).json({ error: "Choose a rep." });
  const db = loadDB();
  if (choice === "default" || choice === null || choice === "") {                    // back to "use the screen's choice"
    db.repSounds = db.repSounds.filter((r) => r.key !== key);
    saveDB(db);
    return res.json({ ok: true, key, choice: "default" });
  }
  const valid = typeof choice === "string" && (BUILTIN_SOUND_KEYS.includes(choice) || (/^custom:[a-f0-9]{16}$/.test(choice) && db.sounds.some((s) => s.id === choice.slice(7))));
  if (!valid) return res.status(400).json({ error: "That sound isn't available." });
  const existing = db.repSounds.find((r) => r.key === key);
  if (!existing && db.repSounds.length >= MAX_REP_SOUNDS) return res.status(400).json({ error: "That's too many reps with their own sound." });
  if (existing) { existing.name = display; existing.choice = choice; } else db.repSounds.push({ key, name: display, choice });
  saveDB(db);
  res.json({ ok: true, key, name: display, choice });
});

// =====================================================================================================================================
// ROKU TV APP
// A Roku can't show a web page, so the leaderboard is a small private Roku app instead. It shows the same ranking and the same "Deal closed"
// banners, and plays the same sounds. It asks the tracker for a TV-ONLY feed using a TV key; that key can read the leaderboard and fetch the
// sounds and can do NOTHING else, and the owner can turn it off at any time. "Download the Roku app" makes a fresh key and builds the app with
// that key already inside, so nothing has to be typed on the remote.
// =====================================================================================================================================
const zlib = require("zlib");
const ROKU_DIR = path.join(__dirname, "roku");
const TV_VOLUMES = { low: 40, medium: 70, high: 100 };
const TV_SOUND_METHODS = ["auto", "effects", "player"];   // how the Roku plays a sound: try both ways (auto), or only the sound-effects player, or only the audio player
let tvLastSeenAt = 0;                                      // when the TV last asked for the feed (kept in memory only: it is just "is the TV alive right now")
let tvReportTimes = [];
const sha256 = (x) => crypto.createHash("sha256").update(String(x)).digest("hex");
const hashInt = (x) => parseInt(sha256(x).slice(0, 8), 16);

function tvAuth(req, res, next) {
  const db = loadDB();
  const key = String(req.get("x-tv-key") || "");
  if (!db.tv.keyHash || !key) return res.status(401).json({ error: "Not allowed." });
  const a = Buffer.from(sha256(key)), b = Buffer.from(db.tv.keyHash);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return res.status(401).json({ error: "Not allowed." });
  next();
}

// Which sound a deal gets on the TV, worked out here so the Roku only has to play it: the rep's own sound if they have one and it is ready for the Roku,
// otherwise the TV's default. "Random" is picked from the deal itself, so the same deal always gets the same sound. Off means silent for everyone.
// A sound choice (a built-in key, "custom:<id>", "random" or "custom-random") turned into the sound the Roku plays. A choice that isn't ready for the Roku yet becomes a built-in sound, never silence.
const tvReadyCustom = (db) => db.sounds.filter((s) => s.tvWav).map((s) => s.id);
const tvUsable = (db, c) => typeof c === "string" && (BUILTIN_SOUND_KEYS.includes(c) || (c.indexOf("custom:") === 0 && tvReadyCustom(db).includes(c.slice(7))));
function tvSoundFromChoice(db, choice, closeKey) {
  const readyCustom = tvReadyCustom(db), fallback = BUILTIN_SOUND_KEYS[hashInt("fallback:" + closeKey) % BUILTIN_SOUND_KEYS.length];
  if (choice === "random") { const pool = BUILTIN_SOUND_KEYS.concat(readyCustom.map((id) => "custom:" + id)); choice = pool[hashInt(closeKey) % pool.length]; }
  else if (choice === "custom-random") choice = readyCustom.length ? "custom:" + readyCustom[hashInt(closeKey) % readyCustom.length] : fallback;
  if (BUILTIN_SOUND_KEYS.includes(choice)) return { kind: "builtin", key: choice };
  if (tvUsable(db, choice)) return { kind: "custom", id: choice.slice(7), fallback };
  return { kind: "builtin", key: fallback };
}
// Which sound a deal gets on the TV, worked out here so the Roku only has to play it. A bigger deal (tier 1 to 3) gets the sound the owner picked for its size, if they picked one; otherwise the rep's own sound if they have one
// and it is ready for the Roku, otherwise the TV's default. "Random" is picked from the deal itself, so the same deal always gets the same sound. Off means silent for everyone.
function resolveTvSound(db, repName, closeKey, tier) {
  const settings = db.tv.settings;
  if (settings.defaultSound === "off") return null;
  if (tier > 0) { const pick = tvCelebrateView(settings).sounds[tier]; if (pick === "off") return null; if (pick) return tvSoundFromChoice(db, pick, closeKey); }
  const rep = db.repSounds.find((r) => r.key === repKey(repName));
  return tvSoundFromChoice(db, rep && tvUsable(db, rep.choice) ? rep.choice : settings.defaultSound, closeKey);
}
// ---- Celebrations by deal size: the bigger the deal, the bigger the banner (and, if you pick one, the sound) ----
// Tier 0 is every deal under the first amount; tiers 1, 2 and 3 start at the three amounts. The owner sets the amounts, how long each is on screen, and a sound for tiers 1 to 3.
const TV_CELEBRATE_DEFAULTS = { enabled: false, thresholds: [500, 1000, 2000], seconds: [9, 12, 15, 20], sounds: ["", "", "", ""] };
const tvCelebrateView = (st) => {
  const c = (st && st.celebrate) || {}, arr = (v, d, n) => (Array.isArray(v) && v.length === n ? v.slice() : d.slice());
  return { enabled: c.enabled === true, thresholds: arr(c.thresholds, TV_CELEBRATE_DEFAULTS.thresholds, 3), seconds: arr(c.seconds, TV_CELEBRATE_DEFAULTS.seconds, 4), sounds: arr(c.sounds, TV_CELEBRATE_DEFAULTS.sounds, 4) };
};
const tvTierOf = (cel, priceCents) => {
  if (!cel.enabled || !Number.isFinite(priceCents) || priceCents <= 0) return 0;
  let t = 0; cel.thresholds.forEach((x, i) => { if (priceCents / 100 >= x) t = i + 1; }); return t;
};
function tvCelebrateCheck(db, b) {
  if (!b || typeof b !== "object") return { error: "Nothing to change." };
  const out = {}, int = (n) => Number.isInteger(n);
  if (b.enabled !== undefined) { if (typeof b.enabled !== "boolean") return { error: "Celebrations must be on or off." }; out.enabled = b.enabled; }
  if (b.thresholds !== undefined) {
    const t = b.thresholds;
    if (!Array.isArray(t) || t.length !== 3 || !t.every((x) => int(x) && x >= 1 && x <= 1000000)) return { error: "Give three whole-dollar amounts." };
    if (!(t[0] < t[1] && t[1] < t[2])) return { error: "Each amount has to be bigger than the one before it." };
    out.thresholds = t;
  }
  if (b.seconds !== undefined) {
    const t = b.seconds;
    if (!Array.isArray(t) || t.length !== 4 || !t.every((x) => int(x) && x >= 5 && x <= 30)) return { error: "Each celebration stays on screen between 5 and 30 seconds." };
    out.seconds = t;
  }
  if (b.sounds !== undefined) {
    const t = b.sounds, ok = (c, i) => c === "" || (i > 0 && (c === "off" || c === "random" || c === "custom-random" || BUILTIN_SOUND_KEYS.includes(c) || (/^custom:[a-f0-9]{16}$/.test(c) && tvReadyCustom(db).includes(c.slice(7)))));
    if (!Array.isArray(t) || t.length !== 4 || !t.every((c, i) => typeof c === "string" && ok(c, i))) return { error: "One of those sounds isn't available on the Roku yet." };
    out.sounds = t;
  }
  return { clean: out };
}
const easternDay = (d) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);


// ---- what the TV's rep rows show besides the numbers: a badge (initials on a color), and progress toward the rep's goal ----
const REP_COLORS = ["0x3B82F6FF", "0x22C55EFF", "0xF59E0BFF", "0xA855F7FF", "0xEF4444FF", "0x14B8A6FF", "0xEC4899FF", "0x6366F1FF"];
const repColor = (name) => REP_COLORS[parseInt(sha256(repKey(name)).slice(0, 2), 16) % REP_COLORS.length];     // the same rep always gets the same color
const repInitials = (name) => {
  const words = String(name || "").trim().split(/\s+/).filter(Boolean).map((w) => Array.from(w)[0]);
  if (!words.length) return "?";
  return (words.length > 1 ? words[0] + words[words.length - 1] : words[0]).toUpperCase();
};
// Goal progress exactly as the web screens work it out: closes and value count deals CLOSED in the week/month, commission counts real commission from cars
// that ARRIVED. A rep with a weekly goal shows that one; otherwise their monthly one. Remembered for a minute, so the TV never makes the shops work harder.
let tvGoalCache = { at: 0, key: "", data: {} };
async function tvGoalProgress(db) {
  const goals = (db.goals || []).filter((g) => g && g.repName && Number(g.target) > 0 && (g.cadence === "week" || g.cadence === "month"));
  if (!goals.length) return {};
  const today = easternDay(new Date());
  const key = JSON.stringify(goals.map((g) => [g.repName, g.metric, g.cadence, g.target])) + today;
  if (tvGoalCache.key === key && Date.now() - tvGoalCache.at < 60000) return tvGoalCache.data;
  try {
    const byCadence = {};
    await Promise.all(Array.from(new Set(goals.map((g) => g.cadence))).map(async (cad) => {
      const [c, a] = await Promise.all([buildCombinedStats(db, { period: cad, date: today, dateBasis: "closed" }), buildCombinedStats(db, { period: cad, date: today })]);
      byCadence[cad] = { closing: Object.fromEntries(c.perRep.map((r) => [r.name, r])), arrival: Object.fromEntries(a.perRep.map((r) => [r.name, r])) };
    }));
    const out = {};
    goals.slice().sort((x, y) => (x.cadence === "week" ? 0 : 1) - (y.cadence === "week" ? 0 : 1)).forEach((g) => {
      if (out[g.repName]) return;
      const s = byCadence[g.cadence], c = s.closing[g.repName], a = s.arrival[g.repName];
      const current = g.metric === "commission" ? (a ? a.actualCommission : 0) : g.metric === "value" ? (c ? c.closedValue : 0) : (c ? c.closeCount : 0);
      const isCount = g.metric === "closes", toUnits = (n) => (isCount ? Math.round(n) : Math.round((Number(n) || 0) * 100));
      out[g.repName] = { cadence: g.cadence, metric: g.metric, pct: Math.min(100, Math.round((current / g.target) * 100)), current: toUnits(current), target: toUnits(g.target) };
    });
    tvGoalCache = { at: Date.now(), key, data: out };
    return out;
  } catch (e) { return {}; }             // goals are a nice extra: if they can't be worked out, the leaderboard still shows
}

// Exactly what the web leaderboard shows: the same two questions (what each rep closed today; what actually arrived today), merged by rep name,
// ranked by value closed, then deals closed, then commission, then name. All money goes out as WHOLE CENTS: the TV's numbers are single-precision
// and would lose cents on larger amounts if decimals were used.
async function buildTvBase(db) {
  const today = easternDay(new Date());
  const goalsP = tvGoalProgress(db);       // started at once, alongside the main questions, so the goal bars never add a second round of waiting
  const [closing, arrival] = await Promise.all([buildCombinedStats(db, { period: "day", date: today, dateBasis: "closed" }), buildCombinedStats(db, { period: "day", date: today })]);
  const byName = {};
  closing.perRep.forEach((r) => { byName[r.name] = byName[r.name] || {}; byName[r.name].closing = r; });
  arrival.perRep.forEach((r) => { byName[r.name] = byName[r.name] || {}; byName[r.name].arrival = r; });
  const merged = Object.entries(byName).map(([name, { closing: c, arrival: a }]) => ({ name, closeCount: c ? c.closeCount : 0, closedValue: c ? c.closedValue : 0, arrivedCount: a ? a.arrivedCount : 0, commission: a ? a.actualCommission : 0 }));
  merged.sort((x, y) => y.closedValue - x.closedValue || y.closeCount - x.closeCount || y.commission - x.commission || x.name.localeCompare(y.name));
  const cents = (n) => Math.round((Number(n) || 0) * 100);
  // the goal bars get at most 2.5 more seconds once the main numbers are in; if they aren't ready, the last known ones are used
  const goals = await Promise.race([goalsP, new Promise((resolve) => setTimeout(() => resolve(tvGoalCache.data || {}), 2500))]);
  const rows = merged.map((r, i) => ({ rank: i + 1, name: r.name, initials: repInitials(r.name), color: repColor(r.name), closedCents: cents(r.closedValue), closeCount: r.closeCount, arrivedCount: r.arrivedCount, commissionCents: cents(r.commission), goal: goals[r.name] || null }));
  const totals = { closedCents: rows.reduce((a, r) => a + r.closedCents, 0), closeCount: rows.reduce((a, r) => a + r.closeCount, 0), arrivedCount: rows.reduce((a, r) => a + r.arrivedCount, 0), commissionCents: rows.reduce((a, r) => a + r.commissionCents, 0) };
  const closes = closing.perRep.flatMap((r) => r.closes.map((c) => ({ key: `${c.locationId}:${c.id}`, repName: r.name, priceCents: cents(c.basePrice), service: c.baseService || c.car || "", location: c.locationName || "", closedAtMs: Date.parse(c.closedAt) })));
  return { rows, closes, totals, unreachable: Array.from(new Set([...closing.errors, ...arrival.errors].map((e) => e.locationName))) };
}

// ---- "This month": the month's closed value, all shops together. There is a lot more to add up than for today, so it is asked for separately, remembered for a couple of
// minutes and refreshed in the background. The TV never waits on it (only the very first request, once, for at most 2.5 seconds).
const TV_MONTH_REFRESH_MS = Number(process.env.TV_MONTH_REFRESH_MS) || 2 * 60 * 1000, TV_MONTH_MAX_AGE_MS = 30 * 60 * 1000;     // (the interval can be shortened for testing)
let tvMonthCache = { at: 0, data: null }, tvMonthBuilding = null;
async function buildTvMonth(db) {
  const now = new Date(), today = easternDay(now);
  const st = await buildCombinedStats(db, { period: "month", date: today, dateBasis: "closed" });
  const cents = (n) => Math.round((Number(n) || 0) * 100);
  const reps = (st.perRep || []).map((r) => ({ name: r.name, initials: repInitials(r.name), color: repColor(r.name), closedCents: cents(r.closedValue), closeCount: r.closeCount || 0 }))
    .filter((r) => r.closedCents > 0 || r.closeCount > 0).sort((a, b) => b.closedCents - a.closedCents || b.closeCount - a.closeCount || a.name.localeCompare(b.name)).map((r, i) => ({ rank: i + 1, ...r }));
  return { label: new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", month: "long", year: "numeric" }).format(now), day: today,
    closedCents: reps.reduce((a, r) => a + r.closedCents, 0), closeCount: reps.reduce((a, r) => a + r.closeCount, 0), repCount: reps.length, rows: reps.slice(0, 8),
    unreachable: Array.from(new Set((st.errors || []).map((e) => e.locationName))) };
}
function tvMonthFresh() {
  if (tvMonthBuilding) return tvMonthBuilding;
  tvMonthBuilding = buildTvMonth(loadDB()).then((data) => { tvMonthCache = { at: Date.now(), data }; return data; }).finally(() => { tvMonthBuilding = null; });
  return tvMonthBuilding;
}
async function tvMonthEnsure() {
  const age = Date.now() - tvMonthCache.at, wrongMonth = tvMonthCache.data && String(tvMonthCache.data.day).slice(0, 7) !== easternDay(new Date()).slice(0, 7);
  if (!tvMonthCache.data || wrongMonth || age > TV_MONTH_MAX_AGE_MS) { try { await Promise.race([tvMonthFresh(), new Promise((r) => setTimeout(r, 2500))]); } catch (e) { /* no month yet: the TV just says so */ } }
  else if (age > TV_MONTH_REFRESH_MS) tvMonthFresh().catch(() => {});
}
// The shop answers (the slow part) are kept apart from everything that comes from YOUR settings (sounds, volume, confetti, test button, photos, the clock),
// which is added fresh every time, so a change in Settings reaches the TV at once even when the shop answers are a little old.
function assembleTvFeed(db, base, stale) {
  const now = Date.now();
  const photoOf = (name) => { const p = (db.repPhotos || []).find((x) => x.key === repKey(name)); return p ? { id: p.id } : null; };
  const rows = base.rows.map((r) => ({ ...r, photo: photoOf(r.name) }));
  const cel = tvCelebrateView(db.tv.settings);
  const closes = base.closes.map((c) => { const tier = tvTierOf(cel, c.priceCents); return { key: c.key, repName: c.repName, priceCents: c.priceCents, service: c.service, location: c.location, ageSec: Number.isFinite(c.closedAtMs) ? Math.round((now - c.closedAtMs) / 1000) : null, tier, sound: resolveTvSound(db, c.repName, c.key, tier) }; });
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hourCycle: "h23", hour: "numeric", minute: "numeric", second: "numeric" }).formatToParts(new Date(now)).filter((p) => p.type !== "literal").map((p) => [p.type, Number(p.value)]));
  const settings = db.tv.settings, ready = db.sounds.filter((s) => s.tvWav).map((s) => s.id), need = new Set();
  if (settings.defaultSound === "random" || settings.defaultSound === "custom-random") ready.forEach((id) => need.add(id));
  else if (typeof settings.defaultSound === "string" && settings.defaultSound.indexOf("custom:") === 0 && ready.includes(settings.defaultSound.slice(7))) need.add(settings.defaultSound.slice(7));
  db.repSounds.forEach((r) => { if (r.choice.indexOf("custom:") === 0 && ready.includes(r.choice.slice(7))) need.add(r.choice.slice(7)); });
  cel.sounds.forEach((c) => { if (c === "random" || c === "custom-random") ready.forEach((id) => need.add(id)); else if (typeof c === "string" && c.indexOf("custom:") === 0 && ready.includes(c.slice(7))) need.add(c.slice(7)); });
  return { now: new Date(now).toISOString(), clock: { h: parts.hour || 0, m: parts.minute || 0, s: parts.second || 0 }, volume: TV_VOLUMES[settings.volume] || 70, soundMethod: settings.soundMethod || "auto", confetti: settings.confetti !== false, display: tvDisplayView(settings), month: (tvMonthCache.data && String(tvMonthCache.data.day).slice(0, 7) === easternDay(new Date(now)).slice(0, 7)) ? { ...tvMonthCache.data, rows: tvMonthCache.data.rows.map((r) => ({ ...r, photo: photoOf(r.name) })) } : null, totals: base.totals, test: { seq: db.tv.test.seq || 0, sound: db.tv.test.sound, ...(db.tv.test.tier !== undefined ? { tier: db.tv.test.tier, priceCents: db.tv.test.priceCents, repName: db.tv.test.repName, service: db.tv.test.service, location: db.tv.test.location } : {}) }, celebrate: { enabled: cel.enabled, seconds: cel.seconds }, rows, closes, customSounds: Array.from(need), unreachable: base.unreachable, ...(stale ? { stale: true } : {}) };
}
// Asking the shops can be slow (a shop that is waking up, or busy). The TV gives up on a refresh after a while, so:
//  - only ONE round of questions is ever in progress; a second TV request joins it instead of starting another
//  - if the shops take longer than 7 seconds and we already have an earlier answer, the TV gets that one straight away (marked "stale") while the new one
//    finishes in the background; the numbers are at most one refresh old and the TV never ends up with an empty board
//  - how long each round took is remembered, and shown in Settings, so a slow shop can be spotted
const TV_FEED_WAIT_MS = 7000, TV_FEED_MAX_AGE_MS = 10 * 60 * 1000;
let tvBaseCache = { at: 0, data: null }, tvBaseBuilding = null;
const tvFeedStats = { lastMs: null, slowestMs: 0, staleServed: 0, lastAt: null };
function tvBaseFresh() {
  if (tvBaseBuilding) return tvBaseBuilding;
  const t0 = Date.now();
  tvBaseBuilding = buildTvBase(loadDB()).then((data) => {
    const ms = Date.now() - t0;
    tvBaseCache = { at: Date.now(), data };
    tvFeedStats.lastMs = ms; tvFeedStats.lastAt = new Date().toISOString(); if (ms > tvFeedStats.slowestMs) tvFeedStats.slowestMs = ms;
    return data;
  }).finally(() => { tvBaseBuilding = null; });
  return tvBaseBuilding;
}
app.get("/api/tv/feed", tvAuth, async (req, res) => {
  tvLastSeenAt = Date.now();
  await tvMonthEnsure().catch(() => {});
  try {
    const building = tvBaseFresh(), haveOlder = tvBaseCache.data && Date.now() - tvBaseCache.at < TV_FEED_MAX_AGE_MS;
    let base = haveOlder ? await Promise.race([building, new Promise((resolve) => setTimeout(() => resolve(null), TV_FEED_WAIT_MS))]) : await building;
    let stale = false;
    if (!base) { base = tvBaseCache.data; stale = true; tvFeedStats.staleServed += 1; building.catch(() => {}); }
    res.set("Cache-Control", "no-store"); res.json(assembleTvFeed(loadDB(), base, stale));
  } catch (e) {
    if (tvBaseCache.data) { tvFeedStats.staleServed += 1; res.set("Cache-Control", "no-store"); return res.json(assembleTvFeed(loadDB(), tvBaseCache.data, true)); }
    res.status(500).json({ error: "Couldn't build the feed." });
  }
});
app.get("/api/tv/sound/:id", tvAuth, (req, res) => {
  const sound = /^[a-f0-9]{16}$/.test(req.params.id) ? loadDB().sounds.find((s) => s.id === req.params.id && s.tvWav) : null;
  const file = sound && path.join(SOUNDS_DIR, `${sound.id}.tv.wav`);
  if (!sound || !fs.existsSync(file)) return res.status(404).json({ error: "Sound not found." });
  res.set({ "Content-Type": "audio/wav", "X-Content-Type-Options": "nosniff", "Cache-Control": "no-store" });
  res.send(fs.readFileSync(file));
});

// ---- the owner's side: status, settings, building the app, turning it off ----
app.get("/api/tv", requireOwner, (req, res) => {
  const db = loadDB();
  res.json({ hasKey: !!db.tv.keyHash, createdAt: db.tv.createdAt, settings: db.tv.settings, celebrate: tvCelebrateView(db.tv.settings), display: tvDisplayView(db.tv.settings), lastSeenAt: tvLastSeenAt ? new Date(tvLastSeenAt).toISOString() : null, reports: db.tv.reports.slice(-12).reverse(), feed: tvFeedStats });
});
app.put("/api/tv/settings", requireOwner, (req, res) => {
  const db = loadDB();
  const { defaultSound, volume, soundMethod, confetti } = req.body || {};
  let displayClean = null;
  if ((req.body || {}).display !== undefined) { const chk = tvDisplayCheck(req.body.display); if (chk.error) return res.status(400).json({ error: chk.error }); displayClean = chk.clean; }
  let celebrateClean = null;
  if ((req.body || {}).celebrate !== undefined) { const chk = tvCelebrateCheck(db, req.body.celebrate); if (chk.error) return res.status(400).json({ error: chk.error }); celebrateClean = chk.clean; }
  const ready = db.sounds.filter((s) => s.tvWav).map((s) => s.id);
  const okSound = defaultSound === undefined || defaultSound === "random" || defaultSound === "off" || defaultSound === "custom-random" || BUILTIN_SOUND_KEYS.includes(defaultSound) || (typeof defaultSound === "string" && /^custom:[a-f0-9]{16}$/.test(defaultSound) && ready.includes(defaultSound.slice(7)));
  if (!okSound) return res.status(400).json({ error: "That sound isn't available on the Roku yet." });
  if (volume !== undefined && !TV_VOLUMES[volume]) return res.status(400).json({ error: "Volume must be low, medium or high." });
  if (soundMethod !== undefined && !TV_SOUND_METHODS.includes(soundMethod)) return res.status(400).json({ error: "Unknown way of playing sounds." });
  if (confetti !== undefined && typeof confetti !== "boolean") return res.status(400).json({ error: "Confetti must be on or off." });
  if (displayClean) tvDisplayApply(db, displayClean);
  if (celebrateClean) db.tv.settings.celebrate = Object.assign(tvCelebrateView(db.tv.settings), celebrateClean);
  if (confetti !== undefined) db.tv.settings.confetti = confetti;
  if (soundMethod !== undefined) db.tv.settings.soundMethod = soundMethod;
  if (defaultSound !== undefined) db.tv.settings.defaultSound = defaultSound;
  if (volume !== undefined) db.tv.settings.volume = volume;
  saveDB(db);
  res.json({ ok: true, settings: db.tv.settings });
});

// ---- what the TV shows: the layout, rotating between layouts, photos, text size ... ----
// One set of options, kept here: the TV's own menu (press * on the remote) and this Settings screen both change the same thing, and the TV reads it with every refresh.
const TV_LAYOUTS = ["classic", "podium", "race", "scoreboard", "month", "spotlight", "rings", "feed", "cards", "ambient"];
const TV_DISPLAY_DEFAULTS = { layout: "classic", rotate: false, rotateSeconds: 30, layouts: TV_LAYOUTS.slice(), photos: true, commission: true, banner: true, sound: true, textSize: "normal" };
// Checks whatever the TV or the owner sent and returns only the valid parts, or an error that names the problem. Anything unknown is ignored.
function tvDisplayCheck(b) {
  const out = {}, bool = (k) => typeof b[k] === "boolean";
  if (!b || typeof b !== "object") return { error: "Nothing to change." };
  if (b.layout !== undefined) { if (!TV_LAYOUTS.includes(b.layout)) return { error: "That isn't one of the TV layouts." }; out.layout = b.layout; }
  for (const k of ["rotate", "photos", "commission", "banner", "sound", "confetti"]) if (b[k] !== undefined) { if (!bool(k)) return { error: `${k} must be on or off.` }; out[k] = b[k]; }
  if (b.rotateSeconds !== undefined) { if (![15, 30, 60, 120].includes(b.rotateSeconds)) return { error: "Rotate every 15, 30, 60 or 120 seconds." }; out.rotateSeconds = b.rotateSeconds; }
  if (b.textSize !== undefined) { if (!["normal", "large"].includes(b.textSize)) return { error: "Text size is normal or large." }; out.textSize = b.textSize; }
  if (b.volume !== undefined) { if (!TV_VOLUMES[b.volume]) return { error: "Volume must be low, medium or high." }; out.volume = b.volume; }
  if (b.layouts !== undefined) {
    if (!Array.isArray(b.layouts) || b.layouts.some((x) => !TV_LAYOUTS.includes(x))) return { error: "The rotation list has a layout the TV doesn't know." };
    const keep = TV_LAYOUTS.filter((x) => b.layouts.includes(x)); if (!keep.length) return { error: "Keep at least one layout in the rotation." }; out.layouts = keep;
  }
  return { clean: out };
}
function tvDisplayApply(db, clean) {
  const st = db.tv.settings, d = Object.assign({}, TV_DISPLAY_DEFAULTS, st.display || {});
  for (const k of ["layout", "rotate", "rotateSeconds", "layouts", "photos", "commission", "banner", "sound", "textSize"]) if (clean[k] !== undefined) d[k] = clean[k];
  st.display = d; if (clean.confetti !== undefined) st.confetti = clean.confetti; if (clean.volume !== undefined) st.volume = clean.volume;
}
// A rotation list that already had every earlier layout in it simply gets the new "This month" screen too. A list the owner trimmed by hand is left exactly as it is.
const tvLayoutsView = (list) => { const l = (list || TV_LAYOUTS).slice(), older = TV_LAYOUTS.filter((x) => x !== "month"); return older.every((x) => l.includes(x)) && !l.includes("month") ? TV_LAYOUTS.slice() : l; };
const tvDisplayView = (st) => Object.assign({}, TV_DISPLAY_DEFAULTS, st.display || {}, { layouts: tvLayoutsView((st.display || {}).layouts), confetti: st.confetti !== false, volume: st.volume || "medium" });
let tvDisplayTimes = [];
app.post("/api/tv/display", tvAuth, (req, res) => {
  const now = Date.now(); tvDisplayTimes = tvDisplayTimes.filter((t) => now - t < 60000);
  if (tvDisplayTimes.length >= 60) return res.status(429).json({ error: "Too many changes." });
  tvDisplayTimes.push(now);
  const chk = tvDisplayCheck(req.body || {}); if (chk.error) return res.status(400).json({ error: chk.error });
  const db = loadDB(); tvDisplayApply(db, chk.clean); saveDB(db); res.json({ ok: true, display: tvDisplayView(db.tv.settings) });
});

// The Roku tells the tracker what it is doing (its model, which sound it tried and whether that worked), so a silent TV can be diagnosed from here
// instead of guessed at. Only the last 40 are kept, and anything odd in the text is stripped.
app.post("/api/tv/report", tvAuth, (req, res) => {
  const b = req.body || {};
  const clean = (x, n) => String(x === undefined || x === null ? "" : x).replace(/[\u0000-\u001f\u007f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, n);
  const event = clean(b.event, 40), detail = clean(b.detail, 300);
  if (!event) return res.status(400).json({ error: "Missing event." });
  const now = Date.now();
  tvReportTimes = tvReportTimes.filter((t) => now - t < 60000);
  if (tvReportTimes.length >= 40) return res.status(429).json({ error: "Too many reports." });
  tvReportTimes.push(now);
  const db = loadDB();
  db.tv.reports.push({ at: new Date(now).toISOString(), event, detail });
  if (db.tv.reports.length > 40) db.tv.reports = db.tv.reports.slice(-40);
  saveDB(db);
  res.json({ ok: true });
});
// "Play a test sound on the TV": the TV notices on its next refresh and plays it, so the owner can test without waiting for a deal.
app.post("/api/tv/test-sound", requireOwner, (req, res) => {
  const db = loadDB();
  const key = (req.body && req.body.key) || "chaching";
  const readyCustom = db.sounds.filter((x) => x.tvWav).map((x) => x.id);
  const isCustom = typeof key === "string" && /^custom:[a-f0-9]{16}$/.test(key) && readyCustom.includes(key.slice(7));
  if (!(typeof key === "string" && BUILTIN_SOUND_KEYS.includes(key)) && !isCustom) return res.status(400).json({ error: "That sound isn't available on the Roku." });
  db.tv.test = { seq: (db.tv.test.seq || 0) + 1, sound: isCustom ? { kind: "custom", id: key.slice(7), fallback: "chaching" } : { kind: "builtin", key } };
  saveDB(db);
  res.json({ ok: true, seq: db.tv.test.seq });
});
// Plays one celebration on the TV, so a size can be seen and heard without waiting for a real deal. It uses the amount the size starts at (299 for the standard one) and the sound picked for that size.
app.post("/api/tv/test-celebration", requireOwner, (req, res) => {
  const db = loadDB(), tier = (req.body || {}).tier;
  if (![0, 1, 2, 3].includes(tier)) return res.status(400).json({ error: "Pick one of the four sizes." });
  const cel = tvCelebrateView(db.tv.settings), dollars = tier === 0 ? 299 : cel.thresholds[tier - 1], seq = (db.tv.test.seq || 0) + 1;
  db.tv.test = { seq, sound: resolveTvSound(db, "Sample Rep", "test:" + seq, tier), tier, priceCents: dollars * 100, repName: "Sample Rep", service: "Sample deal", location: "Your shop" };
  saveDB(db);
  res.json({ ok: true, seq, tier, dollars });
});
app.delete("/api/tv/key", requireOwner, (req, res) => {
  const db = loadDB();
  db.tv.keyHash = null; db.tv.createdAt = null;
  saveDB(db);
  res.json({ ok: true });
});

// A .zip with no extra libraries (the format is simple enough to write by hand).
const CRC_TABLE = (() => { const t = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (buf) => { let c = 0xffffffff; for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function makeZip(files) {
  const parts = [], central = []; let offset = 0;
  files.forEach((f) => {
    const name = Buffer.from(f.name, "utf8"), raw = f.data, packed = zlib.deflateRawSync(raw), useDeflate = !f.store && packed.length < raw.length, body = useDeflate ? packed : raw, method = useDeflate ? 8 : 0, crc = crc32(raw);
    const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6); local.writeUInt16LE(method, 8); local.writeUInt16LE(0, 10); local.writeUInt16LE(0x5a21, 12); local.writeUInt32LE(crc, 14); local.writeUInt32LE(body.length, 18); local.writeUInt32LE(raw.length, 22); local.writeUInt16LE(name.length, 26); local.writeUInt16LE(0, 28);
    parts.push(local, name, body);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x0800, 8); c.writeUInt16LE(method, 10); c.writeUInt16LE(0, 12); c.writeUInt16LE(0x5a21, 14); c.writeUInt32LE(crc, 16); c.writeUInt32LE(body.length, 20); c.writeUInt32LE(raw.length, 24); c.writeUInt16LE(name.length, 28); c.writeUInt32LE(offset, 42);
    central.push(c, name);
    offset += 30 + name.length + body.length;
  });
  const dir = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, dir, end]);
}
function rokuFiles(dir, prefix) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    if (e.name.startsWith(".") || e.name === "bsconfig.json" || e.name === "config.json") return [];
    return e.isDirectory() ? rokuFiles(path.join(dir, e.name), prefix + e.name + "/") : [{ name: prefix + e.name, data: fs.readFileSync(path.join(dir, e.name)) }];
  });
}
// Builds the app with a BRAND NEW key inside (any app made before this stops working, which is also how an old copy is cancelled).
app.post("/api/tv/package", requireOwner, (req, res) => {
  const db = loadDB();
  const key = crypto.randomBytes(24).toString("hex");
  const proto = String(req.headers["x-forwarded-proto"] || req.protocol || "https").split(",")[0].trim(), host = req.get("host");
  const config = Buffer.from(JSON.stringify({ server: `${proto}://${host}`, key }, null, 2));
  const files = rokuFiles(ROKU_DIR, "");
  files.sort((x, y) => (x.name === "manifest" ? -1 : y.name === "manifest" ? 1 : x.name < y.name ? -1 : 1));
  files.push({ name: "config.json", data: config });
  // The sounds go in UNCOMPRESSED (the Roku reads them straight out of the package), and the app gets a list of what each sound file should be (its size and checksums), so on the TV it can check every file and report if one is damaged.
  const check = {};
  files.filter((f) => /^sounds\/[a-z]+\.wav$/.test(f.name)).forEach((f) => {
    f.store = true;
    let sum16 = 0, head = 0;                                   // the total of every 16th byte (enough to catch scrambled or shifted data without making a TV add up every byte) and of the 44-byte header
    for (let i = 0; i < f.data.length; i += 16) sum16 += f.data[i];
    for (let i = 0; i < 44 && i < f.data.length; i++) head += f.data[i];
    check[f.name.slice(7, -4)] = { size: f.data.length, sum16, head };
  });
  files.push({ name: "sounds/check.json", data: Buffer.from(JSON.stringify(check)) });
  db.tv.keyHash = sha256(key); db.tv.createdAt = new Date().toISOString();
  saveDB(db);
  res.set({ "Content-Type": "application/zip", "Content-Disposition": 'attachment; filename="SBN-Leaderboard-Roku.zip"', "Cache-Control": "no-store" });
  res.send(makeZip(files));
});

// The owner's own sounds, as a Roku-friendly copy: a 16-bit mono WAV. The browser makes it (it can read any audio format and match the loudness)
// and sends it here; the original upload is left alone.
function checkTvWav(b) {
  if (!Buffer.isBuffer(b) || b.length < 44 || b.toString("latin1", 0, 4) !== "RIFF" || b.toString("latin1", 8, 12) !== "WAVE") return { error: "That isn't a WAV file." };
  let pos = 12, fmt = null, dataLen = null;
  while (pos + 8 <= b.length) {
    const id = b.toString("latin1", pos, pos + 4), len = b.readUInt32LE(pos + 4);
    if (id === "fmt " && pos + 8 + 16 <= b.length) fmt = { format: b.readUInt16LE(pos + 8), channels: b.readUInt16LE(pos + 10), rate: b.readUInt32LE(pos + 12), bits: b.readUInt16LE(pos + 22) };
    if (id === "data") { dataLen = Math.min(len, b.length - pos - 8); break; }
    pos += 8 + len + (len % 2);
  }
  if (!fmt || dataLen === null) return { error: "That WAV file is incomplete." };
  if (fmt.format !== 1 || fmt.channels !== 1 || fmt.bits !== 16 || fmt.rate < 8000 || fmt.rate > 48000) return { error: "The Roku copy must be a 16-bit mono WAV." };
  const seconds = dataLen / (fmt.rate * 2);
  if (seconds < 0.05) return { error: "That sound is too short." };
  if (seconds > 13) return { error: "That sound is too long for the Roku (the limit is about 12 seconds)." };
  return { seconds };
}
app.put("/api/sounds/:id/tv-wav", requireOwner, express.raw({ type: () => true, limit: MAX_SOUND_BYTES }), (req, res) => {
  if (!/^[a-f0-9]{16}$/.test(req.params.id)) return res.status(404).json({ error: "Sound not found." });
  const db = loadDB();
  const sound = db.sounds.find((s) => s.id === req.params.id);
  if (!sound) return res.status(404).json({ error: "Sound not found." });
  const check = checkTvWav(req.body);
  if (check.error) return res.status(400).json({ error: check.error });
  try { fs.mkdirSync(SOUNDS_DIR, { recursive: true }); fs.writeFileSync(path.join(SOUNDS_DIR, `${sound.id}.tv.wav`), req.body); } catch (e) { return res.status(500).json({ error: "Couldn't save that on the server." }); }
  sound.tvWav = true;
  saveDB(db);
  res.json({ ok: true, seconds: Math.round(check.seconds * 100) / 100 });
});

// =====================================================================================================================================
// REP PHOTOS
// A picture for each rep, shown in the circle next to their name on the Roku (instead of their initials). The Settings screen crops it into a circle
// and shrinks it to a small PNG before sending it, so what arrives here is always tiny. A photo is personal, so only the owner and the TV's key can
// fetch it, and every upload is checked to be a genuine, intact PNG of a sensible size. A rep is matched by name, like their sound.
// =====================================================================================================================================
const PHOTOS_DIR = path.join(DATA_DIR, "repphotos");
const MAX_PHOTO_BYTES = 300 * 1024, MAX_REP_PHOTOS = 100;
function checkPhotoPng(b) {
  if (!Buffer.isBuffer(b) || b.length < 70) return { error: "That isn't a picture file." };
  if (b.toString("hex", 0, 8) !== "89504e470d0a1a0a") return { error: "That isn't a PNG picture." };
  let pos = 8, width = 0, height = 0, sawIdat = false, sawEnd = false, first = true;
  while (pos + 12 <= b.length && !sawEnd) {
    const len = b.readUInt32BE(pos), type = b.toString("latin1", pos + 4, pos + 8);
    if (len > b.length || pos + 12 + len > b.length) return { error: "That picture is cut short or damaged." };
    if (b.readUInt32BE(pos + 8 + len) !== crc32(b.subarray(pos + 4, pos + 8 + len))) return { error: "That picture is damaged." };
    if (first) { if (type !== "IHDR" || len !== 13) return { error: "That picture is damaged." }; width = b.readUInt32BE(pos + 8); height = b.readUInt32BE(pos + 12); first = false; }
    if (type === "IDAT") sawIdat = true;
    if (type === "IEND") sawEnd = true;
    pos += 12 + len;
  }
  if (!sawIdat || !sawEnd || pos !== b.length) return { error: "That picture is cut short or damaged." };
  if (width !== height || width < 64 || width > 512) return { error: "The picture must be square, between 64 and 512 pixels." };
  return { width };
}
const photoFile = (id) => path.join(PHOTOS_DIR, `${id}.png`);
app.get("/api/rep-photos", requireOwner, (req, res) => {
  res.json(loadDB().repPhotos.map((p) => ({ key: p.key, name: p.name, id: p.id, at: p.at })));
});
app.get("/api/rep-photos/:id", requireTeam, (req, res) => {
  const ok = /^[a-f0-9]{16}$/.test(req.params.id) && loadDB().repPhotos.some((p) => p.id === req.params.id) && fs.existsSync(photoFile(req.params.id));
  if (!ok) return res.status(404).json({ error: "Photo not found." });
  res.set({ "Content-Type": "image/png", "X-Content-Type-Options": "nosniff", "Cache-Control": "private, max-age=3600" });
  res.send(fs.readFileSync(photoFile(req.params.id)));
});
app.put("/api/rep-photos", requireOwner, express.raw({ type: () => true, limit: MAX_PHOTO_BYTES }), (req, res) => {
  const display = repDisplayName(req.query.name), key = repKey(display);
  if (!key) return res.status(400).json({ error: "Choose a rep." });
  const check = checkPhotoPng(req.body);
  if (check.error) return res.status(400).json({ error: check.error });
  const db = loadDB();
  const existing = db.repPhotos.find((p) => p.key === key);
  if (!existing && db.repPhotos.length >= MAX_REP_PHOTOS) return res.status(400).json({ error: "That's too many reps with photos." });
  const id = crypto.randomBytes(8).toString("hex");
  try { fs.mkdirSync(PHOTOS_DIR, { recursive: true }); fs.writeFileSync(photoFile(id), req.body); } catch (e) { return res.status(500).json({ error: "Couldn't save that on the server." }); }
  if (existing) { try { fs.unlinkSync(photoFile(existing.id)); } catch (e) { /* already gone */ } existing.id = id; existing.name = display; existing.at = new Date().toISOString(); }
  else db.repPhotos.push({ key, name: display, id, at: new Date().toISOString() });
  saveDB(db);
  res.json({ ok: true, id });
});
app.delete("/api/rep-photos", requireOwner, (req, res) => {
  const key = repKey(repDisplayName(req.query.name));
  const db = loadDB(), existing = db.repPhotos.find((p) => p.key === key);
  if (existing) { try { fs.unlinkSync(photoFile(existing.id)); } catch (e) { /* already gone */ } db.repPhotos = db.repPhotos.filter((p) => p.key !== key); saveDB(db); }
  res.json({ ok: true });
});
// the TV fetches a rep's photo with its key
app.get("/api/tv/photo/:id", tvAuth, (req, res) => {
  const ok = /^[a-f0-9]{16}$/.test(req.params.id) && loadDB().repPhotos.some((p) => p.id === req.params.id) && fs.existsSync(photoFile(req.params.id));
  if (!ok) return res.status(404).json({ error: "Photo not found." });
  res.set({ "Content-Type": "image/png", "X-Content-Type-Options": "nosniff", "Cache-Control": "no-store" });
  res.send(fs.readFileSync(photoFile(req.params.id)));
});

// A file over the size limit gets a plain-English answer instead of an error page.
app.use((err, req, res, next) => {
  if (err && err.type === "entity.too.large" && req.path.indexOf("/api/sounds") === 0) return res.status(413).json({ error: "That file is too big. Keep it under 3 MB." });
  if (err && err.type === "entity.too.large" && req.path.indexOf("/api/rep-photos") === 0) return res.status(413).json({ error: "That picture is too big (the limit is 300 KB; the screen shrinks pictures for you, so this is unexpected)." });
  next(err);
});

// ---------- Sales team access (owner sets it) ----------
app.get("/api/team-access", requireOwner, (req, res) => res.json({ enabled: !!loadDB().teamPassword }));
app.post("/api/team-access", requireOwner, (req, res) => {
  const db = loadDB(), pw = String((req.body || {}).password || "");
  if (pw.length < 6) return res.status(400).json({ error: "Use at least 6 characters." });
  if (db.ownerPasswordHash && hash(pw) === db.ownerPasswordHash) return res.status(400).json({ error: "That's the owner password. The sales team needs its own." });
  if (db.vaPassword && teamOk(pw, db.vaPassword)) return res.status(400).json({ error: "That's the VA password. The sales team needs its own." });
  db.teamPassword = teamHash(pw); db.teamValidAfter = Date.now(); saveDB(db);               // anyone signed in with the old team password is signed out
  res.json({ ok: true });
});
app.delete("/api/team-access", requireOwner, (req, res) => { const db = loadDB(); db.teamPassword = null; db.teamValidAfter = Date.now(); saveDB(db); res.json({ ok: true }); });

// ---------- VA: calls to no-shows and cancellations, and confirming tomorrow's appointments ----------
// The VA signs in with their own password and can use ONLY these routes. The shops stay read-only: every call, note and outcome is kept here.
function requireVA(req, res, next) {
  const role = sessionRole(req.cookies.session);
  if (!role) return res.status(401).json({ error: "Not logged in." });
  if (role !== "owner" && role !== "va") return res.status(403).json({ error: "That's not part of your access." });
  req.role = role; next();
}
app.get("/api/va-access", requireOwner, (req, res) => res.json({ enabled: !!loadDB().vaPassword }));
app.post("/api/va-access", requireOwner, (req, res) => {
  const db = loadDB(), pw = String((req.body || {}).password || "");
  if (pw.length < 6) return res.status(400).json({ error: "Use at least 6 characters." });
  if (db.ownerPasswordHash && hash(pw) === db.ownerPasswordHash) return res.status(400).json({ error: "That's the owner password. The VA needs their own." });
  if (db.teamPassword && teamOk(pw, db.teamPassword)) return res.status(400).json({ error: "That's the sales team password. The VA needs their own." });
  db.vaPassword = teamHash(pw); db.vaValidAfter = Date.now(); saveDB(db); res.json({ ok: true });
});
app.delete("/api/va-access", requireOwner, (req, res) => { const db = loadDB(); db.vaPassword = null; db.vaValidAfter = Date.now(); saveDB(db); res.json({ ok: true }); });
const DEAD_OUTCOMES = ["no_answer", "callback", "rebooked", "not_interested"], CONFIRM_OUTCOMES = ["confirmed", "no_answer", "reschedule", "cancelled"];
const vaKey = (locId, saleId, kind) => `${locId}|${saleId}|${kind}`;
async function vaRows(db, kind) {
  const got = await Promise.all(db.locations.map(async (loc) => {
    try { const r = await callLocation(loc, `/api/cross-location/va-feed?kind=${kind}&days=45`); if (r.ok && r.data && Array.isArray(r.data.rows)) return { loc, rows: r.data.rows }; return { loc, problem: r.notOurApi ? "needs the latest tracker update" : "couldn't be reached" }; }
    catch (e) { return { loc, problem: "couldn't be reached" }; } }));
  const rows = [], problems = [];
  got.forEach(({ loc, rows: rs, problem }) => { if (problem) problems.push({ locationId: loc.id, locationName: loc.name, problem }); else rs.forEach((r) => rows.push({ ...r, locationId: loc.id, locationName: loc.name })); });
  return { rows, problems };
}
const callInfo = (rec) => (rec ? { attempts: rec.attempts, lastAt: rec.lastAt, lastBy: rec.by, outcome: rec.outcome, note: rec.note || "", callbackAt: rec.callbackAt || null } : null);
app.get("/api/va/dead", requireVA, async (req, res) => {
  const { rows, problems } = await vaRows(loadDB(), "dead"), db = loadDB(), calls = (db.vaCalls = db.vaCalls || {}), now = Date.now(), out = []; let later = 0, laterValue = 0, changed = false;
  rows.forEach((r) => {
    const rec = calls[vaKey(r.locationId, r.saleId, "dead")] || null;
    // The customer booked again. If the VA had been calling them it counts as a save (the new booking's price is the money won back); if they came back on their own it isn't the VA's, and it leaves the list.
    if (r.rebooked) { if (rec && rec.attempts > 0 && rec.outcome !== "rebooked") { Object.assign(rec, { outcome: "rebooked", auto: true, savedValue: r.rebooked.price || r.price, savedAt: new Date().toISOString() }); changed = true; } return; }
    if (rec && (rec.outcome === "rebooked" || rec.outcome === "not_interested")) return;
    if (rec && rec.outcome === "callback" && rec.callbackAt && Date.parse(rec.callbackAt) > now) { later++; laterValue += r.price || 0; return; }
    out.push({ ...r, call: callInfo(rec) });
  });
  if (changed) saveDB(db);
  out.sort((a, b) => (((a.call || {}).attempts || 0) - ((b.call || {}).attempts || 0)) || (a.date < b.date ? 1 : -1));
  const sum = (list) => Math.round(list.reduce((t, r) => t + (r.price || 0), 0) * 100) / 100;
  res.json({ rows: out, later, laterValue: laterValue, problems, value: sum(out), noShowValue: sum(out.filter((r) => r.status === "no_show")), cancelledValue: sum(out.filter((r) => r.status !== "no_show")) });
});
app.get("/api/va/tomorrow", requireVA, async (req, res) => {
  const { rows, problems } = await vaRows(loadDB(), "tomorrow"), calls = loadDB().vaCalls || {};
  const out = rows.map((r) => ({ ...r, call: callInfo(calls[vaKey(r.locationId, r.saleId, "confirm")]) })).sort((a, b) => ((a.call && a.call.outcome === "confirmed") - (b.call && b.call.outcome === "confirmed")) || (a.date < b.date ? -1 : 1));
  res.json({ rows: out, problems, confirmed: out.filter((r) => r.call && r.call.outcome === "confirmed").length });
});
app.post("/api/va/call", requireVA, async (req, res) => {
  const b = req.body || {}, kind = b.kind === "confirm" ? "confirm" : "dead";
  if (!(kind === "confirm" ? CONFIRM_OUTCOMES : DEAD_OUTCOMES).includes(b.outcome)) return res.status(400).json({ error: "Pick what happened on the call." });
  const loc = loadDB().locations.find((l) => l.id === b.locationId); if (!loc) return res.status(404).json({ error: "That location isn't set up." });
  let row = null;
  try { const r = await callLocation(loc, `/api/cross-location/va-feed?kind=${kind === "confirm" ? "tomorrow" : "dead"}&days=45`); row = ((r.data || {}).rows || []).find((x) => x.saleId === b.saleId) || null; } catch (e) { /* handled below */ }
  if (!row) return res.status(404).json({ error: "That appointment isn't on the list any more. Refresh the list." });
  const db = loadDB(), calls = (db.vaCalls = db.vaCalls || {}), key = vaKey(loc.id, row.saleId, kind);
  const rec = calls[key] || (calls[key] = { locationId: loc.id, locationName: loc.name, saleId: row.saleId, kind, attempts: 0, history: [] });
  const by = String(b.name || "").trim().slice(0, 40) || (req.role === "owner" ? "Owner" : "VA"), now = new Date().toISOString(), note = String(b.note || "").trim().slice(0, 500), cb = Date.parse(b.callbackAt);
  rec.attempts++; rec.outcome = b.outcome; rec.lastAt = now; rec.by = by; if (note) rec.note = note;
  Object.assign(rec, { customerName: row.customerName, car: row.car, price: row.price, date: row.date });
  rec.callbackAt = b.outcome === "callback" ? new Date(isNaN(cb) || cb < Date.now() ? Date.now() + 86400000 : cb).toISOString() : null;
  if (kind === "dead" && b.outcome === "rebooked") { rec.savedValue = row.price; rec.savedAt = now; rec.auto = false; }
  rec.history.push({ at: now, by, outcome: b.outcome, note });
  saveDB(db); res.json({ ok: true });
});
app.get("/api/va/results", requireVA, (req, res) => {
  const calls = Object.values(loadDB().vaCalls || {}), days = Math.min(90, Math.max(1, Number(req.query.days) || 7));
  const nowEt = new Date(new Date().toLocaleString("en-US", { timeZone: "America/New_York" })), startEt = new Date(nowEt); startEt.setHours(0, 0, 0, 0);
  const window = (sinceMs) => {
    const t = { calls: 0, reached: 0, saved: 0, savedValue: 0, confirmCalls: 0, confirmed: 0 }, person = {}, P = (n) => person[n] || (person[n] = { name: n, calls: 0, reached: 0, saved: 0, savedValue: 0, confirmCalls: 0, confirmed: 0 });
    calls.forEach((rec) => {
      (rec.history || []).forEach((h) => { if (Date.parse(h.at) < sinceMs) return; const p = P(h.by);
        if (rec.kind === "confirm") { t.confirmCalls++; p.confirmCalls++; if (h.outcome === "confirmed") { t.confirmed++; p.confirmed++; } }
        else { t.calls++; p.calls++; if (h.outcome !== "no_answer") { t.reached++; p.reached++; } } });
      if (rec.kind === "dead" && rec.savedAt && Date.parse(rec.savedAt) >= sinceMs) { t.saved++; t.savedValue += rec.savedValue || 0; const p = P(rec.by); p.saved++; p.savedValue += rec.savedValue || 0; }
    });
    t.savedValue = Math.round(t.savedValue * 100) / 100; return { ...t, byPerson: Object.values(person).sort((a, b) => b.savedValue - a.savedValue || b.calls - a.calls) };
  };
  res.json({ days, today: window(Date.now() - (nowEt - startEt)), period: window(Date.now() - days * 86400000) });
});

// ---------- My profile (the sales team): their own picture and their own deal sound ----------
async function knownRepKeys(db) {
  const keys = new Set();
  await Promise.all(db.locations.map(async (loc) => { const r = await askShop(loc, `/api/cross-location/salesreps?secret=${encodeURIComponent(loc.secret)}`); if (r.ok && r.data) (r.data.salesReps || []).forEach((x) => keys.add(repKey(repDisplayName(x.name)))); }));
  return keys;
}
async function meWho(req, res) {
  const display = repDisplayName(req.query.name || (req.body && req.body.name)), key = repKey(display);
  if (!key || !(await knownRepKeys(loadDB())).has(key)) { res.status(400).json({ error: "Pick your name from the list." }); return null; }
  return { display, key };
}
app.get("/api/me/profile", requireTeam, async (req, res) => {
  const who = await meWho(req, res); if (!who) return;
  const db = loadDB(), photo = db.repPhotos.find((p) => p.key === who.key), snd = db.repSounds.find((r) => r.key === who.key);
  res.json({ name: who.display, photoId: photo ? photo.id : null, sound: snd ? snd.choice : "default", customSounds: db.sounds.map((x) => ({ id: x.id, name: x.name })) });
});
app.put("/api/me/photo", requireTeam, express.raw({ type: () => true, limit: MAX_PHOTO_BYTES }), async (req, res) => {
  const who = await meWho(req, res); if (!who) return;
  const check = checkPhotoPng(req.body); if (check.error) return res.status(400).json({ error: check.error });
  const db = loadDB(), existing = db.repPhotos.find((p) => p.key === who.key);
  if (!existing && db.repPhotos.length >= MAX_REP_PHOTOS) return res.status(400).json({ error: "That's too many reps with photos." });
  const id = crypto.randomBytes(8).toString("hex");
  try { fs.mkdirSync(PHOTOS_DIR, { recursive: true }); fs.writeFileSync(photoFile(id), req.body); } catch (e) { return res.status(500).json({ error: "Couldn't save that on the server." }); }
  if (existing) { try { fs.unlinkSync(photoFile(existing.id)); } catch (e) { /* already gone */ } existing.id = id; existing.name = who.display; existing.at = new Date().toISOString(); }
  else db.repPhotos.push({ key: who.key, name: who.display, id, at: new Date().toISOString() });
  saveDB(db); res.json({ ok: true, id });
});
app.delete("/api/me/photo", requireTeam, async (req, res) => {
  const who = await meWho(req, res); if (!who) return;
  const db = loadDB(), existing = db.repPhotos.find((p) => p.key === who.key);
  if (existing) { try { fs.unlinkSync(photoFile(existing.id)); } catch (e) { /* already gone */ } db.repPhotos = db.repPhotos.filter((p) => p.key !== who.key); saveDB(db); }
  res.json({ ok: true });
});
app.put("/api/me/sound", requireTeam, async (req, res) => {
  const who = await meWho(req, res); if (!who) return;
  const choice = (req.body || {}).choice, db = loadDB();
  if (choice === "default" || choice === null || choice === "") { db.repSounds = db.repSounds.filter((r) => r.key !== who.key); saveDB(db); return res.json({ ok: true, choice: "default" }); }
  const valid = typeof choice === "string" && (BUILTIN_SOUND_KEYS.includes(choice) || (/^custom:[a-f0-9]{16}$/.test(choice) && db.sounds.some((x) => x.id === choice.slice(7))));
  if (!valid) return res.status(400).json({ error: "That sound isn't available." });
  const existing = db.repSounds.find((r) => r.key === who.key);
  if (!existing && db.repSounds.length >= MAX_REP_SOUNDS) return res.status(400).json({ error: "That's too many reps with their own sound." });
  if (existing) { existing.name = who.display; existing.choice = choice; } else db.repSounds.push({ key: who.key, name: who.display, choice });
  saveDB(db); res.json({ ok: true, choice });
});

// ---------- Find an appointment and add an upsell (owner or sales team). Reads and writes go to the shop that owns the appointment. ----------
async function askShop(loc, pathAndQuery, method, body, timeoutMs) {
  try {
    const r = await fetch(loc.url + pathAndQuery, { method: method || "GET", headers: { "Content-Type": "application/json", "X-Cross-Secret": loc.secret }, ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(timeoutMs || 12000) });
    let data = null; try { data = await r.json(); } catch (e) { /* not json */ }
    if (data === null && (r.status === 404 || r.ok)) return { needsUpdate: true };            // an older tracker that doesn't know this route yet
    return { status: r.status, ok: r.ok, data };
  } catch (e) { return { error: e.name === "TimeoutError" ? `No answer after ${Math.round((timeoutMs || 12000) / 1000)} seconds.` : (e.message || "Unreachable") }; }
}
const shopProblem = (loc, r) => r.needsUpdate ? `${loc.name} needs the latest tracker update before this works there.` : r.error ? `Couldn't reach ${loc.name} (${r.error}).` : r.status === 401 ? `${loc.name} refused the secret. Check it in Settings.` : null;
app.get("/api/rep/locations", requireTeam, (req, res) => res.json(loadDB().locations.map((l) => ({ id: l.id, name: l.name }))));
app.get("/api/rep/reps", requireTeam, async (req, res) => {
  const db = loadDB(), names = new Map();
  await Promise.all(db.locations.map(async (loc) => { const r = await askShop(loc, `/api/cross-location/salesreps?secret=${encodeURIComponent(loc.secret)}`); if (r.ok && r.data) (r.data.salesReps || []).forEach((x) => names.set(String(x.name).trim().toLowerCase(), String(x.name).trim())); }));
  res.json({ reps: [...names.values()].sort((a, b) => a.localeCompare(b)) });
});
app.get("/api/rep/search", requireTeam, async (req, res) => {
  const db = loadDB(), q = String(req.query.q || "").trim().slice(0, 80), locationId = String(req.query.locationId || "");
  if (q.length < 2) return res.json({ results: [], locations: [] });
  const locs = db.locations.filter((l) => !locationId || l.id === locationId), results = [], statuses = [];
  await Promise.all(locs.map(async (loc) => {
    const r = await askShop(loc, `/api/cross-location/appointments-search?q=${encodeURIComponent(q)}`), problem = shopProblem(loc, r);
    if (problem || !r.ok) { statuses.push({ locationId: loc.id, locationName: loc.name, problem: problem || (r.data && r.data.error) || `Error ${r.status}` }); return; }
    statuses.push({ locationId: loc.id, locationName: loc.name, problem: null });
    (r.data.results || []).forEach((a) => results.push({ ...a, locationId: loc.id, locationName: loc.name }));
  }));
  results.sort((a, b) => Math.abs(Date.parse(a.date) - Date.now()) - Math.abs(Date.parse(b.date) - Date.now()));
  res.json({ results: results.slice(0, 40), locations: statuses.sort((a, b) => a.locationName.localeCompare(b.locationName)) });
});
async function forwardToShop(req, res, shopPath) {
  const db = loadDB(), b = req.body || {}, loc = db.locations.find((l) => l.id === b.locationId);
  if (!loc) return res.status(404).json({ error: "That location isn't set up here." });
  const who = String(b.addedBy || "").trim().slice(0, 60);
  if (!who) return res.status(400).json({ error: "Choose your name first." });
  const r = await askShop(loc, shopPath, "POST", { saleId: b.saleId, upsellId: b.upsellId, name: b.name, price: b.price, creditName: String(b.creditName || who).trim(), addedBy: who }), problem = shopProblem(loc, r);
  if (problem) return res.status(502).json({ error: problem });
  res.status(r.status).json(r.data || { error: `Error ${r.status}` });
}
app.post("/api/rep/upsell", requireTeam, (req, res) => forwardToShop(req, res, "/api/cross-location/rep-upsell"));
app.post("/api/rep/upsell/undo", requireTeam, (req, res) => forwardToShop(req, res, "/api/cross-location/rep-upsell/undo"));
app.get("/api/rep/my-upsells", requireTeam, async (req, res) => {
  const db = loadDB(), name = String(req.query.name || "").trim().slice(0, 60), out = [];
  if (!name) return res.json({ upsells: [], total: 0 });
  await Promise.all(db.locations.map(async (loc) => { const r = await askShop(loc, `/api/cross-location/rep-upsells?name=${encodeURIComponent(name)}&addedBy=${encodeURIComponent(name)}`); if (r.ok && r.data) (r.data.upsells || []).forEach((u) => out.push({ ...u, locationId: loc.id, locationName: loc.name })); }));
  out.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  res.json({ upsells: out, total: Math.round(out.reduce((t, u) => t + (Number(u.price) || 0), 0) * 100) / 100 });
});

// ---------- Revenue for all locations: locked behind its OWN passcode ----------
// The owner and the reps share one login, so the login alone must not open this. The passcode is kept as a salted hash, wrong tries are limited for everyone at once, an unlock
// lasts 10 minutes (it renews while the screen is used, up to 2 hours) and belongs to the browser that entered it, and the numbers are only ever sent while unlocked.
const REV_MAX_FAILS = 5, REV_LOCKOUT_MS = Number(process.env.REVENUE_LOCKOUT_MS) || 10 * 60 * 1000, REV_UNLOCK_MS = Number(process.env.REVENUE_UNLOCK_MS) || 10 * 60 * 1000, REV_UNLOCK_MAX_MS = 2 * 60 * 60 * 1000;
let revFails = [];
const revSid = (req) => crypto.createHash("sha256").update(String(req.cookies.session || "")).digest("hex").slice(0, 24);
const revHash = (pass, saltHex) => crypto.scryptSync(String(pass), Buffer.from(saltHex, "hex"), 32).toString("hex");
const revPassOk = (lock, pass) => { try { const a = Buffer.from(revHash(pass, lock.salt), "hex"), b = Buffer.from(lock.hash, "hex"); return a.length === b.length && crypto.timingSafeEqual(a, b); } catch (e) { return false; } };
function revWaitMs() { const now = Date.now(); revFails = revFails.filter((t) => now - t < REV_LOCKOUT_MS); return revFails.length >= REV_MAX_FAILS ? revFails[0] + REV_LOCKOUT_MS - now : 0; }
function revTokenFor(req, iat) { const payload = Buffer.from(JSON.stringify({ sid: revSid(req), iat: iat || Date.now(), exp: Date.now() + REV_UNLOCK_MS })).toString("base64"); return payload + "." + crypto.createHmac("sha256", SESSION_SECRET).update("rev:" + payload).digest("hex"); }
function revUnlocked(req) {
  const t = req.cookies.rev; if (!t || typeof t !== "string") return null; const [payload, sig] = t.split("."); if (!payload || !sig) return null;
  if (sig !== crypto.createHmac("sha256", SESSION_SECRET).update("rev:" + payload).digest("hex")) return null;
  let p; try { p = JSON.parse(Buffer.from(payload, "base64").toString("utf8")); } catch (e) { return null; }
  const now = Date.now(); if (p.sid !== revSid(req) || !(now < p.exp) || !(now - p.iat < REV_UNLOCK_MAX_MS)) return null; return p;
}
const revGive = (req, res, iat) => res.cookie("rev", revTokenFor(req, iat), { httpOnly: true, sameSite: "strict", maxAge: REV_UNLOCK_MS });
if (process.env.REVENUE_PASSCODE_RESET) { const d0 = loadDB(); if (d0.revenueLock) { delete d0.revenueLock; saveDB(d0); console.log("Revenue passcode cleared (REVENUE_PASSCODE_RESET is set). Remove that variable, then choose a new passcode."); } }
app.get("/api/revenue/status", requireOwner, (req, res) => { res.set("Cache-Control", "no-store"); const lock = loadDB().revenueLock; res.json({ set: !!lock, unlocked: !!lock && !!revUnlocked(req), waitMinutes: Math.ceil(revWaitMs() / 60000) }); });
app.post("/api/revenue/setup", requireOwner, (req, res) => {
  const db = loadDB(), pass = String((req.body || {}).passcode || "");
  if (db.revenueLock) return res.status(409).json({ error: "A passcode is already set." });
  if (pass.length < 6 || pass.length > 64) return res.status(400).json({ error: "Use 6 to 64 characters." });
  const salt = crypto.randomBytes(16).toString("hex"); db.revenueLock = { salt, hash: revHash(pass, salt), setAt: new Date().toISOString() }; saveDB(db); revGive(req, res); res.json({ ok: true });
});
app.post("/api/revenue/unlock", requireOwner, (req, res) => {
  const lock = loadDB().revenueLock; if (!lock) return res.status(409).json({ error: "No passcode is set yet." });
  const wait = revWaitMs(); if (wait > 0) return res.status(429).json({ error: `Too many wrong tries. Try again in ${Math.ceil(wait / 60000)} minute${Math.ceil(wait / 60000) === 1 ? "" : "s"}.` });
  if (!revPassOk(lock, (req.body || {}).passcode)) { revFails.push(Date.now()); const w = revWaitMs(); return res.status(w > 0 ? 429 : 401).json({ error: w > 0 ? `Too many wrong tries. Try again in ${Math.ceil(w / 60000)} minute${Math.ceil(w / 60000) === 1 ? "" : "s"}.` : "That's not the passcode." }); }
  revFails = []; revGive(req, res); res.json({ ok: true });
});
app.post("/api/revenue/lock", requireOwner, (req, res) => { res.clearCookie("rev"); res.json({ ok: true }); });
app.post("/api/revenue/change", requireOwner, (req, res) => {
  const db = loadDB(), lock = db.revenueLock, b = req.body || {}, pass = String(b.passcode || "");
  if (!lock) return res.status(409).json({ error: "No passcode is set yet." });
  const wait = revWaitMs(); if (wait > 0) return res.status(429).json({ error: `Too many wrong tries. Try again in ${Math.ceil(wait / 60000)} minute${Math.ceil(wait / 60000) === 1 ? "" : "s"}.` });
  if (!revPassOk(lock, b.current)) { revFails.push(Date.now()); return res.status(401).json({ error: "The current passcode isn't right." }); }
  if (pass.length < 6 || pass.length > 64) return res.status(400).json({ error: "Use 6 to 64 characters." });
  revFails = []; const salt = crypto.randomBytes(16).toString("hex"); db.revenueLock = { salt, hash: revHash(pass, salt), setAt: new Date().toISOString() }; saveDB(db); revGive(req, res); res.json({ ok: true });
});
app.get("/api/revenue/report", requireOwner, async (req, res) => {
  res.set("Cache-Control", "no-store"); const db = loadDB();
  if (!db.revenueLock) return res.status(409).json({ error: "Choose a passcode first." });
  const un = revUnlocked(req); if (!un) return res.status(403).json({ error: "Locked. Enter the passcode." });
  const day = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || "")) && !isNaN(Date.parse(v)) ? String(v) : null), period = ["day", "week", "month", "year", "custom"].includes(req.query.period) ? req.query.period : "month";
  const q = new URLSearchParams({ period, date: day(req.query.date) || easternDay(new Date()) });
  if (period === "custom") { const s0 = day(req.query.startDate) || easternDay(new Date()), e0 = day(req.query.endDate) || s0; q.set("startDate", s0); q.set("endDate", e0); }
  const out = await Promise.all(db.locations.map(async (loc) => {
    const r = await askShop(loc, "/api/cross-location/revenue?" + q.toString());
    if (r.needsUpdate || r.error || !r.ok || !r.data) return { name: loc.name, ok: false, error: shopProblem(loc, r) };
    const d = r.data; return { name: loc.name, ok: true, revenue: Number(d.revenue) || 0, upsellRevenue: Number(d.upsellRevenue) || 0, walkInRevenue: Number(d.walkInRevenue) || 0, paidJobs: d.paidJobs || 0, carsServiced: d.carsServiced || 0, range: d.range, booked: d.booked && Number.isFinite(Number(d.booked.projected)) ? d.booked : null };
  }));
  const ok = out.filter((x) => x.ok), r2 = (n) => Math.round(n * 100) / 100, sum = (k) => r2(ok.reduce((a, x) => a + x[k], 0));
  revGive(req, res, un.iat);        // using the screen keeps it unlocked (up to 2 hours in all)
  // The projection across locations: each location's collected money plus what it has booked on top (arrived but unpaid, and jobs still to come). A location still on an older release can't say, so it is left out and the screen says so.
  const withB = ok.filter((x) => x.booked), pj = (k) => r2(withB.reduce((a, x) => a + (Number(x.booked[k]) || 0), 0)), pjn = (k) => withB.reduce((a, x) => a + (Number(x.booked[k]) || 0), 0);
  const projection = { collected: r2(withB.reduce((a, x) => a + x.revenue, 0)), arrivedUnpaid: pj("arrivedUnpaid"), arrivedUnpaidCount: pjn("arrivedUnpaidCount"), pending: pj("pending"), pendingCount: pjn("pendingCount"), projected: pj("projected"), locations: withB.length, notUpdated: ok.length - withB.length };
  res.json({ projection, period, range: (ok.find((x) => x.range) || {}).range || null, total: { revenue: sum("revenue"), upsellRevenue: sum("upsellRevenue"), walkInRevenue: sum("walkInRevenue"), paidJobs: ok.reduce((a, x) => a + x.paidJobs, 0), carsServiced: ok.reduce((a, x) => a + x.carsServiced, 0) }, locations: out.map(({ range, ...x }) => x), partial: ok.length < out.length });
});

// ---------- Add a sales rep ONCE, to every shop ----------
// Behind the same passcode as Revenue: the owner and the reps share the one login, and a rep's commission rates are pay, so the login alone must not be enough to add one.
function repsUnlocked(req, res) {
  if (!loadDB().revenueLock) { res.status(409).json({ error: "Choose a passcode first (it also protects Revenue)." }); return null; }
  const un = revUnlocked(req); if (!un) { res.status(403).json({ error: "Locked. Enter the passcode." }); return null; }
  return un;
}
const addRepNameKey = (n) => String(n || "").trim().replace(/\s+/g, " ").toLowerCase();
app.get("/api/reps/overview", requireOwner, async (req, res) => {
  res.set("Cache-Control", "no-store"); const un = repsUnlocked(req, res); if (!un) return; const db = loadDB();
  const got = await Promise.all(db.locations.map(async (loc) => { const r = await askShop(loc, `/api/cross-location/salesreps?secret=${encodeURIComponent(loc.secret)}&detail=1`); return { loc, r }; }));
  const reps = new Map(), problems = [];
  got.forEach(({ loc, r }) => {
    if (r.needsUpdate || r.error || !r.ok || !r.data) { problems.push({ location: loc.name, error: shopProblem(loc, r) }); return; }
    (r.data.salesReps || []).forEach((x) => { const k = addRepNameKey(x.name); if (!reps.has(k)) reps.set(k, { name: x.name, initials: "", commissionRate: null, afterHoursCommissionRate: null, at: {} }); const e = reps.get(k); e.at[loc.id] = true; if (x.initials && !e.initials) e.initials = x.initials; if (e.commissionRate === null && x.commissionRate !== undefined) { e.commissionRate = x.commissionRate; e.afterHoursCommissionRate = x.afterHoursCommissionRate; } });
  });
  const failed = new Set(got.filter(({ r }) => r.needsUpdate || r.error || !r.ok || !r.data).map(({ loc }) => loc.id));
  revGive(req, res, un.iat);
  res.json({ locations: db.locations.map((l) => ({ id: l.id, name: l.name })), problems,
    reps: [...reps.values()].sort((a, b) => a.name.localeCompare(b.name)).map((e) => ({ name: e.name, initials: e.initials, commissionRate: e.commissionRate, afterHoursCommissionRate: e.afterHoursCommissionRate, shops: db.locations.map((l) => ({ id: l.id, name: l.name, present: failed.has(l.id) ? null : !!e.at[l.id] })) })) });
});
app.post("/api/reps/add", requireOwner, async (req, res) => {
  res.set("Cache-Control", "no-store"); const un = repsUnlocked(req, res); if (!un) return; const db = loadDB(), b = req.body || {};
  const name = String(b.name || "").trim().replace(/\s+/g, " "), initials = String(b.initials || "").trim().toUpperCase(), pin = String(b.pin || "");
  if (name.length < 2 || name.length > 60) return res.status(400).json({ error: "Enter the rep's name." });
  if (!/^[A-Z0-9]{1,5}$/.test(initials)) return res.status(400).json({ error: "Initials are 1 to 5 letters or numbers." });
  if (!/^\d{4,12}$/.test(pin)) return res.status(400).json({ error: "The PIN has to be 4 to 12 digits." });
  const rate = (v) => { const n = v === undefined || v === null || v === "" ? 0 : Number(v); return Number.isFinite(n) && n >= 0 && n <= 100 ? n : NaN; };
  const c1 = rate(b.commissionRate), c2 = rate(b.afterHoursCommissionRate); if (Number.isNaN(c1) || Number.isNaN(c2)) return res.status(400).json({ error: "Commission rates are percents from 0 to 100." });
  const want = Array.isArray(b.locationIds) ? b.locationIds.map(String) : db.locations.map((l) => l.id), targets = db.locations.filter((l) => want.includes(l.id));
  if (!targets.length) return res.status(400).json({ error: "Pick at least one shop." });
  const body = { name, initials, pin, commissionRate: c1, afterHoursCommissionRate: c2, ...(b.phone ? { phone: String(b.phone) } : {}) };
  const results = await Promise.all(targets.map(async (loc) => {
    const r = await askShop(loc, `/api/cross-location/salesreps?secret=${encodeURIComponent(loc.secret)}`, "POST", body);
    if (r.ok && r.data && r.data.ok) return { id: loc.id, location: loc.name, ok: true, created: !!r.data.created, already: !!r.data.already, ...(r.data.warning ? { warning: r.data.warning } : {}) };
    return { id: loc.id, location: loc.name, ok: false, error: (r.data && r.data.error && !r.needsUpdate) ? r.data.error : shopProblem(loc, r) };
  }));
  revGive(req, res, un.iat);
  res.json({ results, added: results.filter((x) => x.created).length, already: results.filter((x) => x.already).length, failed: results.filter((x) => !x.ok).length });
});

// ---------- Owner area: the money feed (expenses and bank deposits from every shop) ----------
// Same passcode as Revenue. Each shop answers for itself; this only merges what they say. Nothing is stored here except which flagged entries you have marked reviewed and your alert amount.
const moneyKey = (locId, id) => `${locId}:${id}`;
app.get("/api/owner/money-feed", requireOwner, async (req, res) => {
  res.set("Cache-Control", "no-store"); const un = repsUnlocked(req, res); if (!un) return; const db = loadDB();
  const days = [7, 14, 30].includes(Number(req.query.days)) ? Number(req.query.days) : 7, threshold = Number(db.expenseAlert) > 0 ? Number(db.expenseAlert) : 100;
  const since = new Date(Date.now() - days * 86400000).toISOString(), reviewed = db.moneyReviewed || {};
  const got = await Promise.all(db.locations.map(async (loc) => ({ loc, r: await askShop(loc, `/api/cross-location/cash-feed?secret=${encodeURIComponent(loc.secret)}&since=${encodeURIComponent(since)}`, "GET", null, 20000) })));
  const entries = [], problems = [];
  got.forEach(({ loc, r }) => {
    if (r.needsUpdate || r.error || !r.ok || !r.data || !Array.isArray(r.data.entries)) { problems.push({ location: loc.name, error: shopProblem(loc, r) || "That shop didn't answer properly." }); return; }
    r.data.entries.forEach((e) => { const over = e.type !== "bankDeposit" && e.amount >= threshold; entries.push({ ...e, locationId: loc.id, locationName: loc.name, over, reviewed: !!reviewed[moneyKey(loc.id, e.id)], needsLook: (!!e.flagged || over) && !reviewed[moneyKey(loc.id, e.id)] }); });
  });
  entries.sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp));
  const r2 = (n) => Math.round(n * 100) / 100, spend = new Map();
  let spent = 0, deposited = 0;
  entries.forEach((e) => {
    const k = e.locationId + "|" + (e.by || "Unknown"); if (!spend.has(k)) spend.set(k, { name: e.by || "Unknown", location: e.locationName, locationId: e.locationId, card: 0, cash: 0, deposits: 0, count: 0 });
    const x = spend.get(k); if (e.type === "cardExpense") { x.card += e.amount; spent += e.amount; x.count++; } else if (e.type === "cashOut") { x.cash += e.amount; spent += e.amount; x.count++; } else deposited += e.amount;
    if (e.type === "bankDeposit") x.deposits += e.amount;
  });
  revGive(req, res, un.iat);
  res.json({ days, threshold, entries: entries.slice(0, 400), problems, locations: db.locations.map((l) => ({ id: l.id, name: l.name })), totals: { spent: r2(spent), deposited: r2(deposited), needsLook: entries.filter((e) => e.needsLook).length },
    spend: [...spend.values()].map((x) => ({ ...x, card: r2(x.card), cash: r2(x.cash), deposits: r2(x.deposits), total: r2(x.card + x.cash) })).sort((a, b) => b.total - a.total) });
});
// CSV of every expense, cash received and bank deposit across the shops (or one shop) for a date range, to open in Excel / Sheets.
app.get("/api/owner/money-csv", requireOwner, async (req, res) => {
  res.set("Cache-Control", "no-store"); const un = repsUnlocked(req, res); if (!un) return; const db = loadDB();
  const ok = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || "")), from = ok(req.query.from) ? req.query.from : "", to = ok(req.query.to) ? req.query.to : "";
  if (!from || !to || from > to) return res.status(400).json({ error: "Pick a start date and an end date (start first)." });
  const locs = req.query.shop && req.query.shop !== "all" ? db.locations.filter((l) => l.id === String(req.query.shop)) : db.locations; if (!locs.length) return res.status(400).json({ error: "Unknown shop." });
  const got = await Promise.all(locs.map(async (loc) => ({ loc, r: await askShop(loc, `/api/cross-location/cash-export?secret=${encodeURIComponent(loc.secret)}&from=${from}&to=${to}`, "GET", null, 30000) })));
  const bad = got.filter(({ r }) => r.needsUpdate || r.error || !r.ok || !r.data || !Array.isArray(r.data.entries));
  if (bad.length) return res.status(502).json({ error: "No file made, because " + bad.map(({ loc, r }) => `${loc.name}: ${r.needsUpdate ? "that shop hasn't been updated yet" : (shopProblem(loc, r) || "it didn't answer properly")}`).join("; ") + ". Pick one shop to download just that one, or try again in a minute." });
  const reviewed = db.moneyReviewed || {}, ET = "America/New_York", label = { cardExpense: "Card expense", cashOut: "Cash expense", bankDeposit: "Bank deposit", cashIn: "Cash received" };
  const cell = (v) => { let t = v == null ? "" : String(v); if (/^[=+\-@\t\r]/.test(t) && !/^-?\d+(\.\d+)?$/.test(t)) t = "'" + t; return /[",\n\r]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; };
  const rows = []; got.forEach(({ loc, r }) => r.data.entries.forEach((e) => rows.push({ loc, e })));
  rows.sort((a, b) => Date.parse(a.e.timestamp) - Date.parse(b.e.timestamp));
  const head = ["Date", "Time", "Shop", "Type", "Money in or out", "Amount", "Category", "Entered by", "Store / vendor", "Customer", "Car", "Note", "Counts as cash", "Receipt photo", "Flagged", "Flag reason", "Owner reviewed", "Entry id"];
  const lines = [head.join(",")];
  rows.forEach(({ loc, e }) => {
    const d = new Date(e.timestamp), date = d.toLocaleDateString("en-CA", { timeZone: ET }), time = d.toLocaleTimeString("en-US", { timeZone: ET, hour: "numeric", minute: "2-digit" });
    const type = e.type === "cashIn" && !e.fromJob ? "Cash received (manual)" : label[e.type] || e.type, dir = e.type === "cashIn" ? "In" : e.type === "bankDeposit" ? "Deposit" : "Out";
    lines.push([date, time, loc.name, type, dir, (Math.round(e.amount * 100) / 100).toFixed(2), e.category, e.by, e.store, e.customer, e.car, e.note, e.type === "bankDeposit" ? (e.notCash ? "No" : "Yes") : "", e.hasReceipt ? "Yes" : "No", e.flagged ? "Yes" : "", e.flagReason, reviewed[moneyKey(loc.id, e.id)] ? "Yes" : "", e.id].map(cell).join(","));
  });
  revGive(req, res, un.iat);
  const name = `sbn-money-${req.query.shop && req.query.shop !== "all" ? (locs[0].name || "shop").replace(/[^A-Za-z0-9]+/g, "-") : "all-shops"}-${from}-to-${to}.csv`;
  res.set("Content-Type", "text/csv; charset=utf-8"); res.set("Content-Disposition", `attachment; filename="${name}"`); res.set("X-Row-Count", String(rows.length));
  res.send("﻿" + lines.join("\r\n") + "\r\n");
});
app.get("/api/owner/receipt", requireOwner, async (req, res) => {
  const un = repsUnlocked(req, res); if (!un) return; const loc = loadDB().locations.find((l) => l.id === String(req.query.locationId || "")); if (!loc) return res.status(404).end();
  try {
    const r = await fetch(`${loc.url}/api/cross-location/cash-photo/${encodeURIComponent(String(req.query.file || ""))}`, { headers: { "X-Cross-Secret": loc.secret }, signal: AbortSignal.timeout(20000) });
    if (!r.ok) return res.status(404).end();
    res.set("Content-Type", r.headers.get("content-type") || "image/jpeg"); res.set("Cache-Control", "private, max-age=300"); res.send(Buffer.from(await r.arrayBuffer()));
  } catch (e) { res.status(502).end(); }
});
app.post("/api/owner/money-reviewed", requireOwner, (req, res) => {
  const un = repsUnlocked(req, res); if (!un) return; const db = loadDB(), b = req.body || {};
  if (!db.locations.some((l) => l.id === String(b.locationId)) || !b.id) return res.status(400).json({ error: "Unknown entry." });
  db.moneyReviewed = db.moneyReviewed || {}; if (b.reviewed === false) delete db.moneyReviewed[moneyKey(b.locationId, b.id)]; else db.moneyReviewed[moneyKey(b.locationId, b.id)] = new Date().toISOString();
  saveDB(db); res.json({ ok: true });
});
app.post("/api/owner/expense-alert", requireOwner, (req, res) => {
  const un = repsUnlocked(req, res); if (!un) return; const n = Number((req.body || {}).amount);
  if (!(n >= 1 && n <= 1000000)) return res.status(400).json({ error: "Type a dollar amount, like 100." });
  const db = loadDB(); db.expenseAlert = Math.round(n * 100) / 100; saveDB(db); res.json({ ok: true, threshold: db.expenseAlert });
});

// ---------- Push notifications to the owner's phone (free web push; the app must be on the phone's home screen) ----------
let webpush = null; try { webpush = require("web-push"); } catch (e) { console.error("web-push unavailable, notifications are off:", e.message); }   // a problem here must never stop the tracker itself
function pushState() {
  if (!webpush) return { vapid: { publicKey: "", privateKey: "" }, subs: [] };
  const db = loadDB(); if (!db.push || !db.push.vapid) { db.push = { vapid: webpush.generateVAPIDKeys(), subs: (db.push && db.push.subs) || [] }; saveDB(db); }
  return db.push;
}
async function sendPush(title, body, url, tag) {
  if (!webpush) return { sent: 0, removed: 0, errors: ["Notifications are not available on this server."] };
  const st = pushState(), dead = new Set(), payload = JSON.stringify({ title, body, url: url || "/", tag });
  const opts = { vapidDetails: { subject: process.env.VAPID_SUBJECT || "mailto:owner@sbn-tracker.app", publicKey: st.vapid.publicKey, privateKey: st.vapid.privateKey }, TTL: 3600 };
  let sent = 0; const errors = [];
  await Promise.all(st.subs.map(async (sub) => { try { await webpush.sendNotification({ endpoint: sub.endpoint, keys: sub.keys }, payload, opts); sent++; } catch (e) { if (e.statusCode === 404 || e.statusCode === 410) dead.add(sub.endpoint); else errors.push(`${e.statusCode || ""} ${e.body || e.message || ""}`.trim().slice(0, 160)); } }));
  if (dead.size) { const db = loadDB(); db.push.subs = (db.push.subs || []).filter((x) => !dead.has(x.endpoint)); saveDB(db); }
  return { sent, removed: dead.size, errors };
}
app.get("/api/push/key", requireOwner, (req, res) => { const st = pushState(); res.json({ publicKey: st.vapid.publicKey, devices: st.subs.length }); });
app.post("/api/push/subscribe", requireOwner, (req, res) => {
  const un = repsUnlocked(req, res); if (!un) return; const sub = (req.body || {}).subscription;
  if (!sub || typeof sub.endpoint !== "string" || !sub.endpoint.startsWith("https://") || !sub.keys || !sub.keys.p256dh || !sub.keys.auth) return res.status(400).json({ error: "That phone didn't give a valid notification address." });
  pushState(); const db = loadDB(); db.push.subs = (db.push.subs || []).filter((x) => x.endpoint !== sub.endpoint);
  db.push.subs.push({ endpoint: sub.endpoint, keys: { p256dh: String(sub.keys.p256dh), auth: String(sub.keys.auth) }, addedAt: new Date().toISOString(), device: String((req.body || {}).device || "").slice(0, 60) });
  if (db.push.subs.length > 20) db.push.subs = db.push.subs.slice(-20); saveDB(db); res.json({ ok: true, devices: db.push.subs.length });
});
app.post("/api/push/unsubscribe", requireOwner, (req, res) => {
  const un = repsUnlocked(req, res); if (!un) return; const ep = String((req.body || {}).endpoint || ""); pushState(); const db = loadDB(); db.push.subs = (db.push.subs || []).filter((x) => x.endpoint !== ep); saveDB(db); res.json({ ok: true, devices: db.push.subs.length });
});
app.post("/api/push/test", requireOwner, async (req, res) => {
  const un = repsUnlocked(req, res); if (!un) return; const r = await sendPush("Test from SBN Tracker", "If you can read this, owner alerts will reach this phone.", "/", "test");
  if (!r.sent) return res.status(502).json({ error: r.errors[0] ? `The phone's notification service refused it (${r.errors[0]}).` : "No phone is turned on yet.", ...r });
  res.json({ ok: true, ...r });
});

// ---------- Is every shop lined up with GHL? One screen for all of them (Cleanup tab) ----------
// Each shop compares its own jobs with GHL (read-only) and says what differs. A shop that isn't connected to GHL's API can't be checked, and says so.
app.get("/api/ghl-alignment", requireOwner, async (req, res) => {
  res.set("Cache-Control", "no-store"); const db = loadDB();
  const shops = await Promise.all(db.locations.map(async (loc) => {
    const r = await askShop(loc, `/api/cross-location/ghl-alignment?secret=${encodeURIComponent(loc.secret)}`, "GET", null, 90000);
    if (r.needsUpdate || r.error || !r.ok || !r.data) return { id: loc.id, name: loc.name, state: "unreachable", error: shopProblem(loc, r) || "That shop didn't answer properly." };
    const d = r.data; if (!d.configured) return { id: loc.id, name: loc.name, state: "not-connected" };
    const byKind = {}; (d.differences || []).forEach((x) => { byKind[x.kind] = (byKind[x.kind] || 0) + 1; });
    return { id: loc.id, name: loc.name, state: (d.differences || []).length ? "differs" : "matches", checked: d.checked, unreadable: d.unreadable, everyMinutes: d.everyMinutes, lastAutomatic: d.lastAutomatic || null, total: (d.differences || []).length, byKind, rows: (d.differences || []).slice(0, 12).map((x) => ({ kind: x.kind, customer: x.customer, car: x.car, trackerStatus: x.trackerStatus, trackerDate: x.trackerDate, ghlStatus: x.ghlStatus, ghlDate: x.ghlDate })) };
  }));
  res.json({ shops, checkedAt: new Date().toISOString() });
});
app.post("/api/ghl-heal", requireOwner, async (req, res) => {
  const loc = loadDB().locations.find((l) => l.id === (req.body || {}).locationId); if (!loc) return res.status(404).json({ error: "Shop not found." });
  const r = await askShop(loc, `/api/cross-location/ghl-heal?secret=${encodeURIComponent(loc.secret)}`, "POST", {}, 180000);
  if (r.needsUpdate || r.error || !r.ok || !r.data) return res.status(502).json({ error: shopProblem(loc, r) || "That shop didn't answer properly." });
  res.json(r.data);
});

// ---------- Card check (Clover) ----------
// Each shop compares Clover's card total for a day with its own card total (read only, numbers only) and answers here. This shows every shop for a chosen day, and sends the owner's phone
// an alert when a day doesn't match: once in the evening for today, and once the next morning for yesterday (late card batches and refunds settle overnight). Each shop/day/phase is alerted once.
const etDay = (ms) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms));
const etHour = (ms) => Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", hour12: false }).format(new Date(ms))) % 24;
const dayLabel = (d) => new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
async function cloverFromShops(date) {
  const db = loadDB();
  return Promise.all(db.locations.map(async (loc) => {
    const r = await askShop(loc, `/api/cross-location/clover-check?secret=${encodeURIComponent(loc.secret)}&date=${encodeURIComponent(date)}`, "GET", null, 60000);
    if (r.needsUpdate || r.error || !r.ok || !r.data) return { id: loc.id, name: loc.name, state: "unreachable", error: shopProblem(loc, r) || "That shop didn't answer properly." };
    const d = r.data;
    if (!d.configured) return { id: loc.id, name: loc.name, state: "not-connected" };
    if (d.error) return { id: loc.id, name: loc.name, state: "error", error: d.error };
    return { id: loc.id, name: loc.name, state: d.matches ? "matches" : "differs", clover: d.clover, tracker: d.tracker, diff: d.diff };
  }));
}
app.get("/api/clover-check", requireOwner, async (req, res) => {
  res.set("Cache-Control", "no-store"); const date = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.date || "")) ? req.query.date : etDay(Date.now());
  res.json({ date, shops: await cloverFromShops(date), checkedAt: new Date().toISOString() });
});
let cloverBusy = false;
async function runCloverAlerts(force) {
  if (cloverBusy) return { skipped: true }; cloverBusy = true; const out = { alerted: 0, checked: 0 };
  try {
    const now = Date.now(), h = etHour(now), jobs = [];
    if (force || h >= 21) jobs.push({ date: etDay(now), phase: "eve" });                  // tonight, once the shop is closed
    if (force || (h >= 8 && h < 21)) jobs.push({ date: etDay(now - 86400000), phase: "am" });      // yesterday, once the card batch has settled
    for (const j of jobs) {
      const db0 = loadDB(), done = db0.cloverAlerted || {};
      if (!force && db0.locations.every((l) => done[`${l.id}:${j.date}:${j.phase}`])) continue;
      const shops = await cloverFromShops(j.date); out.checked += shops.length;
      for (const s of shops) {
        const key = `${s.id}:${j.date}:${j.phase}`; if ((loadDB().cloverAlerted || {})[key] && !force) continue;
        let title = "", body = "";
        if (s.state === "differs") { title = `${s.name}: card total off by ${dollars(Math.abs(s.diff))}`; body = `${dayLabel(j.date)}: Clover ${dollars(s.clover.net)} vs tracker ${dollars(s.tracker.cardTotal)} (Clover is ${dollars(Math.abs(s.diff))} ${s.diff > 0 ? "more" : "less"}).`; }
        else if (s.state === "error") { title = `${s.name}: Clover check couldn't run`; body = s.error; }
        else { if (s.state === "matches" || s.state === "not-connected") { const d = loadDB(); (d.cloverAlerted = d.cloverAlerted || {})[key] = new Date().toISOString(); saveDB(d); } continue; }
        const r = await sendPush(title, body, "/", "clover-" + key);
        if (r.sent > 0 || !pushState().subs.length) { const d = loadDB(); (d.cloverAlerted = d.cloverAlerted || {})[key] = new Date().toISOString(); saveDB(d); if (r.sent > 0) out.alerted++; }
      }
    }
    const d = loadDB(), al = d.cloverAlerted || {}; Object.keys(al).forEach((k) => { if (Date.parse(al[k]) < Date.now() - 30 * 86400000) delete al[k]; }); d.cloverAlerted = al; saveDB(d);
  } catch (e) { console.error("Clover alerts failed:", e.message); out.error = e.message; }
  cloverBusy = false; return out;
}
app.post("/api/clover-alerts/run", requireOwner, async (req, res) => res.json(await runCloverAlerts(true)));
setTimeout(() => { runCloverAlerts().catch(() => {}); setInterval(() => runCloverAlerts().catch(() => {}), Number(process.env.CLOVER_ALERT_EVERY_MS) || 20 * 60 * 1000); }, Number(process.env.CLOVER_ALERT_FIRST_MS) || 3 * 60 * 1000);

// ---------- Money alerts: every minute or two, look at each shop's cash feed and push the owner's phone for anything that needs a look ----------
// Flagged entries, an expense at or over the owner's threshold, and bank deposits. Nothing is asked of the shops beyond what the Money feed already reads, so no shop changes.
// The first run only notes what already exists (no flood of old entries); each entry is alerted once, and one the owner already marked reviewed is skipped.
let alertsBusy = false;
const ALERT_EVERY_MS = Number(process.env.ALERT_EVERY_MS) || 90 * 1000;
const dollars = (n) => "$" + (Math.round(n * 100) / 100).toFixed(2);
async function runMoneyAlerts() {
  if (alertsBusy) return { skipped: true }; alertsBusy = true; const out = { checked: 0, alerted: 0, noted: 0, problems: 0 };
  try {
    const db0 = loadDB(), first = !db0.alertedMoney, since = new Date(Date.now() - 3 * 86400000).toISOString(), threshold = Number(db0.expenseAlert) > 0 ? Number(db0.expenseAlert) : 100;
    const got = await Promise.all(db0.locations.map(async (loc) => ({ loc, r: await askShop(loc, `/api/cross-location/cash-feed?secret=${encodeURIComponent(loc.secret)}&since=${encodeURIComponent(since)}`, "GET", null, 20000) })));
    const fresh = [];
    const seen = db0.alertedMoney || {}, reviewed = db0.moneyReviewed || {};
    got.forEach(({ loc, r }) => {
      if (r.needsUpdate || r.error || !r.ok || !r.data || !Array.isArray(r.data.entries)) { out.problems++; return; }
      r.data.entries.forEach((e) => {
        out.checked++; const key = moneyKey(loc.id, e.id); if (seen[key] || reviewed[key]) return;
        const over = e.type !== "bankDeposit" && e.amount >= threshold;
        fresh.push({ key, loc, e, wants: !!e.flagged || over || e.type === "bankDeposit" });
      });
    });
    const sentKeys = [], noteKeys = [];
    for (const f of fresh) {
      if (first || !f.wants) { noteKeys.push(f.key); continue; }
      const { loc, e } = f, who = e.by || "Someone", how = e.type === "cardExpense" ? "card" : "cash";
      const title = e.type === "bankDeposit" ? `${loc.name}: bank deposit ${dollars(e.amount)}` : e.flagged ? `${loc.name}: flagged ${dollars(e.amount)}` : `${loc.name}: ${dollars(e.amount)} spent`;
      const body = e.type === "bankDeposit" ? `${who} deposited ${dollars(e.amount)} to the bank.` : `${who}, ${how}${e.category ? ", " + e.category : ""}${e.store ? " at " + e.store : ""}.${e.flagged && e.flagReason ? " " + e.flagReason : ""}`;
      const r = await sendPush(title, body, "/", "money-" + f.key);
      if (r.sent > 0 || !pushState().subs.length) { sentKeys.push(f.key); if (r.sent > 0) out.alerted++; } // no phone signed up yet: nothing to retry. A real send failure is left to try again next time.
    }
    const db = loadDB(), al = db.alertedMoney || {}, now = new Date().toISOString();
    [...sentKeys, ...noteKeys].forEach((k) => { al[k] = now; }); out.noted = noteKeys.length;
    Object.keys(al).forEach((k) => { if (Date.parse(al[k]) < Date.now() - 30 * 86400000) delete al[k]; });
    db.alertedMoney = al; saveDB(db);
  } catch (e) { console.error("Money alerts failed:", e.message); out.error = e.message; }
  alertsBusy = false; return out;
}
setTimeout(() => { runMoneyAlerts().catch(() => {}); setInterval(() => runMoneyAlerts().catch(() => {}), ALERT_EVERY_MS); }, Number(process.env.ALERT_FIRST_MS) || 60 * 1000);
app.listen(PORT, () => console.log(`Combined rep tracker running on port ${PORT}`));
