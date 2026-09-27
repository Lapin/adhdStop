// Block page. Every feature is a function in FEATURES that receives the
// settings and shared page context and returns a DOM node — or null when the
// feature is toggled off or has nothing to show. Enabled features render
// into #features in registry order; disabled ones simply don't exist, so
// the layout never reserves space for them.
//
// To add a feature: add its defaults to settings.js, a toggle section to the
// options page, and one builder function here.

// Visit/escape logs are capped so storage can't grow forever.
const LOG_CAP = 2000;
const DAY_MS = 24 * 60 * 60 * 1000;
// How long the break button stays locked when the pause feature is on.
const BREAK_UNLOCK_SECONDS = 10;

// The original URL was appended as ?from=<url>. Because that URL can itself
// contain "?"/"&", we take everything after the first "from=" rather than
// letting URLSearchParams split on the original URL's own query string.
const fromUrl = (() => {
  const m = location.search.match(/[?&]from=(.*)$/);
  if (!m) return null;
  try {
    return decodeURIComponent(m[1]);
  } catch {
    return m[1];
  }
})();

function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

const targetHost = hostOf(fromUrl);

// --- Small helpers ---------------------------------------------------------

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function startOfToday() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

// Append an entry to a capped log array in storage; returns the updated log.
async function appendLog(key, entry) {
  const { [key]: log } = await chrome.storage.local.get({ [key]: [] });
  log.push(entry);
  if (log.length > LOG_CAP) log.splice(0, log.length - LOG_CAP);
  await chrome.storage.local.set({ [key]: log });
  return log;
}

function ordinal(n) {
  const rest = n % 100;
  if (rest >= 11 && rest <= 13) return n + "th";
  return n + (["th", "st", "nd", "rd"][n % 10] || "th");
}

// --- Features ---------------------------------------------------------------

function messageFeature(settings) {
  if (!settings.showMessage) return null;
  return el("p", "message", settings.message || DEFAULT_SETTINGS.message);
}

function visitCountFeature(settings, ctx) {
  if (!settings.showVisitCount) return null;
  const today = ctx.visitLog.filter((t) => t >= startOfToday()).length;
  const week = ctx.visitLog.filter((t) => t >= Date.now() - 7 * DAY_MS).length;
  return el(
    "p",
    "visit-count",
    `${ordinal(today)} visit today · ${week} this week`
  );
}

// One-tap check-in: which trigger sent you here? Logs the answer and shows a
// small running tally so the pattern becomes visible over time. The trailing
// "+" pill turns into an inline input for a custom reason, which is saved to
// the answer list so it's offered as a regular button on future visits.
function escapeFeature(settings) {
  if (!settings.showEscapePrompt) return null;
  const reasons = (settings.escapeReasons || []).filter(
    (r) => typeof r === "string" && r.trim()
  );

  const root = el("div", "escape");
  root.appendChild(
    el("p", "escape-q", "What were you escaping from just now?")
  );
  const buttons = el("div", "escape-buttons");

  // Log the answer and swap the buttons for the confirmation tally.
  async function logAndConfirm(reason) {
    const log = await appendLog("escapeLog", { t: Date.now(), reason });
    const weekAgo = Date.now() - 7 * DAY_MS;
    const count = log.filter(
      (e) => e.reason === reason && e.t >= weekAgo
    ).length;
    buttons.replaceChildren(
      el(
        "p",
        "escape-done",
        `Noted — that's ${count}× “${reason.toLowerCase()}” this week.`
      )
    );
  }

  for (const reason of reasons) {
    const btn = el("button", null, reason);
    btn.type = "button";
    btn.addEventListener("click", () => logAndConfirm(reason));
    buttons.appendChild(btn);
  }

  const addBtn = el("button", "escape-add", "+ Add your own");
  addBtn.type = "button";
  addBtn.addEventListener("click", () => {
    const input = el("input", "escape-input");
    input.type = "text";
    input.placeholder = "Type your reason…";
    input.maxLength = 60;
    addBtn.replaceWith(input);
    input.focus();

    let settled = false;
    const cancel = () => {
      if (settled) return;
      settled = true;
      input.replaceWith(addBtn);
    };
    input.addEventListener("blur", cancel);
    input.addEventListener("keydown", async (e) => {
      if (e.key === "Escape") cancel();
      if (e.key !== "Enter") return;
      const reason = input.value.trim();
      if (!reason) return cancel();
      settled = true;
      await saveCustomReason(reason);
      await logAndConfirm(reason);
    });
  });
  buttons.appendChild(addBtn);

  root.appendChild(buttons);
  return root;
}

// Persist a custom check-in answer so it shows up on future visits and on
// the options page's answer list.
async function saveCustomReason(reason) {
  const { escapeReasons } = await chrome.storage.local.get({
    escapeReasons: DEFAULT_SETTINGS.escapeReasons,
  });
  if (!escapeReasons.includes(reason)) {
    escapeReasons.push(reason);
    await chrome.storage.local.set({ escapeReasons });
  }
}

function breakFeature(settings, ctx) {
  // A break needs to know where the user was going.
  if (!settings.showBreak || !ctx.fromUrl || !ctx.targetHost) return null;

  const defaultMins =
    Number(settings.breakMinutes) > 0
      ? Number(settings.breakMinutes)
      : DEFAULT_SETTINGS.breakMinutes;

  const root = el("div", "break-controls");
  const input = el("input", "break-mins");
  input.type = "number";
  input.inputMode = "numeric";
  input.min = "1";
  input.max = "120";
  input.step = "1";
  input.value = defaultMins;
  const btn = el("button", "break-btn", "Take a break");
  btn.type = "button";

  if (settings.breakDelay) {
    // The reflex is faster than thought — a short pause before the button
    // unlocks gives the conscious brain a chance to close the tab instead.
    let wait = BREAK_UNLOCK_SECONDS;
    btn.disabled = true;
    btn.textContent = `Take a break (${wait})`;
    const tick = setInterval(() => {
      wait -= 1;
      if (wait > 0) {
        btn.textContent = `Take a break (${wait})`;
      } else {
        clearInterval(tick);
        btn.disabled = false;
        btn.textContent = "Take a break";
      }
    }, 1000);
  }

  btn.addEventListener("click", () => {
    if (btn.disabled) return;
    const minutes = Math.min(120, Math.floor(Number(input.value)));
    if (!(minutes > 0)) {
      input.value = defaultMins;
      input.focus();
      return;
    }
    btn.disabled = true;
    input.disabled = true;
    btn.textContent = "Starting…";
    chrome.runtime.sendMessage(
      { type: "startBreak", domain: ctx.targetHost, minutes },
      (res) => {
        if (res && res.ok) {
          // Break rule is lifted; go where the user originally wanted.
          location.href = ctx.fromUrl;
        } else {
          btn.disabled = false;
          input.disabled = false;
          btn.textContent = "Try again";
        }
      }
    );
  });

  root.append(input, el("span", "mins-label", "min"), btn);
  return root;
}

const FEATURES = [
  messageFeature,
  visitCountFeature,
  escapeFeature,
  breakFeature,
];

// --- Render ------------------------------------------------------------------

(async () => {
  const settings = await getSettings();
  // Log the visit regardless of display toggles — the stats page uses it.
  const visitLog = await appendLog("visitLog", Date.now());
  const ctx = { fromUrl, targetHost, visitLog };

  const container = document.getElementById("features");
  for (const feature of FEATURES) {
    const node = feature(settings, ctx);
    if (node) container.appendChild(node);
  }
})();
