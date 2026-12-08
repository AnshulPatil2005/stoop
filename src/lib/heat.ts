// What a knocker is told on the doorstep. Wording follows the CDC's
// "Heat-related illnesses" guidance (cdc.gov/heat-health): heat stroke is an
// emergency; heat exhaustion needs cooling and fluids, and medical help if it
// gets worse or lasts more than an hour. This is first aid, not diagnosis.

export const WARNING_SIGNS = [
  { key: 'confused', label: 'Confused, slurred speech or not making sense', stroke: true },
  { key: 'hot_dry_skin', label: 'Hot, red skin (dry or damp)', stroke: true },
  { key: 'fainted', label: 'Fainted or hard to wake', stroke: true },
  { key: 'rapid_pulse', label: 'Fast, strong pulse', stroke: false },
  { key: 'vomiting', label: 'Nausea or vomiting', stroke: false },
  { key: 'heavy_sweating', label: 'Heavy sweating, cold or clammy skin', stroke: false },
  { key: 'dizzy', label: 'Dizzy or weak', stroke: false },
  { key: 'cramps', label: 'Muscle cramps', stroke: false },
  { key: 'headache', label: 'Headache', stroke: false },
] as const

const STROKE = new Set<string>(WARNING_SIGNS.filter((s) => s.stroke).map((s) => s.key))

export type Assessment = 'stroke' | 'exhaustion' | 'none'

export function assessSigns(signs: readonly string[]): Assessment {
  if (signs.some((s) => STROKE.has(s))) return 'stroke'
  if (signs.length > 0) return 'exhaustion'
  return 'none'
}

export const STROKE_STEPS = [
  'Call {number} now. Heat stroke can kill or cause lasting damage.',
  'Move them somewhere cooler while you wait.',
  'Cool them down with cool, wet cloths or a cool bath.',
  "Don't give them anything to drink.",
]

export const EXHAUSTION_STEPS = [
  'Move them somewhere cooler and loosen tight clothing.',
  'Put cool, wet cloths on their body.',
  'Have them sip water.',
  'Get medical help if they vomit, if they get worse, or if it lasts more than an hour.',
]

// Indoors at or above this, an older person is in danger even without symptoms.
export const DANGEROUS_INDOOR_C = 32

export function indoorAdvice(indoorC: number | null): string | null {
  if (indoorC == null) return null
  if (indoorC >= DANGEROUS_INDOOR_C) {
    return 'That is dangerously hot for an older person. Help them get somewhere cool for the hottest hours: a cooling center, a library, or a neighbor with AC.'
  }
  if (indoorC >= 28) {
    return 'Warm. Make sure they have water within reach, and check again this evening.'
  }
  return null
}
