// Everything is saved on this device only (localStorage). No server is used.
const STATUS = ["New", "Contacted", "Quoted", "Won", "Lost"];
const SOURCES = ["IndiaMART", "TradeIndia", "ExportersIndia", "JustDial", "Website", "Referral", "Other"];
const FIELDS = ["name", "company", "phone", "email", "city", "product", "qty", "source", "status", "date", "followUp", "notes"];

const $ = id => document.getElementById(id);
const read = (k, d) => localStorage.getItem(k) ?? d;
const getPin = () => read("ti_pin", "1234");
const getPass = () => read("ti_pass", "admin123");
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const today = () => new Date().toLocaleDateString("en-CA");
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

let leads = JSON.parse(read("ti_leads", "[]"));
let pin = "", filter = "All", editing = null;
const save = () => { localStorage.setItem("ti_leads", JSON.stringify(leads)); render(); };

// PIN screen
$("pad").innerHTML = [1, 2, 3, 4, 5, 6, 7, 8, 9, "", 0, "⌫"]
  .map(k => k === "" ? "<span></span>" : `<button>${k}</button>`).join("");
const dots = () => [...$("dots").children].forEach((d, i) => d.classList.toggle("fill", i < pin.length));
function press(k) {
  $("perr").textContent = "";
  if (k === "⌫") pin = pin.slice(0, -1);
  else if (pin.length < 4) pin += k;
  dots();
  if (pin.length < 4) return;
  if (pin === getPin()) { $("PIN").hidden = true; $("APP").hidden = false; render(); }
  else $("perr").textContent = "Wrong PIN. Try again.";
  pin = "";
  setTimeout(dots, 150);
}
$("pad").onclick = e => { if (e.target.tagName === "BUTTON") press(e.target.textContent); };
document.addEventListener("keydown", e => {
  if ($("PIN").hidden) return;
  if (/^\d$/.test(e.key)) press(e.key);
  if (e.key === "Backspace") press("⌫");
});
$("lock").onclick = () => location.reload();
$("theme").onclick = () => document.body.classList.toggle("light");

// Tabs
function tab(set) {
  $("vSet").hidden = !set;
  $("vLeads").hidden = set;
  $("tSet").classList.toggle("on", set);
  $("tLeads").classList.toggle("on", !set);
  $("pinForm").reset();
  $("passForm").reset();
}
$("tLeads").onclick = () => tab(false);
$("tSet").onclick = () => tab(true);

// List
function render() {
  const count = s => leads.filter(l => s === "All" || l.status === s).length;
  $("stats").innerHTML = ["All", ...STATUS.slice(0, 4)].map(s => `<div><b>${count(s)}</b>${s}</div>`).join("");
  $("chips").innerHTML = ["All", ...STATUS].map(s =>
    `<button class="${s === filter ? "on" : ""}" data-s="${s}">${s} ${count(s)}</button>`).join("");
  const q = $("q").value.toLowerCase();
  const shown = leads
    .filter(l => (filter === "All" || l.status === filter) &&
      [l.name, l.company, l.phone, l.product, l.city].join(" ").toLowerCase().includes(q))
    .sort((a, b) => (b.date || "").localeCompare(a.date || ""));
  $("list").innerHTML = shown.map(l => {
    let ph = String(l.phone || "").replace(/\D/g, "");
    if (ph.length === 10) ph = "91" + ph;
    return `<div class="card ${esc(l.status)}" data-id="${esc(l.id)}">
      <div><b>${esc(l.name)}</b> ${esc(l.company)}
        <small>${esc([l.product, l.qty, l.city].filter(Boolean).join(", "))}</small>
        <small>${esc(l.source)}, ${esc(l.date)}, ${esc(l.status)}${l.followUp ? ". Follow up " + esc(l.followUp) : ""}</small>
      </div>
      ${ph ? `<a href="tel:+${ph}">Call</a><a class="wa" href="https://wa.me/${ph}" target="_blank" rel="noopener">WhatsApp</a>` : ""}
    </div>`;
  }).join("") || "<p>No leads here yet. Tap New Lead to add one.</p>";
}
$("q").oninput = render;
$("chips").onclick = e => { if (e.target.dataset.s) { filter = e.target.dataset.s; render(); } };

// Entry form
const form = $("leadForm"), el = form.elements;
el.source.innerHTML = SOURCES.map(s => `<option>${s}</option>`).join("");
el.status.innerHTML = STATUS.map(s => `<option>${s}</option>`).join("");
function openForm(lead) {
  editing = lead;
  form.reset();
  if (lead) FIELDS.forEach(k => el[k].value = lead[k] || "");
  else el.date.value = today();
  $("ftitle").textContent = lead ? "Edit Lead" : "New Lead";
  $("del").hidden = !lead;
  $("dlg").showModal();
}
$("new").onclick = () => openForm(null);
$("cancel").onclick = () => $("dlg").close();
$("list").onclick = e => {
  if (e.target.closest("a")) return;
  const card = e.target.closest(".card");
  if (card) openForm(leads.find(l => l.id === card.dataset.id));
};
form.onsubmit = e => {
  e.preventDefault();
  const data = Object.fromEntries(FIELDS.map(k => [k, el[k].value.trim()]));
  data.id = editing ? editing.id : newId();
  data.updatedAt = Date.now();
  leads = [data, ...leads.filter(l => l.id !== data.id)];
  save();
  $("dlg").close();
};
$("del").onclick = () => {
  if (!confirm("Delete this lead?")) return;
  leads = leads.filter(l => l.id !== editing.id);
  save();
  $("dlg").close();
};

// Settings
$("pinForm").onsubmit = e => {
  e.preventDefault();
  const f = e.target.elements;
  if (f.pass.value !== getPass()) return alert("Wrong settings password.");
  if (f.pin.value !== f.pin2.value) return alert("The PINs do not match.");
  localStorage.setItem("ti_pin", f.pin.value);
  e.target.reset();
  alert("PIN changed.");
};
$("passForm").onsubmit = e => {
  e.preventDefault();
  const f = e.target.elements;
  if (f.old.value !== getPass()) return alert("Wrong current password.");
  localStorage.setItem("ti_pass", f.pass.value);
  e.target.reset();
  alert("Password changed.");
};

// CSV backup and import
$("exp").onclick = () => {
  const csv = Papa.unparse(leads, { columns: ["id", "updatedAt", ...FIELDS], escapeFormulae: /^[=@\t\r]/ });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv" }));
  a.download = `leads-${today()}.csv`;
  a.click();
};
$("imp").onclick = () => $("file").click();
$("file").onchange = e => {
  const file = e.target.files[0];
  if (!file) return;
  e.target.value = "";
  Papa.parse(file, {
    header: true,
    skipEmptyLines: true,
    complete: ({ data }) => {
      const all = new Map(leads.map(l => [l.id, l]));
      let n = 0;
      for (const row of data) {
        if (!row.name) continue;
        const l = Object.fromEntries(FIELDS.map(k => [k, (row[k] || "").trim()]));
        l.id = row.id || newId();
        l.updatedAt = Number(row.updatedAt) || Date.now();
        l.status = STATUS.includes(l.status) ? l.status : "New";
        l.date = l.date || today();
        if (!all.has(l.id) || l.updatedAt > all.get(l.id).updatedAt) { all.set(l.id, l); n++; }
      }
      leads = [...all.values()];
      save();
      alert(`Added or updated ${n} leads.`);
    }
  });
};

if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js");
