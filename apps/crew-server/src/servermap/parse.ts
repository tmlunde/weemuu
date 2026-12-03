// What the read-only server checks print, read into facts (plan "Real use" (b)). Pure: text in,
// facts out, nothing run. Every parser takes text a server sent, so each one is strict about
// shape, caps what it keeps, and treats names as data: they are shown, never run.
export type Group = "app" | "infra" | "system";
export interface Unit {
  unit: string;
  load: string;
  active: string;
  sub: string;
  description: string;
  group: Group;
}
export interface Container {
  name: string;
  image: string;
  state: string;
  status: string;
  ports: string;
  composeProject: string | null;
  composeService: string | null;
}
export interface Memory {
  totalBytes: number;
  availableBytes: number;
}
export interface Mount {
  mount: string;
  sizeBytes: number;
  usedBytes: number;
}
export interface Load {
  one: number;
  five: number;
  fifteen: number;
}

const MAX_ITEMS = 500;
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
// No control characters in anything shown.
const plain = (s: string) => s.replace(/[\p{Cc}]/gu, "");

/** What runs most servers, which the map treats as the base, not as a project's part. */
const INFRA = /^(nginx|apache2|caddy|haproxy|traefik|postgresql(@[\w.-]+)?|mysql|mariadb|redis(-server)?|memcached|docker|containerd|rabbitmq-server|certbot|fail2ban|ufw|php[\d.]*-fpm|pm2-[\w-]+)\.service$/;
/** The operating system's own units (Ubuntu and Debian), named or by family. */
const SYSTEM =
  /^(systemd-.*|getty(@.*|-static)|serial-getty@.*|user@.*|user-runtime-dir@.*|modprobe@.*|snapd(\..*)?|cloud-.*|apt-.*|apport(-.*)?|apparmor|acpid|atd|auditd|blk-availability|connman|console-.*|cron|dbus|display-manager|dm-event|dmesg|dpkg-db-backup|e2scrub.*|emergency|fcoe|finalrd|fstrim|grub-.*|hv_kvp_daemon|initrd-.*|iscsi.*|open-iscsi|kbd|keyboard-setup|kmod-static-nodes|ldconfig|logrotate|lvm2-.*|man-db|motd-news|multipathd|netplan-.*|networkd-dispatcher|networking|NetworkManager|open-vm-tools|ovsdb-server|plymouth.*|polkit|pollinate|qemu-guest-agent|rbdmap|rc-local|rescue|rsyslog|secureboot-db|setvtrgb|ssh|sshd|sshd-keygen|ssl-cert|sysstat.*|tpm-udev|ua-.*|ubuntu-advantage.*|unattended-upgrades|update-notifier-.*|uuidd|vgauth|zfs-.*|irqbalance|ModemManager|packagekit|udisks2|upower|thermald|fwupd.*|chrony|ntp|wpa_supplicant|accounts-daemon|rtkit-daemon|snap\..*)\.service$/;

export function groupOf(unit: string): Group {
  if (INFRA.test(unit)) return "infra";
  if (SYSTEM.test(unit)) return "system";
  return "app";
}

/** `systemctl list-units --type=service --all --no-pager --plain --no-legend`. */
export function parseSystemctl(text: string): Unit[] {
  const out: Unit[] = [];
  for (const line of text.split("\n")) {
    const m = /^\s*([A-Za-z0-9@:._\\-]{1,255}\.service)\s+(\S+)\s+(\S+)\s+(\S+)\s*(.*)$/.exec(line);
    if (!m) continue;
    out.push({ unit: m[1]!, load: m[2]!, active: m[3]!, sub: m[4]!, description: clip(plain(m[5]!.trim()), 200), group: groupOf(m[1]!) });
    if (out.length >= MAX_ITEMS) break;
  }
  return out;
}

/**
 * `systemctl list-timers --all --no-pager --plain --no-legend`: each timer and the service it starts.
 * Its first columns are dates with spaces; the last two are always the timer and what it activates.
 */
export function parseTimers(text: string): { timer: string; activates: string }[] {
  const out: { timer: string; activates: string }[] = [];
  for (const line of text.split("\n")) {
    const t = line.trim().split(/\s+/);
    const activates = t.at(-1) ?? "";
    const timer = t.at(-2) ?? "";
    if (!/^[A-Za-z0-9@:._\\-]{1,255}\.timer$/.test(timer) || !/^[A-Za-z0-9@:._\\-]{1,255}\.service$/.test(activates)) continue;
    out.push({ timer, activates });
    if (out.length >= MAX_ITEMS) break;
  }
  return out;
}

/** `docker ps --all --no-trunc --format '{{json .}}'`: one JSON object a line. */
export function parseDockerPs(text: string): Container[] {
  const out: Container[] = [];
  for (const line of text.split("\n")) {
    if (!line.trim().startsWith("{")) continue;
    let o: Record<string, unknown>;
    try {
      o = JSON.parse(line) as Record<string, unknown>;
    } catch {
      continue;
    }
    const s = (k: string, n = 200) => (typeof o[k] === "string" ? clip(plain(o[k] as string), n) : "");
    const name = s("Names", 128).split(",")[0]!;
    if (!/^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/.test(name)) continue;
    const labels = new Map(
      s("Labels", 4000)
        .split(",")
        .map((kv) => kv.split("=") as [string, string?])
        .filter((kv): kv is [string, string] => kv.length === 2),
    );
    out.push({ name, image: s("Image"), state: s("State", 40), status: s("Status", 100), ports: s("Ports", 300), composeProject: labels.get("com.docker.compose.project") ?? null, composeService: labels.get("com.docker.compose.service") ?? null });
    if (out.length >= MAX_ITEMS) break;
  }
  return out;
}

/** `docker inspect --format '{{.Config.Image}} {{.Image}}' <name>`. */
export function parseDockerInspect(text: string): { image: string; imageId: string } | null {
  const m = /^(\S{1,300}) (sha256:[0-9a-f]{64})\s*$/.exec(text.trim());
  return m ? { image: plain(m[1]!), imageId: m[2]! } : null;
}

/** `cat /proc/meminfo`, in kB. */
export function parseMeminfo(text: string): Memory | null {
  const kb = (k: string) => {
    const m = new RegExp(`^${k}:\\s+(\\d+) kB$`, "m").exec(text);
    return m ? Number(m[1]) * 1024 : null;
  };
  const total = kb("MemTotal");
  const available = kb("MemAvailable");
  return total !== null && available !== null && available <= total ? { totalBytes: total, availableBytes: available } : null;
}

/** Mounts that hold data: no tmpfs, devtmpfs, overlay or firmware pseudo file systems. */
const PSEUDO = /^(tmpfs|devtmpfs|udev|overlay|shm|efivarfs|none|squashfs)$/;

/** `df -P -B1`. */
export function parseDf(text: string): Mount[] {
  const out: Mount[] = [];
  for (const line of text.split("\n").slice(1)) {
    const m = /^(\S+)\s+(\d+)\s+(\d+)\s+(\d+)\s+\d+%\s+(\/\S*)$/.exec(line.trim());
    if (!m || PSEUDO.test(m[1]!) || m[1]!.startsWith("/dev/loop")) continue;
    out.push({ mount: clip(plain(m[5]!), 200), sizeBytes: Number(m[2]), usedBytes: Number(m[3]) });
    if (out.length >= 50) break;
  }
  return out;
}

/** `cat /proc/loadavg`. */
export function parseLoadavg(text: string): Load | null {
  const m = /^(\d+\.\d+) (\d+\.\d+) (\d+\.\d+) /.exec(text.trim());
  return m ? { one: Number(m[1]), five: Number(m[2]), fifteen: Number(m[3]) } : null;
}

/**
 * `cat <dir>/.git/HEAD` and, for a branch, the ref file it names: the commit a deploy folder
 * holds. A detached HEAD is the commit itself.
 */
export function parseHead(head: string): { ref: string } | { commit: string } | null {
  const t = head.trim();
  if (/^[0-9a-f]{40}([0-9a-f]{24})?$/.test(t)) return { commit: t };
  const m = /^ref: (refs\/heads\/[A-Za-z0-9._/-]{1,200})$/.exec(t);
  return m && !m[1]!.includes("..") ? { ref: m[1]! } : null;
}
export const parseCommit = (text: string): string | null => (/^[0-9a-f]{40}([0-9a-f]{24})?$/.test(text.trim()) ? text.trim() : null);

/** `sshd -T`: the settings sshd runs with. Null for any it doesn't say. */
export function parseSshdT(text: string): { passwordAuth: boolean | null; rootLogin: boolean | null } {
  const v = (k: string) => new RegExp(`^${k} (\\S+)$`, "mi").exec(text)?.[1]?.toLowerCase() ?? null;
  const pa = v("passwordauthentication");
  const rl = v("permitrootlogin");
  // "prohibit-password" and "forced-commands-only" still let root in with a key.
  return { passwordAuth: pa === "yes" ? true : pa === "no" ? false : null, rootLogin: rl === null ? null : rl !== "no" };
}

/** `id -un` and `id -Gn`. */
export const parseUserName = (text: string): string | null => (/^[a-z_][a-z0-9_-]{0,31}$/.test(text.trim()) ? text.trim() : null);
export const parseGroups = (text: string): string[] =>
  text
    .trim()
    .split(/\s+/)
    .filter((g) => /^[a-z_][a-z0-9_-]{0,31}$/.test(g))
    .slice(0, 50);
