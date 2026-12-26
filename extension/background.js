importScripts("defaults.js");
const settings = () => chrome.storage.local.get(defaults);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const attached = new Set();
let polling = false;

async function poll() {
  if (polling) return;
  const start = await settings();
  if (polling || !start.enabled || !start.token) return;
  polling = true;
  try {
    for (;;) {
      const s = await settings();
      if (!s.enabled || !s.token) break;
      const base = `http://127.0.0.1:${s.port}`;
      const headers = { Authorization: `Bearer ${s.token}`, "Content-Type": "application/json" };
      try {
        const res = await fetch(`${base}/next`, { headers });
        if (res.status === 204) continue;
        if (!res.ok) { await sleep(3000); continue; }
        const job = await res.json();
        let reply;
        try { reply = { id: job.id, result: await logged(job.tool, job.args || {}) }; }
        catch (e) { reply = { id: job.id, error: String(e.message || e) }; }
        await fetch(`${base}/result`, { method: "POST", headers, body: JSON.stringify(reply) });
      } catch { await sleep(3000); }
    }
  } finally {
    polling = false;
  }
}

async function detachAll() {
  for (const tabId of attached) await chrome.debugger.detach({ tabId }).catch(() => {});
  attached.clear();
}

// "*.Bank.com:443/x," and "bank.com." both mean bank.com and its subdomains.
function domainOf(entry) {
  try {
    const bare = entry.replace(/^[a-z]+:\/\//i, "").replace(/^\*\./, "");
    return new URL("http://" + bare).hostname.replace(/\.$/, "");
  } catch { return ""; }
}

function matches(url, list) {
  let host;
  try { host = new URL(url).hostname.replace(/\.$/, ""); } catch { return false; }
  return list.split(/[\s,;]+/).filter(Boolean).map(domainOf)
    .some((d) => d && (host === d || host.endsWith("." + d)));
}

const isBlocked = (url, s) => matches(url, s.blocked) ||
  (s.onlyAllowed && /^https?:/.test(url) && !matches(url, s.allowed));

function checkUrl(url, s) {
  if (!/^(https?:|about:blank)/.test(url)) throw new Error("Only web pages (http/https) are allowed");
  if (isBlocked(url, s)) throw new Error("This site is not allowed by the user's settings");
}

async function getTab(tabId, s) {
  const tab = tabId ? await chrome.tabs.get(tabId)
    : (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0];
  if (!tab) throw new Error("No tab found");
  for (const url of [tab.url, tab.pendingUrl]) if (url) checkUrl(url, s);
  return tab;
}

async function cdp(tabId, method, params = {}) {
  if (!attached.has(tabId)) {
    await chrome.debugger.attach({ tabId }, "1.3");
    attached.add(tabId);
    await chrome.debugger.sendCommand({ tabId }, "Page.enable");
  }
  return chrome.debugger.sendCommand({ tabId }, method, params);
}
// Page pop-ups would freeze the tab. Alerts are closed; questions are answered "Cancel".
const dialogs = [];
chrome.debugger.onEvent.addListener(({ tabId }, method, p) => {
  if (method !== "Page.javascriptDialogOpening") return;
  const accept = p.type === "alert";
  dialogs.push(`${p.type}: "${p.message.slice(0, 200)}" (${accept ? "closed" : "answered Cancel"})`);
  chrome.debugger.sendCommand({ tabId }, "Page.handleJavaScriptDialog", { accept }).catch(() => {});
});

chrome.debugger.onDetach.addListener((source, reason) => {
  attached.delete(source.tabId);
  // Pressing "Cancel" on the browser's debugging banner switches access off.
  if (reason === "canceled_by_user") chrome.storage.local.set({ enabled: false });
});

async function inPage(tabId, func, args = [], frameId = 0) {
  const [out] = await chrome.scripting.executeScript({ target: { tabId, frameIds: [frameId] }, func, args });
  return out.result;
}

// "e3" is in the page itself, "f12-e3" is inside embedded frame 12.
function parseRef(ref) {
  const m = /^(?:f(\d+)-)?(e\d+)$/.exec(ref || "");
  if (!m) throw new Error("Bad ref. Take a new snapshot.");
  return { frameId: Number(m[1] || 0), local: m[2] };
}

// Reads the page and its frames. Frames from sites that are not allowed are left out.
async function snapshot(tabId, s) {
  const results = await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, func: readPage });
  results.sort((a, b) => a.frameId - b.frameId);
  let page;
  const frames = [];
  for (const { frameId, result } of results) {
    if (!result) continue;
    if (frameId === 0) { page = result; continue; }
    const { origin, ...frame } = result;
    if (!/^https?:/.test(origin) || isBlocked(origin, s)) continue;
    frame.elements = frame.elements.map((e) => ({ ...e, ref: `f${frameId}-${e.ref}` }));
    frame.text = frame.text.slice(0, 5000);
    frames.push(frame);
    if (frames.length >= 10) break;
  }
  if (!page) throw new Error("Could not read the page");
  checkUrl(page.url, s); // the document that was actually read
  delete page.origin;
  return frames.length ? { ...page, frames } : page;
}

async function waitForLoad(tabId) {
  await sleep(300);
  for (let i = 0; i < 50; i++) {
    if ((await chrome.tabs.get(tabId)).status === "complete") return;
    await sleep(200);
  }
}

// Runs inside the web page. Also looks inside shadow DOM.
function readPage() {
  const map = (window.__agentRefs = {});
  const selector = 'a[href],button,input,textarea,select,summary,[role=button],[role=link],[role=tab],[role=checkbox],[role=menuitem],[role=option],[contenteditable=""],[contenteditable=true],[onclick],[draggable=true],[ondrop],[ondragover],[data-dropzone],[aria-dropeffect]';
  const elements = [];
  const shadowText = [];
  let n = 0;
  function add(el) {
    const r = el.getBoundingClientRect();
    const isFile = el.type === "file"; // often hidden behind a styled button
    if (!isFile && (!r.width || !r.height || getComputedStyle(el).visibility === "hidden")) return;
    const ref = "e" + ++n;
    map[ref] = el;
    const secret = el.type === "password";
    const label = el.getAttribute("aria-label") || el.labels?.[0]?.innerText || el.innerText ||
      el.placeholder || el.name || el.title || "";
    const item = { ref, tag: el.tagName.toLowerCase(), label: label.trim().slice(0, 80) };
    if (el.type) item.type = el.type;
    if (el.value && !secret) item.value = String(el.value).slice(0, 80);
    if (el.checked) item.checked = true;
    if (el.tagName === "SELECT") item.options = [...el.options].slice(0, 50).map((o) => o.text);
    elements.push(item);
  }
  function walk(root) {
    for (const el of root.querySelectorAll("*")) {
      if (n >= 300) return;
      if (el.matches(selector)) add(el);
      const shadow = el instanceof HTMLElement && chrome.dom.openOrClosedShadowRoot(el);
      if (!shadow) continue;
      for (const child of shadow.children)
        if (!/^(STYLE|SCRIPT)$/.test(child.tagName) && child.innerText) shadowText.push(child.innerText);
      walk(shadow);
    }
  }
  walk(document);
  const text = [document.body?.innerText || "", ...shadowText].join("\n").slice(0, 15000);
  return { url: location.href, origin: self.origin, title: document.title, text, elements };
}

// Runs inside the web page.
function locate(ref) {
  const el = window.__agentRefs?.[ref];
  if (!el?.isConnected) return { error: "Element not found. Take a new snapshot." };
  el.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
  const kind = el.type === "file" ? "file" : "";
  const r = el.getBoundingClientRect();
  const x = r.left + r.width / 2, y = r.top + r.height / 2;
  const top = el.getRootNode().elementFromPoint(x, y);
  if (!kind && top && !el.contains(top) && !top.contains(el) && !top.closest("label")?.contains(el))
    return { error: "Element is covered by something else (popup or banner?)" };
  const names = [el.innerText, /^(button|submit|reset|image)$/.test(el.type) ? el.value : "",
    el.getAttribute("aria-label"), el.title, el.alt].map((t) => (t || "").trim()).filter(Boolean);
  const label = [...new Set(names.length ? names : [el.name || ""])].join(" | ");
  return { x, y, kind, origin: self.origin,
    label: el.type === "password" ? "password field" : label.slice(0, 160),
    risky: !label || /pay|buy|order|purchase|checkout|send|delete|remove|submit|confirm|publish|post|transfer|share|sign|accept|unsubscribe|cancel/i.test(label) };
}

// Clicking inside frames, where real mouse positions are not available.
function frameClick(ref) {
  const el = window.__agentRefs?.[ref];
  if (!el?.isConnected) return { error: "Element not found. Take a new snapshot." };
  el.focus();
  el.click();
  return {};
}

function setText(ref, text, submit) {
  const el = window.__agentRefs?.[ref];
  if (!el?.isConnected) return { error: "Element not found. Take a new snapshot." };
  el.focus();
  if (el.isContentEditable) {
    getSelection().selectAllChildren(el);
    document.execCommand(text ? "insertText" : "delete", false, text);
  } else if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
    const proto = el instanceof HTMLInputElement ? HTMLInputElement : HTMLTextAreaElement;
    Object.getOwnPropertyDescriptor(proto.prototype, "value").set.call(el, text);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  } else return { error: "This element does not accept text" };
  if (submit && el.form) el.form.requestSubmit();
  return { needsEnter: submit && !el.form && self === top };
}

// Runs inside the web page: puts a file into a file input.
function setFile(ref, name, data) {
  const el = window.__agentRefs?.[ref];
  if (!el?.isConnected || el.type !== "file") return { error: "Not a file input. Take a new snapshot." };
  const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
  const transfer = new DataTransfer();
  transfer.items.add(new File([bytes], name));
  el.files = transfer.files;
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
  return {};
}

// Runs inside the web page. While on, mouse events that miss the approved element are cancelled.
function guard(ref, on) {
  window.__agentGuard?.();
  if (!on) { const missed = window.__agentMissed; window.__agentMissed = false; return missed; }
  const el = window.__agentRefs?.[ref];
  if (!el) return true;
  window.__agentMissed = false;
  const types = ["pointerdown", "mousedown", "pointerup", "mouseup", "click"];
  const undo = [];
  // One check per shadow level, because closed shadow roots hide their insides.
  for (let node = el; node; node = node.getRootNode().host) {
    const root = node.getRootNode(), target = node;
    const scope = root === document ? window : root;
    const check = (e) => {
      const path = e.composedPath();
      if (path.includes(target) || [...(target.labels || [])].some((l) => path.includes(l))) return;
      window.__agentMissed = true;
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    for (const t of types) scope.addEventListener(t, check, true);
    undo.push(() => types.forEach((t) => scope.removeEventListener(t, check, true)));
  }
  const frames = [...document.querySelectorAll("iframe,frame,object,embed")].map((f) => [f, f.style.cssText]);
  for (const [f] of frames) f.style.setProperty("pointer-events", "none", "important");
  window.__agentGuard = () => {
    undo.forEach((u) => u());
    for (const [f, css] of frames) f.style.cssText = css;
    window.__agentGuard = null;
  };
  return false;
}

// Runs inside the web page: is the keyboard focus inside an embedded frame?
function focusInFrame() {
  let el = document.activeElement;
  for (let root; el && (root = el instanceof HTMLElement && chrome.dom.openOrClosedShadowRoot(el))?.activeElement;)
    el = root.activeElement;
  return /^(IFRAME|FRAME|OBJECT|EMBED)$/.test(el?.tagName);
}

// Runs inside the web page.
function choose(ref, option) {
  const el = window.__agentRefs?.[ref];
  if (el?.tagName !== "SELECT") return { error: "Not a dropdown. Take a new snapshot." };
  const found = [...el.options].find((o) => o.text === option || o.value === option);
  if (!found) return { error: "No such option" };
  el.value = found.value;
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
  return {};
}

const unwrap = (r) => { if (r?.error) throw new Error(r.error); return r; };

const KEYS = {
  Enter: [13, "\r"], Tab: [9], Escape: [27], Backspace: [8], Delete: [46],
  ArrowUp: [38], ArrowDown: [40], ArrowLeft: [37], ArrowRight: [39],
  PageUp: [33], PageDown: [34], Home: [36], End: [35]
};

const MODIFIERS = { Alt: 1, Control: 2, Meta: 4, Shift: 8 };
const EDIT_COMMANDS = { a: "selectAll", z: "undo", y: "redo" };

// "Enter", "a", "Control+A" or "Control+Shift+K". Sent to the page, not to the browser's own menus.
function parseKey(input) {
  const parts = String(input).split("+");
  const name = parts.pop();
  let modifiers = 0;
  for (const part of parts) {
    if (!Object.hasOwn(MODIFIERS, part)) throw new Error("Modifiers are Alt, Control, Meta and Shift");
    modifiers |= MODIFIERS[part];
  }
  if (Object.hasOwn(KEYS, name)) {
    const [vk, text] = KEYS[name];
    return { key: name, code: name, vk, text: modifiers & 7 ? undefined : text, modifiers };
  }
  if (!/^[a-z0-9]$/i.test(name))
    throw new Error("Use a letter, a digit or one of: " + Object.keys(KEYS).join(", "));
  const upper = name.toUpperCase();
  const key = modifiers & 8 ? upper : name.toLowerCase();
  return { key, code: (/\d/.test(name) ? "Digit" : "Key") + upper, vk: upper.charCodeAt(0),
    text: modifiers & 7 ? undefined : key, modifiers };
}

async function pressKey(tabId, input) {
  const { key, code, vk, text, modifiers } = parseKey(input);
  const base = { key, code, modifiers, windowsVirtualKeyCode: vk };
  const command = modifiers & 6 && EDIT_COMMANDS[key.toLowerCase()];
  await cdp(tabId, "Input.dispatchKeyEvent", {
    ...base, type: text ? "keyDown" : "rawKeyDown", text, commands: command ? [command] : [] });
  await cdp(tabId, "Input.dispatchKeyEvent", { ...base, type: "keyUp" });
}

// Runs inside the web page. Works out where a drag ends, and does HTML5 drags itself.
function drag(ref, toRef, dx, dy, perform) {
  const map = window.__agentRefs || {};
  const from = map[ref], to = toRef ? map[toRef] : null;
  if (!from?.isConnected || (toRef && !to?.isConnected)) return { error: "Element not found. Take a new snapshot." };
  from.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
  const middle = (el) => { const r = el.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };
  const [x, y] = middle(from);
  const [tx, ty] = to ? middle(to) : [x + dx, y + dy];
  if (tx < 0 || ty < 0 || tx >= innerWidth || ty >= innerHeight)
    return { error: "The drop position is outside the visible page" };
  // Both ends must really be what they look like: nothing on top, no frames.
  const hit = (el, px, py) => {
    const top = el.getRootNode().elementFromPoint(px, py);
    return top && (el.contains(top) || top.contains(el));
  };
  const drop = to || document.elementFromPoint(tx, ty);
  if (!to && Math.hypot(dx, dy) < 5) return { error: "Too short to be a drag. Use click." };
  if (!hit(from, x, y) || (to && !hit(to, tx, ty)) || /^(IFRAME|FRAME|OBJECT|EMBED)$/.test(drop?.tagName))
    return { error: "Something else is in the way of this drag" };
  const html5 = from.draggable === true;
  if (perform && html5) {
    const target = to || document.elementFromPoint(tx, ty);
    const dataTransfer = new DataTransfer();
    const fire = (el, type, cx, cy) => el.dispatchEvent(new DragEvent(type,
      { bubbles: true, cancelable: true, composed: true, dataTransfer, clientX: cx, clientY: cy }));
    if (fire(from, "dragstart", x, y)) {
      fire(target, "dragenter", tx, ty);
      if (!fire(target, "dragover", tx, ty)) fire(target, "drop", tx, ty);
      fire(from, "dragend", tx, ty);
    }
  }
  const label = (el) => (el?.getAttribute("aria-label") || el?.innerText || el?.id || "").trim().slice(0, 80);
  return { x, y, tx, ty, html5, from: label(from), to: to ? label(to) : `${dx}, ${dy} pixels away` };
}


const approvals = new Map(); // id -> {info, finish}

// Shows a window with Allow / Deny. No answer within 50 seconds means Deny.
async function approve(s, risky, info) {
  if (!info.always && !info.code) {
    if (s.approval === "never") return;
    if (s.approval === "risky" && !risky) return;
  }
  const id = crypto.randomUUID();
  let windowId;
  const keepAlive = setInterval(() => chrome.runtime.getPlatformInfo(), 20000);
  const allowed = await new Promise((resolve) => {
    const timer = setTimeout(() => finish(false), 50000);
    function finish(ok) {
      clearTimeout(timer);
      if (!approvals.delete(id)) return;
      if (windowId) chrome.windows.remove(windowId).catch(() => {});
      resolve(ok);
    }
    approvals.set(id, { info, finish });
    chrome.windows.create({ url: `approve.html#${id}`, type: "popup", width: 420, height: 440 })
      .then((w) => { windowId = w.id; if (!approvals.has(id)) chrome.windows.remove(w.id); })
      .catch(() => finish(false));
    chrome.windows.onRemoved.addListener(function closed(closedId) {
      if (closedId !== windowId) return;
      chrome.windows.onRemoved.removeListener(closed);
      finish(false);
    });
  });
  clearInterval(keepAlive);
  if (!allowed) throw new Error("The user did not approve this action. Do not retry it; ask them.");
  if (!(await settings()).enabled) throw new Error("Agent access is turned off");
}

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (sender.id !== chrome.runtime.id || !sender.url?.startsWith(chrome.runtime.getURL(""))) return;
  if (sender.url.startsWith(chrome.runtime.getURL("agent.html"))) {
    if (msg.type === "tool") {
      if (!PANEL_TOOLS.includes(msg.tool)) return reply({ error: "Unknown tool" });
      logged(msg.tool, msg.args || {}).then((result) => reply({ result }),
        (e) => reply({ error: String(e.message || e) }));
      return true; // the reply comes later
    }
    if (msg.type === "task-done") detachAll();
  }
  if (msg.type === "approval-info") reply(approvals.get(msg.id)?.info || null);
  if (msg.type === "approval-answer") approvals.get(msg.id)?.finish(msg.ok === true);
});

chrome.storage.onChanged.addListener((changes) => {
  if (changes.enabled?.newValue === false) detachAll();
  if (changes.enabled?.newValue === false) for (const p of [...approvals.values()]) p.finish(false);
});

// Keeps the last 200 actions. Typed text and code are never recorded.
async function siteOf(a) {
  try {
    const url = a.url || (a.tabId ? (await chrome.tabs.get(a.tabId))
      : (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0]).url;
    return new URL(url).hostname;
  } catch { return ""; }
}

async function logged(tool, a) {
  const site = await siteOf(a);
  let outcome = "ok";
  try {
    dialogs.length = 0;
    const result = await run(tool, a);
    if (!dialogs.length) return result;
    return `${typeof result === "string" ? result : JSON.stringify(result)}. Page dialog ${dialogs.join("; ")}`;
  }
  catch (e) {
    // JavaScript errors can contain page data, so only the fact is kept.
    outcome = tool === "run_javascript" ? "failed" : String(e.message || e).slice(0, 100);
    throw e;
  }
  finally {
    const { log = [] } = await chrome.storage.local.get("log");
    log.push({ time: Date.now(), tool, site, outcome });
    await chrome.storage.local.set({ log: log.slice(-200) });
  }
}

async function run(tool, a) {
  const s = await settings();
  if (!s.enabled) throw new Error("Agent access is turned off");
  if (s.readOnly && !["list_tabs", "snapshot", "screenshot", "switch_tab", "scroll", "list_downloads"].includes(tool))
    throw new Error("Read-only mode is on");

  if (tool === "list_tabs") {
    return (await chrome.tabs.query({})).map((t) => {
      try { for (const url of [t.url, t.pendingUrl]) if (url) checkUrl(url, s); }
      catch { return { tabId: t.id, title: "(not allowed)" }; }
      return { tabId: t.id, title: t.title, url: t.url, active: t.active };
    });
  }
  if (tool === "list_downloads") {
    const { downloads = [] } = await chrome.storage.session.get("downloads");
    const found = await Promise.all(downloads.map((id) => chrome.downloads.search({ id })));
    return found.flat().map((d) => ({ id: d.id, file: d.filename.split(/[\\/]/).pop(), state: d.state, bytes: d.bytesReceived }));
  }
  if (tool === "download") {
    checkUrl(a.url, s);
    await approve(s, true, { action: "Download a file", target: a.url, always: true });
    const id = await chrome.downloads.download({ url: a.url, conflictAction: "uniquify" });
    const { downloads = [] } = await chrome.storage.session.get("downloads");
    await chrome.storage.session.set({ downloads: [...downloads, id].slice(-50) });
    return { downloadId: id };
  }
  if (tool === "open_tab") {
    const url = a.url || "about:blank";
    checkUrl(url, s);
    await approve(s, false, { action: "Open a new tab", target: url });
    const tab = await chrome.tabs.create({ url });
    await waitForLoad(tab.id);
    return { tabId: tab.id };
  }

  const tab = await getTab(a.tabId, s);
  const id = tab.id;
  // A blank page can belong to whichever site opened it.
  if ((tab.url || tab.pendingUrl) === "about:blank" && !["switch_tab", "close_tab", "navigate", "go_back"].includes(tool))
    throw new Error("This is a blank page. Navigate to a website first.");
  const site = tab.url || tab.pendingUrl;
  // Ask the person, then make sure the tab did not move while they were deciding.
  const ask = async (risky, action, target, code, extra = {}) => {
    await approve(s, risky, { action, target, site, code, ...extra });
    const now = await getTab(id, s);
    if ((now.url || now.pendingUrl) !== site) throw new Error("The page changed. Take a new snapshot.");
  };
  if (tool === "close_tab") {
    await ask(true, "Close a tab", tab.title);
    await chrome.tabs.remove(id);
    return "closed";
  }
  await chrome.tabs.update(id, { active: true });

  const find = async () => {
    const { frameId, local } = parseRef(a.ref);
    const el = unwrap(await inPage(id, locate, [local], frameId));
    if (frameId && (!/^https?:/.test(el.origin) || isBlocked(el.origin, s)))
      throw new Error("This frame's site is not allowed by the user's settings");
    return { ...el, frameId, local, where: frameId ? `\nIn frame: ${el.origin}` : "" };
  };
  const unchanged = async (first) => {
    const el = await find();
    if (el.label !== first.label || el.origin !== first.origin)
      throw new Error("The element changed. Take a new snapshot.");
    return el;
  };

  switch (tool) {
    case "switch_tab": return "switched";
    case "navigate":
      checkUrl(a.url, s);
      await ask(false, "Go to a page", a.url);
      await chrome.tabs.update(id, { url: a.url });
      await waitForLoad(id);
      return "loaded";
    case "go_back":
      await ask(false, "Go back one page", "");
      await chrome.tabs.goBack(id);
      await waitForLoad(id);
      return "went back";
    case "snapshot": return snapshot(id, s);
    case "screenshot": {
      const shot = await cdp(id, "Page.captureScreenshot", { format: "jpeg", quality: 70 });
      await getTab(id, s); // the page may have changed while capturing
      return { image: shot.data };
    }
    case "click": {
      const first = await find();
      if (first.kind === "file") throw new Error("This is a file input. Use upload_file.");
      await ask(first.risky, "Click", (first.label || "(no label)") + first.where);
      const { x, y, frameId, local } = await unchanged(first);
      await cdp(id, "Page.enable"); // so a dialog opened by the click gets answered
      if (frameId) unwrap(await inPage(id, frameClick, [local], frameId));
      else {
        const base = { x, y, button: "left", clickCount: 1 };
        await cdp(id, "Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
        await inPage(id, guard, [local, true]);
        let missed = false;
        try {
          await cdp(id, "Input.dispatchMouseEvent", { ...base, type: "mousePressed" });
          await cdp(id, "Input.dispatchMouseEvent", { ...base, type: "mouseReleased" });
        } finally {
          missed = await inPage(id, guard, [local, false]).catch(() => false);
        }
        if (missed) throw new Error("Something moved over the element, so the click was cancelled");
      }
      await waitForLoad(id);
      return "clicked";
    }
    case "type": {
      const first = await find();
      await ask(!!a.submit, a.submit ? "Type and press Enter" : "Type",
        `Into: ${first.label || "(no label)"}\nText: ${a.text}${first.where}`);
      const { frameId, local } = await unchanged(first);
      await cdp(id, "Page.enable");
      const enter = unwrap(await inPage(id, setText, [local, String(a.text), !!a.submit], frameId)).needsEnter;
      if (enter) {
        if (await inPage(id, focusInFrame)) throw new Error("Focus moved into a frame, so Enter was not pressed");
        await pressKey(id, "Enter");
      }
      if (a.submit) await waitForLoad(id);
      return "typed";
    }
    case "select_option": {
      const first = await find();
      await ask(false, "Choose from dropdown", `In: ${first.label || "(no label)"}\nOption: ${a.option}${first.where}`);
      const { frameId, local } = await unchanged(first);
      unwrap(await inPage(id, choose, [local, a.option], frameId));
      return "selected";
    }
    case "upload_file": {
      const first = await find();
      if (first.kind !== "file") throw new Error("Not a file input. Take a new snapshot.");
      await ask(true, "Upload a file to this site", `File: ${a.file}${first.where}`, undefined, { always: true });
      const { frameId, local } = await unchanged(first);
      unwrap(await inPage(id, setFile, [local, a.file, a.data], frameId));
      return "file added";
    }
    case "drag": {
      const from = parseRef(a.ref), to = a.toRef ? parseRef(a.toRef) : null;
      if (from.frameId || to?.frameId) throw new Error("Dragging inside embedded frames is not supported");
      const args = [from.local, to?.local || null, Number(a.dx) || 0, Number(a.dy) || 0];
      const plan = unwrap(await inPage(id, drag, [...args, false]));
      await ask(true, "Drag and drop", `${plan.from || "(no label)"}\nto: ${plan.to || "(no label)"}`);
      const p = unwrap(await inPage(id, drag, [...args, true]));
      if (p.from !== plan.from || p.to !== plan.to) throw new Error("The page changed. Take a new snapshot.");
      if (!p.html5) {
        const mouse = (type, x, y, buttons) =>
          cdp(id, "Input.dispatchMouseEvent", { type, x, y, button: "left", buttons, clickCount: 1 });
        await mouse("mouseMoved", p.x, p.y, 0);
        await inPage(id, (on) => document.querySelectorAll("iframe,frame,object,embed")
          .forEach((f) => f.style.setProperty("pointer-events", on ? "none" : "", "important")), [true]);
        await mouse("mousePressed", p.x, p.y, 1);
        for (let i = 1; i <= 10; i++)
          await mouse("mouseMoved", p.x + (p.tx - p.x) * i / 10, p.y + (p.ty - p.y) * i / 10, 1);
        await mouse("mouseReleased", p.tx, p.ty, 0);
        await inPage(id, () => document.querySelectorAll("iframe,frame,object,embed")
          .forEach((f) => f.style.removeProperty("pointer-events"))).catch(() => {});
      }
      return "dragged";
    }
    case "press_key":
      parseKey(a.key);
      await ask(/Enter$|\+/.test(a.key), "Press a key", a.key);
      if (await inPage(id, focusInFrame)) throw new Error("Focus is inside an embedded frame. Keys are not sent there.");
      await pressKey(id, a.key); await waitForLoad(id); return "pressed";
    case "scroll":
      await inPage(id, (dy) => window.scrollBy(0, dy), [a.direction === "up" ? -700 : 700]);
      return "scrolled";
    case "run_javascript": {
      if (!s.allowJs) throw new Error("Running JavaScript is not allowed in the extension settings");
      await ask(true, "Run JavaScript (can do anything on this page)", "", a.code);
      const out = await cdp(id, "Runtime.evaluate", { expression: a.code, returnByValue: true, awaitPromise: true });
      if (out.exceptionDetails) throw new Error(out.exceptionDetails.exception?.description || out.exceptionDetails.text);
      return out.result.value ?? null;
    }
    default: throw new Error("Unknown tool: " + tool);
  }
}

// A download can be redirected, so check where it really came from.
chrome.downloads.onChanged.addListener(async ({ id }) => {
  const { downloads = [] } = await chrome.storage.session.get("downloads");
  if (!downloads.includes(id)) return;
  const [item] = await chrome.downloads.search({ id });
  if (!item) return;
  try { checkUrl(item.finalUrl || item.url, await settings()); }
  catch {
    await chrome.downloads.cancel(id).catch(() => {});
    await chrome.downloads.removeFile(id).catch(() => {});
    await chrome.downloads.erase({ id });
  }
});

// Keyboard shortcut for the task panel.
chrome.commands.onCommand.addListener((command, tab) => {
  if (command === "open-panel") chrome.sidePanel.open({ windowId: tab.windowId });
});

chrome.alarms.create("wake", { periodInMinutes: 0.5 });
chrome.alarms.onAlarm.addListener(poll);
chrome.storage.onChanged.addListener(poll);
chrome.runtime.onStartup.addListener(poll);
chrome.runtime.onInstalled.addListener(poll);
poll();
