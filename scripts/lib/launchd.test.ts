import { describe, expect, it } from "vitest";
import { agents, LABELS } from "./launchd.ts";

const o = { home: "/Users/kari", appDir: "/Users/kari/crew/app", nodeBin: "/Users/kari/.local/share/crew/node/bin", dataDir: "/Users/kari/.local/share/crew", crewPort: 3290 };

describe("launchd agents", () => {
  it("runs crew-server alone (under serve.ts) from the app folder, on 127.0.0.1", () => {
    const all = agents(o);
    expect(all.map((a) => a.label)).toEqual([LABELS.server]);
    const cs = all[0];
    expect(cs!.text).toContain("<string>/Users/kari/.local/share/crew/node/bin/node</string>\n      <string>scripts/serve.ts</string>");
    expect(cs!.text).toContain("<key>PATH</key><string>/Users/kari/.local/share/crew/node/bin:/Users/kari/.local/bin:");
    expect(cs!.text).toContain("<key>CREW_HOST</key><string>127.0.0.1</string>");
    expect(cs!.text).toContain("<key>CREW_PORT</key><string>3290</string>");
    expect(cs!.text).toContain("<key>WorkingDirectory</key><string>/Users/kari/crew/app</string>");
    expect(cs!.text).toContain("<key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>");
    expect(cs!.text).not.toMatch(/SECRET|PASSWORD|TOKEN/);
    expect(cs!.text).not.toMatch(/paperclip/i);
  });

  it("writes logs to the data folder and escapes paths", () => {
    const [cs] = agents({ ...o, appDir: "/Users/k&r/app" });
    expect(cs!.text).toContain("<string>/Users/k&amp;r/app</string>");
    expect(cs!.text).toContain("<key>StandardOutPath</key><string>/Users/kari/.local/share/crew/logs/crew-server.log</string>");
  });

  it("refuses relative paths and bad ports", () => {
    expect(() => agents({ ...o, appDir: "crew/app" })).toThrow(/full path/);
    expect(() => agents({ ...o, crewPort: 80 })).toThrow(/port/);
  });
});
