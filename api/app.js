// The only thing that talks to Supabase. Keys stay on Vercel's server.
const { createHash, createHmac, scryptSync, randomBytes, timingSafeEqual } = require("crypto");

const sha = s => createHash("sha256").update(String(s)).digest();
const same = (a, b) => timingSafeEqual(sha(a), sha(b));
const scrypt = (pin, salt) => scryptSync(String(pin), salt, 32).toString("hex");

async function db(path, method = "GET", body) {
  const key = process.env.SUPABASE_SECRET_KEY;
  const headers = { apikey: key, "Content-Type": "application/json" };
  if (key.startsWith("eyJ")) headers.Authorization = `Bearer ${key}`; // old style key
  const r = await fetch(`${process.env.SUPABASE_URL.replace(/\/$/, "")}/rest/v1/${path}`,
    { method, headers, body: body && JSON.stringify(body) });
  const text = await r.text();
  if (!r.ok) throw new Error(`Supabase ${r.status}: ${text}`);
  return text ? JSON.parse(text) : null;
}

// A pass that lasts 12 hours and stops working when the PIN changes
const sign = (exp, row) => createHmac("sha256", process.env.SUPABASE_SECRET_KEY)
  .update(`${exp}.${row.hash || process.env.APP_PIN}`).digest("hex");
const pass = row => { const exp = Date.now() + 12 * 3600000; return `${exp}.${sign(exp, row)}`; };

const VARS = ["APP_PIN", "SETTINGS_PASSWORD", "SUPABASE_URL", "SUPABASE_SECRET_KEY"];

// Open /api/app in the browser to see what is wrong. It never shows any values.
async function check() {
  const out = {};
  for (const k of VARS) out[k] = process.env[k] ? "set" : "MISSING";
  if (Object.values(out).includes("MISSING")) return out;
  out.pinFormat = /^\d{6,}$/.test(process.env.APP_PIN) ? "ok" : "must be 6 or more digits only, no quotes";
  out.urlFormat = /^https:\/\/[a-z0-9]+\.supabase\.co\/?$/.test(process.env.SUPABASE_URL) ? "ok" : "should be https://yourproject.supabase.co";
  try {
    const [row] = await db("app_pin?id=eq.1");
    await db("leads?select=id&limit=1");
    out.supabase = row ? "ok" : "row missing: run the insert line in supabase.sql";
    if (row?.hash) out.pinInUse = "the PIN changed in Settings, not APP_PIN";
    if (row && Date.parse(row.until) > Date.now()) out.locked = "yes, wait 15 minutes";
  } catch (e) {
    out.supabase = String(e.cause?.code || e.message).slice(0, 200);
  }
  return out;
}

module.exports = async (req, res) => {
  for (const k of VARS) if (process.env[k]) process.env[k] = process.env[k].trim();
  if (req.method === "GET") return res.json(await check());
  if (req.method !== "POST") return res.status(405).end();
  try {
    for (const k of ["APP_PIN", "SETTINGS_PASSWORD", "SUPABASE_URL", "SUPABASE_SECRET_KEY"])
      if (!process.env[k]) throw new Error("Missing variable " + k);
    const { action, token, pin, next, password, id, lead, leads } = req.body || {};
    const checkPin = (row, p) => row.hash ? same(scrypt(p, row.salt), row.hash) : same(p, process.env.APP_PIN);
    const reset = extra => db("app_pin?id=eq.1", "PATCH", { fails: 0, until: null, ...extra });

    if (action === "login") {
      const [row] = await db("rpc/take_try", "POST", {});
      if (!row) return res.status(429).end();
      if (!checkPin(row, pin)) return res.status(401).end();
      await reset();
      return res.json({ token: pass(row) });
    }

    const [row] = await db("app_pin?id=eq.1");
    const [exp, sig] = String(token).split(".");
    if (!(Number(exp) > Date.now()) || !same(sig, sign(exp, row))) return res.status(440).end();
    const one = () => `leads?id=eq.${encodeURIComponent(id)}`;

    if (action === "list") {
      const all = [];
      for (let page = [null]; page.length; ) {
        page = await db(`leads?select=id,data&order=id&limit=1000&offset=${all.length}`);
        all.push(...page);
      }
      return res.json({ leads: all.map(r => ({ ...r.data, id: r.id })) });
    }
    if (action === "add") await db("leads", "POST", leads.map(data => ({ data })));
    else if (action === "update") await db(one(), "PATCH", { data: lead });
    else if (action === "delete") await db(one(), "DELETE");
    else if (action === "unlock" || action === "changepin") {
      if (!same(password, process.env.SETTINGS_PASSWORD)) {
        await new Promise(r => setTimeout(r, 1000));
        return res.status(403).end();
      }
      if (action === "changepin") {
        const [t] = await db("rpc/take_try", "POST", {});
        if (!t) return res.status(429).end();
        if (!checkPin(t, pin)) return res.status(401).end();
        if (!/^\d{6,}$/.test(next)) return res.status(400).end();
        const salt = randomBytes(16).toString("hex");
        const hash = scrypt(next, salt);
        await reset({ salt, hash });
        return res.json({ token: pass({ hash }) });
      }
    } else return res.status(400).end();
    res.json({});
  } catch (e) {
    console.error(e);
    res.status(500).end();
  }
};
