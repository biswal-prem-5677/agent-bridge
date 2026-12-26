<p align="center"><img src="assets/banner.svg" alt="Agent Bridge" width="100%"></p>

<p align="center">
<a href="https://github.com/biswal-prem-5677/agent-bridge/actions/workflows/test.yml"><img alt="Tests" src="https://github.com/biswal-prem-5677/agent-bridge/actions/workflows/test.yml/badge.svg"></a>
<img alt="Manifest V3" src="https://img.shields.io/badge/extension-Manifest%20V3-253878">
<img alt="Node 18+" src="https://img.shields.io/badge/node-18%2B-2e7d32">
<img alt="MCP" src="https://img.shields.io/badge/protocol-MCP-6a4bc4">
<img alt="No npm dependencies" src="https://img.shields.io/badge/npm%20dependencies-0-0a7e70">
</p>

Agent Bridge is a browser extension that lets an AI agent open tabs, read pages,
click and type in your own browser, while you decide what it may touch. Use the
built-in agent with your own API key, or connect your own agent through the
included local server.

## Features
- **Hands-free voice:** speak a task, hear the reply, say "stop" to end
- **Attachments:** the agent can upload only the files you attach
- **Built-in agent:** type or speak a task in the side panel (bring your own AI
  API key). No Node.js needed for this
- **Works with any MCP client**, or anything on your computer that can send HTTP
- **Approval windows** before changes
- **Allowed and blocked sites**, read-only mode and a Stop button
- **Activity log** that leaves out typed text and code
- **Frames, shadow DOM, uploads and downloads**
- **Drag and drop and keyboard shortcuts**
- **Voice tasks**: speak, check the text, send it to your agent

## How it works
```mermaid
flowchart LR
  A[AI agent] -- MCP or HTTP --> S[server.js<br>on your computer]
  E[Extension] -- asks for work --> S
  E --> B[Your browser tabs]
  U((You)) -- approve, stop, speak --> E
```

## Screenshots
<p align="center"><img src="assets/agent.png" width="260" alt="Task panel"></p>

| Settings | Approval (sample) | Voice task |
|---|---|---|
| <img src="assets/settings.png" width="230" alt="Settings popup"> | <img src="assets/approval.png" width="260" alt="Approval window"> | <img src="assets/voice.png" width="260" alt="Voice task page"> |

## Quick start (built-in agent)
1. Load the `extension` folder (see the [setup guide](docs/SETUP.md)).
2. Click the icon, turn **Agent access ON**, Save.
3. Open a website, click **Give a task**, set up your AI model and press
   **Allow this site**.
4. Type or speak your task and press **Send**. Reply to continue, or press
   **New chat**.

## Quick start (your own agent, over MCP)
```bash
git clone https://github.com/biswal-prem-5677/agent-bridge.git
cd agent-bridge
node server/server.js --setup   # shows your token and agent settings
```
Then load the `extension` folder in your browser and connect your agent.
Follow the [setup guide](docs/SETUP.md).

## Documentation
| Guide | What is inside |
|---|---|
| [Setup](docs/SETUP.md) | Install, connect an agent, settings, voice |
| [Tools and API](docs/API.md) | Every tool, approvals, HTTP calls |
| [Architecture](docs/ARCHITECTURE.md) | Components and request flow |
| [Troubleshooting](docs/TROUBLESHOOTING.md) | Common problems |
| [Privacy](docs/PRIVACY.md) | What data goes where |
| [Store listing](docs/STORE.md) | Publishing the extension |
| [Security](SECURITY.md) | Protections and known risks |

## Status
In development. Tested in Chromium with scripted commands and a simulated
AI service and microphone. Not yet tested with a live AI model, a real microphone, Chrome, Edge or Brave. No independent security
review. Read [Security](SECURITY.md) before using it on accounts that matter.

**Not supported yet:** Firefox, Safari and phone browsers.

## Project layout
```
extension/   the browser extension
server/      local server (MCP + HTTP)
docs/        guides
tests/       end-to-end test
assets/      images used in this page
```
