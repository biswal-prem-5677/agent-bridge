# Publishing to the Chrome Web Store

You need a Chrome Web Store developer account (one-time registration fee).

1. Zip the contents of `extension/` so `manifest.json` is at the top:
   `cd extension && zip -r ../agent-bridge.zip .`
2. Upload it in the developer dashboard.
3. Use the text below, add screenshots at the size the dashboard asks for, and
   link to [PRIVACY.md](PRIVACY.md).

**Summary:** Let your own AI agent use your browser, with your permission.

**Description:** Give tasks to the built-in agent using your own AI API key, or connect an agent on
your computer. You
choose the sites, approve changes, and can stop it at any time. Connecting your own
agent requires the companion server from the project's GitHub page.

**Permission reasons**

| Permission | Why |
|---|---|
| `debugger` | Send real clicks and key presses, take screenshots |
| `scripting`, all sites | Read and act on pages you allow |
| `tabs` | List, open, switch and close tabs |
| `sidePanel` | The task panel |
| `downloads` | Downloads you approve |
| `storage`, `alarms` | Settings, log, reconnecting |

Expect a careful review, and possibly rejection, because of `debugger` and
access to all sites.
