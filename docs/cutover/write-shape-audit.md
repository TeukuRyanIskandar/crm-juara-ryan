# Write-shape audit (field-for-field)

This is the gate for ticket 26's second acceptance criterion: _"New-app
writes are confirmed to match the old app's document shape field-for-field for
each collection."_ A human must compare each Firestore field the new app
writes against the field the legacy app writes for the same logical action,
on the same live Firestore project, and confirm a field-for-field match.

## How to use this audit

1. For each collection below, the **new-app write entry point(s)** are listed
   as `file:function:line` in `app/lib/db/` plus the call site(s) in the
   routes/components that supply the field values (the db seam is
   deliberately dumb — `Record<string, unknown>` — so the field list is
   determined by the caller, not the seam).
2. The **field list** is the exact Firestore field name as written by the new
   app, with the source line.
3. The **legacy field + source line** is the matching field the legacy
   `public/index.html` writes for the same action.
4. Check the box when a field-for-field match has been verified on live data.

The db seam (`app/lib/db/`) makes **no schema changes** to any collection
(spec.md:105). Where the new app **intentionally omits** a legacy field, it
is stated explicitly with the ticket/spec reference — never hidden.

---

## `juara_leads`

New-app write entry points (the seam is `app/lib/db/leads.ts`):

| Action | Call site (file:line) | Seam fn | Fields written | Legacy source (`public/index.html`) | Match |
|---|---|---|---|---|---|
| Create lead | `app/components/leads/LeadForm.tsx:156-186` (`handleSubmit`) → `addLead` | `leads.ts:24 addLead` | `name, phone, negeri, pakej, pax, tarikh, campaign, agent, status, value, notes, cutiSekolah, bilikDetail, updatedAt, activityLog, createdAt, date, (closedAt)` | `saveLead` create branch `3330-3357` (data `3330-3341`, `createdAt` `3352`, `date` `3353`, `activityLog` `3354`, `closedAt` `3355`) | - [ ] field-for-field match verified — signed off by: ________ on ________ |
| Edit lead | `app/components/leads/LeadForm.tsx:174-182` → `updateLead` | `leads.ts:29 updateLead` | same base fields + `activityLog` (appended) + `closedAt` (only on fresh Closed transition) | `saveLead` edit branch `3344-3349` (`activityLog` `3346-3347`, `closedAt` `3348`) | - [ ] match verified — ________ on ________ |
| Drag status change | `app/routes/_authenticated/pipeline.tsx:78-81` (`handleDrop`) → `buildStatusChangePatch` → `updateLead` | `leads.ts:29 updateLead`; patch built at `app/lib/domain/pipeline.ts:53 buildStatusChangePatch` | `status, updatedAt, activityLog` (appended `Status → X`), `closedAt` + `value` (only on Closed-with-no-existing-value) | `tukarStatus` `3386-3396` (patch `3390`, `closedAt` `3392`, value auto-fill `3393`) | - [ ] match verified — ________ on ________ |
| Soft-delete (to recycle bin) | `app/routes/_authenticated/leads.tsx:157-160` (`handleSoftDelete`) → `softDeleteLead` | `leads.ts:40 softDeleteLead` (write `45-50`) | `deleted, deletedAt, deletedBy, deletedReason` | `askPadam` `askPadam` write `3411` | - [ ] match verified — ________ on ________ |
| Restore from recycle bin | `app/routes/_authenticated/recycle.tsx:90` → `restoreLead` | `leads.ts:54 restoreLead` (write `55-58`) | `deleted, restoredAt` | `restoreLead` `3419` | - [ ] match verified — ________ on ________ |
| Permanent purge | `app/routes/_authenticated/recycle.tsx:102, 121` → `deleteLead` | `leads.ts:61 deleteLead` | (document deleted — no fields) | `purgeAsk` → `API.deleteLead` `3429-3430` | - [ ] match verified — ________ on ________ |
| Rename fan-out (agent rename) | `app/routes/_authenticated/agent.tsx:436` → `updateLead` | `leads.ts:29 updateLead` | `agent` (re-pointed to new name) | rename fan-out `4215` (legacy `API.updateLead`) | - [ ] match verified — ________ on ________ |
| After-sales toggle | `app/routes/_authenticated/aftersales.tsx:72-75` (`toggleCheck`) → `updateLead` | `leads.ts:29 updateLead` | `asChecklist` (sparse `{ idx: boolean }`), `updatedAt` | inline `toggleAfterSalesCheck` write `3558` (`asChecklist`, `updatedAt`) | - [ ] match verified — ________ on ________ |
| After-sales note | `app/routes/_authenticated/aftersales.tsx:85-88` (`saveNote`) → `updateLead` | `leads.ts:29 updateLead` | `asNote`, `updatedAt` | inline `saveAfterSalesNote` write `3563` (`asNote`, `updatedAt`) | - [ ] match verified — ________ on ________ |

**Intentional notes:**
- The `activityLog` write is a **plain field overwrite of the whole array**, not
  an atomic Firestore `arrayUnion` — a straight port of legacy
  `saveLead`/`tukarStatus`. Two near-simultaneous writes on the same lead can
  race and drop an entry. This is a systemic write-model concern (deliberately
  preserved wart — spec.md:80), flagged for a future pass, not a shape
  mismatch.
- The lead-form `phone` is stored **raw** (legacy only ever used
  `normalizePhoneMY` for the length check, never for the write — ticket 09
  code-review finding). Shape match.
- The drag Closed auto-fill `value` uses a flat `price × pax` (+ surcharge)
  formula, matching legacy `tukarStatus` line 3393 exactly (simpler than the
  lead-form's room-mix-aware calculation, since a drag carries no room-mix
  context — ticket 11 notes). Shape match.

---

## `juara_users`

New-app write entry points (the seam is `app/lib/db/users.ts`):

| Action | Call site (file:line) | Seam fn | Fields written | Legacy source (`public/index.html`) | Match |
|---|---|---|---|---|---|
| Bootstrap admin self-provision | `app/lib/auth/auth-context.tsx:81-89` (`loadOrProvisionUser`) → `createUser` | `users.ts:41 createUser` | `email, name, role:'superadmin', status:'active', uid, createdAt, bootstrap` | bootstrap `setDoc` `2821` (`email, name, role:'superadmin', status:'active', uid, createdAt, bootstrap`) | - [ ] match verified — ________ on ________ |
| Bootstrap re-promotion on login | `app/lib/auth/auth-context.tsx:92` → `updateUser` | `users.ts:45 updateUser` | `role:'superadmin'` | re-promote `updateDoc` `2824` (`role:'superadmin'`) | - [ ] match verified — ________ on ________ |
| Login stamp (uid + lastLogin) | `app/lib/auth/auth-context.tsx:150` → `updateUser` | `users.ts:45 updateUser` | `uid, lastLogin` | login stamp `updateDoc` `2835` (`uid, lastLogin`) | - [ ] match verified — ________ on ________ |
| Request-access (pending) | `app/lib/auth/auth-context.tsx:204-212` (`submitAccessRequest`) → `createUser` | `users.ts:41 createUser` | `email, uid, name, phone, role:'agent', status:'pending', createdAt` | `requestAccess` `setDoc` `2797` (same fields) | - [ ] match verified — ________ on ________ |
| Approve pending / reject / status toggle | `app/routes/_authenticated/agent.tsx:152, 167, 182` → `saveUser` | `users.ts:50 saveUser` (merge) | `status` ('active'/'inactive') | `saveUser` approval/reject (`3706` → `API.saveUser` `2935`) | - [ ] match verified — ________ on ________ |
| Add agent (superadmin) | `app/routes/_authenticated/agent.tsx:388-396` → `saveUser` | `users.ts:50 saveUser` (merge) | `email, name, phone, cawangan, role, status:'active', createdAt` | `saveUser` add (`3706`) | - [ ] match verified — ________ on ________ |
| Edit agent (superadmin) | `app/routes/_authenticated/agent.tsx:424-429` → `saveUser` | `users.ts:50 saveUser` (merge) | `name, phone, cawangan, role` | `saveUser` edit (`3706`) | - [ ] match verified — ________ on ________ |
| Profile self-edit (phone/branch) | `app/routes/_authenticated/profile.tsx:148-152` → `saveUser` | `users.ts:50 saveUser` (merge) | `phone, cawangan, updatedAt` | `simpanProfil` `3865` (`phone, cawangan`) | - [ ] match verified — ________ on ________ |
| Profile photo upload | `app/routes/_authenticated/profile.tsx:176-179` → `saveUser` | `users.ts:50 saveUser` (merge) | `photoURL, updatedAt` | `hantarFotoProfil` `3850-3854` (`photoURL`) | - [ ] match verified — ________ on ________ |
| Profile photo remove | `app/routes/_authenticated/profile.tsx:203-206` → `saveUser` | `users.ts:50 saveUser` (merge) | `photoURL:'' , updatedAt` | `buangFotoProfil` `3856-3858` (`photoURL:''`) | - [ ] match verified — ________ on ________ |

**Intentional notes:**
- The new app stamps `updatedAt` on profile edits where legacy
  `simpanProfil`/`hantarFotoProfil`/`buangFotoProfil` did **not** — the new app
  adds an `updatedAt` bookkeeping field. This is an **additive** change (a field
  the old app never wrote), not a divergence from an existing legacy field,
  and matches the new app's own convention (every write stamps `updatedAt`).
  Flag for the human reviewer: confirm this additive `updatedAt` is
  acceptable against the old app's shape (the old app simply doesn't write
  it; it doesn't conflict).
- Agent identity stays a **display-name string**, not a stable ID — a
  deliberate temporary decision to preserve write compatibility during the
  parallel-run window (spec.md:24, 70, 104). The `agent` field on leads and
  the `name`-keyed `state_assignments` entries remain display-name-keyed.

---

## `juara_campaigns`

New-app write entry points (the seam is `app/lib/db/campaigns.ts`):

| Action | Call site (file:line) | Seam fn | Fields written | Legacy source (`public/index.html`) | Match |
|---|---|---|---|---|---|
| Add campaign | `app/routes/_authenticated/campaigns.tsx:357-358` (`onSubmit` add) → `addCampaign` | `campaigns.ts:31 addCampaign` | `name, platform, budget, spend, dateStart, dateEnd, pakejLink, createdAt` | `saveCampaign` add `3592-3595` (`data` `3592-3594`, `createdAt` `3595`) → `API.saveCampaign` `2920` | - [ ] match verified — ________ on ________ |
| Edit campaign | `app/routes/_authenticated/campaigns.tsx:388` (`onSubmit` edit) → `updateCampaign` | `campaigns.ts:35 updateCampaign` | `name, platform, budget, spend, dateStart, dateEnd, pakejLink` | `saveCampaign` edit `3592-3594` → `API.saveCampaign` `2921` | - [ ] match verified — ________ on ________ |
| Duplicate cleanup (canonical patch) | `app/routes/_authenticated/campaigns.tsx:171` → `updateCampaign`; `:172` → `deleteCampaign` (per dup) | `campaigns.ts:35` / `:39` | patch: `name, platform, budget, spend, dateStart, dateEnd, pakejLink, updatedAt`; then delete duplicate ids | `cleanupDuplicateCampaigns` patch `3607` → `API.saveCampaign` `3608`; `API.deleteCampaign` `3609` | - [ ] match verified — ________ on ________ |
| Delete campaign (superadmin) | `app/routes/_authenticated/campaigns.tsx:187` → `deleteCampaign` | `campaigns.ts:39 deleteCampaign` | (document deleted — no fields) | `deleteCampaignAsk` → `API.deleteCampaign` `3620-3625` | - [ ] match verified — ________ on ________ |

**Intentional notes:**
- `juara_campaign_history` is **read-only** in both apps (the new app reads it
  via `subscribeToCampaignHistory`, `campaigns.ts:43`; legacy reads it for
  dedup context). No screen writes to it — shape match is N/A.
- The cleanup patch stamps `updatedAt` (legacy `cleanupDuplicateCampaigns`
  line 3607 also stamps `updatedAt`). Shape match.

---

## `juara_packages`

New-app write entry points (the seam is `app/lib/db/packages.ts`):

| Action | Call site (file:line) | Seam fn | Fields written | Legacy source (`public/index.html`) | Match |
|---|---|---|---|---|---|
| Add package | `app/routes/_authenticated/packages.tsx:197` (`onSubmit` add) → `addPackage` | `packages.ts:19 addPackage` | `name, price, cat, desc, bilik{b2,b3,b4}` | `savePkg` add `3649-3650` → `API.savePkg` `2902` (addDoc) | - [ ] match verified — ________ on ________ |
| Edit package | `app/routes/_authenticated/packages.tsx:224` (`onSubmit` edit) → `updatePackage` | `packages.ts:24 updatePackage` | `name, price, cat, desc, bilik{b2,b3,b4}` | `savePkg` edit `3649-3650` → `API.savePkg` `2908` (updateDoc) | - [ ] match verified — ________ on ________ |
| Package image upload | `app/routes/_authenticated/packages.tsx:297` → `updatePackage` | `packages.ts:24 updatePackage` | `img` (Storage URL) | `hantarGambar` `3679` → `API` `updateDoc {img:url}` `2957` | - [ ] match verified — ________ on ________ |
| Package image remove | `app/routes/_authenticated/packages.tsx:311` → `updatePackage` (after `removePackageImage`) | `packages.ts:24 updatePackage` | `img:''` | `slotBuang` `3676` → `API.savePkg(id,{img:''})` | - [ ] match verified — ________ on ________ |
| Delete package (superadmin) | `app/routes/_authenticated/packages.tsx:101` → `deletePackage` | `packages.ts:28 deletePackage` | (document deleted — no fields) | `deletePkgAsk` `3654` → `API.deletePkg` | - [ ] match verified — ________ on ________ |

**Intentional notes:**
- Image removal **deviates from legacy on purpose**: legacy `slotBuang`
  orphaned the Storage object (only set `img:''`); the new app additionally
  deletes the underlying Storage file via `removePackageImage` (ticket 27,
  ticket 15 notes). The Firestore `img` field shape is identical (`''`) — the
  deviation is on the Storage side, not the Firestore write shape.

---

## `juara_config`

`juara_config` holds three documents the apps touch: `targets` (written),
`state_assignments` (written), and `assignments` (read-only). There is **no
separate `juara_state_assignments` collection** — `state_assignments` is a
document *within* `juara_config` (spec.md:109; the seam writes it at
`config.ts:27 saveStateAssignments` → `setDoc(doc(db,'juara_config','state_assignments'))`).

New-app write entry points (the seam is `app/lib/db/config.ts`):

| Action | Call site (file:line) | Seam fn | Fields written | Legacy source (`public/index.html`) | Match |
|---|---|---|---|---|---|
| Save monthly targets | `app/routes/_authenticated/settings.tsx:95-100` (`handleSave`) → `saveTargets` | `config.ts:14 saveTargets` (write `15`) | `pax, leads, sales, spend` (whole doc overwrite via `setDoc`) | `simpanSasaran` `3872-3876` (mutates `TARGET`) → `API.saveTargets` `2937-2939` (`setDoc` `juara_config/targets` with the `TARGET` object) | - [ ] match verified — ________ on ________ |
| Save state assignments | `app/routes/_authenticated/agent.tsx:195` (`persistAssignments`) → `saveStateAssignments` | `config.ts:27 saveStateAssignments` (write `28`) | the whole `state_assignments` map: `{ [agentName: string]: string[] }` (whole doc overwrite via `setDoc`) | `API.saveStateAssign` `2941-2943` (`setDoc` `juara_config/state_assignments` with the `stateAssign` object); `stateAssign[n] = st` `3758` | - [ ] match verified — ________ on ________ |

**Intentional notes:**
- `juara_config/assignments` (the legacy package-assignment doc) is
  **read-only** in both apps (read by the Apps Script snippet generator —
  ticket 20). No screen writes to it; shape match is N/A.
- The targets document is a **whole-doc `setDoc` overwrite** in both apps
  (legacy `API.saveTargets` line 2939; new `saveTargets` line 15). The four
  fields (`pax, leads, sales, spend`) match. The new app's `coerceTargets`
  default-merging (`{ pax: 101, leads: 2040, sales: 500000, spend: 11700 }`)
  mirrors legacy's own defaults and lives in the route, not the seam (the seam
  stays dumb — ticket 20 notes).
- The `state_assignments` document is keyed by **agent display-name** (not a
  stable ID) in both apps — the deliberate temporary decision (spec.md:24,
  70, 104). The `ALL` coverage token and the `ALL`-exclusive toggle behavior
  match legacy (ticket 19 notes).

---

When every box above is checked and signed, criterion 2 of ticket 26 is
satisfied. Until then, it remains **awaiting human sign-off**.
