# Security

Agent Bridge lets software act inside your logged-in browser. Treat it with care.

## Protections
- Off until you turn it on; **STOP AGENT** turns it off.
- By default it asks before every change and works only on allowed sites.
- The server listens on `127.0.0.1`, requires a secret token, checks the Host
  header and refuses requests from web pages.
- Only http and https pages can be controlled, so the agent cannot click the
  extension's own approval window through these tools.
- The built-in agent uploads only files you attach in the panel. Voice cannot
  approve actions.
- Uploads are limited to files in `AgentBridge/uploads`, and every upload and
  download needs approval.
- A click is cancelled if something moves over the approved element, and keys
  are not sent into embedded frames.
- Page dialogs are closed automatically; questions are answered Cancel.
- The log keeps the last 200 actions without typed text or code.

## Known risks
- A hostile page may still find ways to mislead these checks; a page controls
  what it displays. A blocked site's address can still be requested through a
  redirect, although the agent cannot then read it.
- The agent reads allowed pages **without asking**, using your logins.
- A web page can contain text that tries to trick your agent.
- "Risky actions only" guesses from English button names and can miss one.
- Screenshots show the whole visible page, including embedded frames from sites
  that are not on your list.
- Approved JavaScript can reach any site the page can.
- The token is stored unencrypted on your computer. Never share it.
- There has been no independent security review.

## Advice
Use a separate browser profile. Keep banking and email off the allowed list.
Keep approvals on "every change".

## Reporting a problem
Use GitHub's private vulnerability reporting on the repository's Security tab if
it is enabled. Otherwise open an issue asking for a private contact, without
details of the flaw.
