// weemuu.com's "Hear them" (apps/site/public/index.html): the design library's sounds, made in the
// visitor's browser by the app's own code (packages/ui/src/voices.ts), so the site has no audio
// files and sounds exactly like the app. Built into apps/site/public/assets/weemuu-sound.js by
// `pnpm site:sound`; the page loads it on the first press, never before.
import { voiceClip, type VoiceClip } from "../../packages/ui/src/voices.ts";

let ac: AudioContext | null = null;
let now: AudioBufferSourceNode | null = null;

/** Plays one clip, stopping the one before; resolves when it ends or is stopped. */
function play(c: VoiceClip): Promise<void> {
  ac ??= new AudioContext();
  now?.stop();
  const samples = voiceClip(c, ac.sampleRate);
  const buf = ac.createBuffer(1, samples.length, ac.sampleRate);
  buf.copyToChannel(samples, 0);
  const src = ac.createBufferSource();
  src.buffer = buf;
  src.connect(ac.destination);
  now = src;
  void ac.resume();
  src.start();
  return new Promise((done) => (src.onended = () => {
    if (now === src) now = null;
    done();
  }));
}

/** Stops whatever plays. */
function stop(): void {
  now?.stop();
  now = null;
}

(window as unknown as { weemuuSound: unknown }).weemuuSound = { play, stop };
