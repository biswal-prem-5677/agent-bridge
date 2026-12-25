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
