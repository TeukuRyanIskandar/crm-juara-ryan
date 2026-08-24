// Campaign-screen domain layer — the per-month spend/CPL/ROAS figures and
// active-state and merge-cleanup logic the Kempen screen reads, ported from
// the legacy app's `campAktif`/`campSpendFor`/`histSpendMonth`/`spendMonthInfo`/
// `uniqueCampHistory`/`cleanupDuplicateCampaigns` (`public/index.html:1566-1575`,
// `1613-1642`, `3599-3613`).
//
// Distinct from `dashboard-spend.ts`, which answers the same spend/CPL/ROAS
// question for the *dashboard's* arbitrary date-range presets and is already
// shipped (ticket 12). The Kempen screen is month-scoped to the current
// Malaysia calendar month and groups spend per campaign, so it goes through
// this module instead — matching the legacy split where `spendMonthInfo` and
// `spendDashRange` were two separate functions.

import { canonicalCampaigns, normalizeCampaignName, type CanonicalCampaign, type CampaignLike } from './campaign-dedup'
import { isInMalaysiaMonth, toInstant, toMalaysiaDateString, type FirestoreDateInput } from './date'
import { toNumber } from './numeric'

/** A `juara_campaign_history` document as this module reads it. */
export interface CampaignHistoryLike {
  _id: string
  date?: unknown
  spend?: unknown
  campaignName?: unknown
  campaign?: unknown
  updatedAt?: unknown
  createdAt?: unknown
  [field: string]: unknown
}

/** A `juara_leads` document as this module reads it for per-campaign lead counts. */
export interface CampaignLeadLike {
  campaign?: unknown
  status?: unknown
  value?: unknown
  deleted?: unknown
  [field: string]: unknown
}

export interface MonthSpendInfo {
  value: number
  available: boolean
  source: string
}

/** Per-campaign spend breakdown for one month, matching legacy `histSpendMonth`'s `{ by, total, actual }`. */
export interface MonthSpendBreakdown {
  by: Map<string, number>
  total: number
}

const SOURCE_ACTUAL_BY_DATE = 'Rekod spend sebenar mengikut tarikh'
const SOURCE_ACTUAL_CURRENT_MONTH = 'Spend sebenar bulan semasa'
const SOURCE_UNAVAILABLE = 'Tiada rekod spend sebenar'

/** When a history row was last touched — matches the legacy app's `campaignUpdatedMs` applied to history rows. */
function historyUpdatedMs(row: CampaignHistoryLike): number {
  const raw = (row.updatedAt || row.createdAt || row.date) as FirestoreDateInput
  const instant = toInstant(raw)
  return instant ? instant.getTime() : 0
}

/**
 * De-duplicates `juara_campaign_history` rows by normalized campaign name and
 * Malaysia calendar day — matching the legacy app's `uniqueCampHistory`
 * (`public/index.html:1566-1575`). When the same (name, day) pair appears more
 * than once, the most-recently-touched row wins, exactly as in legacy.
 */
export function uniqueCampHistory(rows: readonly CampaignHistoryLike[]): CampaignHistoryLike[] {
  const seen = new Map<string, CampaignHistoryLike>()
  for (const row of rows) {
    const instant = toInstant(row.date as FirestoreDateInput)
    const day = instant ? toMalaysiaDateString(instant) : String(row.date ?? '')
    const key = `${normalizeCampaignName(row.campaignName ?? row.campaign)}|${day}`
    const old = seen.get(key)
    if (!old || historyUpdatedMs(row) >= historyUpdatedMs(old)) seen.set(key, row)
  }
  return Array.from(seen.values())
}

/**
 * Real ad spend grouped per campaign for one Malaysia calendar month —
 * matches the legacy app's `histSpendMonth` (`public/index.html:1613-1619`).
 * Returns null when no history rows fall in the month, so the caller can fall
 * back to the live `juara_campaigns` collection's own `spend` field for the
 * current month (the legacy `spendMonthInfo` fallback).
 */
export function histSpendMonth(
  rows: readonly CampaignHistoryLike[],
  month: number,
  year: number,
): MonthSpendBreakdown | null {
  const inMonth = uniqueCampHistory(rows).filter((row) => isInMalaysiaMonth(row.date as FirestoreDateInput, month, year))
  if (!inMonth.length) return null
  const by = new Map<string, number>()
  let total = 0
  for (const row of inMonth) {
    const key = normalizeCampaignName(row.campaignName ?? row.campaign)
    const value = toNumber(row.spend)
    by.set(key, (by.get(key) ?? 0) + value)
    total += value
  }
  return { by, total }
}

/**
 * Total real ad spend for one Malaysia calendar month — matches the legacy
 * app's `spendMonthInfo` (`public/index.html:1620-1629`): dated
 * `juara_campaign_history` rows take precedence when present; otherwise, for
 * the *current* Malaysia month only, the live `juara_campaigns` collection's
 * own `spend` fields are summed; otherwise unavailable (never an estimate).
 *
 * `currentMonthCampaigns` is the already-canonicalized campaign list
 * (`canonicalCampaigns(campaigns)`) and `isCurrentMonth` is the caller's
 * pre-computed "is (month, year) the current Malaysia calendar month?" check,
 * so this module doesn't import the dashboard-range preset machinery just to
 * re-derive it.
 */
export function spendMonthInfo(
  history: readonly CampaignHistoryLike[],
  currentMonthCampaigns: readonly CanonicalCampaign[],
  month: number,
  year: number,
  isCurrentMonth: boolean,
): MonthSpendInfo {
  const breakdown = histSpendMonth(history, month, year)
  if (breakdown) return { value: breakdown.total, available: true, source: SOURCE_ACTUAL_BY_DATE }
  if (isCurrentMonth && currentMonthCampaigns.length) {
    return {
      value: currentMonthCampaigns.reduce((sum, campaign) => sum + toNumber(campaign.spend), 0),
      available: true,
      source: SOURCE_ACTUAL_CURRENT_MONTH,
    }
  }
  return { value: 0, available: false, source: SOURCE_UNAVAILABLE }
}

/**
 * Real ad spend for one campaign in one Malaysia calendar month — matches
 * legacy `campSpendFor` (`public/index.html:1631-1637`): history rows for the
 * month win when present (looked up by normalized campaign name), otherwise
 * the campaign's own live `spend` field, but only when (month, year) is the
 * current Malaysia month; otherwise 0.
 */
export function campSpendFor(
  campaign: CampaignLike,
  history: readonly CampaignHistoryLike[],
  month: number,
  year: number,
  isCurrentMonth: boolean,
): number {
  const breakdown = histSpendMonth(history, month, year)
  if (breakdown) return breakdown.by.get(normalizeCampaignName(campaign.name)) ?? 0
  if (isCurrentMonth) return toNumber(campaign.spend)
  return 0
}

/**
 * Whether a campaign is still running — matches legacy `campAktif`
 * (`public/index.html:1638-1642`): a campaign with a `dateEnd` strictly before
 * today's Malaysia calendar day is finished; everything else (no `dateEnd`, or
 * `dateEnd` today/after) is active. String `dateEnd` is compared lexically as
 * `YYYY-MM-DD`, which is correct for that format — the same comparison legacy
 * uses.
 */
export function campAktif(campaign: CampaignLike, todayMalaysia: string): boolean {
  const end = String(campaign.dateEnd ?? '')
  if (end && end < todayMalaysia) return false
  return true
}

/** Patch the canonical record absorbs when it cleans up its duplicates — matches the legacy `cleanupDuplicateCampaigns` write (`public/index.html:3607-3609`). */
export interface CampaignCleanupPatch {
  /** The id of the canonical (kept) record — `updateCampaign` writes `patch` to this. */
  id: string
  /** Field values to overwrite on the canonical record (name normalized, numbers coerced, blanks filled). */
  patch: Record<string, unknown>
  /** Ids of the absorbed duplicate records to delete via `deleteCampaign`. */
  duplicateIds: string[]
}

/**
 * Builds the merge-cleanup writes for every near-duplicate campaign group —
 * matches the legacy `cleanupDuplicateCampaigns` loop (`public/index.html:3606-3610`):
 * for each canonical record with duplicates, the canonical is updated with a
 * normalized patch (name, platform defaulting to `Meta Ads`, coerced
 * `budget`/`spend`, dateStart/dateEnd/pakejLink falling back to empty string,
 * plus an `updatedAt` stamp), and each absorbed duplicate id is deleted.
 *
 * The `canonicalCampaigns` selector already backfilled the canonical's missing
 * `platform`/`dateStart`/`dateEnd`/`pakejLink` from the duplicates and took the
 * group's max `spend`/`budget` when the base's own value wasn't a positive
 * number, so this patch is the *write* of that already-merged state — not a
 * second merge. `updatedAt` is stamped `now` (an ISO string) by the caller,
 * matching legacy's `new Date().toISOString()`.
 */
export function buildCampaignCleanupPatches(
  campaigns: readonly CampaignLike[],
  nowIso: string,
): CampaignCleanupPatch[] {
  return canonicalCampaigns(campaigns)
    .filter((campaign) => campaign._duplicateIds.length > 0)
    .map((campaign) => ({
      id: campaign._id,
      patch: {
        name: campaign.name,
        platform: campaign.platform || 'Meta Ads',
        budget: toNumber(campaign.budget),
        spend: toNumber(campaign.spend),
        dateStart: campaign.dateStart || '',
        dateEnd: campaign.dateEnd || '',
        pakejLink: campaign.pakejLink || '',
        updatedAt: nowIso,
      },
      duplicateIds: campaign._duplicateIds,
    }))
}
