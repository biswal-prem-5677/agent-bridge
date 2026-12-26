// Talks to the AI model. Two formats cover most providers: Anthropic and OpenAI-compatible.
const PROVIDERS = {
  anthropic: "https://api.anthropic.com",
  openai: "https://api.openai.com/v1",
  gemini: "https://generativelanguage.googleapis.com/v1beta/openai",
  custom: ""
};

async function post(url, headers, body, signal) {
  const res = await fetch(url, {
    method: "POST", redirect: "error", // a redirect could carry the key to another server
    headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body), signal
  });
  if (!res.ok) throw new Error(`The AI service answered ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return res.json();
}

// Old page snapshots are large and out of date, so only the latest two are sent again.
function shorten(results) {
  const big = results.filter((r) => r.content.length > 2000);
  for (const r of big.slice(0, -2)) r.content = "(old page snapshot removed; take a new one if needed)";
}

// Returns a chat that keeps its own history in the provider's format.
function createChat(config, system, tools) {
  const base = config.base.replace(/\/+$/, "");
  const messages = [];

  if (config.provider === "anthropic") return {
    user: (text) => messages.push({ role: "user", content: text }),
    async next(signal) {
      shorten(messages.flatMap((m) => Array.isArray(m.content) ? m.content.filter((c) => c.type === "tool_result") : []));
      const out = await post(`${base}/v1/messages`, {
        "x-api-key": config.key, "anthropic-version": "2023-06-01", "anthropic-dangerous-direct-browser-access": "true"
      }, { model: config.model, max_tokens: 4096, system, messages,
        tools: tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.schema })) }, signal);
      messages.push({ role: "assistant", content: out.content });
      const cut = out.stop_reason === "max_tokens";
      return {
        text: out.content.filter((c) => c.type === "text").map((c) => c.text).join("\n"),
        problem: cut ? "The reply was cut off." : out.stop_reason === "refusal" ? "The model declined." : "",
        calls: out.content.filter((c) => c.type === "tool_use")
          .map((c) => ({ id: c.id, name: c.name, args: c.input, broken: cut }))
      };
    },
    results: (list) => messages.push({ role: "user",
      content: list.map((r) => ({ type: "tool_result", tool_use_id: r.id, content: r.text, is_error: r.failed })) })
  };

  messages.push({ role: "system", content: system });
  return {
    user: (text) => messages.push({ role: "user", content: text }),
    async next(signal) {
      shorten(messages.filter((m) => m.role === "tool"));
      const out = await post(`${base}/chat/completions`, config.key ? { Authorization: `Bearer ${config.key}` } : {}, {
        model: config.model, messages,
        tools: tools.map((t) => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.schema } }))
      }, signal);
      const message = out.choices?.[0]?.message;
      const finish = out.choices?.[0]?.finish_reason;
      if (!message) throw new Error("The AI service sent an unexpected reply");
      messages.push(message);
      return {
        text: message.content || "",
        problem: finish === "length" ? "The reply was cut off."
          : finish === "content_filter" || message.refusal ? "The model declined." : "",
        calls: (message.tool_calls || []).map((c) => {
          let args = {}, broken = finish === "length";
          try { args = JSON.parse(c.function.arguments || "{}"); } catch { broken = true; }
          return { id: c.id, name: c.function.name, args, broken };
        })
      };
    },
    results: (list) => list.forEach((r) => messages.push({ role: "tool", tool_call_id: r.id, content: r.text }))
  };
}
