# 02 — Scaffold: injectable Firebase connection, Google auth gate, role model, authenticated shell

**What to build:** A person can open the new app, sign in with their Google account exactly as they do today, and land inside an authenticated shell (sidebar, header, notification area placeholder) once recognized. The three-tier role model (superadmin/admin/agent) is established, along with today's exact login-gate behavior: the bootstrap-admin account self-provisions and is continuously re-promoted on every login, pending/inactive accounts are held out of the app, and an unrecognized Google account is routed to a request-access flow instead of the app shell. The Firestore/Auth connection is a value the app is given, not a module-level singleton, so it can be swapped for a test connection later.

**Blocked by:** None

**Status:** ready-for-agent

- [ ] Signing in with a Google account recognized as an approved user lands inside the authenticated shell.
- [ ] Signing in with the bootstrap-admin account grants/re-confirms superadmin on every login.
- [ ] Signing in with a pending or inactive account does not reach the app shell.
- [ ] Signing in with an unrecognized account reaches a request-access flow, not the app shell.
- [ ] The Firestore/Auth connection is passed into the app rather than referenced as a global singleton.
