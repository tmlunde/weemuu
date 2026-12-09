// A Weemuu's reply as the leaders show one: the markdown the models write, **bold**, `code`, lists, short headings, is
// drawn, not printed as asterisks. Safe by construction: it parses to a small tree and builds
// elements with textContent, never HTML; links only to https. Names (PHO-12) link as everywhere.

export type Inline = { t: "text"; v: string } | { t: "b"; c: Inline[] } | { t: "i"; c: Inline[] } | { t: "code"; v: string } | { t: "a"; href: string; c: Inline[] };
export type Block = { t: "p"; c: Inline[] } | { t: "h"; c: Inline[] } | { t: "ul" | "ol"; items: Inline[][]; start?: number } | { t: "pre"; v: string };

/** **bold**, *italic* / _italic_, `code`, [text](https://…). Anything unclosed stays text. */
export function inline(s: string): Inline[] {
  const out: Inline[] = [];
  let text = "";
  const flush = () => {
    if (text) out.push({ t: "text", v: text });
    text = "";
  };
  let i = 0;
  while (i < s.length) {
    const rest = s.slice(i);
    let m: RegExpExecArray | null;
    if ((m = /^`([^`\n]+)`/.exec(rest))) {
      flush();
      out.push({ t: "code", v: m[1]! });
    } else if ((m = /^\*\*(?=\S)([\s\S]*?\S)\*\*/.exec(rest))) {
      flush();
      out.push({ t: "b", c: inline(m[1]!) });
    } else if ((m = /^\[([^\]\n]+)\]\((https:\/\/[^\s)]+)\)/.exec(rest))) {
      flush();
      out.push({ t: "a", href: m[2]!, c: inline(m[1]!) });
    } else if ((m = /^\*(?=\S)([^*\n]*?\S)\*(?!\*)/.exec(rest)) || ((i === 0 || /\W/.test(s[i - 1]!)) && (m = /^_(?=\S)([^_\n]*?\S)_(?!\w)/.exec(rest)))) {
      flush();
      out.push({ t: "i", c: inline(m[1]!) });
    } else {
      text += s[i];
      i++;
      continue;
    }
    i += m[0].length;
  }
  flush();
  return out;
}

/** Lines into blocks: paragraphs, "- " and "1. " lists, "#" headings, ``` fences. */
export function blocks(src: string): Block[] {
  const lines = src.replace(/\r\n?/g, "\n").split("\n");
  const out: Block[] = [];
  let para: string[] = [];
  const endPara = () => {
    if (para.length) out.push({ t: "p", c: inline(para.join("\n")) });
    para = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (/^```/.test(line)) {
      endPara();
      const code: string[] = [];
      for (i++; i < lines.length && !/^```/.test(lines[i]!); i++) code.push(lines[i]!);
      out.push({ t: "pre", v: code.join("\n") });
      continue;
    }
    const head = /^#{1,6}\s+(.+)$/.exec(line);
    if (head) {
      endPara();
      out.push({ t: "h", c: inline(head[1]!) });
      continue;
    }
    const bullet = /^\s*[-*•]\s+(.*)$/.exec(line);
    const num = /^\s*(\d{1,3})[.)]\s+(.*)$/.exec(line);
    if (bullet || num) {
      endPara();
      const kind = bullet ? "ul" : "ol";
      const last = out[out.length - 1];
      const item = inline((bullet ? bullet[1] : num![2])!);
      if (last && last.t === kind && lines[i - 1]?.trim() !== "") last.items.push(item);
      else out.push(kind === "ol" ? { t: "ol", items: [item], start: Number(num![1]) } : { t: "ul", items: [item] });
      continue;
    }
    if (!line.trim()) {
      endPara();
      continue;
    }
    // A wrapped line of a list item belongs to it.
    const last = out[out.length - 1];
    if (!para.length && last && (last.t === "ul" || last.t === "ol") && /^\s{2,}\S/.test(line)) {
      last.items[last.items.length - 1]!.push({ t: "text", v: ` ${line.trim()}` });
      continue;
    }
    para.push(line);
  }
  endPara();
  return out;
}

function drawInline(parts: Inline[], links: (text: string) => Node[]): Node[] {
  return parts.flatMap((p): Node[] => {
    if (p.t === "text") return links(p.v);
    if (p.t === "code") {
      const c = document.createElement("code");
      c.textContent = p.v;
      return [c];
    }
    const el = document.createElement(p.t === "b" ? "strong" : p.t === "i" ? "em" : "a");
    if (p.t === "a") {
      (el as HTMLAnchorElement).href = p.href;
      (el as HTMLAnchorElement).rel = "noopener noreferrer";
      (el as HTMLAnchorElement).target = "_blank";
    }
    el.append(...drawInline(p.c, p.t === "a" ? (t) => [document.createTextNode(t)] : links));
    return [el];
  });
}

/** The reply as elements. `links` turns plain text into nodes (names into links). */
export function richText(src: string, links: (text: string) => Node[] = (t) => [document.createTextNode(t)]): Node[] {
  return blocks(src).map((b) => {
    if (b.t === "pre") {
      const pre = document.createElement("pre");
      const code = document.createElement("code");
      code.textContent = b.v;
      pre.append(code);
      return pre;
    }
    if ("items" in b) {
      const list = document.createElement(b.t);
      if (b.t === "ol" && b.start && b.start !== 1) (list as HTMLOListElement).start = b.start;
      for (const it of b.items) {
        const li = document.createElement("li");
        li.append(...drawInline(it, links));
        list.append(li);
      }
      return list;
    }
    // A heading in a chat reply reads as a bold line, not a page heading.
    const el = document.createElement("p");
    if (b.t === "h") el.className = "rich-h";
    el.append(...drawInline(b.c, links));
    return el;
  });
}

/** Text long enough to read rather than glance at (a plan, a brief): drawn as .rich .prose. */
export const longRead = (s: string): boolean => s.length > 280 || /\n\s*\n|\n\s*(?:[-*]|\d+[.)])\s/.test(s);
