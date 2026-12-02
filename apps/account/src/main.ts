// weemuu.com's central sign-in (apps/account, part 8b): start-up. Settings in config.ts; the
// README's "weemuu.com sign-in" section says how to run it.
import { createServer } from "node:http";
import { buildAssets } from "./assets.ts";
import { createAccountApp } from "./app.ts";
import { loadAccountConfig } from "./config.ts";
import { FAKE_CLIENT, startFakeGoogle } from "./fake-google.ts";
import { createGoogle } from "./google.ts";
import { logSender, offSender } from "./mail.ts";
import { createPasskeys } from "./passkeys.ts";
import { openAccount } from "./wire.ts";

const config = loadAccountConfig();
const { store, keys } = await openAccount(config);
if (config.fakeGooglePort) {
  const fake = await startFakeGoogle(config.fakeGooglePort);
  console.log(`account: fake Google (dev only) at ${fake.url}`);
}
const app = createAccountApp({
  publicUrl: config.publicUrl,
  cookieSecure: config.cookieSecure,
  store,
  keys,
  google: createGoogle({ endpoints: config.google, redirectUri: config.googleRedirect, client: config.fakeGooglePort ? async () => FAKE_CLIENT : () => keys.google() }),
  googleOrigin: new URL(config.google.authorize).origin,
  passkeys: createPasskeys({ rpId: config.rpId, rpName: "Weemuu", origin: config.publicUrl }),
  mail: config.mail === "log" ? logSender(config.dataDir) : offSender,
  assets: buildAssets(),
});
createServer(app).listen(config.port, config.host, () => console.log(`account: ${config.publicUrl} on ${config.host}:${config.port}`));
console.log(`account: installs check hand-offs with CREW_ACCOUNT_URL=${config.publicUrl} CREW_ACCOUNT_KEY=${await keys.publicKey()}`);
