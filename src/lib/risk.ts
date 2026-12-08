// Heat-risk factors a captain records (with the neighbor's consent) when adding
// someone to the network. The weights only decide who gets knocked on first;
// they are mirrored in SQL by private.risk_score() in the migrations.
//
// Sources for the factor list: CDC "Heat and Older Adults", CDC "Heat and
// Medications", and the BC Coroners Service review of the 2021 heat dome
// (most of the 619 deaths were older people alone indoors without cooling).

export const RISK_FACTORS = [
  { key: 'lives_alone', label: 'Lives alone', weight: 3 },
  { key: 'no_cooling', label: 'No working AC', weight: 3 },
  { key: 'age_75_plus', label: '75 or older', weight: 2 },
  { key: 'heat_sensitive_meds', label: 'Takes heat-sensitive medication', weight: 2 },
  { key: 'chronic_illness', label: 'Heart, lung or kidney condition', weight: 2 },
  { key: 'cognitive', label: 'Memory or cognitive difficulties', weight: 2 },
  { key: 'limited_mobility', label: 'Limited mobility', weight: 1 },
  { key: 'top_floor', label: 'Top floor or poor ventilation', weight: 1 },
  { key: 'no_phone', label: 'No phone or rarely answers', weight: 1 },
] as const

export type RiskKey = (typeof RISK_FACTORS)[number]['key']

const WEIGHT = new Map<string, number>(RISK_FACTORS.map((f) => [f.key, f.weight]))
const LABEL = new Map<string, string>(RISK_FACTORS.map((f) => [f.key, f.label]))

export function riskScore(factors: readonly string[]): number {
  return factors.reduce((sum, k) => sum + (WEIGHT.get(k) ?? 0), 0)
}

export function riskLevel(factors: readonly string[]): 'high' | 'elevated' | 'some' {
  const s = riskScore(factors)
  if (s >= 7) return 'high'
  if (s >= 4) return 'elevated'
  return 'some'
}

export function riskLabel(key: string): string {
  return LABEL.get(key) ?? key
}
