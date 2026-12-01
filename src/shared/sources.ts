// Where character pictures and links may come from. The server drops any image or link
// that isn't on one of these hosts (or a picture uploaded to the same room).
export const SOURCES = {
  wikipedia: { label: 'Wikipedia', img: ['upload.wikimedia.org', 'thumb.wikimedia.org'], link: /^https:\/\/[a-z-]{2,12}\.wikipedia\.org\/wiki\/[^\s"'<>]+$/ },
  anilist: { label: 'AniList', img: ['s4.anilist.co'], link: /^https:\/\/anilist\.co\/character\/\d+[^\s"'<>]*$/ },
  comicvine: { label: 'Comic Vine', img: ['comicvine.gamespot.com'], link: /^https:\/\/comicvine\.gamespot\.com\/[^\s"'<>]+$/ },
  igdb: { label: 'IGDB', img: ['images.igdb.com'], link: /^https:\/\/www\.igdb\.com\/[^\s"'<>]+$/ },
  fandom: { label: 'Fandom', img: ['static.wikia.nocookie.net'], link: /^https:\/\/[a-z0-9-]+\.fandom\.com\/(?:[a-z-]{2,7}\/)?wiki\/[^\s"'<>]+$/ },
} as const
export type Source = keyof typeof SOURCES

const IMG_HOSTS = new Set<string>(Object.values(SOURCES).flatMap(s => s.img))

export const isSource = (s: unknown): s is Source => typeof s === 'string' && Object.hasOwn(SOURCES, s)

/** Path of a picture uploaded to this room (served by the room itself, deleted after the round). */
export const uploadPath = (code: string, id: string) => `/api/rooms/${code}/img/${id}`
export const UPLOAD_ID = /^[0-9a-f]{16}$/

/** Returns the upload id if `img` points at a picture in this room. */
export function uploadIdOf(img: string, code: string): string | null {
  const prefix = uploadPath(code, '')
  const id = img.startsWith(prefix) ? img.slice(prefix.length) : ''
  return UPLOAD_ID.test(id) ? id : null
}

export function isAllowedImg(img: unknown, code: string): img is string {
  if (typeof img !== 'string' || img.length > 600 || /[\s"'<>]/.test(img)) return false
  if (uploadIdOf(img, code)) return true
  try {
    const u = new URL(img)
    return u.protocol === 'https:' && IMG_HOSTS.has(u.hostname) && !u.username && !u.port
  } catch {
    return false
  }
}

export function isAllowedLink(url: unknown): url is string {
  return typeof url === 'string' && url.length < 600 && Object.values(SOURCES).some(s => s.link.test(url))
}
