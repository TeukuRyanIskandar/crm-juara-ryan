// Monthly-report domain layer — the per-month KPIs, sales-by-package and
// leads-by-campaign breakdowns, and the CSV export string the Laporan Bulanan
// screen reads, ported from the legacy app's `renderLaporan`/`muatTurunExcel`/
// `laporanRec`/`aggMonth`/`last12` (`public/index.html:2333-2402`, `3770-3807`,
// `1643-1659`).
//
// This is calendar-month-based (the report always picks a whole Malaysia
// calendar month), deliberately separate from `dashboard-metrics.ts`, which
// answers the same KPI question for the *dashboard's* arbitrary date-range
// presets and is already shipped (ticket 12) — matching the legacy split where
// `aggMonth`/`last12` and `aggDashRange` were two separate functions.
//
// Reuses `last12Months`/`aggregateMonth` from `dashboard-aggregation.ts` for
// the leads/closed/pax/sales totals (which already apply role-based visibility
// via `visibility.ts`), then layers spend/CPL/ROAS on top using `spendMonthInfo`
// from `campaigns.ts` — the same source the legacy `aggMonth` used.

import { aggregateMonth, last12Months, type AggregationLead, type MonthAggregate } from './dashboard-aggregation'
import { getMalaysiaToday, isInMalaysiaMonth, type FirestoreDateInput } from './date'
import { toNumber } from './numeric'
import { spendMonthInfo, type CampaignHistoryLike } from './campaigns'
import type { CanonicalCampaign } from './campaign-dedup'
import { visibleLeads, type OwnedLead, type VisibilityUser } from './visibility'

export const MON = ['Jan', 'Feb', 'Mac', 'Apr', 'Mei', 'Jun', 'Jul', 'Ogos', 'Sep', 'Okt', 'Nov', 'Dis']
export const MY_MONTHS = [
  'Januari',
  'Februari',
  'Mac',
  'April',
  'Mei',
  'Jun',
  'Julai',
  'Ogos',
  'September',
  'Oktober',
  'November',
  'Disember',
]

/** Malay day-of-week names — matches legacy `HARI` (`public/index.html:1401`). */
export const HARI = ['Ahad', 'Isnin', 'Selasa', 'Rabu', 'Khamis', 'Jumaat', 'Sabtu']

/** A `juara_packages` document as this module reads it (only `name` matters here). */
export interface PackageLike {
  name?: unknown
  [field: string]: unknown
}

/** A `juara_leads` document as the breakdown logic reads it. */
export interface ReportLead extends OwnedLead {
  status?: unknown
  createdAt?: unknown
  date?: unknown
  updatedAt?: unknown
  closedAt?: unknown
  value?: unknown
  pax?: unknown
  campaign?: unknown
  pakej?: unknown
  [field: string]: unknown
}

/** One calendar month's full report KPI set — matches legacy `aggMonth`'s output (`public/index.html:1643-1649`). */
export interface ReportMonth extends MonthAggregate {
  /** `MON[mo] + ' ' + yr` — the legacy `label` used in the 6-month comparison table. */
  label: string
  /** Total real ad spend for the month (0 when unavailable). */
  spend: number
  /** Whether real spend was available for this month (drives the CPL/ROAS "—" rule). */
  spendAvailable: boolean
  /** `spend / leads`, rounded — or `null` when spend is unavailable or there are no leads. */
  cpl: number | null
  /** `sales / spend` to one decimal — or `null` when spend is unavailable or zero. */
  roas: number | null
}

/** Closed-lead sales grouped by package name — matches legacy `pk`. */
export interface SalesByPackage {
  /** Map keyed by package name; entries with zero sales are included for every known package. */
  by: Map<string, number>
  /** Package names ordered by sales desc, capped at 6, including zero-sale known packages (legacy `pkKeys`). */
  topKeys: string[]
  /** The largest single package's sales — used to scale the on-screen bars (legacy `maxPk`). */
  max: number
}

/** Leads grouped by campaign name — matches legacy `byCamp`. */
export interface LeadsByCampaign {
  by: Map<string, number>
  /** Campaign names ordered by lead count desc, capped at 5 (legacy `campKeys`). */
  topKeys: string[]
  /** Total leads in the month (legacy `fl.length`, used as the divisor for the percent sub-line). */
  total: number
}

/** Closed leads in a Malaysia calendar month — matches legacy `salesMonth` (`public/index.html:1596`), i.e. role-scoped via the shared `visibleLeads` gate. */
export function closedMonthLeads(
  leads: readonly ReportLead[],
  month: number,
  year: number,
  user: VisibilityUser | null,
): ReportLead[] {
  return visibleLeads(leads, user)
    .filter((lead) => lead.status === 'Closed')
    .filter((lead) =>
      isInMalaysiaMonth((lead.closedAt || lead.updatedAt || lead.date || lead.createdAt) as FirestoreDateInput, month, year),
    ) as ReportLead[]
}

/** All leads created in a Malaysia calendar month — matches legacy `leadsMonth` (`public/index.html:1595`), i.e. role-scoped via the shared `visibleLeads` gate. */
export function createdMonthLeads(
  leads: readonly ReportLead[],
  month: number,
  year: number,
  user: VisibilityUser | null,
): ReportLead[] {
  return visibleLeads(leads, user).filter((lead) =>
    isInMalaysiaMonth((lead.createdAt || lead.date || lead.updatedAt) as FirestoreDateInput, month, year),
  ) as ReportLead[]
}

/**
 * Derives CPL and ROAS from a month's spend info and leads/closed/sales totals —
 * the same computation the legacy `aggMonth` (`public/index.html:1648-1649`)
 * applies. Shared by `reportMonthAggregate` and `last12ReportMonths` so the
 * spend→CPL/ROAS layering lives in one place.
 */
function cplRoas(spendAvailable: boolean, spendValue: number, leads: number, sales: number): {
  cpl: number | null
  roas: number | null
} {
  return {
    cpl: spendAvailable && leads > 0 ? Math.round(spendValue / leads) : null,
    roas: spendAvailable && spendValue > 0 ? +(sales / spendValue).toFixed(1) : null,
  }
}

/**
 * One calendar month's full report aggregate — matches legacy `aggMonth`
 * (`public/index.html:1643-1649`), with spend/CPL/ROAS layered on top via
 * `spendMonthInfo` (the same source legacy used). `isCurrentMonth` is the
 * caller's pre-computed "is (month, year) the current Malaysia calendar
 * month?" check, so this module doesn't re-derive it.
 */
export function reportMonthAggregate(
  leads: readonly AggregationLead[],
  history: readonly CampaignHistoryLike[],
  currentMonthCampaigns: readonly CanonicalCampaign[],
  month: number,
  year: number,
  isCurrentMonth: boolean,
  user: VisibilityUser | null,
): ReportMonth {
  const base = aggregateMonth(leads, month, year, user)
  const spendInfo = spendMonthInfo(history, currentMonthCampaigns, month, year, isCurrentMonth)
  const { cpl, roas } = cplRoas(spendInfo.available, spendInfo.value, base.leads, base.sales)
  return {
    ...base,
    label: MON[month] + ' ' + year,
    spend: spendInfo.value,
    spendAvailable: spendInfo.available,
    cpl,
    roas,
  }
}

/**
 * The trailing 12 calendar months (oldest first, current month last) with
 * spend/CPL/ROAS layered on — matches legacy `last12()` (`public/index.html:1651-1659`).
 */
export function last12ReportMonths(
  leads: readonly AggregationLead[],
  history: readonly CampaignHistoryLike[],
  currentMonthCampaigns: readonly CanonicalCampaign[],
  user: VisibilityUser | null,
  now: Date = new Date(),
): ReportMonth[] {
  const [year, month1based] = getMalaysiaToday(now).split('-').map(Number)
  const currentMonth = month1based - 1
  const bases = last12Months(leads, user, now)
  return bases.map((base) => {
    const isCurrentMonth = base.month === currentMonth && base.year === year
    const spendInfo = spendMonthInfo(history, currentMonthCampaigns, base.month, base.year, isCurrentMonth)
    const { cpl, roas } = cplRoas(spendInfo.available, spendInfo.value, base.leads, base.sales)
    return {
      ...base,
      label: MON[base.month] + ' ' + base.year,
      spend: spendInfo.value,
      spendAvailable: spendInfo.available,
      cpl,
      roas,
    }
  })
}

/**
 * Closed-lead sales grouped by package name — matches legacy `pk` from
 * `renderLaporan` (`public/index.html:2342-2344`): every known package starts
 * at 0, closed leads in the month add their `value`, and the displayed keys
 * are the top 6 by sales, keeping any known package even at zero. `closedLeads`
 * is the already-role-scoped, already-month-filtered closed-lead list.
 */
export function salesByPackage(closedLeads: readonly ReportLead[], packages: readonly PackageLike[]): SalesByPackage {
  const by = new Map<string, number>()
  for (const p of packages) by.set(String(p.name ?? ''), 0)
  for (const lead of closedLeads) {
    const key = String(lead.pakej ?? '')
    if (!by.has(key)) by.set(key, 0)
    by.set(key, by.get(key)! + toNumber(lead.value))
  }
  const topKeys = Array.from(by.keys())
    .filter((k) => (by.get(k) ?? 0) > 0 || packages.some((p) => String(p.name ?? '') === k))
    .sort((a, b) => (by.get(b) ?? 0) - (by.get(a) ?? 0))
    .slice(0, 6)
  const max = Math.max(...topKeys.map((k) => by.get(k) ?? 0).concat([1]))
  return { by, topKeys, max }
}

/**
 * Leads grouped by campaign name — matches legacy `byCamp` from
 * `renderLaporan` (`public/index.html:2354-2356`): every lead's `campaign`
 * field (or `'Tanpa kempen'` when blank) counts once; the displayed keys are
 * the top 5 by count. `monthLeads` is the already-role-scoped,
 * already-month-filtered lead list.
 */
export function leadsByCampaign(monthLeads: readonly ReportLead[]): LeadsByCampaign {
  const by = new Map<string, number>()
  for (const lead of monthLeads) {
    const key = String(lead.campaign || 'Tanpa kempen')
    by.set(key, (by.get(key) ?? 0) + 1)
  }
  const topKeys = Array.from(by.keys())
    .sort((a, b) => (by.get(b) ?? 0) - (by.get(a) ?? 0))
    .slice(0, 5)
  return { by, topKeys, total: monthLeads.length }
}

/** Matches legacy `csvBaris` (`public/index.html:3773`): one CSV row, every value quoted, `"` doubled. */
function csvRow(values: unknown[]): string {
  return (
    values
      .map((v) => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"')
      .join(',') + '\r\n'
  )
}

/** Matches legacy `nf` (`public/index.html:1403`): whole-number thousands grouping in `en-MY`. */
function nf(n: number): string {
  return Math.round(Number(n) || 0).toLocaleString('en-MY')
}

/** Matches legacy `fmtRM` (`public/index.html:1404`): `'RM ' + nf(n)`. */
function fmtRM(n: number): string {
  return 'RM ' + nf(n)
}

/** Matches legacy `fmtHari` (`public/index.html:1408`): `Hari, D MON YYYY`. */
function fmtHari(d: Date): string {
  return HARI[d.getDay()] + ', ' + d.getDate() + ' ' + MON[d.getMonth()] + ' ' + d.getFullYear()
}

/** Matches legacy `esc` (`public/index.html:1395`): HTML-escape `&<>"'`. */
function escHtml(s: unknown): string {
  return String(s == null ? '' : s).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string,
  )
}

/**
 * Builds the monthly-report CSV exactly as the legacy `muatTurunExcel`
 * (`public/index.html:3778-3807`) did: a UTF-8 BOM, a title row, a Ringkasan
 * block (Jualan/Pax/Leads/CPL/ROAS), a Jualan Ikut Pakej block (only packages
 * with closed leads — the legacy CSV did *not* pre-seed from `allPkgs`), a
 * Lead Ikut Kempen block (every campaign, not capped), and the 6-month
 * comparison table ending at the selected month.
 *
 * `rec` is the selected month's aggregate; `pk` and `byCamp` are the
 * un-capped breakdown maps (this function does the ordering/capping itself,
 * matching legacy's `Object.keys(...)` insertion-order iteration); `enam` is
 * the up-to-6 trailing months ending at `rec` (legacy `enam`).
 */
export function buildMonthlyCsv(
  rec: ReportMonth,
  pk: Map<string, number>,
  byCamp: Map<string, number>,
  enam: readonly ReportMonth[],
): string {
  let csv = '\ufeff'
  csv += csvRow(['Laporan Bulanan Juara Travel', MY_MONTHS[rec.month] + ' ' + rec.year])
  csv += csvRow([])
  csv += csvRow(['Ringkasan'])
  csv +=
    csvRow(['Jualan (RM)', rec.sales]) +
    csvRow(['Pax', rec.pax]) +
    csvRow(['Leads', rec.leads]) +
    csvRow(['CPL (RM)', rec.cpl ?? '']) +
    csvRow(['ROAS', rec.roas ?? ''])
  csv += csvRow([])
  csv += csvRow(['Jualan Ikut Pakej', 'Jumlah (RM)'])
  for (const k of pk.keys()) csv += csvRow([k, pk.get(k) ?? 0])
  csv += csvRow([])
  csv += csvRow(['Lead Ikut Kempen', 'Bilangan'])
  for (const k of byCamp.keys()) csv += csvRow([k, byCamp.get(k) ?? 0])
  csv += csvRow([])
  csv += csvRow(['Bulan', 'Leads', 'Close', 'Pax', 'Jualan (RM)', 'CPL (RM)', 'ROAS'])
  for (const x of enam) csv += csvRow([x.label, x.leads, x.closed, x.pax, x.sales, x.cpl ?? '', x.roas ?? ''])
  return csv
}

/**
 * Builds the printable monthly-report HTML document exactly as the legacy
 * `janaPDF` (`public/index.html:3808-3844`) wrote it into a pop-up window
 * before calling `print()`. The route opens a new window and writes this
 * string; the browser's "Save as PDF" print destination produces the PDF,
 * matching today's export path (no client-side PDF library is introduced).
 *
 * `pk` is the closed-leads-only sales-by-package map (matching legacy
 * `janaPDF` line 3811, which builds `pk = {}` from closed leads — *not*
 * pre-seeded from `allPkgs`); this builder does its own sales-desc sort to
 * match legacy line 3817. `enam` is the up-to-6 trailing months ending at
 * `rec` (legacy `enam`). `userName` and `now` are the footer's
 * "Dijana pada … oleh …" attribution.
 */
export function buildMonthlyPdfHtml(
  rec: ReportMonth,
  pk: Map<string, number>,
  enam: readonly ReportMonth[],
  userName: string,
  now: Date = new Date(),
): string {
  const trs = enam
    .map(
      (x) =>
        `<tr><td><b>${x.label}</b></td><td>${x.leads}</td><td>${x.closed}</td><td>${x.pax}</td><td>${fmtRM(x.sales)}</td><td>${x.cpl ? 'RM ' + x.cpl : '—'}</td><td>${x.roas ? x.roas + '×' : '—'}</td></tr>`,
    )
    .join('')
  const pkr =
    Array.from(pk.keys())
      .sort((a, b) => (pk.get(b) ?? 0) - (pk.get(a) ?? 0))
      .map((k) => `<tr><td>${escHtml(k)}</td><td>${fmtRM(pk.get(k) ?? 0)}</td></tr>`)
      .join('') || '<tr><td colspan="2">Tiada jualan</td></tr>'
  return (
    `<!doctype html><html lang="ms"><head><meta charset="utf-8"><title>Laporan ${MY_MONTHS[rec.month]} ${rec.year} — Juara Travel</title>\n` +
    '<style>body{font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;color:#0f172a;padding:36px;font-size:14px}\n' +
    'h1{font-size:24px;margin:0}h2{font-size:17px;margin:28px 0 10px}\n' +
    '.sub{color:#68758f;margin-top:4px}\n' +
    '.kpi{display:flex;gap:14px;margin-top:22px;flex-wrap:wrap}\n' +
    '.kb{border:1px solid #e4e9f4;border-radius:12px;padding:14px 18px;min-width:130px}\n' +
    '.kv{font-size:22px;font-weight:800}.kl{color:#79869e;font-size:12px;margin-top:3px}\n' +
    'table{width:100%;border-collapse:collapse;margin-top:8px}\n' +
    'th,td{text-align:left;padding:9px 10px;border-bottom:1px solid #eef1f7}\n' +
    'th{background:#f7f9fd;font-size:12px;text-transform:uppercase;letter-spacing:.6px;color:#68758f}\n' +
    '.ft{margin-top:30px;color:#8a95ab;font-size:12px}</style></head><body>\n' +
    `<h1>Laporan Bulanan — Juara Travel</h1><div class="sub">${MY_MONTHS[rec.month]} ${rec.year} · Sistem CRM Umrah</div>\n` +
    '<div class="kpi">\n' +
    `  <div class="kb"><div class="kv">${fmtRM(rec.sales)}</div><div class="kl">Jualan</div></div>\n` +
    `  <div class="kb"><div class="kv">${rec.pax}</div><div class="kl">Pax</div></div>\n` +
    `  <div class="kb"><div class="kv">${rec.leads}</div><div class="kl">Leads</div></div>\n` +
    `  <div class="kb"><div class="kv">${rec.closed}</div><div class="kl">Close</div></div>\n` +
    `  <div class="kb"><div class="kv">${rec.roas ? rec.roas + '×' : '—'}</div><div class="kl">ROAS</div></div>\n` +
    `</div>\n` +
    `<h2>Jualan Ikut Pakej</h2><table><tr><th>Pakej</th><th>Jualan</th></tr>${pkr}</table>\n` +
    `<h2>Perbandingan 6 Bulan</h2><table><tr><th>Bulan</th><th>Leads</th><th>Close</th><th>Pax</th><th>Jualan</th><th>CPL</th><th>ROAS</th></tr>${trs}</table>\n` +
    `<div class="ft">Dijana pada ${fmtHari(now)} oleh ${escHtml(userName)}</div>\n` +
    `</body></html>`
  )
}
