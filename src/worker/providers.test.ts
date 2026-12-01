// Fixtures follow each API's documented response shape. Not a live test: these
// providers need keys, so they're checked against the real services once keys are added.
import { describe, expect, it } from 'vitest'
import { cleanChar } from '../shared/game'
import { showMatches } from '../shared/show'
import { enabledProviders, parseComicVine, parseFandom, parseIgdb, pickWiki } from './providers'

describe('providers', () => {
  it('keyed ones are off until their keys are set; Fandom needs none', () => {
    expect(enabledProviders({})).toEqual(['fandom'])
    expect(enabledProviders({ IGDB_CLIENT_ID: 'x' })).toEqual(['fandom'])
    expect(enabledProviders({ COMICVINE_KEY: 'k', IGDB_CLIENT_ID: 'a', IGDB_CLIENT_SECRET: 'b' })).toEqual(['fandom', 'comicvine', 'igdb'])
  })

  it("find the show's Fandom wiki from its name, a word of it, or its initials", () => {
    const gumball = { name: 'The Amazing World of Gumball Wiki', url: 'https://theamazingworldofgumball.fandom.com/', pageCount: 2000 }
    const fanon = { name: 'TAWOG Fanon Wiki', url: 'https://tawogfanon.fandom.com/', pageCount: 400 }
    const tiny = { name: 'Tawog-gumballxcarrie Wiki', url: 'https://tawoggumballxcarrie.fandom.com/', pageCount: 10 }
    expect(pickWiki(['tawog'], [tiny, fanon, gumball])).toBe(gumball)
    expect(pickWiki(['gumball'], [gumball])).toBe(gumball)
    expect(pickWiki(['simpson'], [{ name: 'Simpsons Wiki', url: 'https://simpsons.fandom.com/', pageCount: 20000 }])).toBeTruthy()
    // "bad" on its own finds Wookieepedia; "white breaking bad" finds Breaking Bad but "white" isn't part of it.
    expect(pickWiki(['bad'], [{ name: 'Wookieepedia', url: 'https://starwars.fandom.com/', pageCount: 200000 }])).toBeUndefined()
    const bb = { name: 'Breaking Bad Wiki', url: 'https://breakingbad.fandom.com/', pageCount: 2000 }
    expect(pickWiki(['white', 'breaking', 'bad'], [bb])).toBeUndefined()
    expect(pickWiki(['breaking', 'bad'], [bb])).toBe(bb)
  })

  it('a show is named by its words, the start of one, or its initials', () => {
    expect(showMatches(['prison'], 'Prison School')).toBe(true)
    expect(showMatches(['prison', 'school'], 'Prison School')).toBe(true)
    expect(showMatches(['tawog'], 'The Amazing World of Gumball')).toBe(true)
    expect(showMatches(['school'], 'Kangoku Gakuen')).toBe(false)
    expect(showMatches([], 'Prison School')).toBe(false)
  })

  it('a nickname found in the page text keeps only the best character', () => {
    const wiki = { name: 'Prison School Wiki', url: 'https://prison-school.fandom.com/' }
    const img = { source: 'https://static.wikia.nocookie.net/prison-school/images/a/ab/Gakuto.png/revision/latest/scale-to-width-down/250' }
    const chars = [{ title: 'Category:Characters' }]
    const j = { query: { pages: [
      { title: 'Takehito Morokuzu', index: 1, thumbnail: img, categories: chars },
      { title: 'Chapter 194', index: 2, thumbnail: img, categories: [{ title: 'Category:Chapters' }] },
      { title: 'Mitsuko Yokoyama', index: 3, thumbnail: img, categories: chars },
    ] } }
    expect(parseFandom(j, wiki, 'gakuto')).toEqual([]) // no title starts with "gakuto"
    expect(parseFandom(j, wiki, 'gakuto', false).map(c => c.name)).toEqual(['Takehito Morokuzu'])
  })

  it('keep Fandom pages that are characters, not episodes or subpages', () => {
    const wiki = { name: 'Wiki Bob Esponja', url: 'https://spongebob.fandom.com/es/' }
    const cats = (...c: string[]) => c.map(title => ({ title }))
    const img = { source: 'https://static.wikia.nocookie.net/spongebob/images/5/5f/Patrick.png/revision/latest/scale-to-width-down/250' }
    const out = parseFandom(
      {
        query: {
          pages: [
            { title: 'Patricio el caballo', index: 1, thumbnail: img, categories: cats('Categoría:Episodios') },
            { title: 'Patricio Estrella/apariciones', index: 2, thumbnail: img, categories: cats('Categoría:Listas de apariciones de personajes') },
            { title: 'Patricio Estrella (Kamp Koral)', index: 3, thumbnail: img, categories: cats('Categoría:Personajes') },
            { title: 'Patricio Estrella', index: 4, thumbnail: img, categories: cats('Categoría:Personajes') },
            { title: 'Patricio sin foto', index: 5, categories: cats('Categoría:Personajes') },
          ],
        },
      },
      wiki,
      'patricio',
    )
    expect(out.map(c => c.name)).toEqual(['Patricio Estrella', 'Patricio Estrella (Kamp Koral)'])
    expect(out[0]).toMatchObject({ desc: 'Bob Esponja', url: 'https://spongebob.fandom.com/es/wiki/Patricio_Estrella', src: 'fandom' })
    expect(cleanChar(out[0])).toEqual(out[0]) // its picture and link pass the server's checks
  })

  it('parse IGDB characters', () => {
    const [c] = parseIgdb([{ name: 'Mario', url: 'https://www.igdb.com/characters/mario', mug_shot: { image_id: 'abc123' }, games: [{ name: 'Super Mario Bros.' }] }])
    expect(c).toMatchObject({ name: 'Mario', desc: 'Super Mario Bros.', img: 'https://images.igdb.com/igdb/image/upload/t_cover_big/abc123.jpg', src: 'igdb' })
  })

  it('parse Comic Vine characters and drop its placeholder image', () => {
    const out = parseComicVine({
      results: [
        { name: 'Batman', deck: 'The Dark Knight of Gotham City.', site_detail_url: 'https://comicvine.gamespot.com/batman/4005-1699/', image: { small_url: 'https://comicvine.gamespot.com/a/uploads/scale_small/1/12/batman.jpg' } },
        { name: 'Nobody', deck: null, publisher: { name: 'Marvel' }, image: { small_url: 'https://comicvine.gamespot.com/a/uploads/scale_small/1/1/6373148-blank.png' } },
      ],
    })
    expect(out).toHaveLength(1) // the placeholder-image result is dropped
    expect(out[0]).toMatchObject({ name: 'Batman', desc: 'The Dark Knight of Gotham City.', src: 'comicvine' })
  })

  it('drop IGDB credit entries with no picture', () => {
    const out = parseIgdb([
      { name: 'Master Chief', mug_shot: { image_id: 'mc' }, games: [{ name: 'Halo 4' }] },
      { name: 'Master Chief (Voice)', games: [{ name: 'Halo 4' }] },
    ])
    expect(out.map(c => c.name)).toEqual(['Master Chief'])
  })

  it('every parsed picture and link passes the server whitelist', () => {
    const all = [
      ...parseIgdb([{ name: 'B', url: 'https://www.igdb.com/characters/b', mug_shot: { image_id: 'x' } }]),
      ...parseComicVine({ results: [{ name: 'C', site_detail_url: 'https://comicvine.gamespot.com/c/4005-1/', image: { small_url: 'https://comicvine.gamespot.com/a/uploads/c.jpg' } }] }),
    ]
    for (const c of all) expect(cleanChar(c)).toEqual(c)
  })
})
