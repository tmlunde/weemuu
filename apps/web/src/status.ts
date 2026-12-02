import type { HealthResponse } from "@workforce/shared";

export function statusText(health: HealthResponse | undefined): string {
  return health ? "Weemuu is running." : "Weemuu can't be reached right now.";
}
