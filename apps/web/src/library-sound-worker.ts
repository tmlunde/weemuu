// The design library's sound, synthesised off the page's thread (library-sound.ts): the tune is the
// whole 15 s film score, a second or two on a slow phone, so it is made here while the page stays
// smooth. One message in ({ id, preview, rate }), one out ({ id, l, r }, the samples transferred).
import { samples } from "./library-sound.ts";

self.onmessage = (ev: MessageEvent<{ id: number; preview: { kind: string } & Record<string, unknown>; rate: number }>) => {
  const { id, preview, rate } = ev.data;
  const s = samples(preview, rate);
  if (!s) return void self.postMessage({ id, l: null, r: null });
  self.postMessage({ id, l: s.l, r: s.r }, { transfer: [s.l.buffer, s.r.buffer] });
};
