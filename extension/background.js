importScripts("defaults.js");
const settings = () => chrome.storage.local.get(defaults);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const attached = new Set();
let polling = false;

async function poll() {
  if (polling) return;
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
    await detachAll();
  }
}

async function detachAll() {
  for (const tabId of attached) await chrome.debugger.detach({ tabId }).catch(() => {});
  attached.clear();
}

function matches(url, list) {
  let host;
  try { host = new URL(url).hostname.replace(/\.$/, ""); } catch { return false; }
  return list.split(/\s+/).filter(Boolean).some((entry) => {
    const d = entry.toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "");
    return host === d || host.endsWith("." + d);
  });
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
  checkUrl(tab.pendingUrl || tab.url, s);
  return tab;
}

async function cdp(tabId, method, params = {}) {
  if (!attached.has(tabId)) {
    await chrome.debugger.attach({ tabId }, "1.3");
    attached.add(tabId);
  }
  return chrome.debugger.sendCommand({ tabId }, method, params);
}
chrome.debugger.onDetach.addListener((source, reason) => {
  attached.delete(source.tabId);
  // Pressing "Cancel" on the browser's debugging banner switches access off.
  if (reason === "canceled_by_user") chrome.storage.local.set({ enabled: false });
});

async function inPage(tabId, func, args = []) {
  const [out] = await chrome.scripting.executeScript({ target: { tabId }, func, args });
  return out.result;
}

async function waitForLoad(tabId) {
  await sleep(300);
  for (let i = 0; i < 50; i++) {
    if ((await chrome.tabs.get(tabId)).status === "complete") return;
    await sleep(200);
  }
}

// Runs inside the web page.
function readPage() {
  const map = (window.__agentRefs = {});
  const selector = 'a[href],button,input,textarea,select,summary,[role=button],[role=link],[role=tab],[role=checkbox],[role=menuitem],[role=option],[contenteditable=""],[contenteditable=true],[onclick]';
  const elements = [];
  let n = 0;
  for (const el of document.querySelectorAll(selector)) {
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height || getComputedStyle(el).visibility === "hidden") continue;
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
    if (n >= 300) break;
  }
  return { url: location.href, title: document.title, text: (document.body?.innerText || "").slice(0, 15000), elements };
}

// Runs inside the web page.
function locate(ref) {
  const el = window.__agentRefs?.[ref];
  if (!el?.isConnected) return { error: "Element not found. Take a new snapshot." };
  el.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
  const r = el.getBoundingClientRect();
  const x = r.left + r.width / 2, y = r.top + r.height / 2;
  const top = el.getRootNode().elementFromPoint(x, y);
  if (top && !el.contains(top) && !top.contains(el) && !top.closest("label")?.contains(el))
    return { error: "Element is covered by something else (popup or banner?)" };
  const label = el.getAttribute("aria-label") || el.innerText || el.value || el.title || el.name || "";
  return { x, y, label: el.type === "password" ? "password field" : label.trim().slice(0, 120) };
}

// Runs inside the web page.
function prepareField(ref) {
  const el = window.__agentRefs?.[ref];
  if (!el?.isConnected) return { error: "Element not found. Take a new snapshot." };
  el.focus();
  if (el.isContentEditable) getSelection().selectAllChildren(el);
  else if (el.select) el.select();
  else return { error: "This element does not accept text" };
  return {};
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

async function pressKey(tabId, key) {
  if (!KEYS[key]) throw new Error("Supported keys: " + Object.keys(KEYS).join(", "));
  const [code, text] = KEYS[key];
  const base = { key, code: key, windowsVirtualKeyCode: code };
  await cdp(tabId, "Input.dispatchKeyEvent", { ...base, type: text ? "keyDown" : "rawKeyDown", text });
  await cdp(tabId, "Input.dispatchKeyEvent", { ...base, type: "keyUp" });
}

const RISKY = /pay|buy|order|purchase|checkout|send|delete|remove|submit|confirm|publish|post|transfer|share|sign|accept|unsubscribe|cancel/i;
const approvals = new Map(); // id -> {info, finish}

// Shows a window with Allow / Deny. No answer within 50 seconds means Deny.
async function approve(s, risky, info) {
  if (s.approval === "never" && !info.code) return;
  if (s.approval === "risky" && !risky) return;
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
  if (msg.type === "approval-info") reply(approvals.get(msg.id)?.info || null);
  if (msg.type === "approval-answer") approvals.get(msg.id)?.finish(msg.ok === true);
});

chrome.storage.onChanged.addListener((changes) => {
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
  try { return await run(tool, a); }
  catch (e) { outcome = String(e.message || e).slice(0, 100); throw e; }
  finally {
    const { log = [] } = await chrome.storage.local.get("log");
    log.push({ time: Date.now(), tool, site, outcome });
    await chrome.storage.local.set({ log: log.slice(-200) });
  }
}

async function run(tool, a) {
  const s = await settings();
  if (!s.enabled) throw new Error("Agent access is turned off");
  if (s.readOnly && !["list_tabs", "snapshot", "screenshot", "switch_tab", "scroll"].includes(tool))
    throw new Error("Read-only mode is on");

  if (tool === "list_tabs") {
    return (await chrome.tabs.query({})).map((t) => isBlocked(t.url, s)
      ? { tabId: t.id, title: "(blocked)" }
      : { tabId: t.id, title: t.title, url: t.url, active: t.active });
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
  const site = tab.url || tab.pendingUrl;
  // Ask the person, then make sure the tab did not move while they were deciding.
  const ask = async (risky, action, target, code) => {
    await approve(s, risky, { action, target, site, code });
    const now = await chrome.tabs.get(id);
    if ((now.url || now.pendingUrl) !== site) throw new Error("The page changed. Take a new snapshot.");
  };
  if (tool === "close_tab") {
    await ask(true, "Close a tab", tab.title);
    await chrome.tabs.remove(id);
    return "closed";
  }
  await chrome.tabs.update(id, { active: true });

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
    case "snapshot": return inPage(id, readPage);
    case "screenshot": {
      const shot = await cdp(id, "Page.captureScreenshot", { format: "jpeg", quality: 70 });
      return { image: shot.data };
    }
    case "click": {
      const first = unwrap(await inPage(id, locate, [a.ref]));
      await ask(!first.label || RISKY.test(first.label), "Click", first.label || "(no label)");
      const { x, y, label } = unwrap(await inPage(id, locate, [a.ref]));
      if (label !== first.label) throw new Error("The element changed. Take a new snapshot.");
      const base = { x, y, button: "left", clickCount: 1 };
      await cdp(id, "Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
      await cdp(id, "Input.dispatchMouseEvent", { ...base, type: "mousePressed" });
      await cdp(id, "Input.dispatchMouseEvent", { ...base, type: "mouseReleased" });
      await waitForLoad(id);
      return "clicked";
    }
    case "type":
    {
      const field = unwrap(await inPage(id, locate, [a.ref]));
      await ask(!!a.submit, a.submit ? "Type and press Enter" : "Type",
        `Into: ${field.label || "(no label)"}\nText: ${a.text}`);
      unwrap(await inPage(id, prepareField, [a.ref]));
      if (a.text) await cdp(id, "Input.insertText", { text: a.text });
      else await pressKey(id, "Delete");
      if (a.submit) { await pressKey(id, "Enter"); await waitForLoad(id); }
      return "typed";
    }
    case "select_option": await ask(false, "Choose from dropdown", a.option); unwrap(await inPage(id, choose, [a.ref, a.option])); return "selected";
    case "press_key": await ask(a.key === "Enter", "Press a key", a.key); await pressKey(id, a.key); await waitForLoad(id); return "pressed";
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

chrome.alarms.create("wake", { periodInMinutes: 0.5 });
chrome.alarms.onAlarm.addListener(poll);
chrome.storage.onChanged.addListener(poll);
chrome.runtime.onStartup.addListener(poll);
chrome.runtime.onInstalled.addListener(poll);
poll();
