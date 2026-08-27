# Legacy untouched verification (criterion 5)

Ticket 26's fifth acceptance criterion: _"`public/index.html` was never edited
during the entire migration up to this point."_

Unlike criteria 1–4 (which require human sign-off / a human deployment
action), this one is **agent-verifiable**: a git check against the repo's
initial commit. This document records that check.

## Initial commit

Per `git log --oneline`, this repo's initial commit is:

```
41df218 Initial commit
```

## Verification commands and output

### 1. Has `public/index.html` been touched by any commit since the initial one?

```
$ git log --oneline -- public/index.html
41df218 Initial commit
```

**Interpretation:** only the initial commit `41df218` ever touched
`public/index.html`. No migration commit (tickets 02–27) modified it.

### 2. Byte-identical between the initial commit and HEAD?

```
$ git diff 41df218 HEAD -- public/index.html
(empty — no output)
```

and the committed blob SHAs are identical:

```
$ git rev-parse 41df218:public/index.html
f4864827304b543fc365eb1e741990c35921fe27
$ git rev-parse HEAD:public/index.html
f4864827304b543fc365eb1e741990c35921fe27
```

**Interpretation:** the blob stored at `public/index.html` in the initial
commit and the blob stored at `HEAD` are the **same git blob**
(`f4864827304b543fc365eb1e741990c35921fe27`). Byte-identical. The file was
never edited during the migration.

> Note: the working-tree file may hash differently under `git hash-object`
> because this repo has `core.autocrlf=true` (line-ending normalization on
> checkout on Windows). `git diff` (which normalizes line endings) shows no
> change, and the committed blob SHAs — the authoritative check — are
> identical. The working-tree line-ending difference is a checkout artifact,
> not a content edit, and `git status` reports `public/index.html` as clean.

## Criterion 5 status

- [x] **`public/index.html` was never edited during the entire migration up to
      this point.** (Agent-verified — checked off, not awaiting human
      sign-off.)

This is the only one of ticket 26's five criteria that is fully
agent-verifiable. Criteria 1, 2, 3, and 4 remain pending human action (see
the parity sign-off, write-shape audit, and runbook documents).
