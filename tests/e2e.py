#!/usr/bin/env python3
"""End-to-end test: MCP client -> server -> extension -> a real Chromium.

Needs: pip install playwright && playwright install chromium
"""
import functools, http.server, json, os, subprocess, sys, tempfile, threading
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
EXT = str(ROOT / "extension")
WEB = 8123
failures = []


def check(name, ok, detail=""):
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else f"  -> {detail}"))
    if not ok:
        failures.append(name)


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


web = http.server.ThreadingHTTPServer(("127.0.0.1", WEB), functools.partial(Quiet, directory=str(ROOT / "tests" / "site")))
threading.Thread(target=web.serve_forever, daemon=True).start()

home = tempfile.mkdtemp()
uploads = Path(home, "AgentBridge", "uploads")
uploads.mkdir(parents=True)
(uploads / "a.txt").write_text("hello")
server = subprocess.Popen(["node", str(ROOT / "server" / "server.js")], stdin=subprocess.PIPE,
                          stdout=subprocess.PIPE, env={**os.environ, "HOME": home, "USERPROFILE": home}, text=True)
count = 0


def rpc(method, params):
    global count
    count += 1
    server.stdin.write(json.dumps({"jsonrpc": "2.0", "id": count, "method": method, "params": params}) + "\n")
    server.stdin.flush()


def reply():
    return json.loads(server.stdout.readline())["result"]


with sync_playwright() as pw:
    context = pw.chromium.launch_persistent_context(
        tempfile.mkdtemp(), channel="chromium", headless=True,
        args=[f"--disable-extensions-except={EXT}", f"--load-extension={EXT}"])
    worker = context.service_workers[0] if context.service_workers else context.wait_for_event("serviceworker")
    page = context.pages[0]
    context.on("dialog", lambda dialog: None)  # leave page dialogs to the extension

    def config(**values):
        worker.evaluate("v => chrome.storage.local.set(v)", values)

    def call(tool, answer=None, **args):
        """Runs a tool. answer="allow" or "deny" responds to the approval window."""
        rpc("tools/call", {"name": tool, "arguments": args})
        if answer:
            for _ in range(100):
                windows = [p for p in context.pages if "approve.html" in p.url and not p.is_closed()]
                if windows:
                    break
                page.wait_for_timeout(100)
            if not windows:
                raise SystemExit("no approval window, got: " + str(reply()))
            windows[0].wait_for_selector("#allow:enabled")
            try:
                windows[0].click("#" + answer)
            except Exception:
                pass  # the window closes as soon as it is answered
        result = reply()
        content = result["content"][0]
        return result.get("isError", False), content.get("text", content.get("type"))

    def snapshot(tab):
        data = json.loads(call("snapshot", tabId=tab)[1])
        frames = data.get("frames", [])
        refs = {e["label"]: e["ref"] for e in data["elements"] + [e for f in frames for e in f["elements"]]}
        return data, refs, " ".join([data["text"]] + [f["text"] for f in frames]).replace("\n", " ")

    rpc("initialize", {})
    reply()
    config(enabled=True, token=Path(home, ".agent-bridge-token").read_text(), approval="all")
    url = f"http://127.0.0.1:{WEB}/index.html"
    check("site not on the list is refused", call("open_tab", url=url)[0])
    config(allowed="127.0.0.1\nlocalhost")
    error, out = call("open_tab", "allow", url=url)
    check("open tab after approval", not error, out)
    tab = json.loads(out)["tabId"]
    data, ref, _ = snapshot(tab)
    check("password value is hidden", "hunter2" not in json.dumps(data))
    check("denied click is refused", call("click", "deny", tabId=tab, ref=ref["Go"])[0])
    config(approval="never")

    call("type", tabId=tab, ref=ref["Name"], text="Asha")
    call("select_option", tabId=tab, ref=ref["Size"], option="B")
    call("click", tabId=tab, ref=ref["Go"])
    check("type, select and click", "Hi Asha B" in snapshot(tab)[2], snapshot(tab)[2])

    call("click", tabId=tab, ref=ref["openBtn"])
    call("click", tabId=tab, ref=ref["closedBtn"])
    check("shadow DOM, open and closed", "clicked-open clicked-closed" in snapshot(tab)[2])

    call("type", tabId=tab, ref=ref["FrameName"], text="Ravi")
    call("click", tabId=tab, ref=ref["FrameGo"])
    check("cross-origin frame", "frame hi Ravi" in snapshot(tab)[2])

    check("upload needs approval even when approvals are off",
          call("upload_file", "deny", tabId=tab, ref=ref["Doc"], file="a.txt")[0])
    call("upload_file", "allow", tabId=tab, ref=ref["Doc"], file="a.txt")
    check("upload", "file:a.txt:hello" in snapshot(tab)[2])
    check("upload outside the folder is refused",
          call("upload_file", tabId=tab, ref=ref["Doc"], file="../../.agent-bridge-token")[0])

    call("drag", tabId=tab, ref=ref["Card"], toRef=ref["Bin"])
    check("HTML5 drag and drop", "dropped-card" in snapshot(tab)[2], snapshot(tab)[2])
    call("drag", tabId=tab, ref=ref["Knob"], dx=120, dy=0)
    check("mouse drag", "slid-120" in snapshot(tab)[2], snapshot(tab)[2])

    ref = snapshot(tab)[1]
    call("click", tabId=tab, ref=ref["Name"])
    call("press_key", tabId=tab, key="Control+A")
    call("press_key", tabId=tab, key="x")
    check("keyboard shortcuts", snapshot(tab)[0]["elements"][0].get("value") == "x")
    check("unknown key is refused", call("press_key", tabId=tab, key="Hyper+Q")[0])

    check("screenshot", call("screenshot", tabId=tab) == (False, "image"))
    check("JavaScript is off by default", call("run_javascript", tabId=tab, code="1")[0])
    config(readOnly=True)
    check("read-only mode", call("type", tabId=tab, ref=ref["Name"], text="y")[0])
    config(readOnly=False, blocked="127.0.0.1")
    check("blocked site wins", call("snapshot", tabId=tab)[0])
    config(blocked="")
    check("file: pages are refused", call("navigate", tabId=tab, url="file:///etc/passwd")[0])

    ref = snapshot(tab)[1]
    out = call("click", tabId=tab, ref=ref["Ask"])[1]
    check("dialog is answered Cancel", "answered Cancel" in out and "answer-false" in snapshot(tab)[2], out)
    config(approval="risky")
    check("hidden 'Pay' label still asks", call("click", "deny", tabId=tab, ref=ref["Show more"])[0])
    config(approval="never")
    error, out = call("click", tabId=tab, ref=ref["Trap"])
    check("swapped click target is not clicked", error and "DANGER" not in snapshot(tab)[2], out)
    check("zero-length drag is refused", call("drag", tabId=tab, ref=ref["Knob"], dx=0, dy=0)[0])
    for entry in ["*.127.0.0.1", "127.0.0.1,", "http://127.0.0.1:8123/"]:
        config(blocked=entry)
        check(f"blocked entry {entry!r}", call("snapshot", tabId=tab)[0])
    config(blocked="")
    blank = json.loads(call("open_tab")[1])["tabId"]
    check("blank page cannot be read", call("snapshot", tabId=blank)[0])

    config(enabled=False)
    context.close()

server.kill()
web.shutdown()
print(f"\n{len(failures)} failure(s)")
sys.exit(1 if failures else 0)
