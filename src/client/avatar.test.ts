import { describe, expect, it } from 'vitest'
import { ACCESSORIES, type Avatar, BODIES, EYES, MOUTHS } from '../shared/avatar'
import { drawAvatar, GRID } from './Avatar'

const draw = (a: Avatar) => drawAvatar(a).map(r => r.join('')).join('\n')
const range = (n: number) => Array.from({ length: n }, (_, i) => i)

describe('pixel avatars', () => {
  it('stay on the grid with everything on', () => {
    for (const b of range(BODIES)) {
      const cv = drawAvatar([0, b, 0, 0, 2 ** ACCESSORIES.length - 1])
      expect(cv).toHaveLength(GRID)
      for (const row of cv) expect(row).toHaveLength(GRID)
    }
  })
  it('every body, face and cosmetic looks different', () => {
    for (const b of range(BODIES)) {
      const all = [
        ...range(EYES).map(e => draw([0, b, e, 0, 0])),
        ...range(MOUTHS).slice(1).map(m => draw([0, b, 0, m, 0])),
        ...ACCESSORIES.map((_, i) => draw([0, b, 0, 0, 1 << i])),
      ]
      expect(new Set(all).size).toBe(all.length)
    }
    expect(new Set(range(BODIES).map(b => draw([0, b, 0, 0, 0]))).size).toBe(BODIES)
  })
})
