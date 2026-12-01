// Character search on providers the browser can't call itself, so they run on the server.
// Keyed ones are off until their key is set (`wrangler secret put …`, or .dev.vars locally);
// Fandom needs no key but its wiki finder doesn't allow browser calls.
// Wikipedia and AniList are called straight from the browser instead.
import { BRAND } from '../shared/config'
import type { Character } from '../shared/game'
import type { Source } from '../shared/sources'

export interface ProviderEnv {
  IGDB_CLIENT_ID?: string // Twitch developer app
  IGDB_CLIENT_SECRET?: string
  COMICVINE_KEY?: string
}

const PER_PROVIDER = 4
const UA = `${BRAND.name}/1.0` // Comic Vine rejects requests without a distinct User-Agent

export function enabledProviders(env: ProviderEnv): Source[] {
  const on: Source[] = ['fandom']
  if (env.COMICVINE_KEY) on.push('comicvine')
  if (env.IGDB_CLIENT_ID && env.IGDB_CLIENT_SECRET) on.push('igdb')
  return on
}

// ---------- parsers (pure, fixture-tested) ----------

// These sources are here for their art, so results without a picture are dropped (Wikipedia already
// covers names). That also removes IGDB's credit entries like "Master Chief (Voice)".

type IgdbCharacter = { name: string; url?: string; mug_shot?: { image_id: string }; games?: { name: string }[] }
export function parseIgdb(j: IgdbCharacter[]): Character[] {
  return (Array.isArray(j) ? j : [])
    .filter(c => c.mug_shot?.image_id)
    .slice(0, PER_PROVIDER)
    .map(c => ({
      name: c.name,
      desc: c.games?.[0]?.name,
      img: `https://images.igdb.com/igdb/image/upload/t_cover_big/${c.mug_shot!.image_id}.jpg`,
      url: c.url,
      src: 'igdb' as const,
    }))
}

type CvCharacter = { name: string; deck?: string | null; site_detail_url?: string; image?: { small_url?: string; original_url?: string } | null; publisher?: { name?: string } | null }
export function parseComicVine(j: { results?: CvCharacter[] }): Character[] {
  return (j.results ?? [])
    .filter(c => c.image?.small_url && !/blank|default/i.test(c.image.small_url)) // Comic Vine's "no image" placeholder is a real URL
    .slice(0, PER_PROVIDER)
    .map(c => ({
      name: c.name,
      desc: c.deck?.trim() || c.publisher?.name || undefined,
      img: c.image!.small_url,
      url: c.site_detail_url,
      src: 'comicvine' as const,
    }))
}

// Fandom: "penny tawog" → the show's fan wiki (The Amazing World of Gumball Wiki) → its "Penny" page.

export type FandomWiki = { name: string; url: string; pageCount?: number }

const words = (s: string) => s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean)
const wikiTitle = (w: FandomWiki) => w.name.replace(/^wiki\s+|\s+wiki$/gi, '')

/** Every word of `show` names this wiki: a word of its title ("gumball", "simpson" for Simpsons),
 *  part of its address, or the title's initials ("tawog"). */
export function wikiMatches(show: string[], w: FandomWiki) {
  const title = words(wikiTitle(w))
  const initials = title.map(x => x[0]).join('')
  const host = new URL(w.url).hostname.split('.')[0]
  return show.every(s => title.includes(s) || (s.length >= 3 && (title.some(x => x.startsWith(s)) || host.includes(s) || initials.startsWith(s))))
}

/** The show's own wiki: big enough to be the real one, not a fan-fiction or role-play spin-off. */
export function pickWiki(show: string[], results: FandomWiki[]) {
  return results.slice(0, 3).find(w => (w.pageCount ?? 0) >= 50 && !/fanon|role-?play|crossover|fan ?fic/i.test(w.name) && wikiMatches(show, w))
}

type FandomPage = { title: string; index?: number; thumbnail?: { source: string }; categories?: { title: string }[] }
const CHARACTER_CAT = /character|personaje|personnage|charakter|personagem/i

/** Wiki search hits that are characters: episodes, places and songs share their names ("Patricio el caballo"),
 *  but only characters sit in a "Characters" category. Search order otherwise, plain titles before "(variant)" ones. */
export function parseFandom(j: { query?: { pages?: Record<string, FandomPage> | FandomPage[] } }, wiki: FandomWiki, name: string): Character[] {
  const want = words(name)
  return Object.values(j.query?.pages ?? {})
    .filter(p => p.thumbnail && !p.title.includes('/') && p.categories?.some(c => CHARACTER_CAT.test(c.title)) && want.every(w => words(p.title).some(t => t.startsWith(w)))) // not "Penny Fitzgerald/Gallery"
    .sort((a, b) => Number(a.title.includes('(')) - Number(b.title.includes('(')) || (a.index ?? 0) - (b.index ?? 0))
    .slice(0, 3)
    .map(p => ({
      name: p.title,
      desc: wikiTitle(wiki),
      img: p.thumbnail!.source,
      url: `${wiki.url}wiki/${encodeURIComponent(p.title.replace(/ /g, '_'))}`,
      src: 'fandom' as const,
    }))
}

// ponytail: Fandom's wiki finder (services.fandom.com/unified-search) is what fandom.com's own search uses, not a
// documented API. If it changes, this source goes quiet and the others carry on.
async function findWikis(q: string, lang: string): Promise<FandomWiki[]> {
  const r = await fetch(`https://services.fandom.com/unified-search/community-search?query=${encodeURIComponent(q)}&lang=${lang}&limit=3`, {
    headers: { 'User-Agent': UA, Accept: 'application/json' },
    signal: AbortSignal.timeout(2000),
  })
  return ((await r.json()) as { results?: FandomWiki[] }).results ?? []
}

async function searchFandom(q: string, lang: string): Promise<Character[]> {
  const all = words(q)
  if (all.length < 2) return [] // a show needs naming: "penny tawog", "walter white breaking bad"
  // The show is the last 1–3 words. Longest match wins ("breaking bad" over "bad"), then the player's language.
  const tries: { k: number; lang: string }[] = []
  for (let k = Math.min(3, all.length - 1); k >= 1; k--) for (const l of new Set([lang, 'en'])) tries.push({ k, lang: l })
  const found = await Promise.all(tries.map(t => findWikis(all.slice(-t.k).join(' '), t.lang).then(ws => pickWiki(all.slice(-t.k), ws), () => undefined)))
  const i = found.findIndex(Boolean)
  if (i < 0) return []
  const wiki = found[i]!
  const name = all.slice(0, -tries[i].k).join(' ')
  const r = await fetch(
    // Follows redirects: on the Spanish SpongeBob wiki "Patricio" is a redirect to "Patricio Estrella".
    `${wiki.url}api.php?action=query&format=json&formatversion=2&redirects=1&generator=prefixsearch&gpssearch=${encodeURIComponent(name)}&gpslimit=20&prop=pageimages|categories&cllimit=max&piprop=thumbnail&pithumbsize=250`,
    { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(2000) },
  )
  return parseFandom(await r.json(), wiki, name)
}

// ---------- fetchers ----------

let igdbToken: { value: string; exp: number } | null = null
async function igdbAuth(env: ProviderEnv) {
  if (igdbToken && igdbToken.exp > Date.now() + 60_000) return igdbToken.value
  const r = await fetch(
    `https://id.twitch.tv/oauth2/token?client_id=${env.IGDB_CLIENT_ID}&client_secret=${env.IGDB_CLIENT_SECRET}&grant_type=client_credentials`,
    { method: 'POST', signal: AbortSignal.timeout(3000) },
  )
  const j = (await r.json()) as { access_token: string; expires_in: number }
  igdbToken = { value: j.access_token, exp: Date.now() + j.expires_in * 1000 }
  return igdbToken.value
}

const providers: Record<string, (q: string, lang: string, env: ProviderEnv) => Promise<Character[]>> = {
  fandom: searchFandom,
  async igdb(q, _lang, env) {
    const r = await fetch('https://api.igdb.com/v4/characters', {
      method: 'POST',
      headers: { 'Client-ID': env.IGDB_CLIENT_ID!, Authorization: `Bearer ${await igdbAuth(env)}`, Accept: 'application/json' },
      body: `search "${q.replace(/["\\]/g, '')}"; fields name,url,mug_shot.image_id,games.name; limit ${PER_PROVIDER * 3};`,
      signal: AbortSignal.timeout(3000),
    })
    return parseIgdb(await r.json())
  },
  async comicvine(q, _lang, env) {
    const r = await fetch(
      `https://comicvine.gamespot.com/api/search/?api_key=${env.COMICVINE_KEY}&format=json&resources=character&limit=${PER_PROVIDER * 3}&field_list=name,deck,image,site_detail_url,publisher&query=${encodeURIComponent(q)}`,
      { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(3000) },
    )
    return parseComicVine(await r.json())
  },
}

/** All enabled providers in parallel; a slow or failing one is simply left out. */
export async function searchProviders(q: string, lang: string, env: ProviderEnv): Promise<Character[]> {
  const on = enabledProviders(env)
  const settled = await Promise.allSettled(on.map(p => providers[p](q, lang, env)))
  return settled.flatMap(s => (s.status === 'fulfilled' ? s.value : []))
}
