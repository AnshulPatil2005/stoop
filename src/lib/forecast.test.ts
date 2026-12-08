import { describe, expect, it } from 'vitest'
import { formatTemp, judgeDay, parseOutlook, parseTempInput, toF } from './forecast'

const rule = { feelsLikeThresholdC: 32, nightThresholdC: 24 }

describe('judgeDay', () => {
  it('stays closed on a mild day', () => {
    const v = judgeDay({ date: '2027-07-01', feelsLikeMaxC: 29, tempMinC: 18, tempMaxC: 28 }, rule)
    expect(v.open).toBe(false)
  })

  it('opens on a hot afternoon', () => {
    const v = judgeDay({ date: '2027-07-01', feelsLikeMaxC: 38.2, tempMinC: 20, tempMaxC: 36 }, rule)
    expect(v).toMatchObject({ open: true, trigger: 'hot_day' })
  })

  it('opens after a night that never cooled down, even if the day is milder', () => {
    const v = judgeDay({ date: '2027-07-01', feelsLikeMaxC: 30, tempMinC: 25.5, tempMaxC: 31 }, rule)
    expect(v).toMatchObject({ open: true, trigger: 'hot_night' })
  })

  it('names both triggers when both happen', () => {
    const v = judgeDay({ date: '2027-07-01', feelsLikeMaxC: 44, tempMinC: 31, tempMaxC: 43 }, rule, 'F')
    expect(v).toMatchObject({ open: true, trigger: 'both' })
    expect(v.reason).toContain('111°F')
  })

  it('treats the threshold itself as over the line', () => {
    expect(judgeDay({ date: 'd', feelsLikeMaxC: 32, tempMinC: 10, tempMaxC: 30 }, rule).open).toBe(true)
  })

  it("doesn't open without a forecast", () => {
    expect(judgeDay(null, rule).open).toBe(false)
    expect(judgeDay({ date: 'd', feelsLikeMaxC: null, tempMinC: 30, tempMaxC: null }, rule).open).toBe(false)
  })
})

describe('parseOutlook', () => {
  it('maps the Open-Meteo daily arrays and picks today', () => {
    const o = parseOutlook(
      {
        timezone: 'America/Phoenix',
        daily: {
          time: ['2027-07-01', '2027-07-02'],
          apparent_temperature_max: [41, 43],
          temperature_2m_min: [29, null],
          temperature_2m_max: [42, 44],
        },
      },
      '2027-07-02',
    )
    expect(o.days).toHaveLength(2)
    expect(o.today).toEqual({ date: '2027-07-02', feelsLikeMaxC: 43, tempMinC: null, tempMaxC: 44 })
  })
})

describe('units', () => {
  it('converts and formats', () => {
    expect(toF(100)).toBe(212)
    expect(formatTemp(33.5, 'F')).toBe('92°F')
    expect(formatTemp(33.5, 'C')).toBe('34°C')
  })
  it('reads what a volunteer types', () => {
    expect(parseTempInput('92', 'F')).toBeCloseTo(33.33, 1)
    expect(parseTempInput('29,5', 'C')).toBe(29.5)
    expect(parseTempInput('', 'C')).toBeNull()
    expect(parseTempInput('hot', 'C')).toBeNull()
  })
})
