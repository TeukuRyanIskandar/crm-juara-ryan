# 08 — Leads list: filters, pagination, URL-driven state

**What to build:** A sales agent or manager can view the leads list, apply filters, and page through results, with the current filter/page state reflected in the URL — so refreshing the page or sharing the link preserves exactly what they were looking at (unlike today, where a refresh always returns to the dashboard).

**Blocked by:** 04, 07

**Status:** ready-for-agent

- [ ] Applying a filter and refreshing the page preserves that filter.
- [ ] A paginated, filtered view's URL can be shared and reopened by another session showing the same results.
- [ ] An agent sees only their own leads; a manager/superadmin sees all leads (per the visibility selector from 07).
- [ ] List performance does not recompute the full unpaginated dataset on every render.
