// Google Analytics on weemuu.com and docs.weemuu.com, only after the visitor's OK (privacy page, "Our websites").
// Until then nothing loads from Google and no cookie is set. The answer is kept in this browser, per site;
// "Analytics: your choice" in the footer asks again. docs.weemuu.com gets a copy of this file (scripts/docs.ts).
(function () {
  var KEY = "weemuu-analytics";
  var GTM = "GTM-5P5B6PGP";
  var PRIVACY = "https://weemuu.com/privacy/#p-site";
  var loaded = false;

  function get() { try { return localStorage.getItem(KEY); } catch (e) { return null; } }
  function set(v) { try { if (v) localStorage.setItem(KEY, v); else localStorage.removeItem(KEY); } catch (e) {} }

  function load() {
    if (loaded) return;
    loaded = true;
    window.dataLayer = window.dataLayer || [];
    window.dataLayer.push({ "gtm.start": new Date().getTime(), event: "gtm.js" });
    var s = document.createElement("script");
    s.async = true;
    s.src = "https://www.googletagmanager.com/gtm.js?id=" + GTM;
    document.head.appendChild(s);
  }

  // The footer's "Analytics: your choice": a link's look, a 48 px target.
  var ASK_CSS = ".wm-ga-ask{font:inherit;cursor:pointer;background:none;border:0;padding:0;color:inherit;text-decoration:underline;display:inline-flex;align-items:center;min-height:48px;min-width:48px}";

  var CSS =
    ".wm-ga{position:fixed;z-index:1000;left:1rem;right:1rem;bottom:1rem;max-width:36rem;margin:0 auto;padding:1rem 1.25rem;background:#fff;color:#1d1d1b;border:1px solid #d8d8d2;border-radius:12px;box-shadow:0 6px 24px rgba(0,0,0,.12);font:inherit;font-size:1rem;line-height:1.45}" +
    ".wm-ga p{margin:0 0 .75rem}.wm-ga a{color:inherit}" +
    // Every control is a 48 px target, on touch too (WCAG 2.5.8; docs.e2e.ts checks).
    ".wm-ga-row{display:flex;flex-wrap:wrap;align-items:center;gap:.5rem}" +
    ".wm-ga button,.wm-ga-ask{font:inherit;cursor:pointer}" +
    ".wm-ga button{min-height:48px;padding:.5rem 1rem;border-radius:8px;border:1px solid #1d1d1b;background:#fff;color:#1d1d1b}" +
    ".wm-ga .wm-ga-yes{background:#1d1d1b;color:#fff}" +
    ".wm-ga-row a{display:inline-flex;align-items:center;min-height:48px;padding:0 .5rem}" +
    ASK_CSS;

  var banner = null;
  function ask() {
    if (banner) { banner.hidden = false; return; }
    var st = document.createElement("style");
    st.textContent = CSS;
    document.head.appendChild(st);
    banner = document.createElement("div");
    banner.className = "wm-ga";
    banner.setAttribute("role", "region");
    banner.setAttribute("aria-label", "Google Analytics");
    banner.innerHTML =
      '<p>We use Google Analytics to count visits. It sets cookies and sends what you do here to Google. Nothing loads until you say OK.</p>' +
      '<div class="wm-ga-row"><button type="button" class="wm-ga-yes">OK, use it</button><button type="button" class="wm-ga-no">No thanks</button><a href="' + PRIVACY + '">How we use it</a></div>';
    document.body.appendChild(banner);
    function answer(v) {
      var was = get();
      set(v);
      banner.hidden = true;
      if (v === "yes") load();
      // Google's cookies, once set, go only with a reload without the tag.
      else if (was === "yes") location.reload();
    }
    banner.querySelector(".wm-ga-yes").addEventListener("click", function () { answer("yes"); });
    banner.querySelector(".wm-ga-no").addEventListener("click", function () { answer("no"); });
  }

  function footerButton() {
    var foot = document.querySelector(".foot-legal") || document.querySelector(".d-footer");
    if (!foot) return;
    var b = document.createElement("button");
    b.type = "button";
    b.className = "wm-ga-ask";
    b.textContent = "Analytics: your choice";
    b.addEventListener("click", ask);
    if (foot.classList.contains("foot-legal")) { var p = document.createElement("p"); p.appendChild(b); foot.appendChild(p); }
    else foot.appendChild(b);
    if (!document.querySelector("style[data-wm-ga]")) {
      var st = document.createElement("style");
      st.setAttribute("data-wm-ga", "");
      st.textContent = ASK_CSS;
      document.head.appendChild(st);
    }
  }

  function start() {
    footerButton();
    var said = get();
    if (said === "yes") load();
    else if (said !== "no") ask();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
