// What every route shares: the error a route throws, the body readers, sendJson, the session
// cookie's name, and the context app.ts hands each feature's routes (src/<feature>/routes.ts).
import type { IncomingMessage, ServerResponse } from "node:http";
import type { AppDeps } from "./app.ts";

/** What app.ts hands each feature's routes: its deps and the closures made once per app. */
export interface RouteContext {
  deps: AppDeps;
  now: () => number;
  /** Refuses a browser's write from an origin Weemuu doesn't answer at. */
  checkOrigin: (req: IncomingMessage) => void;
  /** 202 for a saved setting that needs a fresh start. */
  restartAnswer: (res: ServerResponse, body: Record<string, unknown>) => void;
}

/** A feature's routes: true when it answered the request, false to leave it to the next. */
export type Route = (req: IncomingMessage, res: ServerResponse, path: string, ctx: RouteContext) => Promise<boolean>;

export * from "./http-core.ts";
