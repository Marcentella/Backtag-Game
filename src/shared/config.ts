// Brand + tunables live here and nowhere else. Rename the game by editing BRAND.
export const BRAND = {
  name: 'Backtag',
  domain: 'backtag.example',
} as const

export const MIN_PLAYERS = 2
export const MAX_PLAYERS = 12
/** Above this many seats the table falls back from a ring to a wrapped grid. */
export const RING_MAX = 8
/** A vote with no strict majority resolves as "no" after this long. */
export const VOTE_TIMEOUT_MS = 12_000
/** Rooms with no activity are wiped after this long. */
export const ROOM_TTL_MS = 3 * 60 * 60 * 1000
/** How long the result card stays in the middle of the table. */
export const RESULT_SHOW_MS = 2600
export const CODE_LENGTH = 4
/** No O/0, I/1/L. */
export const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
export const NICK_MAX = 20
export const CHAR_NAME_MAX = 60
export const CHAR_DESC_MAX = 140
/** Room creations allowed per IP per minute (best effort, per Worker isolate). */
export const CREATE_PER_MIN = 6
/** Join attempts allowed per room per minute. */
export const JOINS_PER_MIN = 40
/** Pictures a player can add per round (uploads + links). They're deleted when the next round starts. */
export const UPLOADS_PER_ROUND = 6
/** Uploads are shrunk on the phone first (~384px JPEG), so this is generous. */
export const UPLOAD_MAX_BYTES = 400_000
/** Image links are downloaded once by the server and stored like uploads. */
export const LINK_MAX_BYTES = 1_500_000
/** The host keeps the role this long while offline (phone locked, page reloading) before it moves to someone else. */
export const HOST_GRACE_MS = 45_000
/** Highest "wrong guesses per turn" the host can set. */
export const MISS_LIMIT_MAX = 9
/** Clients ping this often; the room answers without waking up (hibernation auto-response). */
export const HEARTBEAT_MS = 25_000
/** A socket that hasn't pinged for this long is dead (sleeping PC, lost network) and its player goes offline.
 *  Above a minute because desktop browsers can slow background-tab timers to once a minute. */
export const STALE_MS = 90_000
