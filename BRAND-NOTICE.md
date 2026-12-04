# Brand notice

The code in this repository is under the MIT License ([LICENSE.md](LICENSE.md)). The files and definitions below are not. They are weemuu brand assets: © 2025–2026 Unheardheard AS, all rights reserved. See [TRADEMARKS.md](TRADEMARKS.md).

## Brand assets (all rights reserved)

- `packages/ui/brand/` — the weemuu wordmark and lockups: `wordmark.svg`, `wordmark-domain.svg` (weemuu.lol), `lockup-horizontal.svg`, `lockup-stacked.svg`, `creature.png` (the creature they use) and every PNG in `packages/ui/brand/png/`. The wordmark is MuseoModerno (Omnibus-Type, SIL Open Font License 1.1) with our own w, drawn as outlines; the font stays under its own licence, the wordmark drawn from it is ours.
- `apps/web/public/mark.png`, `apps/web/public/mark@2x.png` — the logo mark.
- `apps/web/public/favicon.png`, `apps/web/public/apple-touch-icon.png` — the icons.
- `apps/web/public/faces/` — the rendered character stills (every PNG in it).
- `docs/readme/` — the README's pictures of the characters (`team-laugh.gif`, `cast.webp`, and the faces in the app screenshots).
- Any other render of the logo or the characters, such as the PNGs `pnpm logo` (`scripts/render-logo.ts`) and `pnpm --filter @workforce/ui brand:png` write.
- `packages/ui/src/brand.ts` — the wordmark's outlines (`WORDMARK`, `WORDMARK_DOMAIN`, `wordmark`, `wordmarkDomain`, `wordmarkInline`), the lockup rule (`LOCKUP`) and the `cast`: the characters' names, roles as written for them, blurbs, name origins and colours.
- `packages/ui/src/face.ts` — the `LOOKS` table: each named character's look (ears, eyes, tooth, cue, colour).
- `packages/ui/src/creature/stills.ts` — the `STILL_LOOKS` list of named characters.

## Code that draws the characters

The 3D drawing code — `packages/ui/src/creature/` (renderer, shader, brain, selection), `packages/ui/src/face.ts` and `scripts/render-logo.ts` — is code, under LICENSE.md. The characters it draws are not: the weemuu creature, the named cast and their looks stay brand assets as above. If you use or change the drawing code, give it your own characters.
