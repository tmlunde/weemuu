// Secrets at rest: AES-256-GCM with one key in Weemuu's data folder (secrets.key, mode 0600,
// owned by the user Weemuu runs as). The database holds only ciphertext, so a copy of the
// database alone gives nothing away. Each ciphertext is bound to its connection's id and
// kind (GCM's additional data), so it can't be moved to another row.
//
// Secrets never go to .env, logs, chats or the repo. Decrypting gives a Secret (secret.ts),
// which prints as [redacted].
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { closeSync, constants, fstatSync, lstatSync, mkdirSync, openSync, readSync, writeSync } from "node:fs";
import { join } from "node:path";
import { Secret } from "../secret.ts";

export const KEY_FILE = "secrets.key";
const KEY_BYTES = 32;
const IV_BYTES = 12;
const TAG_BYTES = 16;
const VERSION = "v1";
/** The largest secret Weemuu stores (an ssh private key is about 400 bytes). */
export const MAX_SECRET_BYTES = 16 * 1024;

export type VaultErrorCode = "key_unsafe" | "key_unreadable" | "other_key" | "unreadable" | "too_big" | "empty";

export class VaultError extends Error {
  readonly code: VaultErrorCode;
  constructor(code: VaultErrorCode, message?: string) {
    super(message ?? code);
    this.name = "VaultError";
    this.code = code;
  }
}

export interface Vault {
  /** A short fingerprint of the key, stored with each ciphertext, never the key itself. */
  readonly keyId: string;
  seal(plain: string, bind: string): string;
  open(sealed: string, bind: string): Secret;
}

/** Fails unless the key file is a plain file of ours that no one else can read. */
function checkKeyFile(fd: number, path: string): void {
  const st = fstatSync(fd);
  if (!st.isFile()) throw new VaultError("key_unsafe", `${path} isn't a plain file`);
  if ((st.mode & 0o077) !== 0) throw new VaultError("key_unsafe", `${path} can be read by others (chmod 600 it)`);
  const uid = process.getuid?.();
  if (uid !== undefined && st.uid !== uid) throw new VaultError("key_unsafe", `${path} belongs to another user`);
  if (st.size !== KEY_BYTES) throw new VaultError("key_unreadable", `${path} isn't a Weemuu key`);
}

/**
 * Reads the key from <dataDir>/secrets.key, making it on first use (0600, never replaced).
 * Refuses a symlink, a file others can read, or one that belongs to another user.
 */
export function loadKey(dataDir: string): Buffer {
  mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  const path = join(dataDir, KEY_FILE);
  let exists = true;
  try {
    if (lstatSync(path).isSymbolicLink()) throw new VaultError("key_unsafe", `${path} is a symlink`);
  } catch (e) {
    if (e instanceof VaultError) throw e;
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw new VaultError("key_unreadable", `${path} can't be read`);
    exists = false;
  }
  if (!exists) {
    const key = randomBytes(KEY_BYTES);
    try {
      // O_EXCL: if another start made it first, read that one instead.
      const fd = openSync(path, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600);
      try {
        writeSync(fd, key);
      } finally {
        closeSync(fd);
      }
      return key;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw new VaultError("key_unreadable", `${path} can't be made`);
    }
  }
  let fd: number;
  try {
    fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  } catch {
    throw new VaultError("key_unsafe", `${path} can't be opened safely`);
  }
  try {
    checkKeyFile(fd, path);
    const key = Buffer.alloc(KEY_BYTES);
    if (readSync(fd, key, 0, KEY_BYTES, 0) !== KEY_BYTES) throw new VaultError("key_unreadable", `${path} isn't a Weemuu key`);
    return key;
  } finally {
    closeSync(fd);
  }
}

export function keyIdOf(key: Buffer): string {
  return createHash("sha256").update("weemuu-vault-key-id").update(key).digest("hex").slice(0, 12);
}

export function createVault(key: Buffer): Vault {
  if (key.length !== KEY_BYTES) throw new VaultError("key_unreadable");
  const keyId = keyIdOf(key);
  return {
    keyId,
    seal(plain, bind) {
      if (plain.length === 0) throw new VaultError("empty");
      const data = Buffer.from(plain, "utf8");
      if (data.length > MAX_SECRET_BYTES) throw new VaultError("too_big");
      const iv = randomBytes(IV_BYTES);
      const cipher = createCipheriv("aes-256-gcm", key, iv);
      cipher.setAAD(Buffer.from(`${VERSION}:${bind}`, "utf8"));
      const ct = Buffer.concat([cipher.update(data), cipher.final()]);
      data.fill(0);
      return [VERSION, keyId, iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), ct.toString("base64url")].join(".");
    },
    open(sealed, bind) {
      const parts = sealed.split(".");
      if (parts.length !== 5 || parts[0] !== VERSION) throw new VaultError("unreadable");
      const [, sealedKeyId, ivText, tagText, ctText] = parts as [string, string, string, string, string];
      // Saved under another key (the key file was replaced): the owner connects it again.
      if (sealedKeyId !== keyId) throw new VaultError("other_key");
      const iv = Buffer.from(ivText, "base64url");
      const tag = Buffer.from(tagText, "base64url");
      if (iv.length !== IV_BYTES || tag.length !== TAG_BYTES) throw new VaultError("unreadable");
      try {
        const decipher = createDecipheriv("aes-256-gcm", key, iv, { authTagLength: TAG_BYTES });
        decipher.setAAD(Buffer.from(`${VERSION}:${bind}`, "utf8"));
        decipher.setAuthTag(tag);
        const plain = Buffer.concat([decipher.update(Buffer.from(ctText, "base64url")), decipher.final()]);
        const s = new Secret(plain.toString("utf8"));
        plain.fill(0);
        return s;
      } catch {
        throw new VaultError("unreadable");
      }
    },
  };
}

/** The vault for this data folder. */
export function openVault(dataDir: string): Vault {
  return createVault(loadKey(dataDir));
}
