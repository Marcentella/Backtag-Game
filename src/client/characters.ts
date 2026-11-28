// Character suggestions from every source, merged; plus pictures players add themselves.
import type { Character } from '../shared/game'
import { roomToken } from './lib'
import { searchWiki, type Suggestion } from './wiki'

/** Abort when the caller aborts or after `ms`, whichever comes first. */
function deadline(ms: number, outer?: AbortSignal) {
  const ac = new AbortController()
  const timer = setTimeout(() => ac.abort(), ms)
  outer?.addEventListener('abort', () => ac.abort())
  return { signal: ac.signal, done: () => clearTimeout(timer) }
}

// ---------- AniList: anime, manga and game characters with official art. No key; called from the browser. ----------

const ANILIST_QUERY = `query ($q: String) { Page(perPage: 4) { characters(search: $q, sort: [SEARCH_MATCH, FAVOURITES_DESC]) {
  name { full } image { large } siteUrl media(perPage: 1, sort: POPULARITY_DESC) { nodes { title { english romaji } } } } } }`

type AniCharacter = { name: { full: string }; image?: { large?: string }; siteUrl: string; media?: { nodes: { title: { english?: string | null; romaji?: string | null } }[] } }

export async function searchAniList(q: string, outer?: AbortSignal, ms = 4000): Promise<Character[]> {
  const d = deadline(ms, outer)
  try {
    const r = await fetch('https://graphql.anilist.co', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ query: ANILIST_QUERY, variables: { q } }),
      signal: d.signal,
    })
    const j = (await r.json()) as { data?: { Page?: { characters?: AniCharacter[] } } }
    return (j.data?.Page?.characters ?? []).map(c => {
      const title = c.media?.nodes[0]?.title
      const img = c.image?.large
      return {
        name: c.name.full,
        desc: title?.english ?? title?.romaji ?? undefined,
        img: img && !/\/default\.(jpg|png)$/.test(img) ? img : undefined, // AniList's "no picture" placeholder
        url: c.siteUrl,
        src: 'anilist' as const,
      }
    })
  } finally {
    d.done()
  }
}

// ---------- Comic Vine, IGDB: keyed, so our server calls them ----------

let serverOff = false // the server said no keyed providers are configured: stop asking this session

export async function searchServer(q: string, lang: string, outer?: AbortSignal, ms = 4000): Promise<Character[]> {
  if (serverOff) return []
  const d = deadline(ms, outer)
  try {
    const r = await fetch(`/api/search?q=${encodeURIComponent(q)}&lang=${lang}`, { signal: d.signal, cache: 'no-store' }) // skip any day-long copy an older server version told the browser to keep
    const j = (await r.json()) as { enabled: string[]; results: Character[] }
    if (!j.enabled.length) serverOff = true
    return j.results ?? []
  } finally {
    d.done()
  }
}

// ---------- merging ----------

const key = (s: string) => s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')

/**
 * Order: Wikipedia's characters and people (it knows who's popular), then specialist sources'
 * characters, then Wikipedia's unclear results (a city, a gene…). Exact name matches go to the top.
 * Same name from a specialist source: the first one's official art replaces Wikipedia's free photo,
 * which for copyrighted characters is often a costume or a shop (unless Wikipedia's result is a real
 * person: "Kitty White" the jazz singer and the Sanrio cat stay apart). Other sources' versions stay
 * as their own rows, so players can choose the picture they like; within one source, only its best
 * match for a name is kept (Comic Vine alone has four "Batman"s).
 */
export function mergeResults(q: string, wiki: Suggestion[], extra: Suggestion[], wikiRest: Suggestion[] = [], limit = 8): Character[] {
  const out: Suggestion[] = []
  const first = new Map<string, number>() // name -> index of its first row
  const perSource = new Set<string>()
  for (const c of [...wiki, ...extra, ...wikiRest]) {
    const k = key(c.name)
    if (perSource.has(`${c.src}:${k}`)) continue
    perSource.add(`${c.src}:${k}`)
    const i = first.get(k)
    if (i !== undefined && out[i].src === 'wikipedia' && !out[i].person && c.src !== 'wikipedia' && c.img) {
      out[i] = { ...c, desc: out[i].desc ?? c.desc }
      continue
    }
    if (i === undefined) first.set(k, out.length)
    out.push(c)
  }
  const qk = key(q)
  return out
    .map((c, i) => ({ c, i, exact: key(c.name) === qk ? 0 : 1 }))
    .sort((a, b) => a.exact - b.exact || a.i - b.i)
    .slice(0, limit)
    .map(({ c: { person: _, ...c } }) => c)
}

/** Progressive: `onUpdate` fires each time a source answers, so fast sources show first. */
export function searchAll(q: string, lang: string, signal: AbortSignal, onUpdate: (items: Character[]) => void) {
  let wiki = { top: [] as Character[], rest: [] as Character[] }
  const extra: Record<string, Character[]> = {}
  // Comic Vine and IGDB (via our server) before AniList: comics and games art first, anime after.
  const update = () => !signal.aborted && onUpdate(mergeResults(q, wiki.top, [...(extra.server ?? []), ...(extra.anilist ?? [])], wiki.rest))
  searchWiki(q, lang, 6, signal).then(r => ((wiki = r), update()), () => {})
  searchAniList(q, signal).then(r => ((extra.anilist = r), update()), () => {})
  searchServer(q, lang, signal).then(r => ((extra.server = r), update()), () => {})
}

/** One-shot, for a name typed without picking a suggestion: the best exact-name match, if any. */
export async function exactMatch(name: string, lang: string, ms = 1500): Promise<Character | null> {
  const [w, a, s] = await Promise.allSettled([searchWiki(name, lang, 4, undefined, ms), searchAniList(name, undefined, ms), searchServer(name, lang, undefined, ms)])
  const val = <T,>(r: PromiseSettledResult<T[]>) => (r.status === 'fulfilled' ? r.value : [])
  const wiki = w.status === 'fulfilled' ? w.value : { top: [], rest: [] }
  const best = mergeResults(name, wiki.top, [...val(s), ...val(a)], wiki.rest, 1)[0]
  return best && key(best.name) === key(name) ? best : null
}

// ---------- pictures players add (they last for the round) ----------

const MAX_INPUT_BYTES = 15_000_000

/** Shrink to 384px JPEG on the phone: small upload, and it strips EXIF (location) data. */
async function shrink(file: File, max = 384): Promise<Blob> {
  if (file.size > MAX_INPUT_BYTES) throw new Error('tooBig')
  const bmp = await createImageBitmap(file).catch(() => {
    throw new Error('notImage')
  })
  const s = Math.min(1, max / Math.max(bmp.width, bmp.height))
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(bmp.width * s))
  c.height = Math.max(1, Math.round(bmp.height * s))
  const g = c.getContext('2d')!
  g.fillStyle = '#fff' // transparent PNGs get a white backing, not black
  g.fillRect(0, 0, c.width, c.height)
  g.drawImage(bmp, 0, 0, c.width, c.height)
  bmp.close()
  return new Promise((res, rej) => c.toBlob(b => (b ? res(b) : rej(new Error('notImage'))), 'image/jpeg', 0.85))
}

async function post(code: string, path: string, body: BodyInit, type: string): Promise<string> {
  const r = await fetch(`/api/rooms/${code}/${path}`, { method: 'POST', body, headers: { 'Content-Type': type, 'x-token': roomToken(code) } })
  const j = (await r.json().catch(() => ({}))) as { path?: string; error?: string }
  if (!r.ok || !j.path) throw new Error(j.error ?? 'generic')
  return j.path
}

/** Returns the room-local picture path. Errors carry a code: tooBig, notImage, badLink, tooMany… */
export const uploadPicture = async (code: string, file: File) => post(code, 'img', await shrink(file), 'image/jpeg')
export const linkPicture = (code: string, url: string) => post(code, 'img-url', JSON.stringify({ url }), 'application/json')
