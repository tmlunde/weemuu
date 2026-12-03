// What a clone says about its APIs and databases: read only, names only.
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { applySql, homePageWords, readApiCode, readPrisma, readRepo } from "./repo-read.ts";

const FASTAPI = `from fastapi import FastAPI, Query

app = FastAPI(
    title="GFS Cloud Profile API",
    description="Vertical cloud coverage profiles",
    version="2.0.0",
)
`;

let root: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "crew-repo-read-"));
});
afterEach(() => rm(root, { recursive: true, force: true }));
const put = async (rel: string, text: string) => {
  await mkdir(dirname(join(root, rel)), { recursive: true });
  await writeFile(join(root, rel), text);
};

describe("readApiCode", () => {
  it("finds a FastAPI app, its title and its docs path", () => {
    expect(readApiCode("api/service.py", FASTAPI)).toEqual({ title: "GFS Cloud Profile API", file: "api/service.py", spec: null, docsPath: "/docs" });
    expect(readApiCode("a.py", 'app = FastAPI(title="X", docs_url="/help")')?.docsPath).toBe("/help");
    expect(readApiCode("a.py", 'app = FastAPI(title="X", docs_url=None)')?.docsPath).toBeNull();
    expect(readApiCode("a.py", "from fastapi import FastAPI\n")).toBeNull();
  });

  it("finds Swagger pages served by Express and Nest", () => {
    expect(readApiCode("src/app.ts", 'app.use("/api-docs", swaggerUi.serve, swaggerUi.setup(spec));')?.docsPath).toBe("/api-docs");
    expect(readApiCode("src/main.ts", "SwaggerModule.setup('docs', app, document);")?.docsPath).toBe("/docs");
    expect(readApiCode("src/x.ts", "const app = express();")).toBeNull();
  });
});

describe("applySql", () => {
  it("follows migrations in order: create, add and drop columns, drop tables; skips constraints", () => {
    const t = new Map<string, string[]>();
    applySql(`-- first\nCREATE TABLE IF NOT EXISTS project (\n  company_id text NOT NULL,\n  id text NOT NULL CHECK (id ~ '^[a-z]+$'),\n  name text,\n  PRIMARY KEY (company_id, id)\n);\nCREATE TABLE old (x int);`, t);
    applySql("ALTER TABLE project ADD COLUMN about text, ADD COLUMN repo_dir text; ALTER TABLE project DROP COLUMN name; DROP TABLE old;", t);
    expect(Object.fromEntries(t)).toEqual({ project: ["company_id", "id", "about", "repo_dir"] });
  });
});

describe("readPrisma", () => {
  it("reads the provider and each model's fields", () => {
    expect(readPrisma('datasource db {\n  provider = "postgresql"\n}\nmodel User {\n  id Int @id\n  email String\n  @@index([email])\n}\n')).toEqual({ kind: "PostgreSQL", tables: [{ name: "User", columns: ["id", "email"] }] });
  });
});

describe("readRepo", () => {
  it("reads APIs, spec files and tables, and the database kind from dependencies", async () => {
    await put("api/service.py", FASTAPI);
    await put("docs/openapi.yaml", "openapi: 3.0.0\ninfo:\n  title: Clips API\n");
    await put("migrations/001_a.sql", "CREATE TABLE clip (id uuid PRIMARY KEY, at timestamptz);");
    await put("migrations/002_b.sql", "ALTER TABLE clip ADD COLUMN post text;");
    await put("package.json", JSON.stringify({ dependencies: { pg: "8.0.0" } }));
    await put("node_modules/x/openapi.json", "{}");
    await put("README.md", "# Cashbook\nClouds for photographers.");
    const r = await readRepo(root, { readme: false });
    expect(r.apis).toEqual([
      { title: "GFS Cloud Profile API", file: "api/service.py", spec: null, docsPath: "/docs" },
      { title: "Clips API", file: "docs/openapi.yaml", spec: "docs/openapi.yaml", docsPath: null },
    ]);
    expect(r.dbs).toEqual([{ kind: "PostgreSQL", file: "migrations", tables: [{ name: "clip", columns: ["id", "at", "post"] }] }]);
    // The README's words only with the read yes.
    expect(r.readme).toBeNull();
    expect((await readRepo(root, { readme: true })).readme).toBe("# Cashbook\nClouds for photographers.");
  });

  it("no README: a plain site's home page says what it is (title, description, headings, first words; no links, no scripts)", async () => {
    await put(
      "index.html",
      `<html><head><title>OLDBOX · Sushi · Bergen</title><meta name="description" content="Sushi and izakaya in Bergen."><script>var x = "secret";</script></head>
       <body><h1>Oldbox</h1><h2>Book a table</h2><p>Fresh fish every day. <a href="https://order.example.no">Order online</a> at https://order.example.no</p></body></html>`,
    );
    expect((await readRepo(root, { readme: false })).readme).toBeNull();
    const words = (await readRepo(root, { readme: true })).readme!;
    expect(words).toContain("Home page title: OLDBOX · Sushi · Bergen");
    expect(words).toContain("Description: Sushi and izakaya in Bergen.");
    expect(words).toContain("Headings: Oldbox · Book a table");
    expect(words).toContain("Fresh fish every day.");
    expect(words).not.toMatch(/secret|https?:/);
    // A README still wins.
    await put("README.md", "# Oldbox\nThe restaurant's site.");
    expect((await readRepo(root, { readme: true })).readme).toBe("# Oldbox\nThe restaurant's site.");
    expect(homePageWords("<html><body></body></html>")).toBeNull();
  });

  it("follows no link out of the repo", async () => {
    const outside = await mkdtemp(join(tmpdir(), "crew-repo-outside-"));
    try {
      await writeFile(join(outside, "x.sql"), "CREATE TABLE secret (a int);");
      await symlink(outside, join(root, "linked"));
      await symlink(join(outside, "x.sql"), join(root, "y.sql"));
      expect((await readRepo(root, { readme: true })).dbs).toEqual([]);
    } finally {
      await rm(outside, { recursive: true, force: true });
    }
  });

  it("knows the kind with no table list", async () => {
    await put("requirements.txt", "fastapi==0.1\npsycopg2-binary==2.9\n");
    expect((await readRepo(root, { readme: false })).dbs).toEqual([{ kind: "PostgreSQL", file: null, tables: [] }]);
  });
});
