"""look: pictures of your work, to Read before you hand it in (plan "Workshop", stuck-work §12).

    look <file | folder | http(s)://address> [options]

  .html .htm .svg       a page: its folder is served on this machine, so its links and calls work
  a folder              a built app (its index.html): served the way a web host does, every path
                        without a file gets index.html
  http(s)://address     a page already running, such as your dev server or a test site
  .stl .obj .ply .step  a shaded render, made with VTK (needs the CAD kit)

Pages are pictured by the See your work kit's browser:
  --phone               a phone: 390x844, touch, a phone's browser (else --size, 1600x1131)
  --size WxH            the window, such as 1440x900 for a big screen
  --click "text"        tap the first thing on screen showing this text, then take the next
                        picture; give it again for each tap, in order
  --wait ms             wait after the page loads and after each tap (2000)
  --pass host           the page's GET calls to this host (such as api.example.com) go out from
                        here with CORS allowed, so a page served here shows real data; give it for
                        each host. Never cookies or keys, and nothing but GET.
  --at lat,lon          where the page's geolocation says you are
  --text                print the page's text after each picture
  --out file.png        the first picture; later ones are file-2.png, file-3.png ...

It prints each picture's path, and what the page reported as broken: failed calls, script errors.
It runs as you do: inside a sandbox it has no network, so --pass and outside addresses fail there.
LOOK_CHROME names the kit's browser.
"""
import base64
import http.server
import json
import os
import re
import select
import socketserver
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

PAGES = {".html", ".htm", ".svg"}
MODELS = {".stl", ".obj", ".ply", ".step", ".stp"}
PHONE = (390, 844)
PHONE_AGENT = ("Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) "
               "Chrome/130.0.0.0 Mobile Safari/537.36")
HOST = re.compile(r"^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*(:\d{1,5})?$")
# Headers a passed call never carries out of here: the page's sign-in stays on the page.
DROPPED = {"cookie", "authorization", "proxy-authorization", "host", "origin", "referer"}
TOTAL_S = 180


def fail(why):
    sys.stderr.write("look: " + why + "\n")
    sys.exit(2)


class Args:
    pass


def args(argv):
    if not argv or argv[0] in ("-h", "--help"):
        print(__doc__.strip())
        sys.exit(0 if argv else 2)
    a = Args()
    a.target, a.size, a.out, a.phone = argv[0], None, None, False
    a.clicks, a.passes, a.wait, a.at, a.text = [], [], 2000, None, False
    rest = argv[1:]
    while rest:
        flag = rest.pop(0)
        if flag == "--phone":
            a.phone = True
        elif flag == "--text":
            a.text = True
        elif flag in ("--size", "--out", "--click", "--wait", "--pass", "--at") and rest:
            v = rest.pop(0)
            if flag == "--size":
                a.size = v
            elif flag == "--out":
                a.out = v
            elif flag == "--click":
                if not v.strip() or len(v) > 200:
                    fail("--click takes the text to tap, up to 200 characters")
                a.clicks.append(v.strip())
            elif flag == "--wait":
                if not v.isdigit() or not (0 <= int(v) <= 30000):
                    fail("--wait is milliseconds, 0 to 30000")
                a.wait = int(v)
            elif flag == "--pass":
                host = v.lower().strip()
                if not HOST.match(host):
                    fail("--pass takes a host, such as api.example.com")
                a.passes.append(host)
            else:
                try:
                    lat, lon = (float(x) for x in v.split(","))
                except ValueError:
                    fail("--at is lat,lon, such as 60.39,5.32")
                if not (-90 <= lat <= 90 and -180 <= lon <= 180):
                    fail("--at is lat,lon, such as 60.39,5.32")
                a.at = (lat, lon)
        else:
            fail("unknown option " + flag)
    if len(a.clicks) > 20:
        fail("at most 20 taps")
    if a.phone and a.size:
        fail("--phone or --size, not both")
    w, h = PHONE if a.phone else (1600, 1131)
    if a.size:
        try:
            w, h = (int(x) for x in a.size.lower().split("x"))
        except ValueError:
            fail("--size is WIDTHxHEIGHT, such as 1600x1131")
    if not (100 <= w <= 4000 and 100 <= h <= 4000):
        fail("--size must be between 100x100 and 4000x4000")
    a.w, a.h = w, h
    a.url = a.target if re.match(r"^https?://", a.target) else None
    if a.url:
        a.path, a.ext = None, ""
        default = os.path.abspath("look.png")
    else:
        a.path = os.path.abspath(a.target)
        if os.path.isdir(a.path):
            if not os.path.isfile(os.path.join(a.path, "index.html")):
                fail("the folder has no index.html: " + a.target)
            a.ext = "/"
            default = a.path.rstrip("/") + ".look.png"
        elif os.path.isfile(a.path):
            a.ext = os.path.splitext(a.path)[1].lower()
            # drum.stl → drum.stl.look.png: pictures of drum.stl and drum.step don't overwrite each other.
            default = a.path + ".look.png"
        else:
            fail("no such file: " + a.target)
        if a.ext not in PAGES and a.ext not in MODELS and a.ext != "/":
            fail("look shows " + ", ".join(sorted(PAGES | MODELS)) + " files, a folder with index.html, or an http(s) address")
    a.out = os.path.abspath(a.out or default)
    if not a.out.endswith(".png"):
        fail("--out must be a .png file")
    page_only = a.clicks or a.passes or a.phone or a.at or a.text
    if a.ext in MODELS and page_only:
        fail("--phone, --click, --pass, --at and --text are for pages")
    return a


def nth(out, i):
    return out if i == 0 else out[:-4] + "-%d.png" % (i + 1)


# A folder served as a web host serves it: a path with no file gets index.html (an app's routes).
def serve(root, spa):
    class Handler(http.server.SimpleHTTPRequestHandler):
        def __init__(self, *x, **k):
            super().__init__(*x, directory=root, **k)

        def translate_path(self, path):
            p = super().translate_path(path)
            if spa and not os.path.exists(p):
                return os.path.join(root, "index.html")
            return p

        def end_headers(self):
            self.send_header("Cache-Control", "no-store")
            super().end_headers()

        def log_message(self, *x):
            pass

    class Server(socketserver.ThreadingMixIn, http.server.HTTPServer):
        daemon_threads = True

    s = Server(("127.0.0.1", 0), Handler)
    threading.Thread(target=s.serve_forever, daemon=True).start()
    return s, "http://127.0.0.1:%d" % s.server_address[1]


class Browser:
    """The kit's browser over its DevTools pipe (fd 3 in, fd 4 out): no packages needed."""

    def __init__(self, chrome, profile):
        to_r, self.to_w = os.pipe()
        self.from_r, from_w = os.pipe()

        def fds():
            os.dup2(to_r, 3)
            os.dup2(from_w, 4)

        self.proc = subprocess.Popen(
            [chrome, "--headless", "--no-sandbox", "--hide-scrollbars", "--no-first-run", "--mute-audio",
             "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--remote-debugging-pipe",
             "--user-data-dir=" + profile, "about:blank"],
            stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
            preexec_fn=fds, pass_fds=(3, 4))
        os.close(to_r)
        os.close(from_w)
        self.buf = b""
        self.n = 0
        self.session = None
        self.on_event = lambda m: None

    def write(self, method, params=None, session=True):
        self.n += 1
        msg = {"id": self.n, "method": method, "params": params or {}}
        if session and self.session:
            msg["sessionId"] = self.session
        os.write(self.to_w, json.dumps(msg).encode() + b"\0")
        return self.n

    def read(self, timeout):
        while b"\0" not in self.buf:
            r, _, _ = select.select([self.from_r], [], [], max(0.0, timeout))
            if not r:
                return None
            chunk = os.read(self.from_r, 1 << 20)
            if not chunk:
                fail("the browser closed")
            self.buf += chunk
        raw, self.buf = self.buf.split(b"\0", 1)
        return json.loads(raw)

    def call(self, method, params=None, session=True, timeout=30):
        want = self.write(method, params, session)
        end = time.time() + timeout
        while True:
            m = self.read(end - time.time())
            if m is None:
                fail("the browser didn't answer " + method)
            if m.get("id") == want:
                if "error" in m:
                    fail("the browser refused %s: %s" % (method, m["error"].get("message", "")))
                return m.get("result", {})
            if "method" in m:
                self.on_event(m)

    def pump(self, seconds):
        end = time.time() + seconds
        while time.time() < end:
            m = self.read(end - time.time())
            if m and "method" in m:
                self.on_event(m)

    def close(self):
        try:
            self.write("Browser.close", session=False)
            self.proc.wait(timeout=5)
        except Exception:
            self.proc.kill()


def passed(b, ev, hosts, said):
    """A paused call: a passed host's GET goes out from here, with CORS allowed; anything else is refused."""
    p = ev["params"]
    req = p["request"]
    rid = p["requestId"]
    host = urllib.parse.urlsplit(req["url"]).netloc.lower()
    cors = [{"name": "Access-Control-Allow-Origin", "value": "*"},
            {"name": "Access-Control-Allow-Headers", "value": "*"},
            {"name": "Access-Control-Allow-Methods", "value": "GET"}]
    if host not in hosts:
        return b.write("Fetch.continueRequest", {"requestId": rid})
    if req["method"] == "OPTIONS":
        return b.write("Fetch.fulfillRequest", {"requestId": rid, "responseCode": 204, "responseHeaders": cors})
    if req["method"] != "GET":
        said.append("not passed (only GET goes out): %s %s" % (req["method"], req["url"][:200]))
        return b.write("Fetch.failRequest", {"requestId": rid, "errorReason": "BlockedByClient"})
    headers = {k: v for k, v in req.get("headers", {}).items() if k.lower() not in DROPPED}
    try:
        with urllib.request.urlopen(urllib.request.Request(req["url"], headers=headers), timeout=20) as r:
            code, got, body = r.status, r.getheaders(), r.read(20 << 20)
    except urllib.error.HTTPError as e:
        code, got, body = e.code, e.headers.items(), e.read(1 << 20)
    except Exception as e:
        said.append("passed call failed: %s (%s)" % (req["url"][:200], str(e)[:120]))
        return b.write("Fetch.failRequest", {"requestId": rid, "errorReason": "ConnectionFailed"})
    keep = [{"name": k, "value": v} for k, v in got if not k.lower().startswith("access-control-")
            and k.lower() not in ("content-encoding", "content-length", "transfer-encoding", "set-cookie")]
    b.write("Fetch.fulfillRequest", {"requestId": rid, "responseCode": code, "responseHeaders": keep + cors,
                                     "body": base64.b64encode(body).decode()})


# The smallest thing on screen whose text is the asked text (else contains it), as a point to tap.
FIND = r"""(want) => {
  const norm = (s) => (s || "").replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/\s+/g, " ").trim().toLowerCase();
  const w = norm(want);
  const seen = (el) => { const r = el.getBoundingClientRect(); const st = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && st.visibility !== "hidden" && st.display !== "none" && Number(st.opacity) > 0.05; };
  let best = null, score = Infinity;
  for (const el of document.querySelectorAll("body *")) {
    const t = norm(el.innerText || el.getAttribute("aria-label") || el.getAttribute("title") || el.value);
    if (!t || !t.includes(w) || !seen(el)) continue;
    const s = (t === w ? 0 : 1e6) + t.length;
    if (s < score) { score = s; best = el; }
  }
  if (!best) return null;
  best.scrollIntoView({ block: "center", inline: "center" });
  const r = best.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2, tag: best.tagName.toLowerCase() };
}"""


def evaluate(b, fn, arg):
    r = b.call("Runtime.evaluate", {"expression": "(%s)(%s)" % (fn, json.dumps(arg)), "returnByValue": True, "awaitPromise": True})
    return r.get("result", {}).get("value")


def page(a):
    chrome = os.environ.get("LOOK_CHROME")
    if not chrome or not os.access(chrome, os.X_OK):
        fail("the See your work kit's browser isn't there; ask the owner to install it")
    server = None
    if a.url:
        url = a.url
    elif a.ext == "/":
        server, base = serve(a.path, True)
        url = base + "/"
    else:
        server, base = serve(os.path.dirname(a.path), False)
        url = base + "/" + urllib.parse.quote(os.path.basename(a.path))
    said = []
    hosts = set(a.passes)
    started = time.time()
    # Its own sandbox can't nest inside the Weemuu's; the Weemuu's sandbox holds it instead.
    with tempfile.TemporaryDirectory(prefix="look-") as profile:
        b = Browser(chrome, profile)
        try:
            def on_event(m):
                meth, p = m["method"], m.get("params", {})
                if meth == "Fetch.requestPaused":
                    passed(b, m, hosts, said)
                elif meth == "Runtime.exceptionThrown":
                    d = p.get("exceptionDetails", {})
                    said.append("script error: " + (d.get("exception", {}).get("description") or d.get("text", ""))[:300])
                # A call look refused is said once, by passed(), not again as the browser's line.
                elif meth == "Log.entryAdded" and p.get("entry", {}).get("level") == "error" and "ERR_BLOCKED_BY_CLIENT" not in p["entry"].get("text", ""):
                    said.append(p["entry"].get("text", "")[:300])
                elif meth == "Runtime.consoleAPICalled" and p.get("type") == "error":
                    said.append("console: " + " ".join(str(x.get("value", x.get("description", ""))) for x in p.get("args", []))[:300])

            b.on_event = on_event
            target = b.call("Target.createTarget", {"url": "about:blank"}, session=False)["targetId"]
            b.session = b.call("Target.attachToTarget", {"targetId": target, "flatten": True}, session=False)["sessionId"]
            for m in ("Page.enable", "Runtime.enable", "Log.enable"):
                b.call(m)
            b.call("Emulation.setDeviceMetricsOverride", {"width": a.w, "height": a.h, "deviceScaleFactor": 2 if a.phone else 1, "mobile": a.phone})
            if a.phone:
                b.call("Emulation.setTouchEmulationEnabled", {"enabled": True, "maxTouchPoints": 5})
                b.call("Emulation.setUserAgentOverride", {"userAgent": PHONE_AGENT})
            if a.at:
                b.call("Browser.grantPermissions", {"permissions": ["geolocation"]}, session=False)
                b.call("Emulation.setGeolocationOverride", {"latitude": a.at[0], "longitude": a.at[1], "accuracy": 20})
            if hosts:
                b.call("Fetch.enable", {"patterns": [{"urlPattern": "*://%s/*" % h, "requestStage": "Request"} for h in sorted(hosts)]})
            b.call("Page.navigate", {"url": url})
            b.pump(a.wait / 1000.0 + 1.0)
            shots = []

            def shoot():
                if time.time() - started > TOTAL_S:
                    fail("took longer than %d s" % TOTAL_S)
                out = nth(a.out, len(shots))
                png = b.call("Page.captureScreenshot", {"format": "png"})["data"]
                with open(out, "wb") as f:
                    f.write(base64.b64decode(png))
                shots.append(out)
                print(out)
                if a.text:
                    t = evaluate(b, "() => document.body ? document.body.innerText : ''", None) or ""
                    print("--- text ---")
                    print(re.sub(r"\n{3,}", "\n\n", t.strip())[:4000])
                    print("---")

            shoot()
            for c in a.clicks:
                at = evaluate(b, FIND, c)
                if not at:
                    print("look: nothing on screen shows \"%s\"; stopped before it" % c)
                    break
                for kind in ("mousePressed", "mouseReleased"):
                    b.call("Input.dispatchMouseEvent", {"type": kind, "x": at["x"], "y": at["y"], "button": "left", "clickCount": 1})
                b.pump(a.wait / 1000.0)
                shoot()
        finally:
            b.close()
            if server:
                server.shutdown()
    if said:
        seen = []
        for s in said:
            if s not in seen:
                seen.append(s)
        print("look: the page reported %d problem%s:" % (len(seen), "" if len(seen) == 1 else "s"))
        for s in seen[:15]:
            print("  " + s)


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
    print(out)


def main():
    a = args(sys.argv[1:])
    if a.ext in MODELS:
        model(a.path, a.ext, a.w, a.h, a.out)
    else:
        page(a)


if __name__ == "__main__":
    main()
