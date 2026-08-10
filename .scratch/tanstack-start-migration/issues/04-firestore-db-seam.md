# 04 — Firestore db/ seam: typed modules per collection

**What to build:** One single place in the codebase that every future screen goes through for reading or writing `juara_leads`, `juara_users`, `juara_campaigns`, `juara_packages`, and `juara_config` — no screen or component ever calls the Firestore SDK directly. Each module's read/write shape matches the existing collection's field names exactly (no schema changes).

**Blocked by:** 02

**Status:** ready-for-agent

- [ ] A typed module exists for each of the five collections, covering every read/write operation the current app performs against it.
- [ ] Writing through the new module and reading the result back with the old app's Firestore listeners shows no shape drift.
- [ ] No other part of the new codebase imports the Firestore SDK directly (only these five modules do).
- [ ] The legacy `juara_agents` collection and `juara_config/assignments` document are reachable through this seam as-is (not restructured).
