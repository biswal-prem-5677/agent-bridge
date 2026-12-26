# Setup

## Built-in agent (easiest)
1. Load the extension (step 2 below).
2. Click its icon, turn **Agent access ON** and Save.
3. Open a website, click the icon again and press **Give a task**.
4. Under **AI model settings**, choose your provider, copy the exact model name
   from the provider's model list, paste your API key and Save.
5. Type your task and press **Send** (or Enter). If access is off or a site is
   new, the panel asks you there. Reply to continue, or press **New chat**.
   The chat is lost when the panel closes.

Press **Alt+Shift+A** to open the panel (change it at
`chrome://extensions/shortcuts`). **Attach** files you want it to upload.
**Hands-free** listens, sends, reads the reply aloud and listens again; say
"stop" to end. Approvals always need a click.

Providers usually charge per use. JavaScript is only available to MCP agents.

The rest of this page is for connecting your own agent.

## You need
- A desktop Chromium browser (Chrome, Edge, Brave or Chromium)
- Node.js 18 or newer
- An AI agent that supports MCP, or one that can send HTTP requests locally

## 1. Get the code
Clone the repository, or use **Code > Download ZIP**. Keep the folder in a
permanent place.

## 2. Load the extension
1. Open `chrome://extensions` (or `edge://extensions`, `brave://extensions`).
2. Turn on **Developer mode**.
3. Click **Load unpacked** and choose the `extension` folder.

## 3. Create your token
Run `node server/server.js --setup`. It prints your token and the exact settings
to paste into your agent. Do not share the output.

## 4. Configure the extension
Click its icon. Open **Connection and advanced** and paste the token, add the
sites your agent may use (for example `wikipedia.org`, or use **Allow this
site**), tick **Agent access ON** and press **Save**. The top of the popup shows
**Connected** once your agent is running.

## 5. Connect your agent
Add this to your MCP client's configuration, with the full path on your computer:

```json
{
  "mcpServers": {
    "agent-bridge": {
      "command": "node",
      "args": ["/full/path/agent-bridge/server/server.js"]
    }
  }
}
```
On Windows, use forward slashes in the path, or double each backslash.

Restart the agent. Try: "Open https://wikipedia.org and search for Jaipur."
Click **Allow** in each approval window.

## Settings
| Setting | Default | Meaning |
|---|---|---|
| Agent access ON | off | Master switch |
| Token | empty | Must match the token file |
| Port | 8765 | If changed, also set `AGENT_BRIDGE_PORT` for the server |
| Read only | off | Agent can look, not change |
| Allow JavaScript | off | Lets the agent run code, with approval each time |
| Ask me before | every change | Or risky actions only, or nothing except JavaScript |
| Only work on allowed sites | on | Limits the agent to your list |
| Allowed sites | empty | One domain per line, subdomains included |
| Blocked sites | empty | Always refused |

## Voice tasks
1. Click the extension icon, then **Speak a task**.
2. Hold **Hold to talk** (or Space) and speak. Allow the microphone if asked.
3. Check the text and press **Send to agent**.
4. Tell your agent: "get my browser task".

The agent must be running. Tasks are kept in memory and are lost if the server
stops. Speech recognition comes from your browser and may send audio to its
maker's servers. It may not work in Brave or Chromium.

## Updating
Get the new code into the same folder, press reload on the extensions page and
restart your agent.
