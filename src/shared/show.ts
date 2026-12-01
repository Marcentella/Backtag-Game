// "Name + show" searches: does the show part of a query name this title?

/** Lowercase words without accents: "Bob Esponja: la película" → bob, esponja, la, pelicula. */
export const words = (s: string) =>
  s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean)

/** Every word of `show` names this title: one of its words ("gumball", "simpson" for Simpsons, "prison"
 *  for Prison School), its initials ("tawog"), or part of `alsoIn` (a wiki's web address). */
export function showMatches(show: string[], title: string, alsoIn = '') {
  const t = words(title)
  const initials = t.map(x => x[0]).join('')
  return show.length > 0 && show.every(s => t.includes(s) || (s.length >= 3 && (t.some(x => x.startsWith(s)) || alsoIn.includes(s) || initials.startsWith(s))))
}
