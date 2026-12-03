// docs.weemuu.com in the browser: search over /search.json, "/" to search, and "Copy page as
// Markdown". No framework and nothing from other sites. Results are built with textContent.
(() => {
  // The page list is open in the HTML, so it shows without script; on a phone it starts folded.
  const fold = document.querySelector(".d-nav:not(.d-nav--home) .d-nav__fold");
  if (fold && matchMedia("(max-width: 959px)").matches) fold.open = false;

  const q = document.getElementById("d-q");
  const box = document.getElementById("d-results");
  let index = null;
  let picked = -1;

  const load = async () => {
    if (index) return index;
    const r = await fetch("/search.json");
    index = r.ok ? await r.json() : [];
    return index;
  };

  // Every word must match; a word in the title counts most, then the summary, then the text.
  const score = (page, words) => {
    let total = 0;
    const title = page.title.toLowerCase();
    const summary = page.summary.toLowerCase();
    const text = page.text.toLowerCase();
    for (const w of words) {
      const s = (title.includes(w) ? 10 : 0) + (summary.includes(w) ? 4 : 0) + (text.includes(w) ? 1 : 0);
      if (s === 0) return 0;
      total += s;
    }
    return total;
  };

  const KIND = { tutorial: "Tutorial", "how-to": "How-to", why: "Why", reference: "Reference" };

  const show = async () => {
    const words = q.value.toLowerCase().split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      box.hidden = true;
      return;
    }
    const pages = await load();
    const hits = pages
      .map((p) => ({ p, s: score(p, words) }))
      .filter((h) => h.s > 0)
      .sort((a, b) => b.s - a.s)
      .slice(0, 8);
    box.replaceChildren();
    picked = -1;
    if (hits.length === 0) {
      const none = document.createElement("p");
      none.textContent = `Nothing matches “${q.value}”.`;
      box.append(none);
    }
    for (const { p } of hits) {
      const a = document.createElement("a");
      a.href = p.url;
      a.textContent = p.title;
      const small = document.createElement("small");
      small.textContent = `${KIND[p.kind] ?? ""} · ${p.summary}`;
      a.append(small);
      box.append(a);
    }
    box.hidden = false;
  };

  if (q && box) {
    q.addEventListener("input", show);
    q.addEventListener("focus", () => void load());
    q.addEventListener("keydown", (e) => {
      const links = [...box.querySelectorAll("a")];
      if (e.key === "Escape") {
        box.hidden = true;
        q.blur();
      } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        if (links.length === 0) return;
        e.preventDefault();
        picked = (picked + (e.key === "ArrowDown" ? 1 : links.length - 1)) % links.length;
        links.forEach((l, i) => l.setAttribute("aria-selected", String(i === picked)));
      } else if (e.key === "Enter") {
        const go = links[picked] ?? links[0];
        if (go) location.href = go.href;
      }
    });
    document.addEventListener("click", (e) => {
      if (!e.target.closest(".d-search")) box.hidden = true;
    });
    document.addEventListener("keydown", (e) => {
      const typing = e.target instanceof HTMLElement && e.target.closest("input, textarea, select, [contenteditable]");
      if (e.key === "/" && !typing) {
        e.preventDefault();
        q.focus();
      }
    });
  }

  for (const b of document.querySelectorAll(".d-copy")) {
    b.addEventListener("click", async () => {
      const r = await fetch(b.dataset.md);
      const text = await r.text();
      await navigator.clipboard.writeText(text);
      const was = b.textContent;
      b.textContent = "Copied";
      setTimeout(() => (b.textContent = was), 1600);
    });
  }
})();
