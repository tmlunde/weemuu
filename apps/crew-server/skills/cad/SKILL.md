---
name: cad
description: Designs a physical part in code, measured as it is built, and hands in STEP, STL and pictures you have looked at.
---

# CAD

1. Read the brief and every attached file first (sketches, photos, STEP, sizes). Write down what you take from each, and what you have to assume.
2. Plan in numbers before you build: the named parameters, where the part sits (centred on the origin), each feature, and the volume and bounding box you expect after each stage.
3. With SolidCraft (solidcraft-cli on your PATH), write one script, cad/<part>/<part>.py, that builds the whole part from nothing with `import solidcraft as sc` and `with sc.session() as d:`. The script is the design: running it again gives the same part.
   - Before the first script, read SolidCraft's own guide: `solidcraft-cli skill solidcraft-modeling` and `solidcraft-cli skill solidcraft-modeling reference.md` (command shapes, plane axes, sketch ids, known traps). Don't list every command; `sc.find("<word>")` finds one.
   - Commands are `d.cmd.<group>.<name>(...)` (`d.cmd.solid.box`, `d.cmd.solid.hole`, `d.cmd.file.export`); tools are methods on the session (`d.measure()`, `d.body_topology(...)`, `d.screenshot(...)`).
   - Every size that may change is a parameter, and every position that follows one is an expression (`"w/2 - 6"`), not a plain number. Name every feature. Sketches end at dof 0.
   - Primitives (box, cylinder, hole, fillet, shell, pattern, mirror) where they do the job; a sketch only for a real profile. Fillet outside edges before you shell.
   - Save the design (`d.cmd.file.save_as(path="cad/<part>/<part>.sc")`) at the end of each stage, not only at the end: the owner may be watching each stage appear in SolidCraft.
4. Measure after each stage and compare with your numbers: a cut that leaves the volume unchanged has missed, whatever it reported. Check where holes and bosses are with `body_topology` (cylinders), not the centre of mass. Change one main parameter once, measure, and put it back, to prove the part follows it.
5. Without SolidCraft, do the same with CadQuery, and look with `look`.
6. Export into cad/<part>/ (SolidCraft writes only inside the folder you run the script from, so run it from your work folder): STEP for the workshop and STL (or 3MF) for printing with `d.cmd.file.export(path=...)`, the design with `d.cmd.file.save_as(path=".../<part>.sc")`, and screenshots with `d.screenshot(path=..., source="model", view="iso")` and `view="top"`. Read every picture yourself and fix what is wrong before you hand in.
7. Hand in with the parameters and their values, what you measured (volume, mass, bounding box), what you assumed, and what to check on the real part.
