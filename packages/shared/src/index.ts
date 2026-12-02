export const HEALTH_PATH = "/api/health";

export interface HealthResponse {
  status: "ok";
  service: string;
  /** A random id for this run of crew-server, so setup can tell its own https address from another server's. */
  instance?: string;
}

export function isHealthResponse(value: unknown): value is HealthResponse {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return v.status === "ok" && typeof v.service === "string";
}
// The sandbox rule uses Node (node:path) and is server-only: import it from
// "@workforce/shared/sandbox", never from here, since the web app imports this file.
