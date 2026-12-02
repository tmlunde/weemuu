export type EnvMap = Record<string, string>;

const LINE = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/;

export function parseEnv(text: string): EnvMap {
  const out: EnvMap = {};
  for (const line of text.split("\n")) {
    if (line.trim().startsWith("#")) continue;
    const m = LINE.exec(line);
    if (m) out[m[1]!] = m[2]!;
  }
  return out;
}

/**
 * Builds .env from .env.example. Values already in `existing` always win.
 * *_SECRET keys that are missing or empty get a fresh random value; keys the owner added
 * are kept at the end.
 */
export function fillEnv(example: string, existing: string, random: () => string): string {
  const have = parseEnv(existing);
  const seen = new Set<string>();
  const lines = example.split("\n").map((line) => {
    const m = line.trim().startsWith("#") ? null : LINE.exec(line);
    if (!m) return line;
    const [key, value] = [m[1]!, m[2]!];
    seen.add(key);
    const secret = key.endsWith("_SECRET") && value === "";
    // An empty secret in .env is as good as missing.
    const filled = secret && !have[key] ? random() : (have[key] ?? value);
    return `${key}=${filled}`;
  });
  const extra = Object.entries(have).filter(([k]) => !seen.has(k));
  if (extra.length) {
    if (lines.at(-1) === "") lines.pop();
    lines.push("", "# Added locally", ...extra.map(([k, v]) => `${k}=${v}`), "");
  }
  return lines.join("\n");
}

/** Sets one key in .env text: replaces its line if there is one, otherwise appends it. */
export function setEnvValue(text: string, key: string, value: string): string {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) throw new Error(`bad key "${key}"`);
  if (/[\r\n]/.test(value)) throw new Error("value can't contain a line break");
  const lines = text.split("\n");
  const i = lines.findIndex((l) => !l.trim().startsWith("#") && LINE.exec(l)?.[1] === key);
  if (i >= 0) lines[i] = `${key}=${value}`;
  else {
    if (lines.at(-1) === "") lines.pop();
    lines.push(`${key}=${value}`, "");
  }
  return lines.join("\n");
}

/** Removes one key's line from .env text, if it is there. */
export function removeEnvValue(text: string, key: string): string {
  return text
    .split("\n")
    .filter((l) => l.trim().startsWith("#") || LINE.exec(l)?.[1] !== key)
    .join("\n");
}
