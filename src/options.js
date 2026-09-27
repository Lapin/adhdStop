// Options page logic — manage the domain list, the per-feature toggles and
// their settings, and the escape-trigger stats. Setting keys and defaults
// come from settings.js (DEFAULT_SETTINGS / getSettings).

const DAY_MS = 24 * 60 * 60 * 1000;

const domainInput = document.getElementById("domain-input");
const addBtn = document.getElementById("add-btn");
const domainList = document.getElementById("domain-list");
const messageInput = document.getElementById("message-input");
const msgSaved = document.getElementById("msg-saved");
const breakInput = document.getElementById("break-input");
const breakSaved = document.getElementById("break-saved");
const reasonInput = document.getElementById("reason-input");
const addReasonBtn = document.getElementById("add-reason-btn");
const reasonList = document.getElementById("reason-list");
const visitStats = document.getElementById("visit-stats");
const reasonStats = document.getElementById("reason-stats");
const clearStatsBtn = document.getElementById("clear-stats");

// Feature toggles: [checkbox id, storage key, body element to gray out].
// feat-delay and feat-visits have no body of their own; the delay checkbox
// lives inside break-body, so it grays out with the break feature.
const FEATURE_TOGGLES = [
  ["feat-message", "showMessage", "message-body"],
  ["feat-break", "showBreak", "break-body"],
  ["feat-delay", "breakDelay", null],
  ["feat-escape", "showEscapePrompt", "escape-body"],
  ["feat-visits", "showVisitCount", null],
];

// Gray out and disable the controls of any feature that's toggled off.
function syncBodies() {
  for (const [id, , bodyId] of FEATURE_TOGGLES) {
    if (!bodyId) continue;
    const on = document.getElementById(id).checked;
    const body = document.getElementById(bodyId);
    body.classList.toggle("off", !on);
    for (const el of body.querySelectorAll("input, textarea, button")) {
      el.disabled = !on;
    }
  }
}

// Same normalization the background uses, so the list stays consistent.
function normalizeDomain(input) {
  let d = (input || "").trim().toLowerCase();
  if (!d) return "";
  d = d.replace(/^[a-z]+:\/\//, "");
  d = d.split("/")[0];
  d = d.replace(/^www\./, "");
  return d;
}

async function getDomains() {
  const { domains } = await chrome.storage.local.get({ domains: DEFAULT_SETTINGS.domains });
  return domains;
}

// --- Generic editable list: rows with pen (inline edit) and bin (remove) ---

function iconButton(icon, label) {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "icon-btn";
  btn.textContent = icon;
  btn.title = label;
  btn.setAttribute("aria-label", label);
  return btn;
}

function buildRow(item, { onEdit, onRemove }) {
  const li = document.createElement("li");
  const span = document.createElement("span");
  span.textContent = item;

  const actions = document.createElement("div");
  actions.className = "row-actions";
  const editBtn = iconButton("✏️", "Edit");
  const removeBtn = iconButton("🗑️", "Remove");
  removeBtn.addEventListener("click", () => onRemove(item));

  editBtn.addEventListener("click", () => {
    const input = document.createElement("input");
    input.type = "text";
    input.className = "edit-input";
    input.value = item;
    li.replaceChild(input, span);
    actions.hidden = true;
    input.focus();
    input.select();

    let settled = false;
    const finish = (commit) => {
      if (settled) return;
      settled = true;
      if (commit) {
        onEdit(item, input.value); // the handler re-renders the list
      } else {
        li.replaceChild(span, input);
        actions.hidden = false;
      }
    };
    input.addEventListener("blur", () => finish(true));
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") finish(true);
      if (e.key === "Escape") finish(false);
    });
  });

  actions.append(editBtn, removeBtn);
  li.append(span, actions);
  return li;
}

function renderList(listEl, items, handlers) {
  listEl.innerHTML = "";
  if (!items.length) {
    const li = document.createElement("li");
    li.className = "empty";
    li.textContent = handlers.emptyText;
    listEl.appendChild(li);
    return;
  }
  for (const item of items) listEl.appendChild(buildRow(item, handlers));
}

// --- Blocked domains --------------------------------------------------------

function renderDomains(domains) {
  renderList(domainList, domains, {
    emptyText: "No domains yet — add one above.",
    onEdit: editDomain,
    onRemove: removeDomain,
  });
}

async function addDomain() {
  const domain = normalizeDomain(domainInput.value);
  if (!domain) return;
  const domains = await getDomains();
  if (!domains.includes(domain)) {
    domains.push(domain);
    domains.sort();
    await chrome.storage.local.set({ domains });
    renderDomains(domains);
  }
  domainInput.value = "";
  domainInput.focus();
}

async function removeDomain(domain) {
  const domains = (await getDomains()).filter((d) => d !== domain);
  await chrome.storage.local.set({ domains });
  renderDomains(domains);
}

async function editDomain(oldDomain, raw) {
  const domain = normalizeDomain(raw);
  const domains = await getDomains();
  const idx = domains.indexOf(oldDomain);
  if (!domain || domain === oldDomain || idx === -1) {
    renderDomains(domains); // nothing to change — restore the row
    return;
  }
  domains.splice(idx, 1, domain);
  const unique = [...new Set(domains)].sort();
  await chrome.storage.local.set({ domains: unique });
  renderDomains(unique);
}

// The check-in answers, managed the same way as the domain list.
async function getReasons() {
  const { escapeReasons } = await chrome.storage.local.get({
    escapeReasons: DEFAULT_SETTINGS.escapeReasons,
  });
  return escapeReasons;
}

function renderReasons(reasons) {
  renderList(reasonList, reasons, {
    emptyText:
      "No answers yet — add one above or straight from the blocked page.",
    onEdit: editReason,
    onRemove: removeReason,
  });
}

async function addReason() {
  const reason = reasonInput.value.trim();
  if (!reason) return;
  const reasons = await getReasons();
  if (!reasons.includes(reason)) {
    reasons.push(reason);
    await chrome.storage.local.set({ escapeReasons: reasons });
    renderReasons(reasons);
  }
  reasonInput.value = "";
  reasonInput.focus();
}

async function removeReason(reason) {
  const reasons = (await getReasons()).filter((r) => r !== reason);
  await chrome.storage.local.set({ escapeReasons: reasons });
  renderReasons(reasons);
}

async function editReason(oldReason, raw) {
  const reason = raw.trim();
  const reasons = await getReasons();
  const idx = reasons.indexOf(oldReason);
  if (!reason || reason === oldReason || idx === -1) {
    renderReasons(reasons); // nothing to change — restore the row
    return;
  }
  reasons.splice(idx, 1, reason);
  const unique = [...new Set(reasons)];
  await chrome.storage.local.set({ escapeReasons: unique });

  // Migrate logged answers so the stats history follows the rename.
  const { escapeLog } = await chrome.storage.local.get({ escapeLog: [] });
  let changed = false;
  for (const e of escapeLog) {
    if (e.reason === oldReason) {
      e.reason = reason;
      changed = true;
    }
  }
  if (changed) await chrome.storage.local.set({ escapeLog });

  renderReasons(unique);
}

// Debounced save for the message field.
let saveTimer = null;
function scheduleMessageSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    await chrome.storage.local.set({ message: messageInput.value });
    msgSaved.classList.add("show");
    setTimeout(() => msgSaved.classList.remove("show"), 1200);
  }, 400);
}

// Debounced save for the break length, clamped to a sane range.
let breakTimer = null;
function scheduleBreakSave() {
  clearTimeout(breakTimer);
  breakTimer = setTimeout(async () => {
    let val = parseInt(breakInput.value, 10);
    if (!Number.isFinite(val) || val < 1) val = 1;
    if (val > 120) val = 120;
    breakInput.value = String(val);
    await chrome.storage.local.set({ breakMinutes: val });
    breakSaved.classList.add("show");
    setTimeout(() => breakSaved.classList.remove("show"), 1200);
  }, 400);
}

// Escape stats: visits today / this week, and a bar per check-in answer.
async function renderStats() {
  const { visitLog, escapeLog, escapeReasons } = await chrome.storage.local.get({
    visitLog: [],
    escapeLog: [],
    escapeReasons: DEFAULT_SETTINGS.escapeReasons,
  });

  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  const weekAgo = Date.now() - 7 * DAY_MS;

  const today = visitLog.filter((t) => t >= startOfToday.getTime()).length;
  const week = visitLog.filter((t) => t >= weekAgo).length;
  visitStats.textContent = `Blocked-page visits: ${today} today · ${week} in the last 7 days · ${visitLog.length} total`;

  reasonStats.innerHTML = "";
  if (!escapeLog.length) {
    const p = document.createElement("p");
    p.className = "empty";
    p.textContent =
      "Nothing logged yet — answer the check-in on the blocked page and your triggers will show up here.";
    reasonStats.appendChild(p);
    return;
  }

  const weekCounts = {};
  const allCounts = {};
  for (const e of escapeLog) {
    allCounts[e.reason] = (allCounts[e.reason] || 0) + 1;
    if (e.t >= weekAgo) weekCounts[e.reason] = (weekCounts[e.reason] || 0) + 1;
  }
  const max = Math.max(1, ...Object.values(weekCounts));

  // Current answers in their configured order, then any logged answers that
  // were since removed from the list (old data stays visible).
  const labels = [...escapeReasons];
  for (const reason of Object.keys(allCounts)) {
    if (!labels.includes(reason)) labels.push(reason);
  }

  for (const label of labels) {
    const weekCount = weekCounts[label] || 0;
    const allCount = allCounts[label] || 0;

    const row = document.createElement("div");
    row.className = "stat-row";

    const name = document.createElement("span");
    name.className = "stat-label";
    name.textContent = label;

    const bar = document.createElement("span");
    bar.className = "stat-bar";
    bar.style.width = `${(weekCount / max) * 10}rem`;

    const count = document.createElement("span");
    count.className = "stat-count";
    count.textContent = `${weekCount} (${allCount})`;

    row.appendChild(name);
    row.appendChild(bar);
    row.appendChild(count);
    reasonStats.appendChild(row);
  }
}

async function clearStats() {
  if (!confirm("Clear all logged visits and escape check-ins?")) return;
  await chrome.storage.local.set({ visitLog: [], escapeLog: [] });
  renderStats();
}

// Wire up events.
addBtn.addEventListener("click", addDomain);
domainInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") addDomain();
});
addReasonBtn.addEventListener("click", addReason);
reasonInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") addReason();
});
messageInput.addEventListener("input", scheduleMessageSave);
breakInput.addEventListener("input", scheduleBreakSave);
clearStatsBtn.addEventListener("click", clearStats);

for (const [id, storageKey] of FEATURE_TOGGLES) {
  document.getElementById(id).addEventListener("change", async (e) => {
    await chrome.storage.local.set({ [storageKey]: e.target.checked });
    syncBodies();
  });
}

// Keep the stats fresh if the blocked page logs something while this tab
// is open.
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && (changes.visitLog || changes.escapeLog)) {
    renderStats();
  }
});

// Initial load.
(async () => {
  const state = await getSettings();
  renderDomains(state.domains);
  renderReasons(state.escapeReasons);
  messageInput.value = state.message;
  breakInput.value = state.breakMinutes;
  for (const [id, storageKey] of FEATURE_TOGGLES) {
    document.getElementById(id).checked = Boolean(state[storageKey]);
  }
  syncBodies();
  renderStats();
})();
