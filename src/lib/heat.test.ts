import { describe, expect, it } from 'vitest'
import { assessSigns, indoorAdvice } from './heat'
import { riskLevel, riskScore } from './risk'

describe('assessSigns', () => {
  it('treats confusion, hot skin or fainting as heat stroke', () => {
    expect(assessSigns(['headache', 'confused'])).toBe('stroke')
    expect(assessSigns(['hot_dry_skin'])).toBe('stroke')
    expect(assessSigns(['fainted'])).toBe('stroke')
  })
  it('treats the other signs as heat exhaustion', () => {
    expect(assessSigns(['heavy_sweating', 'dizzy'])).toBe('exhaustion')
  })
  it('is calm with no signs', () => {
    expect(assessSigns([])).toBe('none')
  })
})

describe('indoorAdvice', () => {
  it('warns at dangerous indoor heat', () => {
    expect(indoorAdvice(33)).toMatch(/dangerously hot/)
    expect(indoorAdvice(29)).toMatch(/Warm/)
    expect(indoorAdvice(24)).toBeNull()
    expect(indoorAdvice(null)).toBeNull()
  })
})

describe('risk', () => {
  it('weights living alone without AC above everything else', () => {
    expect(riskScore(['lives_alone', 'no_cooling'])).toBe(6)
    expect(riskScore(['age_75_plus', 'heat_sensitive_meds', 'no_cooling', 'lives_alone'])).toBe(10)
    expect(riskScore(['made_up'])).toBe(0)
  })
  it('names a level', () => {
    expect(riskLevel(['lives_alone', 'no_cooling', 'age_75_plus'])).toBe('high')
    expect(riskLevel(['lives_alone', 'top_floor'])).toBe('elevated')
    expect(riskLevel(['top_floor'])).toBe('some')
  })
})
