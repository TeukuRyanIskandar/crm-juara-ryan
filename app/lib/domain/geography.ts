export const STATES = [
  'Selangor',
  'W.P. Kuala Lumpur',
  'W.P. Putrajaya',
  'Johor',
  'Kedah',
  'Kelantan',
  'Melaka',
  'Negeri Sembilan',
  'Pahang',
  'Perak',
  'Perlis',
  'Pulau Pinang',
  'Sabah',
  'Sarawak',
  'Terengganu',
  'Lain-lain',
] as const

export type State = (typeof STATES)[number]

// Groups states into the zones used for sales rollups (e.g. dashboard zone splits).
export const ZONES_BY_STATE: ReadonlyArray<readonly [string, readonly State[]]> = [
  ['Utara', ['Perlis', 'Kedah', 'Pulau Pinang', 'Perak']],
  ['Tengah', ['Selangor', 'W.P. Kuala Lumpur', 'W.P. Putrajaya', 'Negeri Sembilan']],
  ['Selatan', ['Melaka', 'Johor']],
  ['Timur', ['Kelantan', 'Terengganu', 'Pahang']],
  ['Borneo', ['Sabah', 'Sarawak']],
  ['Lain', ['Lain-lain']],
]

const STATE_TO_ZONE: Partial<Record<State, string>> = {}
ZONES_BY_STATE.forEach(([zone, states]) => {
  states.forEach((state) => {
    STATE_TO_ZONE[state] = zone
  })
})

export function zoneForState(state: string): string {
  return STATE_TO_ZONE[state as State] ?? 'Lain'
}

// Groups branches (cawangan) into their own, separately-named zones — the legacy app
// never reconciled these zone names with ZONES_BY_STATE's, and this port doesn't either.
export const BRANCHES_BY_ZONE: ReadonlyArray<readonly [string, readonly string[]]> = [
  ['Zon Tengah', ['JT HQ Kuala Lumpur', 'JT Puchong', 'JT Bandar Baru Bangi', 'JT Batang Kali']],
  ['Zon Utara', ['JT Nibong Tebal', 'JT Bayan Lepas', 'JT Seri Manjung', 'JT Taiping']],
  ['Zon Selatan', ['JT Port Dickson', 'JT Gemas', 'JT Pulau Sebang', 'JT Parit Sulong', 'JT Kluang']],
  [
    'Zon Timur',
    [
      'JT Besut',
      'JT Kerteh',
      'JT Kuala Berang',
      'JT Kuala Nerus',
      'JT Temerloh',
      'JT Muadzam Shah',
      'JT Kuala Lipis',
      'JT Bera',
      'JT Maran',
      'JT Tanah Merah',
    ],
  ],
  ['Zon Borneo', ['JT Kuching', 'JT Sandakan']],
]

export type Branch = (typeof BRANCHES_BY_ZONE)[number][1][number]

export const BRANCH_COUNT = BRANCHES_BY_ZONE.reduce((sum, [, branches]) => sum + branches.length, 0)

export function zoneForBranch(branch: string): string | null {
  const entry = BRANCHES_BY_ZONE.find(([, branches]) => branches.includes(branch))
  return entry ? entry[0] : null
}
