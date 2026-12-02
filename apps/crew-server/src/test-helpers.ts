import { createServer, type RequestListener, type Server } from "node:http";
import { existsSync, mkdtempSync, realpathSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

export interface Running {
  base: string;
  close: () => Promise<void>;
}

export async function listen(handler: RequestListener): Promise<Running> {
  const server: Server = createServer(handler);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    base: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}

/** The session cookie's name=value pair from a Set-Cookie header, ready to send back. */
export function sessionCookie(res: Response): string {
  const set = res.headers.get("set-cookie") ?? "";
  const pair = set.split(";")[0] ?? "";
  if (!pair.startsWith("crew_session=")) throw new Error(`no session cookie in "${set}"`);
  return pair;
}

/**
 * A new temp folder with a short real path. An agent's run config puts Claude Code's sandbox
 * sockets under Crew's data folder, and macOS's own temp folder (/var/folders/…) is too deep
 * for a socket path (runconfig.ts refuses it).
 */
export function shortTempDir(prefix: string): string {
  return realpathSync(mkdtempSync(join(existsSync("/tmp") ? "/tmp" : tmpdir(), prefix)));
}
