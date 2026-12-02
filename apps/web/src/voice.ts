// Talk instead of type (as Claude, ChatGPT and Gemini do: each has a mic in the
// composer). Uses the browser's own speech recognition where there is one (Chrome, Edge,
// Safari); elsewhere there is no button. Chrome sends the audio to Google to recognise it, as
// the phone's keyboard mic does; nothing goes to Weemuu but the words, once sent. Tap to talk,
// tap again (or pause) to stop; the words land in the message box to read before sending.
import { h } from "./work-parts.ts";

type Recognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start(): void;
  stop(): void;
  onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
};

const MIC = '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><rect x="9" y="3" width="6" height="11" rx="3"></rect><path d="M5 11a7 7 0 0 0 14 0M12 18v3"></path></svg>';

export function voiceButton(draft: HTMLTextAreaElement, onChange: () => void = () => undefined): HTMLButtonElement | null {
  const w = window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };
  const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
  if (!Ctor) return null;
  const b = h("button", "chat__voice");
  b.type = "button";
  b.innerHTML = MIC;
  b.setAttribute("aria-label", "Talk");
  b.setAttribute("aria-pressed", "false");
  let rec: Recognition | null = null;
  const stop = () => {
    rec?.stop();
  };
  b.addEventListener("click", () => {
    if (rec) return stop();
    const r = new Ctor();
    r.lang = document.documentElement.lang && navigator.language.startsWith(document.documentElement.lang) ? navigator.language : navigator.language || "en";
    r.continuous = false;
    r.interimResults = true;
    const before = draft.value.trim() ? `${draft.value.trimEnd()} ` : "";
    r.onresult = (e) => {
      let said = "";
      for (let i = 0; i < e.results.length; i++) said += e.results[i]![0]!.transcript;
      draft.value = before + said;
      onChange();
    };
    r.onend = () => {
      rec = null;
      b.setAttribute("aria-pressed", "false");
      b.setAttribute("aria-label", "Talk");
      draft.focus();
    };
    r.onerror = (e) => {
      if (e.error === "not-allowed" || e.error === "service-not-allowed") draft.placeholder = "The browser didn't allow the microphone. Allow it in the site's settings, or type.";
    };
    rec = r;
    b.setAttribute("aria-pressed", "true");
    b.setAttribute("aria-label", "Stop talking");
    r.start();
  });
  return b;
}
