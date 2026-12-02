import { describe, expect, it } from "vitest";
import { parseEnv } from "./env.ts";
import { databaseUrl, serverEnv } from "./server-env.ts";

const EXAMPLE = "CREW_HOST=127.0.0.1\nCREW_PORT=3200\nCREW_ALLOWED_ORIGINS=http://127.0.0.1:5173\nCREW_COOKIE_SECURE=false\nCREW_DATABASE_URL=postgres://localhost:5432/crew\nPAPERCLIP_PORT=3100\nPAPERCLIP_URL=http://127.0.0.1:3100\nPAPERCLIP_DATABASE_URL=postgres://localhost:5432/paperclip\nPAPERCLIP_HOME=.data/paperclip-home\nBETTER_AUTH_SECRET=\n";
const o = { crewPort: 3290, dataDir: "/home/deploy/.local/share/crew", databases: { host: "/var/run/postgresql", crew: "crew" } };
let n = 0;
const random = () => `r${++n}`;

describe("serverEnv", () => {
  it("writes a server's settings: one origin, 127.0.0.1, its ports, data outside the app", () => {
    const env = parseEnv(serverEnv(EXAMPLE, "", random, o));
    expect(env).toMatchObject({
      CREW_HOST: "127.0.0.1",
      CREW_PORT: "3290",
      CREW_ALLOWED_ORIGINS: "",
      CREW_COOKIE_SECURE: "",
      CREW_WEB_DIR: "apps/web/dist",
      CREW_REPOS_DIR: "/home/deploy/.local/share/crew/repos",
      CREW_CLI: "/home/deploy/.local/share/crew/bin/weemuu",
      CREW_DATABASE_URL: "postgres:///crew",
      PGHOST: "/var/run/postgresql",
    });
    expect(env.BETTER_AUTH_SECRET).toMatch(/^r\d+$/);
  });

  it("writes no Paperclip setting, and leaves an earlier install's PAPERCLIP_* lines alone", () => {
    const fresh = parseEnv(serverEnv("CREW_PORT=3200\nCREW_DATABASE_URL=postgres://localhost:5432/crew\n", "", random, o));
    expect(Object.keys(fresh).filter((k) => k.startsWith("PAPERCLIP_"))).toEqual([]);
    const old = serverEnv(EXAMPLE, "", random, o).replace("PAPERCLIP_DATABASE_URL=postgres://localhost:5432/paperclip\n", "PAPERCLIP_DATABASE_URL=postgres:///crew_paperclip\n");
    const again = parseEnv(serverEnv(EXAMPLE, old, random, { ...o, databases: null }));
    expect(again).toMatchObject({ PAPERCLIP_DATABASE_URL: "postgres:///crew_paperclip", PAPERCLIP_PORT: "3100" });
  });

  it("keeps secrets, the owner's own keys, https and the databases on a second run", () => {
    const first = serverEnv(EXAMPLE, "", random, o);
    const edited = `${first}CREW_COMPANY_ID=c1\n`.replace("CREW_COOKIE_SECURE=\n", "CREW_COOKIE_SECURE=true\n").replace("CREW_DATABASE_URL=postgres:///crew\n", "CREW_DATABASE_URL=postgres://me:pw@db:5432/crew\n");
    const again = parseEnv(serverEnv(EXAMPLE, edited, random, { ...o, crewPort: 3291, databases: null }));
    expect(again.BETTER_AUTH_SECRET).toBe(parseEnv(first).BETTER_AUTH_SECRET);
    expect(again).toMatchObject({ CREW_COMPANY_ID: "c1", CREW_COOKIE_SECURE: "true", CREW_PORT: "3291", CREW_DATABASE_URL: "postgres://me:pw@db:5432/crew" });
  });

  it("moves an earlier install's ?host= socket URL to PGHOST, and leaves the new shape alone", () => {
    const old = serverEnv(EXAMPLE, "", random, o)
      .replace("CREW_DATABASE_URL=postgres:///crew\n", "CREW_DATABASE_URL=postgres:///crew?host=/var/run/postgresql\n")
      .replace("PGHOST=/var/run/postgresql\n", "");
    expect(old).not.toContain("PGHOST");
    const fixed = serverEnv(EXAMPLE, old, random, { ...o, databases: null });
    expect(parseEnv(fixed)).toMatchObject({ CREW_DATABASE_URL: "postgres:///crew", PGHOST: "/var/run/postgresql" });
    expect(fixed).not.toContain("?host=");
    expect(serverEnv(EXAMPLE, fixed, random, { ...o, databases: null })).toBe(fixed);
  });

  it("refuses a ?host= URL that disagrees with PGHOST", () => {
    const clash = `${serverEnv(EXAMPLE, "", random, o).replace("CREW_DATABASE_URL=postgres:///crew\n", "CREW_DATABASE_URL=postgres:///crew?host=/tmp\n")}`;
    expect(() => serverEnv(EXAMPLE, clash, random, { ...o, databases: null })).toThrow(/Fix one by hand/);
  });

  it("drops PGHOST when --db-host moves the databases to a TCP host", () => {
    const first = serverEnv(EXAMPLE, "", random, o);
    const tcp = parseEnv(serverEnv(EXAMPLE, first, random, { ...o, databases: { host: "localhost", crew: "crew" } }));
    expect(tcp.PGHOST).toBeUndefined();
    expect(tcp.CREW_DATABASE_URL).toBe("postgres://localhost:5432/crew");
  });
});

describe("databaseUrl", () => {
  it("uses a socket folder for peer sign-in, or a host", () => {
    expect(databaseUrl("/var/run/postgresql", "crew")).toBe("postgres:///crew");
    expect(databaseUrl("localhost", "crew_x")).toBe("postgres://localhost:5432/crew_x");
    expect(databaseUrl("db:6543", "crew")).toBe("postgres://db:6543/crew");
  });
  it("refuses unsafe names and hosts", () => {
    expect(() => databaseUrl("localhost", "Crew; drop")).toThrow(/Unsafe/);
    expect(() => databaseUrl("me@host", "crew")).toThrow(/host/);
  });
});
