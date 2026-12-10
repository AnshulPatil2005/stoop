import { describe, expect, it } from 'vitest'
import { doorstepPhrases } from './phrases'

describe('doorstepPhrases', () => {
  const fill = { me: 'Sam', place: 'Mesquite Hall', number: '911' }

  it('gives nothing for English or an unknown language', () => {
    expect(doorstepPhrases('en', fill)).toEqual([])
    expect(doorstepPhrases(null, fill)).toEqual([])
  })

  it('fills in the volunteer, the nearest place and the emergency number', () => {
    const all = doorstepPhrases('es', fill).map((p) => p.said + p.meaning).join(' ')
    expect(all).toContain('me llamo Sam')
    expect(all).toContain('lugar fresco: Mesquite Hall')
    expect(all).toContain('llamar al 911')
    expect(all).not.toMatch(/[{}]/)
  })

  it('leaves out the cool-place line when the block has no places', () => {
    const lines = doorstepPhrases('es', { ...fill, place: null })
    expect(lines.some((p) => p.said.includes('lugar fresco'))).toBe(false)
    expect(lines.length).toBe(doorstepPhrases('es', fill).length - 1)
  })

  it('greets without a name when the volunteer has none', () => {
    expect(doorstepPhrases('es', { ...fill, me: null })[0].said).toMatch(/^Hola\. Soy de aquí/)
  })
})
