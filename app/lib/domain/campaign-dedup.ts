import { toInstant, type FirestoreDateInput } from './date'
import { toNumber } from './numeric'

/** A `juara_campaigns` document as this module reads it. */
export interface CampaignLike {
  _id: string
  name?: unknown
  updatedAt?: unknown
  createdAt?: unknown
  date?: unknown
  dateStart?: unknown
  dateEnd?: unknown
  platform?: unknown
  pakejLink?: unknown
  spend?: unknown
  budget?: unknown
  [field: string]: unknown
}

/** A merged group's representative record, plus which other records it absorbed. */
export interface CanonicalCampaign extends CampaignLike {
  _duplicateIds: string[]
  _duplicateCount: number
}

/**
 * Normalizes a campaign name for de-duplication grouping — matching the
 * legacy app's `normCampaignName` (`public/index.html:1544`): trims, lowercases,
 * collapses every dash variant (en/em dash, minus sign) to a plain hyphen, and
 * collapses runs of whitespace to a single space.
 */
export function normalizeCampaignName(name: unknown): string {
  return String(name ?? '')
    .trim()
    .toLowerCase()
    .replace(/[–—−]/g, '-')
    .replace(/\s+/g, ' ')
}

/** When a campaign record was last touched, matching the legacy app's `campaignUpdatedMs` (`public/index.html:1545`). */
function campaignUpdatedMs(campaign: CampaignLike): number {
  const raw = (campaign.updatedAt || campaign.createdAt || campaign.date || campaign.dateStart) as FirestoreDateInput
  const instant = toInstant(raw)
  return instant ? instant.getTime() : 0
}

/**
 * Groups campaigns whose normalized name matches — matching the legacy app's
 * `campaignGroups` (`public/index.html:1546-1550`). A campaign with no name
 * (normalizes to `''`) belongs to no group and is dropped, same as the legacy app.
 */
export function groupCampaignsByName(campaigns: readonly CampaignLike[]): Map<string, CampaignLike[]> {
  const groups = new Map<string, CampaignLike[]>()
  for (const campaign of campaigns) {
    const key = normalizeCampaignName(campaign.name)
    if (!key) continue
    const group = groups.get(key)
    if (group) group.push(campaign)
    else groups.set(key, [campaign])
  }
  return groups
}

const FIELDS_FILLED_FROM_DUPLICATES = ['platform', 'dateStart', 'dateEnd', 'pakejLink'] as const

/**
 * One canonical record per near-duplicate name group, matching the legacy
 * app's `canonicalCampaigns` (`public/index.html:1551-1565`): within each
 * group, the most-recently-touched record wins as the base record; any of
 * `platform`/`dateStart`/`dateEnd`/`pakejLink` missing from the base is
 * backfilled from whichever other record in the group has it; `spend`/`budget`
 * fall back to the group's max value when the base's own value isn't a
 * positive number. The rest of the group is recorded as absorbed duplicates
 * (`_duplicateIds`) rather than dropped, so a caller can still delete them.
 */
export function canonicalCampaigns(campaigns: readonly CampaignLike[]): CanonicalCampaign[] {
  const out: CanonicalCampaign[] = []
  for (const group of groupCampaignsByName(campaigns).values()) {
    const sorted = group.slice().sort((a, b) => campaignUpdatedMs(b) - campaignUpdatedMs(a))
    const base: CanonicalCampaign = { ...sorted[0], _duplicateIds: [], _duplicateCount: 0 }

    for (const field of FIELDS_FILLED_FROM_DUPLICATES) {
      if (!base[field]) {
        const hit = sorted.find((x) => x[field])
        if (hit) base[field] = hit[field]
      }
    }
    if (!(toNumber(base.spend) > 0)) {
      base.spend = Math.max(0, ...sorted.map((x) => toNumber(x.spend)))
    }
    if (!(toNumber(base.budget) > 0)) {
      base.budget = Math.max(0, ...sorted.map((x) => toNumber(x.budget)))
    }
    base.name = String(base.name || '').trim()
    base._duplicateIds = sorted.slice(1).map((x) => x._id)
    base._duplicateCount = base._duplicateIds.length
    out.push(base)
  }
  return out.sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')))
}
