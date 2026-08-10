# 05 — Pricing calculation module

**What to build:** A pure calculation that takes a lead's room mix and whether the school-holiday surcharge applies, and returns the same package price the current app would compute.

**Blocked by:** 02

**Status:** ready-for-agent

- [x] Matches today's output across a representative set of room-mix combinations, with and without the school-holiday surcharge.
- [x] Is a pure function with no Firestore or UI dependency, callable from both the lead form and any future automated test.

## Comments

**Implementation notes (2026-08-10):** One new framework-free module, `app/lib/domain/pricing.ts`, ported from the legacy lead form's `autoVal`/`bilikPrice`/`pkgPrice` (`public/index.html:1681-1686`, `3238-3272`) and the room-code list `ROOM_CODES` (`public/index.html:3180`):

- `calculatePackagePrice(pkg, roomMix, schoolHolidaySurcharge)` — sums each room-mix entry's per-pax rate times its pax. Matches the legacy form's behavior once a lead's room mix is fully allocated, which is the only state a *saved* lead can be in: `saveLead` (`public/index.html:3325-3328`) rejects any mismatch between allocated and total pax before writing, so the legacy form's separate "nothing allocated yet" fallback path (falling back to `pkgPrice(pkg) * totalPax`) never applies to a persisted lead and isn't ported here — this module's contract is explicitly "a lead's room mix," not live in-progress form state.
- `roomRate(pkg, room, schoolHolidaySurcharge)` — per-room-type rate: a package's `bilik[room]` override when truthy, else its base `price`, plus `SCHOOL_HOLIDAY_SURCHARGE_PER_PAX` (750, was `CS_AMOUNT`) when the surcharge applies. Preserves the legacy `bilikPrice`'s truthy (not nullish) check on purpose — a package with an explicit `0` or `''` room override falls back to the base price today, and this ports that quirk exactly rather than silently correcting it.
- Room-mix entries with an unrecognized `bilik` code are ignored, matching `loadRoomAllocation`'s (`public/index.html:3194-3203`) own defensiveness when loading a lead's `bilikDetail` back into the form.
- `PricingPackage` is a minimal structural type (`price?: unknown; bilik?: unknown`) rather than an import of `db/packages.ts`'s `PackageRecord`, so this module stays free of any dependency on the Firestore seam — a `PackageRecord` satisfies it structurally with no cast needed at call sites.

  Verified manually (per spec.md's single-test-seam decision — no isolated unit test; this module has no Firestore/UI dependency to exercise, and will be covered transitively once wired into the lead form's route-level tests starting at ticket 09): cross-checked `calculatePackagePrice` against a hand-reimplementation of the legacy `bilikPrice`/`autoVal` math across 8 room-mix combinations — single and multi-room mixes, with/without the surcharge, a package with per-room `bilik` overrides, a package with a falsy `b4:0`/`b3:''` override that must fall back to base price, a string-typed override (`'4200'`), a missing package, and an empty room mix — all 8 produced identical totals to the legacy formula.
