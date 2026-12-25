async function show() {
  const { log = [] } = await chrome.storage.local.get("log");
  document.getElementById("rows").replaceChildren(...log.slice().reverse().map((e) => {
    const tr = document.createElement("tr");
    for (const text of [new Date(e.time).toLocaleString(), e.tool, e.site, e.outcome])
      tr.insertCell().textContent = text;
    return tr;
  }));
}
document.getElementById("clear").onclick = () => chrome.storage.local.remove("log");
chrome.storage.onChanged.addListener(show);
show();
