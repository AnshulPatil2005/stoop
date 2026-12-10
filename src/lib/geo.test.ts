import { describe, expect, it } from 'vitest'
import { distanceM, formatDistance, nearest, walkMinutes } from './geo'

describe('distanceM', () => {
  it('is zero for the same point', () => {
    expect(distanceM({ lat: 33.5, lon: -112.18 }, { lat: 33.5, lon: -112.18 })).toBe(0)
  })

  it('measures one degree of latitude as about 111 km', () => {
    expect(distanceM({ lat: 0, lon: 0 }, { lat: 1, lon: 0 })).toBeCloseTo(111195, -2)
  })

  it('shrinks a degree of longitude away from the equator', () => {
    const atEquator = distanceM({ lat: 0, lon: 0 }, { lat: 0, lon: 1 })
    const inPhoenix = distanceM({ lat: 33.5, lon: 0 }, { lat: 33.5, lon: 1 })
    expect(inPhoenix / atEquator).toBeCloseTo(Math.cos((33.5 * Math.PI) / 180), 3)
  })
})

describe('nearest', () => {
  const door = { lat: 33.502848, lon: -112.1826 }
  const places = [
    { id: 'hall', lat: 33.5059, lon: -112.1842 },
    { id: 'clubhouse', lat: 33.50195, lon: -112.1812 },
    { id: 'market', lat: 33.4996, lon: -112.1788 },
  ]

  it('picks the closest place', () => {
    const n = nearest(door, places)
    expect(n?.place.id).toBe('clubhouse')
    expect(n?.meters).toBeGreaterThan(100)
    expect(n?.meters).toBeLessThan(200)
  })

  it('returns null with no places', () => {
    expect(nearest(door, [])).toBeNull()
  })
})

describe('formatDistance', () => {
  it('uses feet then miles for a Fahrenheit block', () => {
    expect(formatDistance(160, 'F')).toBe('500 ft')
    expect(formatDistance(2000, 'F')).toBe('1.2 mi')
  })

  it('uses metres then kilometres otherwise', () => {
    expect(formatDistance(160, 'C')).toBe('150 m')
    expect(formatDistance(10, 'C')).toBe('50 m')
    expect(formatDistance(2350, 'C')).toBe('2.4 km')
  })
})

describe('walkMinutes', () => {
  it('rounds up to at least a minute', () => {
    expect(walkMinutes(10)).toBe(1)
    expect(walkMinutes(670)).toBe(10)
  })

  it('gives up past half an hour on foot', () => {
    expect(walkMinutes(2500)).toBeNull()
  })
})
