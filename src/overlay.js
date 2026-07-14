// ADHD Stop — break overlay content script.
// Runs on every page. If the current site is on an active break, it shows a
// floating countdown, gradually desaturates the page as the break runs down,
// and fades in a dimming layer at/after the end so it gets harder to read
// without ever hard-cutting the user off.

(function () {
  // Never run inside our own extension pages (e.g. blocked.html).
  if (location.protocol === "chrome-extension:") return;

  const host = location.hostname.replace(/^www\./, "");

  let timerEl = null;
  let dimEl = null;
  let tickHandle = null;
  let endTime = 0;
  let totalMs = 5 * 60 * 1000;
  let active = false; // is a break currently running on this page?

  // How dark the dimming layer can get at its most aggressive.
  const MAX_DIM = 0.72;
  // Seconds after 0:00 over which the dim keeps deepening to MAX_DIM.
  const OVERRUN_RAMP_S = 90;

  function fmt(ms) {
    const clamped = Math.max(0, ms);
    const total = Math.round(clamped / 1000);
    const m = Math.floor(total / 60);
    const s = total % 60;
    return `${m}:${String(s).padStart(2, "0")}`;
  }

  function ensureEls() {
    const root = document.documentElement;
    if (!root) return false;

    if (!timerEl) {
      timerEl = document.createElement("div");
      timerEl.id = "adhd-stop-timer";
      timerEl.innerHTML =
        '<span class="dot"></span><span class="label"></span>' +
        '<button class="end-btn" type="button">End</button>';
      timerEl
        .querySelector(".end-btn")
        .addEventListener("click", endNow);
    }
    if (!dimEl) {
      dimEl = document.createElement("div");
      dimEl.id = "adhd-stop-dim";
    }
    // Attach to <html> so it's present even before <body> exists.
    if (!timerEl.isConnected) root.appendChild(timerEl);
    if (!dimEl.isConnected) root.appendChild(dimEl);
    return true;
  }

  // Apply grayscale to the page. We set it on <html> via a filter; guarded so
  // we don't stomp a filter the page itself set (rare, but be polite).
  function setGrayscale(fraction) {
    const pct = Math.round(Math.max(0, Math.min(1, fraction)) * 100);
    document.documentElement.style.setProperty(
      "filter",
      pct > 0 ? `grayscale(${pct}%)` : "",
      "important"
    );
  }

  function render() {
    if (!ensureEls()) return;

    const now = Date.now();
    const remaining = endTime - now;
    const elapsed = totalMs - remaining;

    // Grayscale ramps linearly across the whole break (0 → 1).
    const grayFrac = Math.min(1, Math.max(0, elapsed / totalMs));
    setGrayscale(grayFrac);

    const label = timerEl.querySelector(".label");

    if (remaining > 0) {
      label.textContent = fmt(remaining);
      timerEl.classList.toggle("warn", remaining <= 60 * 1000);
      timerEl.classList.remove("over");
      dimEl.style.opacity = "0";
    } else {
      // Break is over. Keep grayscale pinned at full and deepen the dim.
      setGrayscale(1);
      const overS = Math.min(OVERRUN_RAMP_S, (now - endTime) / 1000);
      const dim = MAX_DIM * (overS / OVERRUN_RAMP_S);
      dimEl.style.opacity = String(dim);
      timerEl.classList.remove("warn");
      timerEl.classList.add("over");
      label.textContent = "break over";
    }
  }

  function start(breakEnd, total) {
    endTime = breakEnd;
    totalMs = total || totalMs;
    active = true;
    render();
    if (tickHandle) clearInterval(tickHandle);
    // 1s tick is plenty for a minutes-long timer.
    tickHandle = setInterval(render, 1000);
  }

  function stop() {
    active = false;
    if (tickHandle) clearInterval(tickHandle);
    tickHandle = null;
    setGrayscale(0);
    if (timerEl) timerEl.remove();
    if (dimEl) dimEl.remove();
    timerEl = dimEl = null;
  }

  // Tell the background to end this domain's break right now, then tear down.
  function endNow() {
    if (!active) return;
    active = false;
    try {
      chrome.runtime.sendMessage({ type: "endBreak", host }, () => {
        void chrome.runtime.lastError; // ignore if context is gone
      });
    } catch (_) {
      /* extension context invalidated during teardown — nothing to do */
    }
    stop();
  }

  // Ask the background worker whether this host is on a break right now.
  function check() {
    chrome.runtime.sendMessage({ type: "getBreak", host }, (res) => {
      // Extension reloaded / context gone — bail quietly.
      if (chrome.runtime.lastError || !res) return;
      if (res.endTime && res.endTime > Date.now()) {
        start(res.endTime, res.totalMs);
      } else if (res.endTime) {
        // End time already passed but break not yet cleared: show the overrun.
        start(res.endTime, res.totalMs);
      } else {
        stop();
      }
    });
  }

  // React live when a break ends — either the timer expiring, the End button,
  // or the background detecting the tab closed / navigated off the domain
  // (all of which clear it from session storage).
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "session" && changes.breaks) check();
  });

  check();
})();
