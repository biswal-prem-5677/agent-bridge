# Tools and API

## Tools
"Ask: every change / risky" shows whether you are asked in that approval mode.

| Tool | Inputs | Every change | Risky only | Works in read-only |
|---|---|---|---|---|
| `get_task` | none | no | no | yes |
| `list_tabs` | none | no | no | yes |
| `snapshot` | `tabId?` | no | no | yes |
| `screenshot` | `tabId?` | no | no | yes |
| `switch_tab` | `tabId` | no | no | yes |
| `scroll` | `direction` | no | no | yes |
| `open_tab` | `url?` | yes | no | no |
| `navigate` | `url` | yes | no | no |
| `go_back` | `tabId?` | yes | no | no |
| `close_tab` | `tabId?` | yes | yes | no |
| `click` | `ref` | yes | if the label looks risky or is missing | no |
| `type` | `ref`, `text`, `submit?` | yes | if `submit` | no |
| `select_option` | `ref`, `option` | yes | no | no |
| `press_key` | `key` | yes | Enter and shortcuts | no |
| `drag` | `ref`, `toRef?` or `dx?`, `dy?` | yes | yes | no |
| `run_javascript` | `code` | always | always | no |
| `list_upload_files` | none | no | no | yes |
| `upload_file` | `ref`, `file` | always | always | no |
| `download` | `url` | always | always | no |
| `list_downloads` | none | no | no | yes |

`?` means optional. Without `tabId`, the active tab is used.

- `ref` values come from the latest `snapshot`.
- `snapshot` returns up to 300 elements and 15,000 characters of text.
- `press_key` accepts letters, digits, Enter, Tab, Escape, Backspace, Delete,
  arrows, PageUp, PageDown, Home and End, with `Alt+`, `Control+`, `Meta+` or
  `Shift+`. Shortcuts go to the page, not to the browser's menus.
- `drag` works in the main page, not inside embedded frames.

## Frames and shadow DOM
- `snapshot` reads inside shadow DOM, open or closed.
- Embedded frames appear under `frames`, with refs like `f12-e3`. Frames from
  sites that are not allowed are left out. Up to 10 frames are included.
- Clicks and typing inside frames use script events, which a few sites ignore.

## Files
- Put files in `AgentBridge/uploads` in your home folder. The agent can upload
  only those, up to 10 MB each.
- `download` saves to the browser's download folder.

## Time limits
| What | Limit |
|---|---|
| Answering an approval window | 50 seconds, then denied |
| Waiting for the browser | 90 seconds |
| `get_task` waiting for a task | 50 seconds |

## HTTP
The server listens on `127.0.0.1` only. Every request needs
`Authorization: Bearer <token>`.

Run a tool (macOS and Linux shell):
```bash
curl http://127.0.0.1:8765/call \
  -H "Authorization: Bearer $(cat ~/.agent-bridge-token)" \
  -d '{"tool":"list_tabs","args":{}}'
```
The reply is `{"result": ...}` or `{"error": "..."}`.

`POST /task` with `{"text":"..."}` queues a task (up to 4000 characters).
`/next` and `/result` are used by the extension.
