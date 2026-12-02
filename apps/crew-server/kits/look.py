"""look: a picture of your work, to Read before you hand it in (plan "Workshop").

    look <file> [--size 1600x1131] [--out <file.png>]

  .html .htm .svg       a screenshot, made by the See your work kit's browser
  .stl .obj .ply .step  a shaded render, made with VTK (needs the CAD kit)

It runs inside the Weemuu's own sandbox, like any of its commands: it sees only the Weemuu's
folder and has no network. Weemuu installs it with the See your work kit; LOOK_CHROME and
LOOK_HOME name the browser and the kit's folder.
"""
import os
import subprocess
import sys
import tempfile

PAGES = {".html", ".htm", ".svg"}
MODELS = {".stl", ".obj", ".ply", ".step", ".stp"}


def fail(why):
    sys.stderr.write("look: " + why + "\n")
    sys.exit(2)


def args(argv):
    if not argv or argv[0] in ("-h", "--help"):
        print(__doc__.strip())
        sys.exit(0 if argv else 2)
    path, size, out = argv[0], "1600x1131", None
    rest = argv[1:]
    while rest:
        flag = rest.pop(0)
        if flag == "--size" and rest:
            size = rest.pop(0)
        elif flag == "--out" and rest:
            out = rest.pop(0)
        else:
            fail("unknown option " + flag)
    try:
        w, h = (int(x) for x in size.lower().split("x"))
    except ValueError:
        fail("--size is WIDTHxHEIGHT, such as 1600x1131")
    if not (100 <= w <= 4000 and 100 <= h <= 4000):
        fail("--size must be between 100x100 and 4000x4000")
    path = os.path.abspath(path)
    if not os.path.isfile(path):
        fail("no such file: " + argv[0])
    ext = os.path.splitext(path)[1]
    # drum.stl → drum.stl.look.png: pictures of drum.stl and drum.step don't overwrite each other.
    out = os.path.abspath(out or path + ".look.png")
    if not out.endswith(".png"):
        fail("--out must be a .png file")
    return path, ext.lower(), w, h, out


def page(path, w, h, out):
    chrome = os.environ.get("LOOK_CHROME")
    if not chrome or not os.access(chrome, os.X_OK):
        fail("the See your work kit's browser isn't there; ask the owner to install it")
    # Its own sandbox can't nest inside the Weemuu's; the Weemuu's sandbox holds it instead.
    with tempfile.TemporaryDirectory(prefix="look-") as profile:
        r = subprocess.run(
            [chrome, "--headless", "--no-sandbox", "--disable-gpu", "--hide-scrollbars", "--no-first-run",
             "--user-data-dir=" + profile, "--window-size=%d,%d" % (w, h), "--screenshot=" + out, "file://" + path],
            stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, timeout=60)
    if r.returncode != 0 or not os.path.isfile(out):
        fail("the browser couldn't take the picture: " + r.stderr.decode("utf8", "replace").strip()[-400:])


def model(path, ext, w, h, out):
    try:
        import vtk
    except ImportError:
        fail("pictures of 3D models need the CAD kit; ask the owner to give it to this role")
    # There is no screen in a sandbox; VTK's notes about that are noise.
    vtk.vtkObject.GlobalWarningDisplayOff()
    if ext in (".step", ".stp"):
        import cadquery as cq
        stl = os.path.join(tempfile.mkdtemp(prefix="look-"), "model.stl")
        cq.exporters.export(cq.importers.importStep(path), stl, tolerance=0.05, angularTolerance=0.1)
        path, ext = stl, ".stl"
    reader = {".stl": vtk.vtkSTLReader, ".obj": vtk.vtkOBJReader, ".ply": vtk.vtkPLYReader}[ext]()
    reader.SetFileName(path)
    reader.Update()
    if reader.GetOutput().GetNumberOfPoints() == 0:
        fail("the model has no geometry")
    mapper = vtk.vtkPolyDataMapper()
    mapper.SetInputConnection(reader.GetOutputPort())
    actor = vtk.vtkActor()
    actor.SetMapper(mapper)
    actor.GetProperty().SetColor(0.62, 0.66, 0.74)
    actor.GetProperty().SetSpecular(0.2)
    ren = vtk.vtkRenderer()
    ren.AddActor(actor)
    ren.SetBackground(1, 1, 1)
    cam = ren.GetActiveCamera()
    cam.Azimuth(35)
    cam.Elevation(25)
    ren.ResetCamera()
    win = vtk.vtkRenderWindow()
    win.SetOffScreenRendering(1)
    win.AddRenderer(ren)
    win.SetSize(w, h)
    win.Render()
    grab = vtk.vtkWindowToImageFilter()
    grab.SetInput(win)
    grab.Update()
    png = vtk.vtkPNGWriter()
    png.SetFileName(out)
    png.SetInputConnection(grab.GetOutputPort())
    png.Write()


def main():
    path, ext, w, h, out = args(sys.argv[1:])
    if ext in PAGES:
        page(path, w, h, out)
    elif ext in MODELS:
        model(path, ext, w, h, out)
    else:
        fail("look shows " + ", ".join(sorted(PAGES | MODELS)) + " files")
    print(out)


if __name__ == "__main__":
    main()
