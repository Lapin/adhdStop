// ADHD Stop — background service worker
// Owns the on/off state, the per-domain "break" timers, and rewrites the
// declarativeNetRequest block rules whenever any of that changes.
// Setting keys and defaults come from settings.js (DEFAULT_SETTINGS /
// getSettings), shared with the options and blocked pages.

importScripts("settings.js");

// The blocked page lives inside the extension; we redirect matching requests to it.
const BLOCK_PAGE = chrome.runtime.getURL("blocked.html");

// Alarms that end a break are named "break:<domain>".
const BREAK_ALARM_PREFIX = "break:";

// Active breaks live in session storage: { [domain]: endTimeMs }.
// Session storage is cleared when the browser closes and survives the service
// worker being suspended, which is exactly the lifetime we want for a break.
async function getBreaks() {
  const { breaks } = await chrome.storage.session.get({ breaks: {} });
  return breaks;
}

async function setBreaks(breaks) {
  await chrome.storage.session.set({ breaks });
}

// Which tab each break was started in: { [domain]: tabId }. Used to end the
// break when that tab is closed or navigates off the domain.
async function getBreakTabs() {
  const { breakTabs } = await chrome.storage.session.get({ breakTabs: {} });
  return breakTabs;
}

async function setBreakTabs(breakTabs) {
  await chrome.storage.session.set({ breakTabs });
}

// How long each break was set for: { [domain]: totalMs }. The block page can
// override the default length, so the overlay needs the actual duration to
// pace its countdown/grayscale ramp.
async function getBreakTotals() {
  const { breakTotals } = await chrome.storage.session.get({ breakTotals: {} });
  return breakTotals;
}

async function setBreakTotals(breakTotals) {
  await chrome.storage.session.set({ breakTotals });
}

// Turn "youtube.com" (or a pasted URL) into a bare, lowercased hostname.
function normalizeDomain(input) {
  let d = (input || "").trim().toLowerCase();
  if (!d) return "";
  d = d.replace(/^[a-z]+:\/\//, "");
  d = d.split("/")[0];
  d = d.replace(/^www\./, "");
  return d;
}

// Normalize + drop blanks; rule ids are the 1-based index into this list, and
// we recompute it the same way every sync so ids stay stable per domain.
function normalizedDomains(domains) {
  return domains.map(normalizeDomain).filter(Boolean);
}

// Rebuild the declarativeNetRequest rules from the current state and active
// breaks. A domain that's on an active break gets no rule, so it's reachable.
async function syncRules() {
  const [{ enabled, domains }, breaks] = await Promise.all([
    getSettings(),
    getBreaks(),
  ]);
  const now = Date.now();

  const existing = await chrome.declarativeNetRequest.getDynamicRules();
  const removeRuleIds = existing.map((r) => r.id);

  let addRules = [];
  if (enabled) {
    addRules = normalizedDomains(domains)
      .map((domain, i) => ({ domain, id: i + 1 }))
      // Skip domains whose break is still running.
      .filter(({ domain }) => !(breaks[domain] && breaks[domain] > now))
      .map(({ domain, id }) => ({
        id,
        priority: 1,
        action: {
          type: "redirect",
          // Carry the original URL along so the block page knows which domain
          // the user was heading to (needed for the per-domain break button).
          redirect: {
            regexSubstitution: BLOCK_PAGE + "?from=\\0",
          },
        },
        condition: {
          requestDomains: [domain],
          resourceTypes: ["main_frame"],
          // regexSubstitution requires a regexFilter; match the whole URL.
          regexFilter: "^.*$",
        },
      }));
  }

  await chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds,
    addRules,
  });
}

// Reflect on/off state on the toolbar icon with a small badge.
async function syncBadge() {
  const { enabled } = await getSettings();
  await chrome.action.setBadgeText({ text: enabled ? "ON" : "" });
  await chrome.action.setBadgeBackgroundColor({ color: "#d33" });
  await chrome.action.setTitle({
    title: enabled
      ? "ADHD Stop is ON — click to turn off blocking"
      : "ADHD Stop is OFF — click to turn on blocking",
  });
}

async function refresh() {
  await syncRules();
  await syncBadge();
}

// Start a break for one domain: record its end time, drop its block rule, and
// set an alarm to restore the rule when the break ends. The block page may
// pass its own duration; otherwise the settings default applies.
async function startBreak(rawDomain, tabId, requestedMinutes) {
  const domain = normalizeDomain(rawDomain);
  if (!domain) return { ok: false, error: "empty domain" };

  const { breakMinutes } = await getSettings();
  const fallback = Number(breakMinutes) > 0 ? Number(breakMinutes) : 5;
  const requested = Math.floor(Number(requestedMinutes));
  const minutes = requested > 0 ? Math.min(120, requested) : fallback;
  const totalMs = minutes * 60 * 1000;
  const endTime = Date.now() + totalMs;

  const breaks = await getBreaks();
  breaks[domain] = endTime;
  await setBreaks(breaks);

  const breakTotals = await getBreakTotals();
  breakTotals[domain] = totalMs;
  await setBreakTotals(breakTotals);

  // Remember which tab this break belongs to, so closing it or navigating
  // away ends the break early.
  if (typeof tabId === "number") {
    const breakTabs = await getBreakTabs();
    breakTabs[domain] = tabId;
    await setBreakTabs(breakTabs);
  }

  // chrome.alarms is the reliable way to fire after N minutes even if the
  // service worker sleeps in the meantime.
  await chrome.alarms.create(BREAK_ALARM_PREFIX + domain, { when: endTime });

  await refresh();
  return { ok: true, endTime };
}

// End a break: forget it and re-apply the block rule.
async function endBreak(domain) {
  const breaks = await getBreaks();
  if (domain in breaks) {
    delete breaks[domain];
    await setBreaks(breaks);
  }
  const breakTabs = await getBreakTabs();
  if (domain in breakTabs) {
    delete breakTabs[domain];
    await setBreakTabs(breakTabs);
  }
  const breakTotals = await getBreakTotals();
  if (domain in breakTotals) {
    delete breakTotals[domain];
    await setBreakTotals(breakTotals);
  }
  await chrome.alarms.clear(BREAK_ALARM_PREFIX + domain);
  await refresh();
}

// Message API used by the block page (start a break) and the content-script
// overlay (ask how much time is left).
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    if (msg?.type === "startBreak") {
      // sender.tab is the block page's tab — the same tab we'll watch for
      // close/navigation to end the break.
      sendResponse(
        await startBreak(msg.domain, sender.tab && sender.tab.id, msg.minutes)
      );
      return;
    }
    if (msg?.type === "endBreak") {
      // Match the caller's host to an active break (e.g. m.youtube.com → youtube.com).
      const host = normalizeDomain(msg.host);
      const breaks = await getBreaks();
      const match = Object.keys(breaks).find(
        (d) => host === d || host.endsWith("." + d)
      );
      if (match) await endBreak(match);
      sendResponse({ ok: true });
      return;
    }
    if (msg?.type === "getBreak") {
      // The overlay passes its page host; we find the matching break, if any.
      const host = normalizeDomain(msg.host);
      const { enabled, breakMinutes } = await getSettings();
      const [breaks, breakTotals] = await Promise.all([
        getBreaks(),
        getBreakTotals(),
      ]);
      // A page host like "m.youtube.com" should match a break on "youtube.com".
      const match = Object.keys(breaks).find(
        (d) => host === d || host.endsWith("." + d)
      );
      const minutes = Number(breakMinutes) > 0 ? Number(breakMinutes) : 5;
      sendResponse({
        enabled,
        endTime: match ? breaks[match] : null,
        totalMs: (match && breakTotals[match]) || minutes * 60 * 1000,
      });
      return;
    }
    sendResponse({});
  })();
  return true; // keep the message channel open for the async response
});

// When a break alarm fires, restore that domain's block rule.
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name.startsWith(BREAK_ALARM_PREFIX)) {
    endBreak(alarm.name.slice(BREAK_ALARM_PREFIX.length));
  }
});

// Does a page host still belong to a break domain? (youtube.com matches
// youtube.com and m.youtube.com; anything else does not.)
function hostMatchesDomain(host, domain) {
  const h = normalizeDomain(host);
  return h === domain || h.endsWith("." + domain);
}

// Closing the break's tab ends that break.
chrome.tabs.onRemoved.addListener(async (tabId) => {
  const breakTabs = await getBreakTabs();
  for (const [domain, id] of Object.entries(breakTabs)) {
    if (id === tabId) await endBreak(domain);
  }
});

// Navigating the break's tab off the domain (new URL, address bar, a link to
// another site) ends the break. Same-site navigation and reloads keep it —
// their host still matches, so we leave the break alone.
chrome.tabs.onUpdated.addListener(async (tabId, changeInfo) => {
  if (!changeInfo.url) return; // only care about actual URL changes
  const breakTabs = await getBreakTabs();
  let host = "";
  try {
    host = new URL(changeInfo.url).hostname;
  } catch {
    return; // non-http URL (chrome://, about:blank) — ignore
  }
  for (const [domain, id] of Object.entries(breakTabs)) {
    if (id === tabId && !hostMatchesDomain(host, domain)) {
      await endBreak(domain);
    }
  }
});

// Clicking the toolbar button flips the switch.
chrome.action.onClicked.addListener(async () => {
  const { enabled } = await getSettings();
  await chrome.storage.local.set({ enabled: !enabled });
  await refresh();
});

// Keep rules in sync when the options page edits the domain list or state.
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  if (changes.enabled || changes.domains) {
    refresh();
  }
});

// Seed defaults on install and make sure rules/badge match on startup.
chrome.runtime.onInstalled.addListener(async () => {
  const current = await chrome.storage.local.get(null);
  const seeded = { ...DEFAULT_SETTINGS, ...current };
  await chrome.storage.local.set(seeded);
  await refresh();
});

chrome.runtime.onStartup.addListener(refresh);
