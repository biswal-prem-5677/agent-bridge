# Troubleshooting

| Problem | What to do |
|---|---|
| Popup says "Token does not match" | Copy the token from `.agent-bridge-token` again and Save. |
| "Browser did not answer" | Check access is ON, and the token and port match. Wait 30 seconds after starting the agent. |
| "This site is not allowed" | Add the domain under Allowed sites and Save. Check Blocked sites. |
| "The user did not approve" | The window was denied, closed or ignored for 50 seconds. |
| "Read-only mode is on" | Untick Read only. |
| "Element not found" | The page changed. Ask the agent to take a new snapshot. |
| "Element is covered" | Close the popup or cookie banner on the page. |
| Yellow "debugging this browser" bar | Expected. Pressing Cancel turns agent access off. |
| "The AI service answered 401" or "403" | Check the API key and provider under Settings. |
| "The AI service answered 404" | Copy the model name exactly, and check the server address. |
| "The AI service answered 429" | You hit the provider's limit. Wait, or check your billing. |
| "Failed to fetch" | Check your connection and the server address. Redirects are refused. |
| Give a task opens a tab, not a side panel | Your browser has no side panel. The tab works too. |
| Alt+Shift+A does nothing | Set the shortcut at `chrome://extensions/shortcuts`. |
| Voice error | Allow the microphone, or try Chrome or Edge. You can also type the task. |
| Task not received | The agent must be running, then ask it to "get my browser task". |
| Internal pages refused | Only http and https pages are supported. |
