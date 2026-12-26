# Privacy

Agent Bridge has no accounts, analytics or servers of its own.

With the **built-in agent**, your task and the pages it reads are sent from your
browser to the AI provider you set up. Your API key is stored unencrypted in the
browser and sent only to the server address you save.

| Data | Where it goes |
|---|---|
| Page text, elements, screenshots | From your browser to the server on your computer, then to **the AI agent you connected**. Your agent may send it to its provider. |
| Files you upload | From `AgentBridge/uploads` to the website you approve. |
| Settings, token, activity log | Stored in your browser. The token is also in your home folder. |
| Files you attach | Stay in the panel until you approve an upload to a website. Only file names go to the AI provider. |
| Voice | Your browser's speech service, which may send audio to its maker. |

Removing the extension deletes its settings and log. Delete
`~/.agent-bridge-token` and `~/AgentBridge` to remove the rest.
