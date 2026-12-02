// Passkeys (WebAuthn, part 8b) through @simplewebauthn/server: options for the browser, then the
// browser's answer checked against the challenge kept in the session, our origin and our relying
// party id (weemuu.com; localhost in dev). Discoverable credentials, so "Use a passkey" needs no
// email first. User verification is required: the fingerprint, face or screen lock.
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type AuthenticatorTransport,
  type RegistrationResponseJSON,
} from "@simplewebauthn/server";
import type { Account, Passkey } from "./store.ts";

export class PasskeyError extends Error {
  readonly code: "no_challenge" | "unknown" | "refused";
  constructor(code: PasskeyError["code"]) {
    super(code);
    this.name = "PasskeyError";
    this.code = code;
  }
}

export interface PasskeyDeps {
  rpId: string;
  rpName: string;
  origin: string;
}

export function createPasskeys(d: PasskeyDeps) {
  return {
    async addOptions(account: Account, have: Passkey[]) {
      return generateRegistrationOptions({
        rpName: d.rpName,
        rpID: d.rpId,
        userName: account.email,
        userDisplayName: account.name,
        userID: new TextEncoder().encode(account.id),
        attestationType: "none",
        excludeCredentials: have.map((p) => ({ id: p.id, transports: p.transports })),
        authenticatorSelection: { residentKey: "required", userVerification: "required" },
      });
    },
    async added(response: unknown, challenge: string | undefined, accountId: string): Promise<Passkey> {
      if (!challenge) throw new PasskeyError("no_challenge");
      const v = await verifyRegistrationResponse({ response: response as RegistrationResponseJSON, expectedChallenge: challenge, expectedOrigin: d.origin, expectedRPID: d.rpId, requireUserVerification: true }).catch(() => null);
      if (!v?.verified) throw new PasskeyError("refused");
      const c = v.registrationInfo.credential;
      return { id: c.id, accountId, publicKey: c.publicKey, counter: c.counter, transports: (c.transports ?? []) as string[] };
    },
    async signInOptions() {
      return generateAuthenticationOptions({ rpID: d.rpId, userVerification: "required" });
    },
    /** The passkey that answered, and its new counter. */
    async signedIn(response: unknown, challenge: string | undefined, find: (id: string) => Promise<Passkey | null>): Promise<{ passkey: Passkey; counter: number }> {
      if (!challenge) throw new PasskeyError("no_challenge");
      const r = response as AuthenticationResponseJSON;
      if (!r || typeof r !== "object" || typeof r.id !== "string" || r.id.length > 1400) throw new PasskeyError("refused");
      const passkey = await find(r.id);
      if (!passkey) throw new PasskeyError("unknown");
      const v = await verifyAuthenticationResponse({
        response: r,
        expectedChallenge: challenge,
        expectedOrigin: d.origin,
        expectedRPID: d.rpId,
        credential: { id: passkey.id, publicKey: passkey.publicKey as Uint8Array<ArrayBuffer>, counter: passkey.counter, transports: passkey.transports as AuthenticatorTransport[] },
        requireUserVerification: true,
      }).catch(() => null);
      if (!v?.verified) throw new PasskeyError("refused");
      return { passkey, counter: v.authenticationInfo.newCounter };
    },
  };
}

export type Passkeys = ReturnType<typeof createPasskeys>;
