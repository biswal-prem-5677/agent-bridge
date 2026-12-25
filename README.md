<p align="center"><img src="assets/banner.svg" alt="Agent Bridge" width="100%"></p>

<p align="center">
<img alt="Manifest V3" src="https://img.shields.io/badge/extension-Manifest%20V3-253878">
<img alt="Node 18+" src="https://img.shields.io/badge/node-18%2B-2e7d32">
<img alt="MCP" src="https://img.shields.io/badge/protocol-MCP-6a4bc4">
<img alt="No npm dependencies" src="https://img.shields.io/badge/npm%20dependencies-0-0a7e70">
</p>

Agent Bridge is a browser extension plus a small local server. Together they let
an AI agent open tabs, read pages, click and type in your own browser, while you
decide what it may touch.

## Features
- **Works with any MCP client**, or anything on your computer that can send HTTP
- **Approval windows** before changes
- **Allowed and blocked sites**, read-only mode and a Stop button
- **Activity log** that leaves out typed text and code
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
| Settings | Approval (sample) | Voice task |
|---|---|---|
| <img src="assets/settings.png" width="230" alt="Settings popup"> | <img src="assets/approval.png" width="260" alt="Approval window"> | <img src="assets/voice.png" width="260" alt="Voice task page"> |

## Quick start
```bash
git clone https://github.com/biswal-prem-5677/agent-bridge.git
cd agent-bridge
node server/server.js   # creates your token, then press Ctrl+C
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
| [Security](SECURITY.md) | Protections and known risks |

## Status
In development. Tested in Chromium with scripted commands. Not yet tested with a
live AI agent, a real microphone, Chrome, Edge or Brave. No independent security
review. Read [Security](SECURITY.md) before using it on accounts that matter.

**Not supported:** Firefox, Safari, phone browsers, file upload and download,
content inside iframes and shadow DOM, drag and drop, keyboard shortcuts.

## Project layout
```
extension/   the browser extension
server/      local server (MCP + HTTP)
docs/        guides
assets/      images used in this page
```
