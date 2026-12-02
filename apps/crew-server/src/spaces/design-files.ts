// Which of a repo's files are designs (onboarding's "Earlier designs", plan "Real use" (a)):
// design-tool files anywhere, and pictures, PDFs and pages in a folder named for designs.
// Pure: the paths come from connections/repo-files.ts, which skips .git, links and vendored code.
const TOOL_FILES = /\.(fig|sketch|xd|pen|penpot|afdesign|psd|ai)$/i;
const IN_DESIGN_FOLDER = /\.(png|jpe?g|svg|webp|gif|pdf|html?)$/i;
const DESIGN_FOLDER = /^(designs?|mockups?|wireframes?|figma|ux|ui-kit)$/i;

export function isDesignFile(path: string): boolean {
  const parts = path.split(/[\\/]/);
  const name = parts.at(-1) ?? "";
  if (TOOL_FILES.test(name)) return true;
  return IN_DESIGN_FOLDER.test(name) && parts.slice(0, -1).some((p) => DESIGN_FOLDER.test(p));
}

/** The design files among a repo's paths, sorted, at most `max`, and how many there were. */
export function designFiles(paths: string[], max = 200): { files: string[]; count: number } {
  const all = paths.filter(isDesignFile).sort();
  return { files: all.slice(0, max), count: all.length };
}
