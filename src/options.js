// Options page logic — manage the domain list and the reminder message.

const DEFAULTS = {
  domains: [],
  message:
    "Please don't get distracted. Go do the thing you actually opened the laptop for.",
  breakMinutes: 5,
};

const domainInput = document.getElementById("domain-input");
const addBtn = document.getElementById("add-btn");
const domainList = document.getElementById("domain-list");
const messageInput = document.getElementById("message-input");
const msgSaved = document.getElementById("msg-saved");
const breakInput = document.getElementById("break-input");
const breakSaved = document.getElementById("break-saved");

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
  const { domains } = await chrome.storage.local.get({ domains: DEFAULTS.domains });
  return domains;
}

function renderDomains(domains) {
  domainList.innerHTML = "";
  if (!domains.length) {
    const li = document.createElement("li");
    li.className = "empty";
    li.textContent = "No domains yet — add one above.";
    domainList.appendChild(li);
    return;
  }
  for (const domain of domains) {
    const li = document.createElement("li");
    const span = document.createElement("span");
    span.textContent = domain;
    const remove = document.createElement("button");
    remove.textContent = "Remove";
    remove.addEventListener("click", () => removeDomain(domain));
    li.appendChild(span);
    li.appendChild(remove);
    domainList.appendChild(li);
  }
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

// Wire up events.
addBtn.addEventListener("click", addDomain);
domainInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") addDomain();
});
messageInput.addEventListener("input", scheduleMessageSave);
breakInput.addEventListener("input", scheduleBreakSave);

// Initial load.
(async () => {
  const { domains, message, breakMinutes } = await chrome.storage.local.get(
    DEFAULTS
  );
  renderDomains(domains);
  messageInput.value = message;
  breakInput.value = breakMinutes;
})();
