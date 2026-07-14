// Block page: show the custom message, and offer a per-domain "take a break".

const DEFAULT_MESSAGE =
  "Please don't get distracted. Go do the thing you actually opened the laptop for.";

const messageEl = document.getElementById("message");
const breakBtn = document.getElementById("break-btn");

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

chrome.storage.local.get(
  { message: DEFAULT_MESSAGE, breakMinutes: 5 },
  ({ message, breakMinutes }) => {
    messageEl.textContent = message || DEFAULT_MESSAGE;

    // Only offer a break if we know where the user was going.
    if (fromUrl && targetHost) {
      const mins = Number(breakMinutes) > 0 ? Number(breakMinutes) : 5;
      breakBtn.textContent = `Take a break (${mins} min)`;
      breakBtn.hidden = false;
      breakBtn.addEventListener("click", () => {
        breakBtn.disabled = true;
        breakBtn.textContent = "Starting…";
        chrome.runtime.sendMessage(
          { type: "startBreak", domain: targetHost },
          (res) => {
            if (res && res.ok) {
              // Break rule is lifted; go where the user originally wanted.
              location.href = fromUrl;
            } else {
              breakBtn.disabled = false;
              breakBtn.textContent = "Try again";
            }
          }
        );
      });
    }
  }
);
