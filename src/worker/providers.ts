// Character search on providers that need a secret key, so they run on the server.
// Each one is off until its key is set (`wrangler secret put …`, or .dev.vars locally).
// Wikipedia and AniList need no key and are called straight from the browser instead.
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
  const on: Source[] = []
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
