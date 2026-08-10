export const AFTER_SALES_CHECKLIST = [
  'Deposit diterima',
  'Bayaran penuh',
  'Passport diserahkan',
  'Visa diproses',
  'Briefing pra-perjalanan',
  'Slip penerbangan dihantar',
] as const

export type AfterSalesChecklistItem = (typeof AFTER_SALES_CHECKLIST)[number]
