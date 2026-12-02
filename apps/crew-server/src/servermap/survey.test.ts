// The survey's parsers on what servers print, and a whole survey against a fake server that
// answers only lines on the checks list.
import { describe, expect, it } from "vitest";
import { isAllowed, MARKER, type CheckResult } from "./checks.ts";
import type { Container, Unit } from "./parse.ts";
import { cleanRemote, parseCaddy, parseGitConfig, parseLabels, parseNginx, parseUnitShow, takeSurvey } from "./survey.ts";

describe("the survey's parsers", () => {
  it("reads a unit's folder, or the paths it starts with when it has none", () => {
    expect(parseUnitShow("Id=lumen-api.service\nWorkingDirectory=/home/admin/lumen-api\nExecStart={ path=/usr/bin/node ; argv[]=/usr/bin/node dist/server.js ; ignore_errors=no }\n")).toEqual({ workingDir: "/home/admin/lumen-api", paths: [] });
    expect(parseUnitShow("Id=grid.service\nWorkingDirectory=\nExecStart={ path=/usr/bin/python3 ; argv[]=/usr/bin/python3 /srv/grid/fetch.py --all ; }\n")).toEqual({ workingDir: null, paths: ["/srv/grid/fetch.py"] });
    expect(parseUnitShow("WorkingDirectory=-/opt/x/../y\n").workingDir).toBeNull();
  });

  it("finds a container's Compose folder in its labels", () => {
    expect(parseLabels('{"com.docker.compose.project":"photon-receiver","com.docker.compose.project.working_dir":"/home/photon/photon-receiver"}\n')).toEqual({ workingDir: "/home/photon/photon-receiver", project: "photon-receiver" });
    expect(parseLabels("null")).toEqual({ workingDir: null, project: null });
    expect(parseLabels("not json")).toEqual({ workingDir: null, project: null });
  });

  it("keeps a remote without any user, password or token, and names GitHub repos", () => {
    expect(cleanRemote("git@github.com:example-org/photon-scan.git")).toEqual({ remote: "github.com/example-org/photon-scan", repo: "example-org/photon-scan" });
    expect(cleanRemote("https://x-access-token:ghs_SECRET123@github.com/example-org/ledger.git")).toEqual({ remote: "github.com/example-org/ledger", repo: "example-org/ledger" });
    expect(cleanRemote("https://deploy:hunter2@gitlab.example.com/a/b")).toEqual({ remote: "gitlab.example.com/a/b", repo: null });
    expect(cleanRemote("ssh://git@github.com/example-org/x.git")?.repo).toBe("example-org/x");
    expect(cleanRemote("file:///srv/x")).toBeNull();
    expect(JSON.stringify(parseGitConfig('[core]\n\tbare = false\n[remote "upstream"]\n\turl = git@github.com:other/x.git\n[remote "origin"]\n\turl = https://tok:ghp_abc@github.com/example-org/vista.git\n\tfetch = +refs/heads/*:refs/remotes/origin/*\n'))).toBe('{"remote":"github.com/example-org/vista","repo":"example-org/vista"}');
    expect(parseGitConfig("[core]\n")).toBeNull();
  });

  it("reads nginx's server blocks and a Caddyfile's sites", () => {
    const nginx = `# managed
server {
  listen 443 ssl;
  server_name map.photon.example www.map.photon.example;
  root /var/www/photon-map/dist;
  location /api/ { proxy_pass http://127.0.0.1:3100/; }
}
server { listen 80; server_name _; return 301 https://$host$request_uri; }
`;
    expect(parseNginx(nginx)).toEqual([{ from: "nginx", names: ["map.photon.example", "www.map.photon.example"], root: "/var/www/photon-map/dist", proxy: ["127.0.0.1:3100"] }]);
    const caddy = `{
  email ops@example.com
}
app.photon.example {
  encode gzip
  handle /api/* {
    reverse_proxy api:3000
  }
  reverse_proxy /events/* event:4000
}
flow.photon.example, www.flow.photon.example {
  reverse_proxy flow:5000 flow2:5000
}
`;
    expect(parseCaddy(caddy)).toEqual([
      { from: "caddy", names: ["app.photon.example"], root: null, proxy: ["api:3000", "event:4000"] },
      { from: "caddy", names: ["flow.photon.example", "www.flow.photon.example"], root: null, proxy: ["flow:5000", "flow2:5000"] },
    ]);
  });
});

const unit = (name: string, group: Unit["group"] = "app"): Unit => ({ unit: name, load: "loaded", active: "active", sub: "running", description: "", group });
const container = (name: string): Container => ({ name, image: "x", state: "running", status: "Up", ports: "", composeProject: "photon-receiver", composeService: "api" });

describe("a survey", () => {
  it("ties services and containers to folders, remotes and commits, and web addresses to what they pass to", async () => {
    const files: Record<string, string> = {
      "find /srv /opt /var/www /home -maxdepth 4 -name .git -type d -prune": "/home/deploy/lumen-api/.git\n/home/deploy/old-thing/.git\n",
      "systemctl show --no-pager --property=Id,WorkingDirectory,ExecStart -- 'lumen-api.service'": "Id=lumen-api.service\nWorkingDirectory=/home/deploy/lumen-api/dist\n",
      "docker inspect --format '{{json .Config.Labels}}' -- 'receiver-api-1'": '{"com.docker.compose.project.working_dir":"/home/photon/photon-receiver"}',
      "cat -- '/home/deploy/lumen-api/.git/config'": '[remote "origin"]\n\turl = https://tok:ghp_x@github.com/example-org/lumen-api.git\n',
      "cat -- '/home/deploy/lumen-api/.git/HEAD'": "ref: refs/heads/main\n",
      "cat -- '/home/deploy/lumen-api/.git/refs/heads/main'": "4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d\n",
      "cat -- '/home/deploy/old-thing/.git/config'": "[core]\n",
      "cat -- '/home/deploy/old-thing/.git/HEAD'": "4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4e\n",
      "cat -- '/home/photon/photon-receiver/Caddyfile'": "app.photon.example {\n  reverse_proxy api:3000\n}\n",
      "ls -1 -- /etc/nginx/sites-enabled": "default\n../bad\n",
      "cat -- '/etc/nginx/sites-enabled/default'": "server { server_name light.earnest.io; location / { proxy_pass http://127.0.0.1:4100; } }\n",
    };
    const sent: string[] = [];
    const run = async (line: string): Promise<CheckResult> => {
      expect(isAllowed(line), line).toBe(true);
      sent.push(line);
      const out = files[line];
      return out === undefined ? { ok: false, out: "", forced: true, reason: "Not there on this server.", code: 1 } : { ok: true, out, forced: true, reason: null, code: 0 };
    };
    const s = await takeSurvey(run, { units: [unit("lumen-api.service"), unit("ssh.service", "system")], containers: [container("receiver-api-1")], now: () => new Date("2026-11-25T10:00:00Z") });
    expect(s.ok).toBe(true);
    expect(s.folders).toEqual([
      { dir: "/home/deploy/lumen-api", repo: "example-org/lumen-api", remote: "github.com/example-org/lumen-api", branch: "main", commit: "4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d", runs: [{ kind: "systemd", name: "lumen-api" }] },
      { dir: "/home/deploy/old-thing", repo: null, remote: null, branch: null, commit: "4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4e", runs: [] },
      { dir: "/home/photon/photon-receiver", repo: null, remote: null, branch: null, commit: null, runs: [{ kind: "docker", name: "receiver-api-1" }] },
    ]);
    expect(s.sites).toEqual([
      { from: "nginx", names: ["light.earnest.io"], root: null, proxy: ["127.0.0.1:4100"] },
      { from: "caddy", names: ["app.photon.example"], root: null, proxy: ["api:3000"] },
    ]);
    // The OS's own units aren't asked about, a bad site name isn't sent, and no token is kept.
    expect(sent.some((l) => l.includes("ssh.service") || l.includes("../bad"))).toBe(false);
    expect(JSON.stringify(s)).not.toContain("ghp_");
  });

  it("says what the server's older script refused, and is not ok when nothing answered", async () => {
    const run = async (): Promise<CheckResult> => ({ ok: false, out: "", forced: true, reason: "The script on the server is older than this Weemuu. Run the setup block again.", code: 64 });
    const s = await takeSurvey(run, { units: [unit("x.service")], containers: null, now: () => new Date(0) });
    expect(s.ok).toBe(false);
    expect(s.gaps.map((g) => g.what)).toEqual(["git folders", "service folders", "nginx sites"]);
    expect(s.gaps[0]!.reason).toContain("Run the setup block again");
    expect(MARKER).toBe("weemuu-check 1");
  });
});
