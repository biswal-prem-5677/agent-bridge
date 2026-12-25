const id = location.hash.slice(1);
const $ = (x) => document.getElementById(x);
const answer = (ok) => chrome.runtime.sendMessage({ type: "approval-answer", id, ok });

chrome.runtime.sendMessage({ type: "approval-info", id }).then((info) => {
  if (!info) return window.close();
  $("action").textContent = info.action;
  $("site").textContent = info.site ? "On: " + info.site.slice(0, 200) : "";
  $("target").textContent = info.code || info.target || "";
  // Short delay so a click already in progress cannot approve by accident.
  setTimeout(() => ($("allow").disabled = false), 800);
});
$("allow").onclick = () => answer(true);
$("deny").onclick = () => answer(false);
