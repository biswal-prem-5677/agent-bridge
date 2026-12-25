const $ = (x) => document.getElementById(x);
const say = (t) => ($("status").textContent = t);
const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
let rec = null;

function start() {
  if (rec) return;
  if (!Speech) return say("This browser has no speech recognition. Type instead.");
  const before = $("text").value ? $("text").value + " " : "";
  rec = new Speech();
  rec.lang = $("lang").value;
  rec.continuous = true;
  rec.interimResults = true;
  rec.onresult = (e) => ($("text").value = before + [...e.results].map((r) => r[0].transcript).join(""));
  rec.onerror = (e) => say("Voice error: " + e.error + ". Check microphone permission, or type.");
  rec.onend = () => { rec = null; $("talk").textContent = "Hold to talk"; };
  rec.start();
  $("talk").textContent = "Listening...";
  say("");
}
const stop = () => rec?.stop();

$("talk").onpointerdown = start;
window.addEventListener("pointerup", stop);
window.addEventListener("blur", stop);
document.addEventListener("keydown", (e) => {
  if (e.code !== "Space" || e.target.matches("textarea,select,button")) return;
  e.preventDefault();
  if (!e.repeat) start();
});
document.addEventListener("keyup", (e) => { if (e.code === "Space") stop(); });

$("copy").onclick = async () => { await navigator.clipboard.writeText($("text").value); say("Copied."); };
$("send").onclick = async () => {
  const text = $("text").value.trim();
  if (!text) return say("Say or type a task first.");
  const s = await chrome.storage.local.get(defaults);
  try {
    const res = await fetch(`http://127.0.0.1:${s.port}/task`, {
      method: "POST", headers: { Authorization: `Bearer ${s.token}` }, body: JSON.stringify({ text })
    });
    if (!res.ok) throw new Error();
    $("text").value = "";
    say("Sent. Now tell your agent: get my browser task.");
  } catch { say("Could not send. Is your agent running, and the token saved?"); }
};
