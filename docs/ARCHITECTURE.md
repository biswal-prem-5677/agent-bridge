# Architecture

| Part | File | Job |
|---|---|---|
| Server | `server/server.js` | Speaks MCP to the agent and HTTP to the extension |
| Worker | `extension/background.js` | Checks permissions, runs actions, writes the log |
| Settings | `extension/popup.*`, `defaults.js` | Your choices |
| Approval | `extension/approve.*` | Allow or Deny window |
| Voice | `extension/voice.*` | Speech to task |
| Log | `extension/log.*` | Recent activity |

## Request flow
```mermaid
sequenceDiagram
  participant A as Agent
  participant S as Server
  participant E as Extension
  participant U as You
  E->>S: GET /next (waits)
  A->>S: tool call
  S-->>E: job
  E->>E: check settings and site
  opt approval needed
    E->>U: approval window
    U-->>E: Allow or Deny
  end
  E->>S: POST /result
  S-->>A: result
```

## Design choices
- **Long polling** to localhost, so the extension opens no port.
- **Debugger protocol** for clicks, typing and screenshots, so pages receive
  real input events.
- **No npm dependencies.**
- If several agents start the server, the first owns the port and the others
  forward to it.
