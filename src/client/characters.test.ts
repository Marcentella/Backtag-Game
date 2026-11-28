import { describe, expect, it } from 'vitest'
import { mergeResults } from './characters'

describe('mergeResults', () => {
  const wikiPika = { name: 'Pikachu', desc: 'Pokémon species', img: 'https://upload.wikimedia.org/plush.jpg', url: 'https://en.wikipedia.org/wiki/Pikachu', src: 'wikipedia' as const }
  const aniPika = { name: 'Pikachu', desc: 'Pokémon', img: 'https://s4.anilist.co/pika.png', url: 'https://anilist.co/character/3891', src: 'anilist' as const }

  it("swaps Wikipedia's free photo for official art of the same character, keeping Wikipedia's description", () => {
    expect(mergeResults('pika', [wikiPika], [aniPika])).toEqual([{ ...aniPika, desc: 'Pokémon species' }])
  })

  it('never puts a character’s art on a real person who shares the name', () => {
    const singer = { name: 'Kitty White', desc: 'American jazz singer (1923–2009)', src: 'wikipedia' as const, person: true }
    const cat = { name: 'Kitty White', desc: 'SANRIO BOYS', img: 'https://s4.anilist.co/kitty.png', url: 'https://anilist.co/character/7312', src: 'anilist' as const }
    const out = mergeResults('Kitty White', [singer], [cat, { ...cat, img: 'https://s4.anilist.co/dup.png' }])
    expect(out).toEqual([{ name: 'Kitty White', desc: 'American jazz singer (1923–2009)', src: 'wikipedia' }, cat])
  })

  it('gives Wikipedia the first source’s art and keeps other sources’ versions as their own rows', () => {
    const wiki = { name: 'Batman', desc: 'DC Comics superhero', img: 'https://upload.wikimedia.org/cosplay.jpg', src: 'wikipedia' as const }
    const cv = { name: 'Batman', desc: 'Bruce Wayne…', img: 'https://comicvine.gamespot.com/batman.jpg', src: 'comicvine' as const }
    const cvParody = { name: 'Batman', desc: 'Legally distinct parody', img: 'https://comicvine.gamespot.com/parody.jpg', src: 'comicvine' as const }
    const ani = { name: 'Batman', desc: 'Batman Ninja', img: 'https://s4.anilist.co/ninja.png', src: 'anilist' as const }
    expect(mergeResults('Batman', [wiki], [cv, cvParody, ani])).toEqual([{ ...cv, desc: 'DC Comics superhero' }, ani])
  })

  it('keeps Wikipedia order, adds other characters after, and floats exact name matches to the top', () => {
    const out = mergeResults(
      'Batman',
      [{ name: 'Batman Begins', src: 'wikipedia' }, { name: 'Batman', src: 'wikipedia' }],
      [{ name: 'Batwoman', img: 'https://comicvine.gamespot.com/a.jpg', src: 'comicvine' }],
    )
    expect(out.map(c => c.name)).toEqual(['Batman', 'Batman Begins', 'Batwoman'])
  })

  it('never replaces a specialist result with a later duplicate, and caps the list', () => {
    const many = Array.from({ length: 12 }, (_, i) => ({ name: `Name ${i}`, src: 'anilist' as const }))
    expect(mergeResults('x', [], [aniPika, { ...aniPika, img: 'https://s4.anilist.co/other.png' }, ...many])).toHaveLength(8)
    expect(mergeResults('x', [], [aniPika, { ...aniPika, img: 'https://s4.anilist.co/other.png' }])[0].img).toBe(aniPika.img)
  })
})
