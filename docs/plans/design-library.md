# Design library: the prototype's page, a default template, read from the repo, Weemuu as the default project

Plan for branch `feat/design-library` (from main at 91079c6). Why: the first design library did not match the clickable prototype. Build the pages from the prototype, and apply it to weemuu itself, added as a default project on a fresh install.

**The spec is the design library in the prototype's upper-left artboard (WeemuuApp.dc.html, Photon as the example), exactly as drawn**: layout, sections, states and wording. One exception: wherever it draws a flat Weemuu face, the app shows the 3D WebGL creature (`face()` from `packages/ui`). Nothing else on the canvas is in scope, and LibPreview counts only as far as that artboard uses it. The artboard's Photon colours, paths and record names are stand-ins. Its line "Stand-in content … Values in [brackets] are not known yet" belongs to the prototype only and is not built.

## 1. The prototype's design library

**Where it lives.** The sidebar has one **Design library** row (a 2×2 squares icon) at the end of each brand group's projects, for example Projects › Photon › Design library. That row opens the brand's library. A project's library is the **Design library** tab of **Made of** (tabs Architecture · Design library). The page header has a crumb (the brand, which opens the brand's library), the title, and on the right one action: **Present**, which becomes **Done presenting** while presenting.

**Head.** An h2 (22 px): "Photon design library" or "Photon Map design library". Below it one line:
- brand: "The look every Photon project starts from: logo and marks, colour, type, icons, voice and components. Projects inherit all of it and only add or override."
- project: "Everything Map looks like: Photon's library, plus what Map adds or overrides. Click anything to copy it, download it, or see where it lives in the repo."

Then the keeper line: a 16 px face, "Feeni keeps it in step with the code after each merge · last synced after PR #n · date". **Download all** is a secondary pill at the right, and saves `<id>-design-library.zip`.

**Scope (project only).** A two-way radio, **Everything** or **Only Map's own**, followed by a legend of three chips:
- "from Photon": grey chip, *inherited, as it is*
- "Map only": dark chip, *added here*
- "Map overrides": outlined chip, *replaces a Photon item here*

**Section tabs.** Overview, Logo, Colour, Type, Icons, Voice, Components, and on a project also Screens. Every tab except Overview shows a count, and a tab with 0 still shows. A brand never has Screens.

**Overview**, a single white card that is clean enough for a tech review:
- the logo preview (300 px column), next to a mono kicker ("Photon · brand" or "Map · builds on Photon"), a 28 px title and a lead sentence
- **Colour**: up to 6 swatches, each with its name, "11.4:1 on white" and its chip (on a brand: "Overridden in Map")
- **Type**, 2 samples, and **Components**, 2 previews, side by side
- 3 facts. Brand: In the library *n items in 6 sections*, Lives in *repo:path/*, Kept by *Feeni, after each merge*. Project: From Photon *n*, Map adds *n*, Map overrides *n*.
- brand only: **Projects that build on it**, one row per project: name, "adds 4 · overrides 1" or "uses it as it is", "Open ›"
- **Changes in flight**: a blue dot, the record id, its title and its state

**A section.** A grid of cards, with a column count per section: logo 2, colour 3, type 1, icons 6, voice 2, components 1, screens 3. Each card has, in order:
1. the preview
2. the name (the button that picks the card) and its value in mono
3. a note
4. contrast (colours): "On white 11.4:1, AAA text · on Ink 13.9:1"
5. its chip, plus "PMAP-4 in flight" when a change is running
6. the path in mono, `repo:path`

A project lists the brand's items in brand order, puts each override right after the item it replaces, and puts its own additions last. An empty section reads "Map adds nothing here; it uses Photon's as it is."

**Selection.** Nothing is picked at first. Clicking a card toggles it, adds a 2 px ink ring and opens a 320 px right panel (not in Overview or Present). The panel has:
- the name and a close ×
- a big preview
- the chip, then the note as *why*
- **Value**, with contrast and "States: …"
- **Where it lives**: the path and **Copy path**
- **Who keeps it**: a 24 px face, "Feeni, after each merge that touches it"
- **Record**: the change in flight with **Open PMAP-4**, or "No change in flight." with **Ask for a change** (this opens Ask prefilled with "Ask Feeni to change Darkroom in the Photon library: ")
- an action row, depending on the item: **Copy #0B3D5C** (primary) for a colour, **SVG** and **PNG** for logos and icons, **Copy the import** for a component, **Copy** for type and voice, **PNG** for a screen

**Present.** The head, scope and tabs go away. Only the overview card is left, on a darker ground (#F3F5F2). No panel.

**Empty states** (the shared empty slide: face, title, body, primary and secondary):
- brand: "Photon has no design library yet." / "Feeni can draft one from the repo: the logo, colours, type, icons and components the code already uses, each with its file. Every Photon project then builds on it." / **Ask Feeni to draft it** (opens Ask prefilled) · **See Photon's library**
- project: "X has no design library of its own yet." / "It uses Photon's library as it is. Feeni can draft one …" / **Ask Feeni to draft it** · **Open Photon's library**

**Data the artboard implies.** One item has: `sec`, a stable `id`, `name`, a preview `kind` with its parameters (`hex`, `sample`/`tSize`/`tWeight`/`mono`/`halo`, `icon` path, `doLine`/`dontLine`, `states`), `val`, `note`, `path` (`repo:file`), `dl`, `src` (brand / adds / over), `overId` (the item it overrides), and `rec` (a task in flight). A library has `synced` and a keeper. Contrast is computed on the page, never stored.

**Preview kinds.** These are generic and work for any project, so the template draws them:
- swatch and ramp
- logo, logo reversed, mark and favicon
- type, icon, voice, screen
- the four component kinds the artboard uses for Photon's brand: button (Primary · Secondary · Quiet), input, card and chip (states)

These are Photon's own and are examples only: map pin and cluster, site card, album marker, layer toggle, clip player. **The template never hard-codes a project's own component.** It draws one from Weemuu's render of the real component (a picture, from the see kit or a hand-in). Without a render it shows its states as a strip, which is what our page already does.

## 2. What we built, and the gap

We built: migrations 019, 060 and 084, the `view_item` rows (brand_id or project_id, section, overrides, unknown, design_ref), `spaces/library-asks.ts` (asks for values and hand-ins landing as screens), `comments.ts` (L3), `landing.ts`, and on the web `library-view.ts` / `library-page.ts` / `library.css`, `library.html?brand=` and `project.html?view=designs`. There is also a separate Weemuu showcase, `template.html`, built from `packages/shared/template-library.ts`.

| Prototype | Today | Gap |
|---|---|---|
| Present and Download all in view | Both hidden in a ⋯ menu; Present opens a full-screen dialog | Present becomes the header action and an in-page mode; Download all becomes a pill; the file is a zip of the files and a JSON |
| Head line and keeper line "…after each merge · last synced after PR #" | "Kept by X · checked …" | Proto wording; "synced" comes from the last read or refresh and the merge it followed |
| Everything / Only X's own radio and 3-chip legend | One toggle pill, no legend | Build the radio and the legend |
| All tabs, with counts including 0 | Empty sections hidden (`tabs()`) | Show all; Screens only on a project |
| Overview card: logo and kicker, 6 swatches with chips, type and components, 3 facts, builders, in flight | Logo, swatches, one type sample, a count line; builders outside the card | Rebuild to the proto layout |
| Grid with per-section columns; card shows value, note, contrast, chip, in-flight, path | Card: preview, title, short meta | Rebuild the card |
| Nothing picked; panel only on a pick | First item always picked, panel always shown | Toggle the pick |
| Panel sections: Value, Where it lives, Who keeps it, Record, actions | Rows and links, Approve, comments | Match the order and labels; Approve and comments: decision 1 |
| Previews: logo kinds, type at size and weight, icon SVG, button, input, card and chip | Swatch, picture, type from `about`, voice, a states strip, the section name | New preview module |
| Contrast grades "large text and marks only", "decor only, never text" | "large text only", "not for text" | Use the proto words |
| Proto empty states, Ask prefilled | Draft buttons that start a refresh straight away, plus a "See Weemuu's library" link | Proto wording; secondary goes to the brand's library or Weemuu's |
| A library with content from day one | Empty until a keeper's paid run reports; "Start from Weemuu's library" is a paid agent run that copies a constant | Read from the repo (section 4) and a free template copy |
| One stable id per item | `item_kind` is the "one real" slot (`view_item_one_real_*`), so two real colours of one kind retire each other | Each library item gets its own slot (`colour-darkroom`) |
| Structured preview data | Everything in `facts` labels | A `preview` jsonb (section 3) |

Also: `PROGRESS-library.md` (a scratch file) was committed to main. Delete it in step 1.

## 3. The template: what every library has

These sections are always present, in this order: **Overview, Logo, Colour, Type, Icons, Voice, Components**, plus **Screens** on a project.

| Section | What it holds | Empty |
|---|---|---|
| Logo | logo, logo reversed, mark, favicon (picture plus path) | "No logo yet." with Ask |
| Colour | swatches and ramps: name, hex, what it's for, path | "No colours yet." |
| Type | a role (display, text, numbers) with font, weight, sizes and a sample line | "No type yet." |
| Icons | SVG icons at 24 px, with path | "No icons yet." |
| Voice | rules as Say and Not lines | "No voice rules yet. Feeni can write them from the app's own words." |
| Components | generic kinds drawn live; the project's own drawn from Weemuu's render or as a states strip; states, path, import | "No components yet." |
| Screens (project) | hand-ins (L1) and read screens | the existing L1 copy |

When a whole section is empty the overview leaves it out. In a section, the empty line is followed by **Ask for a change**. On a project, the inherit line from section 1 is used instead.

**Inheritance stays as built**: brand, then project. A project item with `overrides` sits next to the brand item it replaces. Projects never inherit Weemuu's own look; they can copy it (decision 4).

**Data, migration 085**:
- `view_item.preview jsonb`: `{kind, …params}`, with the kind checked against the list in section 1
- `view_item.origin`: `read` | `template` | `keeper` | `owner`
- `source_key` allowed on brand rows, so template rows update in place
- for library rows, `item_kind` holds the slot, so a colour's "real" only retires the earlier version of itself

`library-view.ts` reads `preview` first and falls back to `facts`, so items written before 085 still draw.

## 4. Create from what is there (first import)

**Read by Weemuu, deterministic and free**, in a new `apps/crew-server/src/spaces/design-read.ts`. It is pure over the file list from `project-servers.ts repoFiles` and follows the limits of `architecture.ts`: no symlinks, no `node_modules` or build folders, a file cap and a byte cap, `partial` when it stops early.
- **Colour**: CSS custom properties with a colour value in `:root` (or `[data-theme]`) in `*.css`, `*.scss` and `*.vue` style blocks; `colors` in token JSON (`tokens.json`, `design-tokens*.json`, `theme*.json`, Style Dictionary layouts); a Tailwind config's `theme.colors` and `theme.extend.colors`, only when it is a plain object literal read as text. **Nothing is ever executed.** Name = the variable or key, value = hex (rgb and hsl converted), path = file:line.
- **Type**: `font-family` in `@font-face` and on `body` / `h1` / `:root` vars; `@fontsource/*` and `@fontsource-variable/*` in package.json; Google Fonts links in `*.html`; Tailwind `fontFamily`.
- **Logo**: `logo*.svg` / `.png`, `favicon.*`, `apple-touch-icon*`, `mark*`, `icon.svg` in `public/`, `static/`, `assets/` and `brand/`. Pictures are stored through the existing item-picture path (`setPicture`, size cap); SVG is shown as `<img>` only, never inlined.
- **Icons**: `*.svg` in folders named `icons?`, up to 60. The 24 px preview is the file as an image.
- **Components**: names and paths only, from files in `components/`, `ui/` and `src/ui/`, up to 40. Previews are filled in later.

**Needs a Weemuu run**: voice, what each colour is for, component states and renders, screens. That is the designs keeper's refresh, which already exists.

**Hook.** In `connections/onboarding.ts`, the `scan` step calls `spaces.readDesign(company, project)` for each cloned repo, right after `spaces.scan`. It uses the same step and the same Retry, so no new step id. Items are written with `origin: read`, `source_key` `read:<repo>:<file>#<name>`, and state real (decision 2). A later re-read updates them and retires the ones that are gone, as the architecture scan does. The owner also gets **Read the repo again** on the library (owner route, `checkOrigin`).

**Costs and safety.** The read is read-only, runs no agent and costs $0. The keeper's refresh already starts only after the owner's **read** yes in onboarding (`startJobs` checks `readAllowed`). It is a one-step plan under `DEFAULT_REFRESH_CAP_USD` ($1) and goes through the gate. Nothing about who spends changes. The refresh brief (`views.ts refresh`) gains one line: "Weemuu already read these items from the repo; fill voice, what each is for, component states and screens; don't re-report them." That is prompt text, not a tool change. Agents still can't write rows that have a `source_key` (report_view refuses them), so the keeper can't overwrite a value read from the repo. It proposes an override draft instead.

## 5. Weemuu, the default project

**What it is.** A brand `weemuu` (name "Weemuu", shared = `TEMPLATE_LIBRARY.tagline`) and a project `weemuu` ("Weemuu", about "Weemuu's own look, the library every new project can start from", **no repo**). The library rows are brand rows with `origin: template`, built from `packages/shared/template-library.ts`, which grows into the full item list and stays the one source:
- **Logo**: "The Weemuu", shown as the live 3D creature (`face()`, preview kind `creature`), plus the PNG mark, favicon and apple-touch-icon from `apps/web/public` (rendered by `pnpm logo`, commit dbe5ca4) for SVG/PNG download. The wordmark is text in Atkinson. No flat drawings.
- **Colour**: the `palette` tokens (Spruce, Slate, Lichen, Sidebar, Panel, Hairline, Your turn, OK, Danger). The existing test keeps them equal to `tokens.ts`.
- **Type**: Atkinson Hyperlegible Next, Atkinson Hyperlegible Mono, Shantell Sans (the hand), sizes 28/17/15/13.
- **Icons**: the line icons in `nav.ts ICONS`, moved to `packages/ui` so the template can name them.
- **Voice**: the template's Say / Not lines.
- **Components**: drawn live from `packages/ui/src/components.ts` (button, actionPill, iconButton, kbd, pill, avatar, card), with path and import.
- **Screens**: none; it has no repo.

**Creatures: a section only Weemuu's library has**, between Logo and Colour. The spec is the "Weemuu Creatures" page (scratchpad `proto/weemuu-creatures.html`). Everything is drawn with our real `face()` and `packages/ui/src/creature/`. The page's own shader is never copied. The section holds:
- the brand Weemuu (yellow #FFD60A) as the hero
- the cast as cards: name, role, colour and coat, from `brand.ts cast` (8 roles today; the page shows Duuni, Feeni, Formi and Kooti)
- the states as a chip row on one live face
- gaze, poke and squish on the live hero (renderer.ts already does pointer gaze and poke)
- the reduced-motion still poses
- a team row
- the baked sprites at 16, 24, 32 and 48 px, with the small-size rule "bigger eyes and pupils, a thicker mouth and no fuzz, so they still read" (`select.ts smallness`)
- the no-WebGL still
- two usage mocks, sidebar and chat, built from the real `nav` and chat parts

Each card has a path, `packages/ui/src/face.ts` or `creature/…`, and **Copy the import**. The items are template rows with preview kind `creature` and params `{who, state, size}`.

Gaps against our face, to fix in step 4b:
- **surprised** exists in `brain.ts` (`CreatureState`) but not in `FaceState`, so `face()` can't show it. Add it to `FaceState`, `FACE_STATES` and `CREATURE_STATE`.
- `asleep` is ours and isn't on the page. Keep it and show it as an eighth state.
- the needs-you yellow dot: check that `face()` draws it and add it if not.
- **the no-WebGL fallback is the SVG face (`data-face-impl="svg-v1"`)**, a flat drawing, against "only the 3D creatures". Replace it with baked PNG stills of each cast member in idle, rendered by `pnpm logo` (`scripts/render-logo.ts`). That changes `face.ts` (shared: works alone on the web side) and needs `pnpm a11y`.

**When it is made.** `apps/crew-server/src/spaces/defaults.ts` exports `createDefaults({ pool, spaces })` with an `ensureWeemuu(companyId)`. It is called in `main.ts` inside `if (config.companyId)`, after `wireSpaces`, before serving. On a fresh install, setup creates the company, crew-server restarts with exit 75 (`first-run.ts companySaved`), and the next start creates the project. `scripts/install.sh` does not change.

**Idempotent**:
- one transaction
- `INSERT … ON CONFLICT DO NOTHING` for the brand and project
- template rows upserted by `source_key` `template:<slot>`, and updated only when the template's hash changes and the row hasn't been changed by the owner
- a marker `defaults.weemuu = {hash, at}` in the instance settings (`instance.ts`), so a project the owner deleted isn't made again
- on the live server (photon.example.com), the first start after the update adds the project once; restarts add nothing

If a project `weemuu` already exists, Weemuu reuses it (decision 3). The library's preview routes run through a project (`pictureProject`). For a brand with no repo that project is `weemuu`, and it serves only stored pictures.

`template.html` becomes a redirect to `library.html?brand=weemuu` (decision 5). **Start from Weemuu's library** stops being an agent run: it copies the template rows onto the project as its own items, free and instant.

## 6. Later, not now: "create a component, a logo, a colour scheme"

Nothing is built for this now, but the data model leaves room for it:
- `origin: keeper` for what a Weemuu makes
- `overrides` for "a new colour scheme for Map"
- `preview` for showing it
- `task_ids` for the Record panel's "in flight"

The way in is the panel's **Ask for a change** and the empty states' prefilled Ask, which turn into a task for the designs keeper. Its hand-in lands as draft items (`design_ref`, as L1 does for screens) for the owner's Approve. "Create a logo" adds a picture to a draft logo item. Previews never need markup from an agent, because each kind is a few safe parameters.

## 7. Build steps, in order

Each step is committed once `pnpm check:fast` passes. Each step names its CHANGES.md recipe, and the recipes run in the order Data → Backend → API → Front end → Design.

1. **Data.** Migration `085_library_items.sql` (preview, origin, brand source_key, slot rule). Store changes in `spaces/core.ts` (`ItemRow`, `itemsOf`) and `library.db.test.ts`: two real colours on one brand both stay real; the preview kind is checked. Delete `PROGRESS-library.md`. *Check:* `pnpm vt apps/crew-server/src/spaces`.
2. **Backend: read the repo.** `spaces/design-read.ts` with `design-read.test.ts` (fixture trees: CSS vars, token JSON, Tailwind literal, a Tailwind file with code skipped, fonts, logos, icons, caps and partial, symlink skipped). `readDesign` in `views.ts`. *Check:* `pnpm vt`; a fixture repo gives the items you'd expect.
3. **Backend: onboarding hook.** `onboarding.ts` scan step and the refresh brief line. `onboarding.db.test.ts`: the import creates library items with no plan and $0; a retry gives no duplicates. *Check:* `pnpm vt apps/crew-server/src/connections`.
4. **Backend: the Weemuu default.** Extend `packages/shared/template-library.ts`; add `spaces/defaults.ts` with `defaults.db.test.ts` (fresh, second start, template change, owner-deleted, existing `weemuu` project); call it in `main.ts`; move the icons to `packages/ui`. *Check:* `pnpm vt`, then `pnpm smoke` on an isolated stack (ports 3290/3190). The default project shows once.
4b. **Design: Creatures.** Recipe Design 2: add `surprised` to `face.ts` FaceState; draw the needs-you dot; replace the SVG fallback with baked PNG stills from `pnpm logo`; add the `creature` preview kind; add the Creatures template rows. Tests: `packages/ui` face and select tests; the stills exist. *Check:* `pnpm vt packages/ui`, `pnpm a11y`, and look at every state live and with reduced motion.
5. **API.** Views return `preview`, `origin` and `syncedAfter`. Add `POST /api/projects/:id/views/designs/read` and change `…/refresh {from:"weemuu"}` into the free copy; tests in `library-routes.test.ts`. Mirror the `isBrandLibrary` guard and the e2e fixtures. *Check:* `pnpm vt` on both, then `pnpm smoke`.
6. **Front end.** Rebuild `library-view.ts` (tabs with 0, order, chips, overview facts, panel model, contrast words, empty texts, Present) with tests. Add `library-preview.ts` for the kinds. Rebuild `library-page.ts` to section 1. Move Present into the header action (`nav.ts` setTitle action, `project.ts`). Turn `template.html` into a redirect. Update `e2e/library.e2e.ts` with live-shaped fixtures: a Photon-like brand with two projects, an override, an in-flight task, an empty section, an empty brand, the Weemuu default, and a failed load. *Check:* `pnpm vt apps/web`, the e2e at desktop and phone.
7. **Design.** Rewrite `library.css` against the proto measures using tokens only (no hex in page CSS). At phone width the grid drops to 1–2 columns and the panel stacks under the cards, as it does today (`STACKED`). *Check:* `pnpm a11y`, and look at the page.
8. **We test it ourselves.** On the isolated stack: import a throwaway repo with CSS vars and a logo, open Photon-shaped data, open Weemuu. Screenshots at 1280 and 390 of every tab, a pick, Present, the empty states, and the Weemuu library with the live creature, compared side by side with the artboard. Then `pnpm check`, `pnpm a11y`, `pnpm smoke`, `pnpm safety`, and one push to a draft PR.
9. **Owner tests**, then `gh pr ready` once, then merge.

**Safety.** None of steps 1–7 changes the gate, flow, budgets, watchdog, access or which agent gets which tool. The refresh brief line in step 3 is prompt text. Two parts need the owner's yes before merge, each in its own small commit:
- (a) giving `report_view` a `preview` field (packages/agent-tools `mcp.ts`, recipe "Agent tool", `pnpm safety`). Optional; it can wait.
- (b) a free re-read after each merge (decision 6), because it hooks into the ship/merge path.

## 8. Decisions for the owner

1. **Approve and comments in the panel.** Neither is in the artboard, and both work today. *I recommend keeping them*: Approve inside **Record** when the item is a draft, and Comments folded under the action row, shown only when there is something.
2. **Items read from the repo count as real, with no Approve.** *I recommend yes*: they describe merged code. Anything a Weemuu proposes stays a draft.
3. **The live server already has a Weemuu project.** *I recommend reusing it*: add brand Weemuu, put the project under it if it has no brand, and never make a second one.
4. **New projects don't inherit Weemuu's look.** *I recommend that they don't*. "Start from Weemuu's library" makes a free copy instead.
5. **`template.html`.** *I recommend* redirecting it to the Weemuu library and keeping the data.
6. **"Last synced after PR #".** *I recommend* a free re-read from the repo after each merge (your yes, own commit), with no automatic paid keeper run.
7. **The no-WebGL fallback becomes baked PNG stills, not the SVG face.** *I recommend yes*, so no flat drawing is left anywhere.

**Decisions: yes to all seven, as recommended.**
1. Keep Approve (inside Record, for drafts) and Comments (folded, shown only when there are some).
2. Items read from the repo count as real without Approve; Weemuu proposals stay drafts.
3. Reuse an existing `weemuu` project and put it under the Weemuu brand; never a second.
4. New projects don't inherit Weemuu's look; they can copy it free with "Start from Weemuu's library".
5. `template.html` redirects to the Weemuu library.
6. A free re-read from the repo after each merge, no paid keeper run. It touches the merge step, so it goes in its own `safety:` commit.
7. Baked PNG stills of the creatures replace the flat SVG fallback.
