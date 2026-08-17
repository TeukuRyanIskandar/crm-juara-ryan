// Joins the dashboard's lead-derived totals with real ad-spend records to
// produce spend/CPL/ROAS — ported from the legacy app's `spendDashRange`
// (`public/index.html:1841-1850`). This is the module the acceptance criterion
// "spend/CPL/ROAS render as unavailable, never estimated, when no real spend
// data exists for the selected range" is about, so its "no data" branch below
// is deliberately never allowed to fall back to a computed/estimated number.

import { toInstant, type FirestoreDateInput } from './date'
import { instantWithinDashboardRange, isCurrentMonthToDate, type DashboardRange } from './dashboard-range'
import { toNumber } from './numeric'

/** A `juara_campaign_history` document as this module reads it. */
export interface SpendHistoryLike {
  date?: unknown
  spend?: unknown
  [field: string]: unknown
}

/** A `juara_campaigns` canonical (de-duplicated) record, as this module reads it. */
export interface CampaignSpendLike {
  spend?: unknown
  [field: string]: unknown
}

export interface SpendInfo {
  value: number
  available: boolean
  /** Malay, matching legacy's own user-facing source strings verbatim (shown next to the Spend figure). */
  source: string
}

const SOURCE_ACTUAL_BY_DATE = 'Rekod spend sebenar mengikut tarikh'
const SOURCE_ACTUAL_CURRENT_MONTH = 'Spend sebenar bulan semasa'
const SOURCE_UNAVAILABLE = 'Tiada rekod spend sebenar untuk tempoh ini'

/**
 * Real ad spend for a dashboard range, joined from whichever source legacy
 * prioritizes:
 *
 * 1. Dated `juara_campaign_history` rows falling inside the range — the only
 *    source that can answer an arbitrary date range.
 * 2. If none, and the range is exactly "current Malaysia month to date": the
 *    live `juara_campaigns` collection's own `spend` fields (which only ever
 *    reflect the current month, since campaigns are edited in place with no
 *    date-scoped history until logged to `juara_campaign_history`).
 * 3. Otherwise: unavailable. Never a computed/estimated fallback — this is
 *    the explicit product rule this module exists to enforce.
 */
export function spendForDashboardRange(
  history: readonly SpendHistoryLike[],
  currentMonthCampaigns: readonly CampaignSpendLike[],
  range: DashboardRange,
  today: string,
): SpendInfo {
  const rowsInRange = history.filter((row) =>
    instantWithinDashboardRange(toInstant(row.date as FirestoreDateInput), range),
  )
  if (rowsInRange.length > 0) {
    return {
      value: rowsInRange.reduce((sum, row) => sum + toNumber(row.spend), 0),
      available: true,
      source: SOURCE_ACTUAL_BY_DATE,
    }
  }

  if (isCurrentMonthToDate(range, today) && currentMonthCampaigns.length > 0) {
    return {
      value: currentMonthCampaigns.reduce((sum, campaign) => sum + toNumber(campaign.spend), 0),
      available: true,
      source: SOURCE_ACTUAL_CURRENT_MONTH,
    }
  }

  return { value: 0, available: false, source: SOURCE_UNAVAILABLE }
}

/** Matches legacy's `cpl`/`roas` calculation (`public/index.html:1856-1857`): both `null` — not 0 — whenever spend is unavailable or, for ROAS, spend is 0. */
export function costPerLead(spendInfo: SpendInfo, leadCount: number): number | null {
  return spendInfo.available && leadCount > 0 ? Math.round(spendInfo.value / leadCount) : null
}

export function returnOnAdSpend(spendInfo: SpendInfo, sales: number): number | null {
  return spendInfo.available && spendInfo.value > 0 ? Math.round((sales / spendInfo.value) * 10) / 10 : null
}
