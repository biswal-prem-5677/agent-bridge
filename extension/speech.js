// Voice: hold to talk, or hands-free (listen, send, read the reply aloud, listen again).
// Voice can give tasks and stop them. It can never approve an action.
const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
let listening = null;
let handsFree = false;

chrome.storage.local.get({ lang: "en-IN" }).then(({ lang }) => ($("lang").value = lang));
$("lang").onchange = () => chrome.storage.local.set({ lang: $("lang").value });

function listen(continuous, onDone) {
  if (!Speech) return say("Voice is not available here. Type instead.");
  if (listening) return;
  const before = $("task").value ? $("task").value + " " : "";
  let failed = false;
  listening = new Speech();
  listening.lang = $("lang").value;
  listening.continuous = continuous;
  listening.interimResults = true;
  listening.onresult = (e) => ($("task").value = before + [...e.results].map((r) => r[0].transcript).join(""));
  listening.onerror = (e) => {
    if (e.error === "no-speech" || e.error === "aborted") return;
    failed = true;
    say("Voice failed. Open \"Speak a task\" from the popup once to allow the microphone.");
  };
  listening.onend = () => { listening = null; $("talk").textContent = "Hold to talk"; onDone?.(failed); };
  listening.start();
  $("talk").textContent = "Listening...";
}

function setHandsFree(on) {
  handsFree = on;
  $("voice").setAttribute("aria-pressed", on);
  if (!on) { listening?.abort(); window.speechSynthesis?.cancel(); }
}

function nextCommand() {
  if (!handsFree || controller) return;
  listen(false, async (failed) => {
    if (failed) return setHandsFree(false);
    if (!handsFree) return;
    const said = $("task").value.trim();
    if (/^(stop|stop listening|बंद करो|रुको)[.!]?$/i.test(said)) {
      $("task").value = "";
      return setHandsFree(false);
    }
    if (said) await run();
    setTimeout(nextCommand, 300);
  });
}

// Reads a reply aloud, so the microphone only reopens after it has finished.
function speak(text) {
  if (!handsFree || !window.speechSynthesis) return Promise.resolve();
  return new Promise((resolve) => {
    const voice = new SpeechSynthesisUtterance(text.slice(0, 600));
    voice.lang = $("lang").value;
    voice.onend = voice.onerror = () => resolve();
    speechSynthesis.speak(voice);
    setTimeout(resolve, 45000);
  });
}

$("voice").onclick = () => { setHandsFree(!handsFree); nextCommand(); };
$("talk").onpointerdown = () => { if (!handsFree) listen(true); };
window.addEventListener("pointerup", () => { if (!handsFree) listening?.stop(); });
