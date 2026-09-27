// Single source of truth for the extension's settings: every stored key and
// its default value. Loaded by the options and blocked pages via <script>,
// and by the background service worker via importScripts().

const DEFAULT_SETTINGS = {
  // Core blocking state.
  enabled: false,
  domains: [],

  // Blocked-page features. Each show* flag has a matching toggle section on
  // the options page and a renderer on the blocked page; the keys after a
  // flag are that feature's settings.
  showMessage: true,
  message: "Please don't get distracted",

  showBreak: true,
  breakMinutes: 5,
  breakDelay: false,

  showEscapePrompt: true,
  escapeReasons: [
    "Stuck on something hard",
    "Waiting on something slow",
    "Just finished a task",
    "Bored / understimulated",
    "Tired / avoiding starting",
  ],

  showVisitCount: true,
};

// All settings, with defaults filled in for anything not yet stored.
function getSettings() {
  return chrome.storage.local.get(DEFAULT_SETTINGS);
}
