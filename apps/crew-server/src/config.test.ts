import { describe, expect, it } from "vitest";
import { loadConfig } from "./config.ts";

describe("loadConfig", () => {
  it("uses safe local defaults", () => {
    expect(loadConfig({}, { isBuilt: () => false })).toEqual({
      host: "127.0.0.1",
      port: 3200,
      databaseUrl: null,
      ownerPasswordHash: null,
      cookieSecure: false,
      allowedOrigins: ["http://127.0.0.1:5173", "http://localhost:5173"],
      lead: { model: "claude-opus-5-5", timeoutMs: 600000 },
      coffeeModel: "claude-haiku-5-5",
      reposDir: null,
      webDir: null,
      publicUrl: null,
      agentUser: null,
      account: { url: "https://weemuu.com", key: null },
      setInEnv: { publicUrl: false, ownerPassword: false, allowedOrigins: false, cookieSecure: false },
    });
  });

  describe("the address saved in setup (lean.owner, main.ts)", () => {
    const built = { root: "/srv/crew", isBuilt: () => true };
    const instance = { publicUrl: "https://team.example.com" };

    it("are used when .env doesn't set them; origins and the secure cookie follow the public address", () => {
      const cfg = loadConfig({ CREW_PORT: "3290" }, { ...built, instance });
      expect(cfg).toMatchObject({
        publicUrl: "https://team.example.com",
        cookieSecure: true,
        allowedOrigins: ["https://team.example.com", "http://127.0.0.1:3290"],
        setInEnv: { publicUrl: false, ownerPassword: false, allowedOrigins: false, cookieSecure: false },
      });
      expect(loadConfig({}, { ...built, instance: { publicUrl: "http://203.0.113.24:3290" } })).toMatchObject({ cookieSecure: false });
    });

    it("lose to .env, which setup reports as set in .env", () => {
      const cfg = loadConfig(
        { CREW_PUBLIC_URL: "https://env.example.com", CREW_OWNER_PASSWORD_HASH: "scrypt:env", CREW_ALLOWED_ORIGINS: "https://x.example", CREW_COOKIE_SECURE: "false" },
        { ...built, instance },
      );
      expect(cfg).toMatchObject({
        publicUrl: "https://env.example.com",
        ownerPasswordHash: "scrypt:env",
        allowedOrigins: ["https://x.example"],
        cookieSecure: false,
        setInEnv: { publicUrl: true, ownerPassword: true, allowedOrigins: true, cookieSecure: true },
      });
    });

    it("refuses a bad CREW_PUBLIC_URL, and ignores a bad saved one", () => {
      for (const bad of ["team.example.com", "https://team.example.com/app", "ftp://x", "https://u:p@x.example", "https://x.example/?a=1"]) {
        expect(() => loadConfig({ CREW_PUBLIC_URL: bad }, built), bad).toThrow(/CREW_PUBLIC_URL/);
      }
      expect(loadConfig({}, { ...built, instance: { publicUrl: "javascript:alert(1)" } }).publicUrl).toBeNull();
      expect(loadConfig({ CREW_PUBLIC_URL: "https://Team.Example.com/" }, built).publicUrl).toBe("https://team.example.com");
    });
  });

  it("serves the built web app from apps/web/dist or CREW_WEB_DIR, on one origin", () => {
    const built = (dir: string) => dir.endsWith("/dist") || dir.endsWith("/web");
    const cfg = loadConfig({ CREW_PORT: "3290" }, { root: "/srv/crew", isBuilt: built });
    expect(cfg.webDir).toBe("/srv/crew/apps/web/dist");
    expect(cfg.allowedOrigins).toEqual(["http://127.0.0.1:3290"]);
    expect(loadConfig({ CREW_WEB_DIR: "/opt/web" }, { root: "/srv/crew", isBuilt: built }).webDir).toBe("/opt/web");
    expect(loadConfig({ CREW_WEB_DIR: "build/web", CREW_ALLOWED_ORIGINS: "" }, { root: "/srv/crew", isBuilt: built })).toMatchObject({
      webDir: "/srv/crew/build/web",
      allowedOrigins: ["http://127.0.0.1:3200"],
    });
    // Set origins still win, and an IPv6 host is written in brackets.
    expect(loadConfig({ CREW_ALLOWED_ORIGINS: "https://crew.example" }, { root: "/srv/crew", isBuilt: built }).allowedOrigins).toEqual(["https://crew.example"]);
    expect(loadConfig({ CREW_HOST: "::1" }, { root: "/srv/crew", isBuilt: built }).allowedOrigins).toEqual(["http://[::1]:3200"]);
  });

  it("leaves pages to Vite when nothing is built, and refuses a CREW_WEB_DIR without a build", () => {
    const cfg = loadConfig({}, { root: "/srv/crew", isBuilt: () => false });
    expect(cfg.webDir).toBeNull();
    expect(cfg.allowedOrigins).toEqual(["http://127.0.0.1:5173", "http://localhost:5173"]);
    expect(() => loadConfig({ CREW_WEB_DIR: "/opt/nothing" }, { isBuilt: () => false })).toThrow(/CREW_WEB_DIR.*pnpm build/);
  });

  it("reads values from the environment", () => {
    const cfg = loadConfig({
      CREW_HOST: "0.0.0.0",
      CREW_PORT: "4000",
      CREW_OWNER_PASSWORD_HASH: "scrypt:1:2:3:a:b",
      CREW_COOKIE_SECURE: "true",
      CREW_ALLOWED_ORIGINS: "https://crew.example, http://127.0.0.1:5183",
    });
    expect(cfg).toMatchObject({
      host: "0.0.0.0",
      port: 4000,
      ownerPasswordHash: "scrypt:1:2:3:a:b",
      cookieSecure: true,
      allowedOrigins: ["https://crew.example", "http://127.0.0.1:5183"],
    });
  });

  it("treats empty values as not set", () => {
    expect(loadConfig({ CREW_DATABASE_URL: "", CREW_OWNER_PASSWORD_HASH: "" })).toMatchObject({
      databaseUrl: null,
      ownerPasswordHash: null,
    });
  });

  it.each(["abc", "0", "70000", "3.5"])("rejects CREW_PORT=%s", (port) => {
    expect(() => loadConfig({ CREW_PORT: port })).toThrow(/CREW_PORT/);
  });

  it("reads the database", () => {
    expect(loadConfig({ CREW_DATABASE_URL: "postgres://localhost/crew" })).toMatchObject({ databaseUrl: "postgres://localhost/crew" });
  });

  it("rejects a CREW_COOKIE_SECURE that is not true or false", () => {
    expect(() => loadConfig({ CREW_COOKIE_SECURE: "yes" })).toThrow(/CREW_COOKIE_SECURE/);
  });

  it("rejects an allowed origin with a path", () => {
    expect(() => loadConfig({ CREW_ALLOWED_ORIGINS: "http://x/y" })).toThrow(/CREW_ALLOWED_ORIGINS/);
  });
});
