// Busy ports: the install offers the next free one instead of stopping.
import { connect, createServer } from "node:net";

/** Something answers on the port: a listener the bind test can miss (one with SO_REUSEADDR). */
function answers(port: number, host: string): Promise<boolean> {
  return new Promise((resolve) => {
    const c = connect({ port, host });
    const done = (v: boolean) => {
      c.destroy();
      resolve(v);
    };
    c.setTimeout(1000, () => done(false));
    c.once("connect", () => done(true));
    c.once("error", () => done(false));
  });
}

export async function portFree(port: number, host = "127.0.0.1"): Promise<boolean> {
  if (await answers(port, host)) return false;
  return new Promise((resolve) => {
    const s = createServer();
    s.once("error", () => resolve(false));
    s.listen(port, host, () => s.close(() => resolve(true)));
  });
}

/** The first free port from `from` on, skipping `not`; null when the next 50 are all taken. */
export async function freePort(from: number, not: number[] = [], isFree: (p: number) => Promise<boolean> = portFree): Promise<number | null> {
  for (let p = from; p < Math.min(from + 50, 65536); p++) {
    if (not.includes(p)) continue;
    if (await isFree(p)) return p;
  }
  return null;
}
