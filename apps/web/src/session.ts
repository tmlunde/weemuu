// What the page says about sign-in, kept apart from the DOM so it can be tested.

export function signInError(status: number, body: unknown = null): string {
  if (status === 401) return "Wrong password.";
  const b = (typeof body === "object" && body !== null ? body : {}) as { error?: unknown; openAt?: unknown };
  if (status === 403 && (b.error === "origin_not_allowed" || b.error === "bad_origin")) {
    const at = typeof b.openAt === "string" && /^https?:\/\/[^/\s]+$/.test(b.openAt) ? b.openAt : null;
    return at
      ? `Your password wasn't checked: this page is open at a different address than Weemuu answers at. Open Weemuu at ${at} and sign in there.`
      : "Your password wasn't checked: this page is open at a different address than Weemuu expects. Open Weemuu at its usual address and sign in there.";
  }
  if (status === 429) return "Too many tries. Wait 15 minutes and try again.";
  if (status === 503) return "This Weemuu has no owner yet. Open the setup link the install printed.";
  return "Sign-in failed. Try again.";
}

export function sessionText(expiresAt: string): string {
  return `Signed in until ${new Date(expiresAt).toLocaleString()}.`;
}

export function isSession(value: unknown): value is { signedIn: true; expiresAt: string } {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return v.signedIn === true && typeof v.expiresAt === "string";
}
