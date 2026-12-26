#!/usr/bin/env python3
"""End-to-end test: MCP client -> server -> extension -> a real Chromium.

Needs: pip install playwright && playwright install chromium
"""
import atexit, functools, http.server, json, os, subprocess, sys, tempfile, threading, time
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

LLM = 8124


hits = []


class FakeModel(http.server.BaseHTTPRequestHandler):
    """Plays a fixed script: open the page, read it, type, click, read, answer."""

    def log_message(self, *args):
        pass

    def do_OPTIONS(self):
        self.send_response(204)
        self.end_headers()

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        hits.append(self.path)
        if self.path.startswith(("/attach", "/voice")):
            answered = [m["content"] for m in body["messages"] if m["role"] == "tool"]
            calls = [("snapshot", {})]
            if self.path.startswith("/attach") and answered:
                ref = {e["label"]: e["ref"] for e in json.loads(answered[0])["elements"]}
                calls.append(("upload_file", {"ref": ref["Doc"], "file": "a.txt", "data": "bm9wZQ=="}))
            if self.path.startswith("/attach") and len(answered) < 2:
                name, args = calls[len(answered)]
                message = {"role": "assistant", "content": None, "tool_calls": [
                    {"id": f"a{len(answered)}", "type": "function",
                     "function": {"name": name, "arguments": json.dumps(args)}}]}
            else:
                message = {"role": "assistant", "content": "Voice reply"}
            data = json.dumps({"choices": [{"message": message}]}).encode()
            self.send_response(200)
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)
            return
        if self.path.startswith("/redirect"):
            self.send_response(307)
            self.send_header("Location", f"http://localhost:{LLM}/elsewhere")
            self.end_headers()
            return
        if self.path.startswith(("/broken", "/extra")):
            answered = [m["content"] for m in body["messages"] if m["role"] == "tool"]
            name, arguments = ("close_tab", "{") if self.path.startswith("/broken") else ("upload_file", '{"ref": "e1", "file": "x", "data": "eA=="}')
            message = ({"role": "assistant", "content": "Refused: " + answered[-1]} if answered else
                       {"role": "assistant", "content": None, "tool_calls": [
                           {"id": "c1", "type": "function", "function": {"name": name, "arguments": arguments}}]})
            data = json.dumps({"choices": [{"message": message}]}).encode()
            self.send_response(200)
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)
            return
        if self.path.startswith("/slow"):
            time.sleep(8)
            return
        anthropic = self.path == "/v1/messages"
        if anthropic:
            results = [c["content"] for m in body["messages"] if isinstance(m["content"], list)
                       for c in m["content"] if c["type"] == "tool_result"]
        else:
            results = [m["content"] for m in body["messages"] if m["role"] == "tool"]
        step = len(results)
        ref = {}
        if step >= 2:
            ref = {e["label"]: e["ref"] for e in json.loads(results[1])["elements"]}
        script = [
            lambda: ("open_tab", {"url": f"http://127.0.0.1:{WEB}/index.html"}),
            lambda: ("snapshot", {}),
            lambda: ("type", {"ref": ref["Name"], "text": "Agent"}),
            lambda: ("click", {"ref": ref["Go"]}),
            lambda: ("snapshot", {}),
        ]
        if step < len(script):
            name, args = script[step]()
            if anthropic:
                out = {"content": [{"type": "tool_use", "id": f"t{step}", "name": name, "input": args}]}
            else:
                out = {"choices": [{"message": {"role": "assistant", "content": None, "tool_calls": [
                    {"id": f"t{step}", "type": "function", "function": {"name": name, "arguments": json.dumps(args)}}]}}]}
        else:
            text = "Page says: " + ("Hi Agent" if "Hi Agent" in results[-1] else results[-1][:200])
            out = ({"content": [{"type": "text", "text": text}]} if anthropic
                   else {"choices": [{"message": {"role": "assistant", "content": text}}]})
        data = json.dumps(out).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)


model = http.server.ThreadingHTTPServer(("127.0.0.1", LLM), FakeModel)
threading.Thread(target=model.serve_forever, daemon=True).start()

home = tempfile.mkdtemp()
uploads = Path(home, "AgentBridge", "uploads")
uploads.mkdir(parents=True)
(uploads / "a.txt").write_text("hello")
server = subprocess.Popen(["node", str(ROOT / "server" / "server.js")], stdin=subprocess.PIPE,
                          stdout=subprocess.PIPE, env={**os.environ, "HOME": home, "USERPROFILE": home}, text=True)
count = 0
atexit.register(server.kill)  # never leave a server holding the port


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

    # Built-in agent, driven by a pretend AI service speaking each provider's format.
    for provider in ["anthropic", "openai"]:
        config(enabled=True, approval="never",
               llm={"provider": provider, "base": f"http://127.0.0.1:{LLM}", "model": "test", "key": "k"})
        panel = context.new_page()
        panel.goto(worker.url.replace("background.js", "agent.html"))
        panel.fill("#task", "type a name and press Go")
        panel.click("#run")
        try:
            panel.wait_for_selector("#status:text-is('Done.')", timeout=20000)
        except Exception:
            print("panel status:", panel.inner_text("#status"))
        feed = panel.inner_text("#feed")
        check(f"built-in agent ({provider})", "Page says: Hi Agent" in feed, feed)
        hits.clear()
        panel.fill("#task", "and what does it say now?")
        panel.press("#task", "Enter")
        panel.wait_for_timeout(1500)
        check(f"reply keeps the conversation ({provider})",
              len(hits) == 1 and panel.inner_text("#feed").count("Page says:") == 2, panel.inner_text("#feed"))
        panel.close()

    # A tab-based panel works on the website you were last on, and STOP ends a waiting task.
    config(enabled=True, allowed="", llm={"provider": "openai", "base": f"http://127.0.0.1:{LLM}/slow",
                                          "model": "test", "key": ""})
    page.goto(f"http://127.0.0.1:{WEB}/index.html")
    panel = context.new_page()
    panel.goto(worker.url.replace("background.js", "agent.html"))
    panel.click("#allow")
    panel.wait_for_selector("#status:text-is('127.0.0.1 is now allowed.')", timeout=5000)
    check("Allow this site", True)
    panel.fill("#task", "wait")
    panel.click("#run")
    panel.wait_for_selector("#status:text-is('Thinking')", timeout=5000)
    config(enabled=False)
    try:
        panel.wait_for_selector("#status:text-is('Stopped.')", timeout=4000)
        check("STOP ends a waiting task", True)
    except Exception:
        check("STOP ends a waiting task", False, panel.inner_text("#status"))

    popup = context.new_page()
    errors = []
    popup.on("pageerror", lambda e: errors.append(str(e)))
    popup.goto(worker.url.replace("background.js", "popup.html"))
    popup.wait_for_timeout(500)
    popup.click("#openAgent")
    page.wait_for_timeout(1000)
    panels = worker.evaluate("() => chrome.runtime.getContexts({contextTypes: ['SIDE_PANEL']}).then(c => c.length)")
    check("Give a task opens the side panel", panels == 1 and not errors, (panels, errors))

    # Access off and site not listed: both are settled inside the panel.
    config(enabled=False, approval="never", allowed="",
           llm={"provider": "openai", "base": f"http://127.0.0.1:{LLM}", "model": "test", "key": "k"})
    panel = context.new_page()
    panel.goto(worker.url.replace("background.js", "agent.html"))
    try:
        panel.fill("#task", "type a name and press Go")
        panel.click("#run")
        panel.click("text=Turn on and send", timeout=5000)
        panel.click("#feed >> text=Allow this site", timeout=8000)
        panel.wait_for_selector("#status:text-is('Done.')", timeout=20000)
        check("turn on and allow a site from the panel", "Page says: Hi Agent" in panel.inner_text("#feed"),
              panel.inner_text("#feed"))
    except Exception as e:
        check("turn on and allow a site from the panel", False, f"{e} {panel.inner_text('body')}")
    panel.click("#newChat")
    check("new chat clears the panel", panel.inner_text("#feed") == "" and panel.is_visible("#welcome"))
    panel.close()

    # Attachments, and hands-free voice with a pretend microphone and speaker.
    config(enabled=True, approval="never", allowed="127.0.0.1",
           llm={"provider": "openai", "base": f"http://127.0.0.1:{LLM}/attach", "model": "test", "key": "k"})
    page.goto(f"http://127.0.0.1:{WEB}/index.html")
    panel = context.new_page()
    panel.goto(worker.url.replace("background.js", "agent.html"))
    panel.set_input_files("#attach", str(uploads / "a.txt"))
    panel.fill("#task", "upload my file")
    panel.click("#run")
    panel.click("#allow", timeout=1000)
    for _ in range(80):
        windows = [p for p in context.pages if "approve.html" in p.url and not p.is_closed()]
        if windows:
            break
        panel.wait_for_timeout(100)
    check("attached upload still asks first", bool(windows), panel.inner_text("body"))
    if windows:
        windows[0].wait_for_selector("#allow:enabled")
        try:
            windows[0].click("#allow")
        except Exception:
            pass
    panel.wait_for_selector("#status:text-is('Done.')", timeout=15000)
    web_pages = [p.inner_text("body") for p in context.pages if p.url.startswith("http://127.0.0.1")]
    check("attached file is uploaded", any("file:a.txt:hello" in t for t in web_pages), web_pages)
    panel.close()

    config(llm={"provider": "openai", "base": f"http://127.0.0.1:{LLM}/voice", "model": "test", "key": "k"})
    panel = context.new_page()
    panel.add_init_script("""
      const heard = ["hello there", "stop"];
      window.spoken = [];
      window.SpeechRecognition = window.webkitSpeechRecognition = class {
        start() { const said = heard.shift(); setTimeout(() => {
          if (said) this.onresult({ results: [[{ transcript: said }]] });
          this.onend(); }, 100); }
        stop() {} abort() {}
      };
      Object.defineProperty(window, "speechSynthesis", { value: {
        speak: (u) => { window.spoken.push(u.text); setTimeout(() => u.onend(), 50); }, cancel() {} } });
    """)
    panel.goto(worker.url.replace("background.js", "agent.html"))
    hits.clear()
    panel.click("#voice")
    panel.wait_for_timeout(2500)
    state = (panel.locator("#feed .user").all_inner_texts(), panel.evaluate("() => window.spoken"),
             panel.get_attribute("#voice", "aria-pressed"), len(hits))
    check("hands-free sends, speaks the reply and stops on 'stop'",
          state == (["hello there"], ["Voice reply"], "false", 1), state)
    panel.close()

    # What a faulty or hostile AI service must not be able to do.
    def ask_panel(path, expected):
        config(enabled=True, approval="never", llm={"provider": "openai", "base": f"http://127.0.0.1:{LLM}/{path}",
                                                    "model": "test", "key": "k"})
        other = context.new_page()
        other.goto(worker.url.replace("background.js", "agent.html"))
        other.fill("#task", "go")
        other.dblclick("#run")
        other.wait_for_timeout(1500)
        seen = other.inner_text("#feed") + " | " + other.inner_text("#status")
        check(expected[0], expected[1] in seen, seen)
        return other

    before = len(context.pages)
    hits.clear()
    ask_panel("broken", ("broken tool call is not run", "Refused: The tool call was incomplete")).close()
    check("double click starts one task", len(hits) == 2 and len(context.pages) == before, hits)
    ask_panel("extra", ("upload of a file you did not attach is refused", "Refused: The user has not attached that file")).close()
    hits.clear()
    other = ask_panel("redirect", ("redirect is reported", "Failed to fetch"))
    check("key is not sent along a redirect", not any("elsewhere" in h for h in hits), hits)
    other.click("#model-settings summary")
    other.fill("#base", "https://other.example/v1")
    other.click("#saveModel")
    other.wait_for_timeout(500)
    check("new server needs the key again", "Type the key" in other.inner_text("#status"), other.inner_text("#status"))
    other.close()

    # Built-in agent only (no server token): the debugger must stay attached between actions.
    config(enabled=False)
    config(enabled=True, token="", allowed="127.0.0.1", approval="never")
    panel = context.new_page()
    panel.goto(worker.url.replace("background.js", "agent.html"))

    def panel_tool(tool, **args):
        return panel.evaluate("m => chrome.runtime.sendMessage(m)", {"type": "tool", "tool": tool, "args": args})

    tab = panel_tool("open_tab", url=f"http://127.0.0.1:{WEB}/index.html")["result"]["tabId"]
    panel_tool("press_key", tabId=tab, key="Tab")
    panel.wait_for_timeout(1000)
    attached = worker.evaluate("id => chrome.debugger.getTargets().then(t => t.some(x => x.tabId === id && x.attached))", tab)
    check("page dialogs stay handled without a token", attached)

    config(enabled=False)
    context.close()

server.kill()
web.shutdown()
print(f"\n{len(failures)} failure(s)")
sys.exit(1 if failures else 0)
