// Attachments in the composer (docs/plans/attachments.md): the paperclip, a paste, a drop. Each
// file is a chip over the composer at once (a small picture, or its kind and size), uploading
// while you write (POST /api/chats/:id/files); × takes it off. Send waits for the uploads. The
// words and checks are in attach-view.ts; chat.ts puts this in its composer and sends the ids.
import "./attach.css";
import { ACCEPT, attachmentsOf, fileHref, isAttachment, kindWord, MAX_FILES, pastedFiles, refusal, sizeWords, type Attachment } from "./attach-view.ts";
import { h } from "./work-parts.ts";

type Chip = { file: File; id: string | null; failed: string | null; el: HTMLElement; url: string | null; gone: boolean };

export interface Attacher {
  /** The paperclip (opens the file picker). */
  button: HTMLElement;
  /** The chips, over the composer. */
  tray: HTMLElement;
  add(files: readonly File[]): void;
  /** A paste in the composer: its pictures and files are added; words paste as words. */
  paste(e: ClipboardEvent): void;
  count(): number;
  busy(): boolean;
  failed(): boolean;
  ids(): string[];
  /** A new conversation's files, held until it exists: uploads them to it; their ids, or null if one failed. */
  uploadTo(chatId: string): Promise<string[] | null>;
  reset(): void;
}

const CLIP = '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5l-8.6 8.6a5.5 5.5 0 0 1-7.8-7.8l8.6-8.6a3.7 3.7 0 0 1 5.2 5.2l-8.6 8.6a1.8 1.8 0 0 1-2.6-2.6l7.9-7.9"></path></svg>';

/**
 * One composer's files for one thread. `say` puts a refusal in the composer's alert line. With no
 * thread yet (a new conversation), the files wait on the chips until uploadTo(the new thread).
 */
export function attacher(chatId: string | null, say: (text: string) => void): Attacher {
  let target = chatId;
  const chips: Chip[] = [];
  const list = h("ul", "attach__chips");
  list.setAttribute("aria-label", "Files to send");
  const tray = h("div", "attach", [list]);
  tray.hidden = true;
  // The picker itself stays out of sight and out of the tab order: the paperclip opens it.
  const input = h("input", "") as HTMLInputElement;
  input.type = "file";
  input.multiple = true;
  input.accept = ACCEPT;
  input.hidden = true;
  const pick = h("button", "chat__attach") as HTMLButtonElement;
  pick.type = "button";
  pick.setAttribute("aria-label", "Add files");
  pick.title = "Add pictures, PDFs, videos or documents (you can paste pictures too)";
  pick.innerHTML = CLIP;
  pick.addEventListener("click", () => input.click());
  input.addEventListener("change", () => {
    add([...(input.files ?? [])]);
    input.value = "";
  });
  const button = h("span", "chat__attach-wrap", [pick, input]);

  const live = () => chips.filter((c) => !c.gone);
  const draw = () => {
    tray.hidden = live().length === 0;
  };

  function chipEl(c: Chip): HTMLElement {
    const kind = kindWord({ name: c.file.name, show: c.file.type.startsWith("image/") ? "image" : c.file.type.startsWith("video/") ? "video" : "file" });
    const thumb = c.url ? Object.assign(h("img", "attach__thumb") as HTMLImageElement, { src: c.url, alt: "" }) : h("span", "attach__kind", [kind === "File" ? (c.file.name.split(".").pop() ?? "").toUpperCase().slice(0, 4) : kind.slice(0, 4)]);
    const state = h("span", "attach__state", ["Uploading…"]);
    const remove = h("button", "attach__remove", ["×"]) as HTMLButtonElement;
    remove.type = "button";
    remove.setAttribute("aria-label", `Remove ${c.file.name}`);
    remove.addEventListener("click", () => {
      c.gone = true;
      if (c.url) URL.revokeObjectURL(c.url);
      c.el.remove();
      draw();
      pick.focus();
    });
    const li = h("li", "attach__chip", [thumb, h("span", "attach__text", [h("span", "attach__name", [c.file.name]), state]), remove]);
    li.dataset.state = "uploading";
    return li;
  }

  async function upload(c: Chip): Promise<void> {
    const state = c.el.querySelector<HTMLElement>(".attach__state")!;
    try {
      const r = await fetch(`/api/chats/${encodeURIComponent(target ?? "")}/files`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": c.file.type || "application/octet-stream", "x-file-name": encodeURIComponent(c.file.name) },
        body: c.file,
      });
      const body = (await r.json().catch(() => null)) as { file?: unknown; message?: unknown } | null;
      if (r.status === 201 && isAttachment(body?.file)) {
        c.id = body.file.id;
        c.el.dataset.state = "ready";
        state.textContent = sizeWords(c.file.size);
        return;
      }
      c.failed = typeof body?.message === "string" ? body.message : r.status === 413 ? `${c.file.name} is too big for this server.` : "That didn't upload. Remove it and try again.";
    } catch {
      c.failed = "That didn't upload. Remove it and try again.";
    }
    c.el.dataset.state = "failed";
    state.textContent = "Didn't upload";
    say(c.failed);
  }

  function add(files: readonly File[]): void {
    for (const f of files) {
      const no = refusal(f, live().length);
      if (no) {
        say(no);
        continue;
      }
      const url = f.type.startsWith("image/") ? URL.createObjectURL(f) : null;
      const c: Chip = { file: f, id: null, failed: null, el: h("li"), url, gone: false };
      c.el = chipEl(c);
      chips.push(c);
      list.append(c.el);
      if (target) void upload(c);
      else {
        // A new conversation: kept here, sent with it.
        c.el.dataset.state = "ready";
        c.el.querySelector<HTMLElement>(".attach__state")!.textContent = sizeWords(f.size);
      }
    }
    draw();
  }

  return {
    button,
    tray,
    add,
    paste(e) {
      const items = [...(e.clipboardData?.items ?? [])];
      const files = pastedFiles(items, new Date());
      if (!files.length) return;
      // A picture alone: it is the paste. With words too (a page, Word): the words paste as well.
      if (!e.clipboardData?.types.includes("text/plain")) e.preventDefault();
      add(files);
    },
    count: () => live().length,
    busy: () => !!target && live().some((c) => !c.id && !c.failed),
    failed: () => live().some((c) => !!c.failed),
    ids: () => live().flatMap((c) => (c.id ? [c.id] : [])),
    async uploadTo(id) {
      target = id;
      await Promise.all(live().filter((c) => !c.id && !c.failed).map((c) => upload(c)));
      return live().some((c) => c.failed) ? null : live().flatMap((c) => (c.id ? [c.id] : []));
    },
    reset() {
      for (const c of chips) if (c.url) URL.revokeObjectURL(c.url);
      chips.length = 0;
      list.replaceChildren();
      draw();
    },
  };
}

/** A dropped file anywhere on the thread joins the composer's files. */
export function dropFiles(on: HTMLElement, a: Attacher): void {
  const has = (e: DragEvent) => !!e.dataTransfer && [...e.dataTransfer.types].includes("Files");
  on.addEventListener("dragover", (e) => {
    if (!has(e)) return;
    e.preventDefault();
    on.classList.add("chat__panel--drop");
  });
  on.addEventListener("dragleave", (e) => {
    if (e.target === on) on.classList.remove("chat__panel--drop");
  });
  on.addEventListener("drop", (e) => {
    on.classList.remove("chat__panel--drop");
    if (!has(e)) return;
    e.preventDefault();
    a.add([...(e.dataTransfer?.files ?? [])]);
  });
}

/** A message's files, under its words: pictures as a grid, a video in place, the rest as chips. */
export function filesView(chatId: string, m: { attachments?: unknown }): HTMLElement | null {
  const all = attachmentsOf(m);
  if (!all.length) return null;
  const pics = all.filter((a) => a.show === "image");
  const vids = all.filter((a) => a.show === "video");
  const rest = all.filter((a) => a.show !== "image" && a.show !== "video");
  const parts: HTMLElement[] = [];
  if (pics.length) {
    const grid = h("ul", `chat-files__pics chat-files__pics--${Math.min(pics.length, 3)}`, pics.map((a) => {
      const img = h("img", "chat-files__pic") as HTMLImageElement;
      img.src = fileHref(chatId, a);
      img.alt = a.name;
      img.loading = "lazy";
      const link = h("a", "chat-files__piclink", [img]);
      link.href = fileHref(chatId, a);
      link.target = "_blank";
      link.rel = "noopener";
      return h("li", "", [link]);
    }));
    grid.setAttribute("aria-label", pics.length === 1 ? "A picture" : `${pics.length} pictures`);
    parts.push(grid);
  }
  for (const a of vids) {
    const v = h("video", "chat-files__video") as HTMLVideoElement;
    v.controls = true;
    v.preload = "metadata";
    v.src = fileHref(chatId, a);
    v.setAttribute("aria-label", a.name);
    parts.push(v);
  }
  if (rest.length) parts.push(h("ul", "chat-files__chips", rest.map((a) => chipLink(chatId, a))));
  return h("div", "chat-files", parts);
}

function chipLink(chatId: string, a: Attachment): HTMLElement {
  const link = h("a", "chat-files__chip", [h("span", "attach__kind", [kindWord(a).slice(0, 4)]), h("span", "attach__text", [h("span", "attach__name", [a.name]), h("span", "attach__state", [`${kindWord(a)} · ${sizeWords(a.size)}`])])]);
  link.href = fileHref(chatId, a);
  if (a.show !== "text") link.setAttribute("download", a.name);
  else link.target = "_blank";
  return h("li", "", [link]);
}

export { MAX_FILES };
