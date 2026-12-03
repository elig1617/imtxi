// ClaimOwed client portal. Bundled by esbuild into /portal/portal.js.
import {
  acceptInvite, getUser, handleAuthCallback, login, logout, refreshSession, requestPasswordRecovery, signup, updateUser,
} from "@netlify/identity";

const app = document.getElementById("app");
const who = document.getElementById("who");
let CFG = null; // /api/me payload
let pendingInvite = null;
let recovering = false;

// ---------- helpers ----------
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const usd = (n) => (n === null || n === undefined || n === "" ? "—" : Number(n).toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }));
const when = (d) => (d ? new Date(d).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }) : "");
const day = (d) => (d ? new Date(d).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }) : "");
const mb = (b) => (b >= 1e6 ? `${(b / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1e3))} KB`);
const kindLabel = (k) => String(k).replace(/_/g, " ");
const shell = (html) => { app.innerHTML = `<div class="wrap">${html}</div>`; };

function toast(msg) {
  const t = document.getElementById("toast");
  t.textContent = msg;
  t.classList.add("on");
  clearTimeout(toast.t);
  toast.t = setTimeout(() => t.classList.remove("on"), 3500);
}

async function api(path, opts = {}, retried = false) {
  const init = { method: opts.method || "GET", headers: {}, credentials: "same-origin" };
  if (opts.json !== undefined) { init.body = JSON.stringify(opts.json); init.headers["content-type"] = "application/json"; }
  if (opts.body !== undefined) { init.body = opts.body; init.headers["content-type"] = "application/octet-stream"; }
  const res = await fetch(path, init);
  if (res.status === 202) return {};
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) {
    // The login token lasts about an hour; refresh it once, then retry.
    if (!retried && (await refreshSession().catch(() => null))) return api(path, opts, true);
    CFG = null;
    await logout().catch(() => {});
    who.innerHTML = "";
    renderAuth("login", "Your session ended. Please log in again.");
    const err = new Error("Session ended.");
    err.auth = true;
    throw err;
  }
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

function authError(e) {
  const m = String(e?.message || e);
  if (/identity/i.test(m) && /not|enable|missing/i.test(m)) return "Logins aren't switched on for this site yet (Netlify Identity is disabled).";
  if (/invalid_grant|invalid.*(login|credentials|password)/i.test(m)) return "That email and password don't match.";
  if (/confirm/i.test(m)) return "Please confirm your email first. Check your inbox for the link.";
  return m;
}

// ---------- routing ----------
async function route() {
  const user = await getUser().catch(() => null);
  if (pendingInvite) return renderInvite();
  if (recovering && user) return renderNewPassword();
  if (!user) { CFG = null; who.innerHTML = ""; return renderAuth(); }
  if (!CFG) {
    try { CFG = await api("/api/me"); } catch (e) { if (!e.auth) shell(`<p class="err">${esc(e.message)}</p>`); return; }
  }
  who.innerHTML = `<span class="muted small">${esc(user.email)}${CFG.me.staff ? ` · <b>${esc(CFG.me.role)}</b>` : ""}</span>
    <button class="btn ghost" id="out">Log out</button>`;
  document.getElementById("out").onclick = async () => { await logout().catch(() => {}); CFG = null; location.hash = ""; route(); };
  const m = location.hash.match(/^#claim\/([0-9a-f-]{36})$/);
  if (m) return renderClaim(m[1]);
  return renderList();
}
window.addEventListener("hashchange", route);

// ---------- auth screens ----------
function renderAuth(tab = "login", note = "") {
  shell(`<div class="auth panel">
    <div class="tabs" role="tablist">
      <button role="tab" aria-selected="${tab === "login"}" data-tab="login">Log in</button>
      <button role="tab" aria-selected="${tab === "signup"}" data-tab="signup">Create account</button>
    </div>
    ${note ? `<p class="ok">${esc(note)}</p>` : ""}
    <form id="authf">
      ${tab === "signup" ? `<div class="field"><label for="nm">Your name</label><input type="text" id="nm" autocomplete="name" required></div>` : ""}
      <div class="field"><label for="em">Email</label><input type="email" id="em" autocomplete="email" required></div>
      <div class="field"><label for="pw">Password</label><input type="password" id="pw" autocomplete="${tab === "signup" ? "new-password" : "current-password"}" minlength="8" required class="pw"></div>
      <p class="err" id="aerr" hidden></p>
      <button class="btn brick" style="width:100%">${tab === "signup" ? "Create account" : "Log in"}</button>
    </form>
    ${tab === "login" ? `<p class="small" style="margin-top:14px"><button class="linkbtn" id="forgot">Forgot your password?</button></p>` : `<p class="small muted" style="margin-top:14px">We'll email you a link to confirm your address.</p>`}
  </div>`);
  app.querySelectorAll("[data-tab]").forEach((b) => (b.onclick = () => renderAuth(b.dataset.tab)));
  const err = document.getElementById("aerr");
  document.getElementById("authf").onsubmit = async (ev) => {
    ev.preventDefault();
    const btn = ev.submitter; btn.disabled = true; err.hidden = true;
    const email = document.getElementById("em").value.trim();
    const pw = document.getElementById("pw").value;
    try {
      if (tab === "signup") {
        const u = await signup(email, pw, { full_name: document.getElementById("nm").value.trim() });
        if (!u?.confirmedAt) return renderAuth("login", "Account created. Check your email for a confirmation link, then log in.");
      } else {
        await login(email, pw);
      }
      route();
    } catch (e) { err.textContent = authError(e); err.hidden = false; btn.disabled = false; }
  };
  const f = document.getElementById("forgot");
  if (f) f.onclick = async () => {
    const email = document.getElementById("em").value.trim();
    if (!email) { err.textContent = "Type your email above first."; err.hidden = false; return; }
    try { await requestPasswordRecovery(email); renderAuth("login", "If that email has an account, a reset link is on its way."); }
    catch (e) { err.textContent = authError(e); err.hidden = false; }
  };
}

function renderInvite() {
  shell(`<div class="auth panel"><h2>Welcome</h2><p>Your adjuster invited you. Choose a password to finish setting up your account.</p>
    <form id="invf"><div class="field"><label for="pw">New password</label><input type="password" id="pw" minlength="8" required autocomplete="new-password" class="pw"></div>
    <p class="err" id="ierr" hidden></p><button class="btn brick" style="width:100%">Create my account</button></form></div>`);
  document.getElementById("invf").onsubmit = async (ev) => {
    ev.preventDefault();
    try { await acceptInvite(pendingInvite, document.getElementById("pw").value); pendingInvite = null; history.replaceState(null, "", "/portal/"); route(); }
    catch (e) { const er = document.getElementById("ierr"); er.textContent = authError(e); er.hidden = false; }
  };
}

function renderNewPassword() {
  shell(`<div class="auth panel"><h2>Choose a new password</h2>
    <form id="npf"><div class="field"><label for="pw">New password</label><input type="password" id="pw" minlength="8" required autocomplete="new-password" class="pw"></div>
    <p class="err" id="nerr" hidden></p><button class="btn brick" style="width:100%">Save password</button></form></div>`);
  document.getElementById("npf").onsubmit = async (ev) => {
    ev.preventDefault();
    try { await updateUser({ password: document.getElementById("pw").value }); recovering = false; toast("Password updated."); route(); }
    catch (e) { const er = document.getElementById("nerr"); er.textContent = authError(e); er.hidden = false; }
  };
}

// ---------- claims list ----------
const stageName = (s) => CFG.stages[s - 1] || "";
const track = (stage) => `<div class="stage-track" aria-label="Stage ${stage} of ${CFG.stages.length}: ${esc(stageName(stage))}">${CFG.stages.map((_, i) => `<div class="${i + 1 < stage ? "d" : i + 1 === stage ? "c" : ""}"></div>`).join("")}</div>`;

async function renderList() {
  const staff = CFG.me.staff;
  const stageFilter = Number(sessionStorage.getItem("co_stage")) || 0;
  shell(`<p class="muted">Loading your claims…</p>`);
  let claims = [];
  try { ({ claims } = await api(`/api/claims${staff && stageFilter ? `?stage=${stageFilter}` : ""}`)); }
  catch (e) { if (!e.auth) shell(`<p class="err">${esc(e.message)}</p>`); return; }

  shell(`<div class="stack">
    <div class="row between"><h1 style="margin:0">${staff ? "All claims" : "Your claims"}</h1>
      ${staff ? `<label class="row small" style="margin:0">Stage <select id="sf" style="width:auto;min-height:40px">
        <option value="0">All</option>${CFG.stages.map((s, i) => `<option value="${i + 1}" ${stageFilter === i + 1 ? "selected" : ""}>${esc(s)}</option>`).join("")}</select></label>` : ""}
    </div>
    ${claims.length ? `<div class="claims">${claims.map((c) => `
      <a class="claim-card" href="#claim/${c.id}">
        <div><h3>${esc(c.title)}</h3>
          <div class="meta">${c.insurer ? `<span>${esc(c.insurer)}</span>` : ""}${c.loss_type ? `<span>${esc(c.loss_type)}</span>` : ""}${c.loss_date ? `<span>Loss ${day(c.loss_date)}</span>` : ""}
          <span>${c.doc_count} file${c.doc_count === 1 ? "" : "s"}</span>${staff ? `<span>${esc(c.owner_email || "")}</span>` : ""}
          ${c.last_review ? `<span>AI review: ${esc(c.last_review)}</span>` : ""}</div></div>
        <span class="pill ${c.stage >= 7 ? "ink" : ""}">${esc(stageName(c.stage))}</span>
      </a>`).join("")}</div>` : `<div class="panel"><p style="margin:0">${staff ? "No claims in this stage." : "No claims yet. Start one below. It takes about two minutes, and you can add documents afterwards."}</p></div>`}
    ${staff ? "" : newClaimForm()}
  </div>`);
  const sf = document.getElementById("sf");
  if (sf) sf.onchange = () => { sessionStorage.setItem("co_stage", sf.value); renderList(); };
  bindClaimForm();
}

const LOSS_TYPES = ["Wind / hail", "Hurricane", "Water / plumbing", "Flood", "Fire / smoke", "Wildfire", "Theft / vandalism", "Mold", "Tree fall", "Other"];
function claimFieldsHtml(c = {}) {
  return `<div class="grid-form">
    <div class="field full"><label for="f-title">Claim name</label><input type="text" id="f-title" name="title" required maxlength="140" placeholder="e.g. Roof and ceiling, hail, May 2026" value="${esc(c.title)}"></div>
    <div class="field"><label for="f-ins">Insurance company</label><input type="text" id="f-ins" name="insurer" value="${esc(c.insurer)}"></div>
    <div class="field"><label for="f-lt">What happened</label><select id="f-lt" name="loss_type"><option value="">Choose…</option>${LOSS_TYPES.map((t) => `<option ${c.loss_type === t ? "selected" : ""}>${t}</option>`).join("")}</select></div>
    <div class="field"><label for="f-ld">Date of loss</label><input type="date" id="f-ld" name="loss_date" value="${c.loss_date ? String(c.loss_date).slice(0, 10) : ""}"></div>
    <div class="field"><label for="f-st">State (2 letters)</label><input type="text" id="f-st" name="state" maxlength="2" placeholder="TX" value="${esc(c.state)}" style="text-transform:uppercase"></div>
    <div class="field"><label for="f-pn">Policy number</label><input type="text" id="f-pn" name="policy_number" value="${esc(c.policy_number)}"></div>
    <div class="field"><label for="f-cn">Claim number</label><input type="text" id="f-cn" name="claim_number" value="${esc(c.claim_number)}"></div>
    <div class="field full"><label for="f-ad">Property address</label><input type="text" id="f-ad" name="address" value="${esc(c.address)}"></div>
    <div class="field"><label for="f-fo">Insurer's offer so far ($)</label><input type="text" inputmode="decimal" id="f-fo" name="first_offer" placeholder="0 if denied" value="${c.first_offer ?? ""}"></div>
    <div class="field full"><label for="f-de">In your own words</label><textarea class="short" id="f-de" name="description" placeholder="What was damaged, what the insurer said, what worries you.">${esc(c.description)}</textarea></div>
  </div>`;
}
const formData = (form) => Object.fromEntries(new FormData(form).entries());

function newClaimForm() {
  return `<form class="panel" id="newclaim"><h2>Start a claim file</h2>${claimFieldsHtml()}<p class="err" id="ncerr" hidden></p><button class="btn brick">Create claim</button></form>`;
}
function bindClaimForm() {
  const f = document.getElementById("newclaim");
  if (!f) return;
  f.onsubmit = async (ev) => {
    ev.preventDefault();
    try { const { claim } = await api("/api/claims", { method: "POST", json: formData(f) }); location.hash = `#claim/${claim.id}`; }
    catch (e) { const er = document.getElementById("ncerr"); er.textContent = e.message; er.hidden = false; }
  };
}

// ---------- claim detail ----------
let current = null;
let pollTimer = null;

async function renderClaim(id, keepScroll = false) {
  clearTimeout(pollTimer);
  const y = scrollY;
  if (!keepScroll) shell(`<p class="muted">Loading claim…</p>`);
  try { current = await api(`/api/claims/${id}`); }
  catch (e) { if (!e.auth) shell(`<p><a href="#">← All claims</a></p><p class="err">${esc(e.message)}</p>`); return; }
  const { claim, documents, reviews, messages, events } = current;
  const staff = CFG.me.staff;
  const latest = reviews[0];
  const ready = documents.filter((d) => d.status === "ready");

  shell(`<p><a href="#">← ${staff ? "All claims" : "Your claims"}</a></p>
  <div class="row between" style="align-items:flex-end"><div><h1 style="margin:0 0 4px">${esc(claim.title)}</h1>
    <div class="meta">${claim.insurer ? `<span>${esc(claim.insurer)}</span>` : ""}${claim.claim_number ? `<span>Claim #${esc(claim.claim_number)}</span>` : ""}${claim.loss_date ? `<span>Loss ${day(claim.loss_date)}</span>` : ""}${claim.state ? `<span>${esc(claim.state)}</span>` : ""}${staff ? `<span>Client: ${esc(claim.owner_name || "")} ${esc(claim.owner_email || "")}</span>` : ""}</div></div>
    <span class="pill">${esc(stageName(claim.stage))}</span></div>
  ${track(claim.stage)}
  <div class="meta" style="justify-content:space-between"><span>${esc(CFG.stages[0])}</span><span>${esc(CFG.stages[CFG.stages.length - 1])}</span></div>

  <div class="layout" style="margin-top:24px">
    <div class="stack">
      <section class="panel" id="review-panel">${reviewPanel(latest, ready)}</section>
      ${reviews.length > 1 ? `<details class="panel history"><summary>Earlier reviews (${reviews.length - 1})</summary>${reviews.slice(1).map((r) => `<p class="small">${when(r.created_at)}: ${esc(r.status)}${r.approved_at ? " · approved" : ""} <button class="linkbtn" data-show-review="${r.id}">show</button></p>`).join("")}</details>` : ""}
    </div>
    <div class="stack">
      <section class="panel">${filesPanel(documents)}</section>
      <section class="panel">${messagesPanel(messages)}</section>
      ${staff ? `<section class="panel">${staffPanel(claim, events)}</section>` : ""}
      <details class="panel"><summary><b>Claim details</b></summary><form id="editclaim" style="margin-top:14px">${claimFieldsHtml(claim)}<button class="btn ghost">Save details</button></form></details>
    </div>
  </div>`);
  if (keepScroll) scrollTo(0, y);
  bindFiles(claim);
  bindReview(claim, latest);
  bindMessages(claim);
  if (staff) bindStaff(claim);
  document.getElementById("editclaim").onsubmit = async (ev) => {
    ev.preventDefault();
    try { await api(`/api/claims/${claim.id}`, { method: "PATCH", json: formData(ev.target) }); toast("Saved."); renderClaim(claim.id, true); }
    catch (e) { toast(e.message); }
  };
  app.querySelectorAll("[data-show-review]").forEach((b) => (b.onclick = () => {
    const r = reviews.find((x) => x.id === b.dataset.showReview);
    document.getElementById("review-panel").innerHTML = reviewPanel(r, ready, true);
    bindReview(claim, r);
    document.getElementById("review-panel").scrollIntoView({ behavior: "smooth" });
  }));
  if (latest && ["queued", "running"].includes(latest.status)) pollReview(claim.id, latest.id);
}

// ----- files -----
function filesPanel(documents) {
  const kinds = CFG.kinds;
  return `<h2 style="font-size:24px">Documents &amp; photos</h2>
  <div class="field"><label for="kind">What are you uploading?</label><select id="kind">
    ${kinds.map((k) => `<option value="${k}">${esc(kindLabel(k))}</option>`).join("")}</select></div>
  <label class="drop" id="drop" for="picker"><b>Drop files here or tap to choose</b><br><span class="small muted">Policy, denial letter, insurer's estimate, photos, receipts. Up to ${Math.floor(CFG.maxFileBytes / 1e6)} MB each.</span></label>
  <input type="file" id="picker" multiple hidden accept="${CFG.allowedTypes.join(",")},.heic">
  <div id="uploads"></div>
  ${documents.length ? `<ul class="files" style="margin-top:14px">${documents.map((d) => `<li>
    <input type="checkbox" class="pick" value="${d.id}" ${d.status === "ready" ? "checked" : "disabled"} aria-label="Include ${esc(d.filename)} in the AI review">
    <div><div class="kind">${esc(kindLabel(d.kind))}</div><div class="name">${d.status === "ready" ? `<a href="/api/documents/${d.id}" target="_blank" rel="noopener">${esc(d.filename)}</a>` : esc(d.filename)}</div>
      <div class="small muted">${mb(Number(d.size_bytes))}${d.status !== "ready" ? " · upload unfinished" : ""}</div></div>
    ${d.uploaded_by === CFG.me.id || CFG.me.staff ? `<button class="linkbtn small" data-del="${d.id}">Delete</button>` : "<span></span>"}
  </li>`).join("")}</ul>` : `<p class="small muted" style="margin-top:12px">Nothing uploaded yet.</p>`}`;
}

// Big phone photos are shrunk in the browser so they fit the AI's 5 MB image limit.
async function prepareFile(file) {
  const type = file.type || (/\.heic$/i.test(file.name) ? "image/heic" : "");
  const isImg = /^image\/(jpeg|png|webp|heic)$/.test(type);
  if (!isImg || (file.size < 3_000_000 && type !== "image/heic")) return { blob: file, name: file.name, type };
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, 2400 / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bmp.width * scale);
    canvas.height = Math.round(bmp.height * scale);
    canvas.getContext("2d").drawImage(bmp, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((r) => canvas.toBlob(r, "image/jpeg", 0.85));
    if (blob) return { blob, name: file.name.replace(/\.\w+$/, "") + ".jpg", type: "image/jpeg" };
  } catch { /* browser can't decode (e.g. HEIC outside Safari): upload the original */ }
  return { blob: file, name: file.name, type };
}

async function uploadOne(claimId, file, kind, ui) {
  const { blob, name, type } = await prepareFile(file);
  const { document: doc, chunkBytes } = await api(`/api/claims/${claimId}/documents`, {
    method: "POST", json: { filename: name, content_type: type, size_bytes: blob.size, kind },
  });
  for (let i = 0; i < doc.chunk_count; i++) {
    const part = blob.slice(i * chunkBytes, (i + 1) * chunkBytes);
    for (let attempt = 1; ; attempt++) {
      try { await api(`/api/documents/${doc.id}/chunks/${i}`, { method: "PUT", body: part }); break; }
      catch (e) { if (attempt >= 3) throw e; await new Promise((r) => setTimeout(r, 800 * attempt)); }
    }
    ui.style.width = `${Math.round(((i + 1) / doc.chunk_count) * 100)}%`;
  }
  await api(`/api/documents/${doc.id}/complete`, { method: "POST", json: {} });
}

function bindFiles(claim) {
  const drop = document.getElementById("drop");
  const picker = document.getElementById("picker");
  const box = document.getElementById("uploads");
  const go = async (list) => {
    const kind = document.getElementById("kind").value;
    const items = [...list];
    if (!items.length) return;
    box.innerHTML = items.map((f, i) => `<div class="small" style="margin-top:10px">${esc(f.name)}<div class="bar-progress"><i id="up${i}"></i></div><span id="ue${i}" class="err"></span></div>`).join("");
    let ok = 0;
    for (let i = 0; i < items.length; i++) {
      try { await uploadOne(claim.id, items[i], kind, document.getElementById(`up${i}`)); ok++; }
      catch (e) { document.getElementById(`ue${i}`).textContent = e.message; }
    }
    if (ok) { toast(`${ok} file${ok === 1 ? "" : "s"} uploaded.`); setTimeout(() => renderClaim(claim.id, true), 600); }
  };
  picker.onchange = () => go(picker.files);
  drop.ondragover = (e) => { e.preventDefault(); drop.classList.add("over"); };
  drop.ondragleave = () => drop.classList.remove("over");
  drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove("over"); go(e.dataTransfer.files); };
  app.querySelectorAll("[data-del]").forEach((b) => (b.onclick = async () => {
    if (!confirm("Delete this file? This can't be undone.")) return;
    try { await api(`/api/documents/${b.dataset.del}`, { method: "DELETE" }); renderClaim(claim.id, true); }
    catch (e) { toast(e.message); }
  }));
}

// ----- AI review -----
function reviewPanel(r, ready, historical = false) {
  const intro = `<div class="row between"><h2 style="font-size:24px;margin:0">AI claim review</h2>
    ${historical ? "" : `<button class="btn brick" id="runrev" ${r && ["queued", "running"].includes(r.status) ? "disabled" : ""}>${r ? "Run a new review" : "Run AI review"}</button>`}</div>
    <p class="small muted" style="margin-top:8px">The AI reads the files ticked on the right (${ready.length} ready) and drafts an analysis. A licensed adjuster checks it before anything is sent to your insurer. It is not legal advice.</p>`;
  if (!r) return intro + `<p>${ready.length ? "Ready when you are. A review takes 1 to 5 minutes." : "Upload your policy, the insurer's letter or estimate, and photos first. You can also run it now for a checklist of what to collect."}</p>`;
  if (r.status === "queued" || r.status === "running") return intro + `<p><span class="spinner"></span> Reading your documents… this usually takes 1 to 5 minutes. You can leave this page.</p>`;
  if (r.status === "failed") return intro + `<p class="err">The last review didn't finish: ${esc(r.error || "unknown error")}</p>`;
  return intro + renderReview(r);
}

const badge = (v) => `<span class="badge ${esc(v)}">${esc(v)}</span>`;
const list = (arr, fn) => (arr && arr.length ? arr.map(fn).join("") : "");

function renderReview(r) {
  const x = r.result || {};
  const s = x.claim_snapshot || {};
  const g = x.estimated_gap || {};
  const staff = CFG.me.staff;
  return `<div class="review">
  <p class="small">${r.approved_at ? `<span class="badge approved">Checked by adjuster ${esc(r.approved_by || "")} · ${day(r.approved_at)}</span>` : `<span class="badge">AI draft, not yet checked by an adjuster</span>`} · ${when(r.completed_at)}</p>
  ${r.adjuster_note ? `<div class="panel" style="background:var(--bg)"><b>Note from your adjuster</b><p style="white-space:pre-wrap;margin:6px 0 0">${esc(r.adjuster_note)}</p></div>` : ""}
  <h3>In plain English</h3><p>${esc(x.plain_english_summary)}</p>

  <h3>The money</h3>
  <div class="gapbox"><div><span class="small muted">Insurer so far</span><b>${usd(g.insurer_total)}</b></div>
    <div><span class="small muted">What the evidence supports</span><b>${usd(g.supported_total)}</b></div>
    <div class="g"><span class="small muted">Possible gap</span><b>${usd(g.gap)}</b></div></div>
  <p class="small">Confidence: ${badge(g.confidence || "unclear")} ${esc(g.explanation)}</p>

  <h3>Policy at a glance</h3>
  <table><tbody>${[["Insurer", s.insurer], ["Policy", s.policy_number], ["Claim", s.claim_number], ["Form", s.policy_form], ["Period", s.policy_period], ["Loss", [s.loss_type, s.loss_date].filter(Boolean).join(", ")], ["Deductible", s.deductible], ["Pays out as", s.settlement_basis]]
    .map(([k, v]) => `<tr><th>${k}</th><td>${esc(v || "Not found in documents")}</td></tr>`).join("")}
    ${list(x.coverage_limits, (c) => `<tr><th>${esc(c.coverage)}</th><td>${esc(c.limit)} <span class="small muted">${esc(c.source)}</span></td></tr>`)}</tbody></table>

  ${x.insurer_positions?.length ? `<h3>What the insurer said, and the answer</h3>${list(x.insurer_positions, (p) => `<div style="margin-bottom:14px"><b>${esc(p.insurer_reason)}</b> <span class="small muted">${esc(p.source)}</span><p style="margin:4px 0">${esc(p.response)}</p>${p.evidence_needed?.length ? `<span class="small">Evidence needed:</span><ul>${list(p.evidence_needed, (e) => `<li>${esc(e)}</li>`)}</ul>` : ""}</div>`)}` : ""}

  ${x.coverage_analysis?.length ? `<h3>Coverage questions</h3>${list(x.coverage_analysis, (c) => `<div style="margin-bottom:14px"><b>${esc(c.issue)}</b> ${badge(c.strength)}${c.policy_language ? `<blockquote>${esc(c.policy_language)}</blockquote>` : ""}<p style="margin:4px 0">${esc(c.assessment)}</p><span class="small muted">${esc(c.source)}</span></div>`)}` : ""}

  ${x.line_item_gaps?.length ? `<h3>Line items to dispute</h3><div style="overflow-x:auto"><table><thead><tr><th>Item</th><th class="num">Insurer</th><th class="num">Supported</th><th>Why</th></tr></thead><tbody>
    ${list(x.line_item_gaps, (l) => `<tr><td>${esc(l.item)}</td><td class="num">${usd(l.insurer_amount)}</td><td class="num">${usd(l.suggested_amount)}</td><td>${esc(l.rationale)} <span class="small muted">${esc(l.source)}</span></td></tr>`)}</tbody></table></div>` : ""}

  ${x.missing_documents?.length ? `<h3>Still needed</h3><ul>${list(x.missing_documents, (m) => `<li>${badge(m.priority)} <b>${esc(m.document)}</b>: ${esc(m.why)}</li>`)}</ul>` : ""}
  ${x.deadlines?.length ? `<h3>Deadlines</h3><ul>${list(x.deadlines, (d) => `<li><b>${esc(d.deadline)}</b>: ${esc(d.when)} <span class="small muted">${esc(d.source)}</span></li>`)}</ul>` : ""}
  ${x.next_steps?.length ? `<h3>Next steps</h3><ul>${list(x.next_steps, (n) => `<li>${badge(n.priority)} ${esc(n.step)} <span class="small muted">(${n.owner === "homeowner" ? "you" : "your adjuster"})</span></li>`)}</ul>` : ""}
  ${x.red_flags?.length ? `<h3>Watch-outs</h3><ul>${list(x.red_flags, (f) => `<li>${esc(f)}</li>`)}</ul>` : ""}

  ${x.contents_items?.length ? `<h3>Belongings spotted (${x.contents_items.length})</h3><div style="overflow-x:auto"><table><thead><tr><th>Item</th><th>Room</th><th class="num">Qty</th><th class="num">Age</th><th class="num">Replace</th></tr></thead><tbody>
    ${list(x.contents_items, (c) => `<tr><td>${esc(c.description)}</td><td>${esc(c.room || "")}</td><td class="num">${c.quantity ?? ""}</td><td class="num">${c.age_years ?? ""}</td><td class="num">${usd(c.replacement_cost)}</td></tr>`)}</tbody></table></div>
    <button class="btn ghost" id="copycsv" style="margin-top:10px">Copy as spreadsheet (CSV)</button>` : ""}

  ${staff && x.draft_letter ? `<h3>Draft letter to the insurer</h3><p class="small muted">To: ${esc(x.draft_letter.to)} · Subject: ${esc(x.draft_letter.subject)}</p><div class="letter">${esc(x.draft_letter.body)}</div><button class="btn ghost" id="copyletter" style="margin-top:10px">Copy letter</button>` : ""}

  ${x.documents_reviewed?.length ? `<details class="history" style="margin-top:18px"><summary>Files the AI read (${x.documents_reviewed.length})</summary><ul>${list(x.documents_reviewed, (d) => `<li><b>${esc(d.filename)}</b> (${esc(d.document_type)}): ${esc((d.key_points || []).join(" · "))}</li>`)}</ul></details>` : ""}
  ${x.skipped_files?.length ? `<p class="small err">Not read: ${esc(x.skipped_files.join("; "))}</p>` : ""}
  <p class="small muted" style="margin-top:14px"><b>Limits:</b> ${esc(x.limitations)}</p>

  ${staff ? `<div class="panel" style="background:var(--bg);margin-top:18px"><h3 style="margin-top:0">Adjuster sign-off</h3>
    <label for="anote">Note to the client (shown with the review)</label><textarea class="short" id="anote">${esc(r.adjuster_note || "")}</textarea>
    <div class="row" style="margin-top:10px"><button class="btn brick" id="approve">${r.approved_at ? "Re-approve with note" : "Approve review"}</button><button class="btn ghost" id="savenote">Save note only</button></div>
    <p class="small muted" style="margin-top:8px">${r.model ? `Model ${esc(r.model)} · ` : ""}${r.input_tokens ? `${r.input_tokens.toLocaleString()} in / ${r.output_tokens.toLocaleString()} out tokens` : ""}</p></div>` : ""}
  </div>`;
}

function bindReview(claim, r) {
  const run = document.getElementById("runrev");
  if (run) run.onclick = async () => {
    const ids = [...app.querySelectorAll(".pick:checked")].map((c) => c.value);
    run.disabled = true;
    try {
      const { review } = await api(`/api/claims/${claim.id}/reviews`, { method: "POST", json: { document_ids: ids } });
      await api("/api/review-run", { method: "POST", json: { reviewId: review.id } });
      toast("AI review started.");
      renderClaim(claim.id, true);
    } catch (e) { toast(e.message); run.disabled = false; }
  };
  const copy = async (text, msg) => { try { await navigator.clipboard.writeText(text); toast(msg); } catch { toast("Couldn't copy. Select the text instead."); } };
  const csvBtn = document.getElementById("copycsv");
  if (csvBtn) csvBtn.onclick = () => {
    const q = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const rows = [["Item", "Room", "Qty", "Age (years)", "Replacement cost", "Source"], ...r.result.contents_items.map((c) => [c.description, c.room, c.quantity, c.age_years, c.replacement_cost, c.source])];
    copy(rows.map((row) => row.map(q).join(",")).join("\n"), "Copied. Paste into Excel or Google Sheets.");
  };
  const letter = document.getElementById("copyletter");
  if (letter) letter.onclick = () => copy(`Subject: ${r.result.draft_letter.subject}\n\n${r.result.draft_letter.body}`, "Letter copied.");
  const save = (approved) => async () => {
    try { await api(`/api/reviews/${r.id}`, { method: "PATCH", json: { approved, adjuster_note: document.getElementById("anote").value } }); toast(approved ? "Approved. The client now sees it as checked." : "Note saved."); renderClaim(claim.id, true); }
    catch (e) { toast(e.message); }
  };
  const ap = document.getElementById("approve");
  if (ap) { ap.onclick = save(true); document.getElementById("savenote").onclick = save(Boolean(r.approved_at)); }
}

function pollReview(claimId, reviewId) {
  pollTimer = setTimeout(async () => {
    if (location.hash !== `#claim/${claimId}`) return;
    try {
      const { review } = await api(`/api/reviews/${reviewId}`);
      if (["done", "failed"].includes(review.status)) { toast(review.status === "done" ? "AI review ready." : "AI review didn't finish."); return renderClaim(claimId, true); }
    } catch { /* keep polling */ }
    pollReview(claimId, reviewId);
  }, 5000);
}

// ----- messages -----
function messagesPanel(messages) {
  return `<h2 style="font-size:24px">Messages</h2>
  <div class="thread" id="thread">${messages.length ? messages.map((m) => `<div class="msg ${m.author_id === CFG.me.id ? "mine" : ""}">
    <div class="meta">${m.author_role === "client" ? esc(m.author_email || "Client") : `Adjuster ${esc(m.author_email || "")}`} · ${when(m.created_at)}</div><p>${esc(m.body)}</p></div>`).join("")
    : `<p class="small muted">${CFG.me.staff ? "No messages yet." : "Questions? Your adjuster answers here."}</p>`}</div>
  <form id="msgf" style="margin-top:12px"><label for="msgbody" class="small">New message</label><textarea class="short" id="msgbody" required maxlength="5000"></textarea><button class="btn ghost" style="margin-top:8px">Send</button></form>`;
}
function bindMessages(claim) {
  const th = document.getElementById("thread");
  th.scrollTop = th.scrollHeight;
  document.getElementById("msgf").onsubmit = async (ev) => {
    ev.preventDefault();
    const body = document.getElementById("msgbody").value.trim();
    if (!body) return;
    try { await api(`/api/claims/${claim.id}/messages`, { method: "POST", json: { body } }); renderClaim(claim.id, true); }
    catch (e) { toast(e.message); }
  };
}

// ----- adjuster tools -----
function staffPanel(claim, events) {
  return `<h2 style="font-size:24px">Adjuster tools</h2>
  <div class="field"><label for="stage">Stage</label><select id="stage">${CFG.stages.map((s, i) => `<option value="${i + 1}" ${claim.stage === i + 1 ? "selected" : ""}>${i + 1}. ${esc(s)}</option>`).join("")}</select></div>
  <div class="field"><label for="assigned">Assigned adjuster</label><input type="text" id="assigned" value="${esc(claim.assigned_to || "")}" placeholder="Name or email"></div>
  <button class="btn ghost" id="savestaff">Update claim</button>
  <details class="history" style="margin-top:16px"><summary>Activity log (${events.length})</summary><ul class="small">${events.map((e) => `<li>${when(e.created_at)} · <b>${esc(e.action)}</b> by ${esc(e.actor_role)}${e.detail?.filename ? `: ${esc(e.detail.filename)}` : ""}${e.detail?.label ? `: ${esc(e.detail.label)}` : ""}</li>`).join("")}</ul></details>`;
}
function bindStaff(claim) {
  document.getElementById("savestaff").onclick = async () => {
    try {
      await api(`/api/claims/${claim.id}`, { method: "PATCH", json: { stage: Number(document.getElementById("stage").value), assigned_to: document.getElementById("assigned").value } });
      toast("Claim updated."); renderClaim(claim.id, true);
    } catch (e) { toast(e.message); }
  };
}

// ---------- start ----------
(async () => {
  try {
    const result = await handleAuthCallback();
    if (result?.type === "invite" && result.token) pendingInvite = result.token;
    else if (result?.type === "recovery") recovering = true;
    else if (result?.type === "confirmation") toast("Email confirmed. Welcome!");
  } catch (e) {
    toast(authError(e));
  }
  route();
})();
