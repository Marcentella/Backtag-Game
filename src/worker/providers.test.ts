// Fixtures follow each API's documented response shape. Not a live test: these
// providers need keys, so they're checked against the real services once keys are added.
import { describe, expect, it } from 'vitest'
import { cleanChar } from '../shared/game'
import { enabledProviders, parseComicVine, parseIgdb } from './providers'

describe('providers', () => {
  it('are off until their keys are set', () => {
    expect(enabledProviders({})).toEqual([])
    expect(enabledProviders({ IGDB_CLIENT_ID: 'x' })).toEqual([])
    expect(enabledProviders({ COMICVINE_KEY: 'k', IGDB_CLIENT_ID: 'a', IGDB_CLIENT_SECRET: 'b' })).toEqual(['comicvine', 'igdb'])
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
