// Part 3's Projects and Library routes (lean spec §3), over the lean tables. Writes from an
// allowed origin only. A member or admin reads (who-may.ts) only the projects they are on: any
// other is not_found. The people on a project (lean/people.ts):
//   GET    /api/projects/:id/people            who is on it, and the team to add from (owner, admin)
//   PUT    /api/projects/:id/people/:memberId  put a member on it (owner, admin)
//   DELETE /api/projects/:id/people/:memberId  take them off (owner, admin)
// Tell Duuni how it runs (lean/architecture-note.ts), the owner's only:
//   PUT    /api/projects/:id/architecture-note {note}  the owner's words; starts the keeper's explanation (202)
import type { ServerResponse } from "node:http";
import { handled, HttpError, NEXT, objectBody, sendJson, type PlainRoute } from "../http-core.ts";
import { LibraryError, type Library } from "./library.ts";
import { MadeOfError, VIEW_KINDS, type MadeOf, type ViewKind } from "./made-of.ts";
import { ProjectError, type LeanProjects } from "./projects.ts";
import { originCheck } from "./setup-routes.ts";
import { whoOf } from "./who-may.ts";
import { ShowError, type Show } from "./show.ts";
import { ArchNoteError, type ArchitectureNote } from "./architecture-note.ts";
import { PeopleError, type LeanPeople } from "./people.ts";

const ID = "([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})";
const PROJECT = new RegExp(`^/api/projects/${ID}(?:/(access|onboarding|onboarding/retry|servers|made-of|scan|show|description|architecture-note))?$`, "i");
const PEOPLE = new RegExp(`^/api/projects/${ID}/people(?:/${ID})?$`, "i");
const LIBRARY = /^\/api\/brands\/([^/]{1,64})\/library(?:\/(read|copy-template))?$/;
const DESIGN_ITEM = /^\/api\/design-items\/([^/]{1,80})\/(picture|real|comments)$/;
const COMMENT = new RegExp(`^/api/comments/${ID}/(send-back|task)$`, "i");
const MAX_BODY = 32 * 1024;

const PROJECT_STATUS: Record<ProjectError["code"], number> = { not_found: 404, bad_input: 400, repo_taken: 409, not_github: 400, access_off: 409, would_widen: 409, conflict: 409 };
const MADE_OF_STATUS: Record<MadeOfError["code"], number> = { not_found: 404, no_view: 404, no_repo: 409, access_off: 409 };
const LIBRARY_STATUS: Record<LibraryError["code"], number> = { not_found: 404, bad_input: 400, read_only: 409, not_yet: 501 };
const SHOW_STATUS: Record<ShowError["code"], number> = { not_found: 404, busy: 409, no_lead: 409, access_off: 409 };

function failure(res: ServerResponse, e: unknown): void {
  if (e instanceof ProjectError) return sendJson(res, PROJECT_STATUS[e.code], { error: e.code, ...(e.field ? { field: e.field } : {}), ...(e.message !== e.code ? { message: e.message } : {}) });
  if (e instanceof MadeOfError) return sendJson(res, MADE_OF_STATUS[e.code], { error: e.code === "no_view" ? "view_not_found" : e.code === "not_found" ? "project_not_found" : e.code, ...(e.message !== e.code ? { message: e.message } : {}) });
  if (e instanceof LibraryError) return sendJson(res, LIBRARY_STATUS[e.code], { error: e.code, ...(e.message !== e.code ? { message: e.message } : {}) });
  if (e instanceof ShowError) return sendJson(res, SHOW_STATUS[e.code], { error: e.code });
  if (e instanceof ArchNoteError) return sendJson(res, e.code === "not_found" ? 404 : 400, { error: e.code === "not_found" ? "project_not_found" : e.code });
  if (e instanceof PeopleError) return sendJson(res, e.code === "not_found" ? 404 : 400, { error: e.code, ...(e.message !== e.code ? { message: e.message } : {}) });
  throw e;
}

export interface ProjectRouteDeps {
  projects: LeanProjects;
  /** The people on a project, and the projects someone is on (who-may.ts projectWhere). */
  people: Pick<LeanPeople, "list" | "add" | "remove" | "mayOpen">;
  madeOf: MadeOf;
  library: Library;
  show: Show;
  /** The owner's note on how it runs and the keeper's explanation; absent in tests that don't need it. */
  archNote?: ArchitectureNote;
  allowedOrigins: readonly string[];
}

export function projectRoutes(d: ProjectRouteDeps): PlainRoute[] {
  const checkOrigin = originCheck(d.allowedOrigins);
  const route: PlainRoute = (req, res, path) =>
    handled(async () => {
      const method = req.method ?? "GET";
      const only = (m: string) => {
        if (method !== m) throw new HttpError(405, "method_not_allowed");
        if (m !== "GET") checkOrigin(req);
      };
      try {
        if (path === "/api/projects") {
          if (method !== "POST") return NEXT; // The list is the shell's (GET /api/shell).
          checkOrigin(req);
          return sendJson(res, 201, await d.projects.create(await objectBody(req, MAX_BODY)));
        }
        if (path === "/api/organise") {
          if (method === "GET") return sendJson(res, 200, await d.projects.organise());
          only("POST");
          const out = await d.projects.saveOrganise(await objectBody(req, MAX_BODY));
          // A project whose repos changed is read again (Weemuu's own read, no agent).
          const rereads = [];
          for (const pid of out.rescan) {
            const r = await d.madeOf.scan(pid).then(
              () => ({ started: true, why: null }),
              (e: unknown) => ({ started: false, why: e instanceof Error ? e.message : String(e) }),
            );
            const name = (await d.projects.detail(pid).catch(() => null))?.name ?? "";
            rereads.push({ projectId: pid, name, ...r });
          }
          return sendJson(res, 200, { ...(await d.projects.organise()), ...(rereads.length ? { rereads } : {}) });
        }
        const lib = LIBRARY.exec(path);
        if (lib) {
          const brandId = decodeURIComponent(lib[1]!);
          if (!lib[2]) {
            only("GET");
            return sendJson(res, 200, await d.library.library(brandId, whoOf(req)));
          }
          only("POST");
          return sendJson(res, 200, lib[2] === "read" ? await d.library.read(brandId) : await d.library.copyTemplate(brandId));
        }
        const di = DESIGN_ITEM.exec(path);
        if (di) {
          const itemId = decodeURIComponent(di[1]!);
          if (di[2] === "picture") {
            only("GET");
            const p = await d.library.picture(itemId, whoOf(req));
            res.writeHead(200, { "content-type": p.type, "cache-control": "private, max-age=300", "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'" });
            res.end(p.bytes);
            return;
          }
          if (di[2] === "real") {
            only("POST");
            return sendJson(res, 200, await d.library.makeReal(itemId));
          }
          if (method === "GET") return sendJson(res, 200, await d.library.comments(itemId));
          only("POST");
          return sendJson(res, 201, await d.library.comment(itemId, await objectBody(req, MAX_BODY)));
        }
        const cm = COMMENT.exec(path);
        if (cm) {
          only("POST");
          return sendJson(res, 201, await d.library.commentAction(cm[1]!, cm[2] as "send-back" | "task"));
        }
        const pp = PEOPLE.exec(path);
        if (pp) {
          const id = pp[1]!.toLowerCase();
          if (!pp[2]) {
            only("GET");
            return sendJson(res, 200, await d.people.list(id, whoOf(req)));
          }
          if (method === "PUT") {
            only("PUT");
            return sendJson(res, 200, await d.people.add(id, pp[2].toLowerCase(), whoOf(req)));
          }
          only("DELETE");
          return sendJson(res, 200, await d.people.remove(id, pp[2].toLowerCase(), whoOf(req)));
        }
        const m = PROJECT.exec(path);
        if (!m) return NEXT;
        const id = m[1]!.toLowerCase();
        // A project someone isn't on is not there for them (who-may.ts projectWhere), as a hidden thread isn't.
        if (whoOf(req).role !== "owner" && !(await d.people.mayOpen(whoOf(req), id))) throw new ProjectError("not_found");
        switch (m[2]) {
          case undefined:
            if (method === "GET") {
              const p = await d.projects.detail(id);
              // Access levels and server grants are the owner's (part 8b): a member sees the project.
              return sendJson(res, 200, whoOf(req).role === "owner" ? p : { ...p, access: null, servers: [] });
            }
            only("PATCH");
            return sendJson(res, 200, await d.projects.patch(id, await objectBody(req, MAX_BODY)));
          case "access":
            if (method === "GET") return sendJson(res, 200, (await d.projects.detail(id)).access);
            only("PUT");
            return sendJson(res, 200, await d.projects.setAccess(id, await objectBody(req)));
          case "onboarding":
            only("GET");
            return sendJson(res, 200, await d.projects.onboarding(id));
          case "onboarding/retry":
            only("POST");
            return sendJson(res, 200, await d.projects.retry(id));
          case "servers":
            if (method === "GET") return sendJson(res, 200, await d.projects.servers(id));
            only("PUT");
            await d.projects.setServers(id, await objectBody(req, MAX_BODY));
            return sendJson(res, 200, await d.projects.servers(id));
          case "made-of": {
            only("GET");
            const view = new URL(req.url ?? "/", "http://localhost").searchParams.get("view") ?? "architecture";
            if (!(VIEW_KINDS as readonly string[]).includes(view)) throw new MadeOfError("no_view");
            const v = await d.madeOf.view(id, view as ViewKind);
            if (v.note && d.archNote) Object.assign(v.note, { explaining: d.archNote.busy(id), who: await d.archNote.who(id) });
            return sendJson(res, 200, v);
          }
          case "scan": {
            only("POST");
            return sendJson(res, 200, await d.madeOf.scan(id));
          }
          case "architecture-note": {
            only("PUT");
            if (!d.archNote) throw new HttpError(404, "not_found");
            return sendJson(res, 202, await d.archNote.save(id, await objectBody(req, 4 * 1024)));
          }
          case "show":
            only("GET");
            return sendJson(res, 200, await d.show.show(id));
          case "description":
            if (method === "GET") {
              await d.projects.detail(id);
              return sendJson(res, 200, await d.show.description(id));
            }
            only("POST");
            await d.show.describe(id);
            return sendJson(res, 202, await d.show.description(id));
        }
        return NEXT;
      } catch (e) {
        return failure(res, e);
      }
    });
  return [route];
}
