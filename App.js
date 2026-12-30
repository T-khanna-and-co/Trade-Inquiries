import config from "./config.js";
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { initializeAuth, browserSessionPersistence, signInWithCustomToken, signOut, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { initializeFirestore, persistentLocalCache, collection, doc, addDoc, updateDoc, deleteDoc, onSnapshot, writeBatch } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const fb = initializeApp(config);
const auth = initializeAuth(fb, { persistence: browserSessionPersistence });
const db = initializeFirestore(fb, { localCache: persistentLocalCache() });
const col = collection(db, "leads");

const STATUS = ["New", "Contacted", "Quoted", "Won", "Lost"];
const SOURCES = ["IndiaMART", "TradeIndia", "ExportersIndia", "JustDial", "Website", "Referral", "Other"];
const FIELDS = ["name", "company", "phone", "email", "city", "product", "qty", "source", "status", "followUp", "date", "owner", "notes"];

const $ = id => document.getElementById(id);
const form = $("leadForm");
const el = form.elements;
let leads = [], editing = null, status = "", stop = null;

const today = () => new Date().toLocaleDateString("en-CA");
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const digits = p => String(p || "").replace(/\D/g, "");
const last10 = p => digits(p).slice(-10);
const open = l => l.status !== "Won" && l.status !== "Lost";
const fail = e => alert("Could not save: " + e.message);

const options = list => list.map(v => `<option>${v}</option>`).join("");
el.source.innerHTML = options(SOURCES);
el.status.innerHTML = options(STATUS);
$("fSource").insertAdjacentHTML("beforeend", options(SOURCES));

onAuthStateChanged(auth, user => {
  $("login").hidden = !!user;
  $("app").hidden = !user;
  stop?.();
  leads = [];
  render();
  if (!user) return;
  stop = onSnapshot(col, snap => {
    leads = snap.docs.map(d => ({ id: d.id, ...d.data() }))
      .sort((a, b) => (b.date || "").localeCompare(a.date || ""));
    render();
  }, e => alert("Could not load leads: " + e.message));
});

const post = (url, body) => fetch(url, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body)
});
const why = s => s === 429 ? "Too many wrong tries. Wait 15 minutes."
  : s === 401 ? "Wrong PIN."
  : "Server setup problem. Check the logs in Vercel.";
let settingsPassword = "";

$("loginForm").onsubmit = async e => {
  e.preventDefault();
  try {
    const res = await post("/api/pin", { pin: e.target.elements.pin.value });
    if (!res.ok) return $("loginMsg").textContent = why(res.status);
    await signInWithCustomToken(auth, (await res.json()).token);
    e.target.reset();
    $("loginMsg").textContent = "";
  } catch (err) {
    $("loginMsg").textContent = "Could not unlock. Check your connection and config.js.";
  }
};
$("out").onclick = () => { tab(false); signOut(auth); };

function tab(settings) {
  $("leadsView").hidden = settings;
  $("settingsView").hidden = !settings;
  $("tabLeads").setAttribute("aria-pressed", !settings);
  $("tabSettings").setAttribute("aria-pressed", settings);
  settingsPassword = "";
  $("pinForm").reset();
  $("gateForm").reset();
  // Settings locks again every time you switch tabs
  $("gateForm").hidden = false;
  $("pinForm").hidden = true;
  $("gateMsg").textContent = "";
  $("pinMsg").textContent = "";
}
$("tabLeads").onclick = () => tab(false);
$("tabSettings").onclick = () => tab(true);

$("gateForm").onsubmit = async e => {
  e.preventDefault();
  const msg = t => $("gateMsg").textContent = t;
  try {
    const password = e.target.elements.password.value;
    const res = await post("/api/unlock", { password });
    if (res.status === 401) return msg("Wrong settings password.");
    if (!res.ok) return msg("Settings is not set up. Check SETTINGS_PASSWORD in Vercel and redeploy.");
    settingsPassword = password;
    $("gateForm").reset();
    $("gateForm").hidden = true;
    $("pinForm").hidden = false;
  } catch (err) {
    msg("No connection. Try again when online.");
  }
};

$("pinForm").onsubmit = async e => {
  e.preventDefault();
  const f = e.target.elements;
  const msg = t => $("pinMsg").textContent = t;
  if (f.next.value !== f.repeat.value) return msg("The new PINs do not match.");
  try {
    const res = await post("/api/pin", { pin: f.current.value, next: f.next.value, password: settingsPassword });
    if (!res.ok) return msg(res.status === 401 ? "Wrong current PIN." : why(res.status));
    e.target.reset();
    msg("PIN changed. Tell your senior the new PIN.");
  } catch (err) {
    msg("No connection. Try again when online.");
  }
};

function render() {
  const count = s => leads.filter(l => !s || l.status === s).length;
  $("pipe").innerHTML = ["", ...STATUS].map(s =>
    `<button data-s="${s}" aria-pressed="${s === status}"><b>${count(s)}</b>${s || "All"}</button>`).join("");

  const q = $("q").value.toLowerCase();
  const shown = leads.filter(l =>
    (!status || l.status === status) &&
    (!$("fSource").value || l.source === $("fSource").value) &&
    (!$("fDue").value || (open(l) && l.followUp && l.followUp <= today())) &&
    [l.name, l.company, l.phone, l.product, l.city, l.email].join(" ").toLowerCase().includes(q));

  $("list").innerHTML = shown.map(l => {
    let ph = digits(l.phone);
    if (ph.length === 10) ph = "91" + ph;
    const due = open(l) && l.followUp && l.followUp <= today();
    return `<article class="lead">
      <div>
        <strong>${esc(l.name)}</strong> ${esc(l.company)}
        <small>${esc([l.product, l.qty, l.city].filter(Boolean).join(", "))}</small>
        <small>${esc(l.source)}, ${esc(l.date)}. ${esc(l.status)}${l.owner ? ", handled by " + esc(l.owner) : ""}</small>
        ${l.followUp && open(l) ? `<small class="${due ? "due" : ""}">Follow up ${esc(l.followUp)}</small>` : ""}
        <small>${esc(l.notes)}</small>
      </div>
      <div class="acts">
        <button data-id="${l.id}">Edit</button>
        ${ph ? `<a href="tel:+${ph}">Call</a><a href="https://wa.me/${ph}" target="_blank" rel="noopener">WhatsApp</a>` : ""}
      </div>
    </article>`;
  }).join("") || `<p>${leads.length ? "No leads match these filters." : "No leads yet. Add one or import a CSV."}</p>`;
}

["q", "fSource", "fDue"].forEach(id => $(id).oninput = render);
$("pipe").onclick = e => {
  const b = e.target.closest("button");
  if (b) { status = b.dataset.s; render(); }
};

function show(lead) {
  editing = lead;
  form.reset();
  if (lead) FIELDS.forEach(k => el[k].value = lead[k] || "");
  else el.date.value = today();
  $("del").hidden = !lead;
  $("meta").textContent = lead?.updatedAt ? `Last updated on ${new Date(lead.updatedAt).toLocaleString("en-IN")}` : "";
  $("dlg").showModal();
}
$("add").onclick = () => show(null);
$("cancel").onclick = () => $("dlg").close();
$("list").onclick = e => {
  const id = e.target.dataset.id;
  if (id) show(leads.find(l => l.id === id));
};

$("paste").oninput = e => {
  const t = e.target.value;
  const mail = t.match(/[\w.+-]+@[\w-]+(\.[\w-]+)+/);
  const phone = t.match(/(\+?91[\s-]?)?\b[6-9]\d{4}[\s-]?\d{5}\b/);
  if (mail) el.email.value = mail[0];
  if (phone) el.phone.value = phone[0];
  if (!el.notes.value || el.notes.value === t.slice(0, -1)) el.notes.value = t;
};

const stamp = () => ({ updatedAt: Date.now() });

// Writes are not awaited, so saving also works offline and syncs later.
form.onsubmit = e => {
  e.preventDefault();
  const data = { ...Object.fromEntries(FIELDS.map(k => [k, el[k].value.trim()])), ...stamp() };
  const p = last10(data.phone);
  const dup = p && leads.find(l => l.id !== editing?.id && last10(l.phone) === p);
  if (dup && !confirm(`This phone number is already on a lead (${dup.name}). Save anyway?`)) return;
  (editing ? updateDoc(doc(col, editing.id), data) : addDoc(col, data)).catch(fail);
  $("dlg").close();
};
$("del").onclick = () => {
  if (!confirm("Delete this lead for everyone?")) return;
  deleteDoc(doc(col, editing.id)).catch(fail);
  $("dlg").close();
};

$("exp").onclick = () => {
  const rows = leads.map(l => Object.fromEntries(FIELDS.map(k => [k, l[k] || ""])));
  const csv = Papa.unparse(rows, { columns: FIELDS, escapeFormulae: /^[=@\t\r]/ });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv" }));
  a.download = `leads-${today()}.csv`;
  a.click();
};

// Column names accepted on import (ignores case, spaces and symbols)
const ALIASES = {
  name: ["name", "buyername", "sendername", "contactperson"],
  company: ["company", "companyname", "sendercompany"],
  phone: ["phone", "mobile", "mobileno", "sendermobile", "contactnumber"],
  email: ["email", "emailid", "senderemail"],
  city: ["city", "sendercity"],
  product: ["product", "productname", "queryproductname", "subject"],
  qty: ["qty", "quantity"],
  notes: ["notes", "message", "querymessage", "requirement"],
  date: ["date", "querytime", "inquirydate"]
};
function toDate(v) {
  if (!v) return today();
  const m = v.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})/); // Indian DD/MM/YYYY
  if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  if (/^\d{4}-\d{2}-\d{2}/.test(v)) return v.slice(0, 10);
  const d = new Date(v);
  return isNaN(d) ? today() : d.toLocaleDateString("en-CA");
}

$("imp").onclick = () => $("file").click();
$("file").onchange = e => {
  const file = e.target.files[0];
  if (!file) return;
  const source = prompt("Which source is this file from? " + SOURCES.join(", "), "IndiaMART");
  e.target.value = "";
  if (source === null) return;
  Papa.parse(file, {
    header: true,
    skipEmptyLines: true,
    transformHeader: h => h.toLowerCase().replace(/[^a-z]/g, ""),
    complete: ({ data }) => {
      const seen = new Set(leads.map(l => last10(l.phone) + "|" + l.date + "|" + l.product));
      const add = [];
      for (const row of data) {
        const get = k => String((ALIASES[k] || [k]).map(a => row[a.toLowerCase()]).find(Boolean) || "").trim();
        const l = Object.fromEntries(FIELDS.map(k => [k, get(k)]));
        l.date = toDate(l.date);
        l.followUp = row.followup || "";
        l.source = l.source || SOURCES.find(s => s.toLowerCase() === source.trim().toLowerCase()) || "Other";
        l.status = STATUS.includes(l.status) ? l.status : "New";
        l.name = l.name || l.company || l.phone;
        const key = last10(l.phone) + "|" + l.date + "|" + l.product;
        if (l.name && !seen.has(key)) { seen.add(key); add.push({ ...l, ...stamp() }); }
      }
      for (let i = 0; i < add.length; i += 400) {
        const batch = writeBatch(db);
        add.slice(i, i + 400).forEach(l => batch.set(doc(col), l));
        batch.commit().catch(fail);
      }
      alert(`Imported ${add.length} leads. Skipped ${data.length - add.length} duplicate or empty rows.`);
    }
  });
};

if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js");
