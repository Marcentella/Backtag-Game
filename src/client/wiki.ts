// Character suggestions from Wikipedia's title search, in the UI language.
// Results are classified by their short description: characters and real people are "top",
// everything unclear is "rest", and creative works (films, series, games, albums…) are dropped.
import type { Character } from '../shared/game'

export type WikiPage = { key: string; title: string; description?: string | null; thumbnail?: { url: string } | null }

/** `character`: always a character ("video game character"). `characterish`: only when the text isn't
 *  also a work ("DC Comics superhero" yes, "2022 superhero film" no). */
type Words = { character: RegExp; characterish: RegExp; person: RegExp; work: RegExp; skip: RegExp }
// ponytail: keyword lists, not Wikidata classes. Good enough to sort; upgrade to Wikidata P31 if misfires pile up.
const WORDS: Record<string, Words> = {
  en: {
    character: /character|mascot/i,
    characterish: /fictional|super ?hero|super ?villain|villain|protagonist|antagonist|deity|\bgod\b|goddess|mytholog|legendary|folklore|creature|monster|pok[eé]mon|cartoon/i,
    person: /\(\s*(born\s+)?\d{3,4}\s*[–-]|\bborn \d|actor|actress|singer|rapper|musician|footballer|basketball|\bplayer\b|politician|president|\bking\b|\bqueen\b|emperor|empress|painter|writer|author|scientist|physicist|chemist|comedian|youtuber|streamer|athlete|entrepreneur|business(man|woman)|philosopher|inventor/i,
    work: /\b(films?|movies?|series|shows?|video games?|games?|albums?|songs?|singles?|episodes?|novels?|books?|franchises?|soundtracks?|musicals?|operas?|magazines?|websites?|software|anime|manga|comic strips?|plays?|toy lines?|seasons?)\b/i,
    skip: /referred to by the same term|disambiguation|^list of|^lists of|^index of/i,
  },
  es: {
    character: /personaje|mascota/i,
    characterish: /ficticio|ficticia|superh[ée]roe|supervillan|villan[oa]|protagonista|deidad|\bdios\b|diosa|mitol[óo]g|legendari|criatura|monstruo|pok[ée]mon|dibujo animado/i,
    person: /\(\s*\d{3,4}\s*[–-]|nacid[oa]|\bactor\b|actriz|cantante|rapero|m[úu]sico|futbolista|jugador|pol[íi]tic|president[ea]|\brey\b|\breina\b|emperador|emperatriz|pint(or|ora)\b|escritor|autor[a]?\b|cient[íi]fic|f[íi]sic[oa]|qu[íi]mic[oa]|humorista|youtuber|deportista|empresari|fil[óo]sof|inventor/i,
    work: /pel[íi]culas?|\bseries?\b|videojuegos?|\bjuegos?\b|[áa]lbum(es)?|canci[óo]n(es)?|sencillos?|episodios?|novelas?|\blibros?\b|franquicias?|banda sonora|\bmusical(es)?\b|[óo]peras?|revistas?|sitio web|software|\banime\b|\bmanga\b|historietas?|obra de teatro|temporadas?/i,
    skip: /desambiguaci|^anexo:|^lista de/i,
  },
}

const QUALIFIER = /\s*\(([^)]+)\)\s*$/ // "Shrek (character)", "Sherlock (TV series)"

/** A suggestion that is a real person: never merged with a same-named character from another source. */
export type Suggestion = Character & { person?: boolean }

/** Pure ranking step, exported for tests. rank 0 = character or person, 1 = unclear. */
export function rankPages(pages: WikiPage[], lang: string): (WikiPage & { name: string; rank: 0 | 1; person: boolean })[] {
  const w = WORDS[lang] ?? WORDS.en
  const out: (WikiPage & { name: string; rank: 0 | 1; person: boolean })[] = []
  for (const p of pages) {
    const desc = p.description ?? ''
    const qualifier = p.title.match(QUALIFIER)?.[1] ?? ''
    if (w.skip.test(desc) || w.skip.test(p.title)) continue
    const isWork = w.work.test(desc) || w.work.test(qualifier)
    const isChar = w.character.test(desc) || w.character.test(qualifier) || (!isWork && (w.characterish.test(desc) || w.characterish.test(qualifier)))
    const isPerson = !isChar && !isWork && w.person.test(desc)
    if (!isChar && isWork) continue
    // "Shrek (character)" reads as just "Shrek" on a name tag.
    const name = isChar && qualifier && w.character.test(qualifier) ? p.title.replace(QUALIFIER, '') : p.title
    out.push({ ...p, name, rank: isChar || isPerson ? 0 : 1, person: isPerson })
  }
  // Stable sort keeps Wikipedia's relevance order within each rank.
  return out.sort((a, b) => a.rank - b.rank)
}

const THUMB_PX = 250
/** The search API only returns 60px thumbnails; ask for a sharper standard size.
 *  <Thumb> falls back to the original 60px if that size doesn't exist. */
function wikiImg(url?: string) {
  if (!url) return undefined
  return (url.startsWith('//') ? `https:${url}` : url).split('?')[0].replace(/\/\d+px-/, `/${THUMB_PX}px-`)
}

/** `top`: characters and people. `rest`: unclear results, shown after other sources' characters.
 *  Throws on network failure or timeout; callers fall back to free text. */
export async function searchWiki(query: string, lang: string, limit: number, signal?: AbortSignal, timeoutMs = 4000): Promise<{ top: Suggestion[]; rest: Suggestion[] }> {
  const ac = new AbortController()
  const kill = setTimeout(() => ac.abort(), timeoutMs)
  signal?.addEventListener('abort', () => ac.abort())
  try {
    // Over-fetch: ranking drops films, games and the like.
    const r = await fetch(`https://${lang}.wikipedia.org/w/rest.php/v1/search/title?q=${encodeURIComponent(query)}&limit=${Math.min(limit * 2, 20)}`, { signal: ac.signal })
    const j = (await r.json()) as { pages?: WikiPage[] }
    const ranked = rankPages(j.pages ?? [], lang).slice(0, limit)
    const toChar = (p: (typeof ranked)[number]): Suggestion => ({
      ...(p.person ? { person: true } : {}),
      name: p.name,
      desc: p.description ?? undefined,
      img: wikiImg(p.thumbnail?.url),
      url: `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(p.key)}`,
      src: 'wikipedia',
    })
    return { top: ranked.filter(p => p.rank === 0).map(toChar), rest: ranked.filter(p => p.rank === 1).map(toChar) }
  } finally {
    clearTimeout(kill)
  }
}
