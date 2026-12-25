const $ = (id) => document.getElementById(id);

chrome.storage.local.get(defaults).then((s) => {
  for (const [k, v] of Object.entries(s)) {
    if (typeof defaults[k] === "boolean") $(k).checked = v; else $(k).value = v;
  }
});

$("save").onclick = async () => {
  const s = {};
  for (const k of Object.keys(defaults)) {
    s[k] = typeof defaults[k] === "boolean" ? $(k).checked : $(k).value.trim();
  }
  s.port = Number(s.port) || 8765;
  await chrome.storage.local.set(s);
  $("status").textContent = s.enabled ? "Saved. Agent access is ON." : "Saved. Agent access is OFF.";
};

$("stop").onclick = async () => {
  await chrome.storage.local.set({ enabled: false });
  $("enabled").checked = false;
  $("status").textContent = "Stopped. Agent access is OFF.";
};

// Shows whether the local server is reachable with the saved token.
async function showConnection() {
  const s = await chrome.storage.local.get(defaults);
  let text = "Off", state = "";
  if (s.enabled && !s.token) [text, state] = ["On. Built-in agent ready to use", "ok"];
  else if (s.enabled) {
    try {
      const res = await fetch(`http://127.0.0.1:${s.port}/ping`, { headers: { Authorization: `Bearer ${s.token}` } });
      [text, state] = res.ok ? ["Connected", "ok"] : ["Token does not match", "bad"];
    } catch { [text, state] = ["Start your agent to connect", "bad"]; }
  }
  $("connection").textContent = text;
  $("connection").className = "muted " + state;
}
showConnection();
chrome.storage.onChanged.addListener(showConnection);

$("allowSite").onclick = async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  let url;
  try { url = new URL(tab.url); } catch {}
  if (!url || !/^https?:$/.test(url.protocol)) return ($("status").textContent = "This page cannot be allowed.");
  const { allowed } = await chrome.storage.local.get(defaults);
  const list = new Set(allowed.split(/\s+/).filter(Boolean)).add(url.hostname);
  $("allowed").value = [...list].join("\n");
  await chrome.storage.local.set({ allowed: $("allowed").value });
  $("status").textContent = `${url.hostname} is now allowed.`;
};

$("openAgent").onclick = async () => {
  try {
    const { id } = await chrome.windows.getCurrent();
    await chrome.sidePanel.open({ windowId: id });
    window.close();
  } catch {
    chrome.tabs.create({ url: "agent.html" }); // browsers without a side panel
  }
};
