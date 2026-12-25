// Server-authoritative game logic. Pure: no I/O, time is passed in. The Durable Object
// wraps this; tests drive it directly.
import { CHAR_DESC_MAX, CHAR_NAME_MAX, HOST_GRACE_MS, MAX_PLAYERS, MISS_LIMIT_MAX, MIN_PLAYERS, NICK_MAX, UPLOADS_PER_ROUND, VOTE_TIMEOUT_MS } from './config'
import { type Avatar, isAvatar } from './avatar'
import { isAllowedImg, isAllowedLink, isSource, type Source, uploadIdOf } from './sources'

/** `src` names where the picture/link came from, for attribution. */
export type Character = { name: string; desc?: string; img?: string; url?: string; src?: Source }
export type Ballot = 'yes' | 'no'
export type VoteKind = 'guess' | 'veto'
export type Phase = 'lobby' | 'pick' | 'play' | 'end'

type Player = { id: string; token: string; name: string; avatar: Avatar; connected: boolean; spectator: boolean }
/** `by` is who picked the character, or who must re-pick it while `char` is null (vetoed). */
type Card = { char: Character | null; by: string }
type Vote = { id: number; kind: VoteKind; subject: string; ballots: Record<string, Ballot>; deadline: number }
export type Result = { id: number; kind: VoteKind; subject: string; outcome: Ballot; yes: number; no: number }

export type RoomState = {
  code: string
  phase: Phase
  hostId: string | null
  players: Player[] // array order = seat order, clockwise
  picks: Record<string, Character>
  cards: Record<string, Card> // keyed by holder
  winners: string[] // in the order they guessed right
  turn: string | null
  vote: Vote | null
  queue: { kind: VoteKind; subject: string }[]
  result: Result | null
  seq: number
  round: number
  lastActivity: number
  /** Pictures uploaded this round: id -> uploader. The bytes live in room storage. */
  uploads: Record<string, string>
  /** When the host went offline. They keep the role for HOST_GRACE_MS (locked phone, reload). */
  hostAwaySince: number | null
  /** Gave up this round: out of the turn order, their character shown to them, 0 points. */
  gaveUp: string[]
  /** How many players were dealt a card this round; scoring depends on it. */
  dealt: number
  /** Points per finished round, for the score log. Keyed by player id. */
  history: { round: number; points: Record<string, number> }[]
  /** Scoring preset for the next round to finish. The host picks it between rounds. */
  scoring: Preset
  /** Last room-wide announcement (scoring changed, scores reset), so every phone can show it. */
  notice: Notice | null
  /** After `missLimit` wrong guesses by whoever holds the turn, it passes on. The host sets both. */
  passOnMiss: boolean
  missLimit: number
  /** Wrong guesses by the current turn holder this turn. */
  turnMisses: number
  /** "I've got it" only on your own turn, so a breakthrough has to wait (and can be bluffed). */
  turnGuess: boolean
  /** Raised a hand ("I know it!") off-turn. Just a signal, maybe a bluff; cleared when they call a guess. */
  raised: string[]
  /** Token -> id of players who left, so coming back restores their id and with it their points. */
  left: Record<string, string>
}

export const PRESETS = ['simple', 'podium', 'race'] as const
export type Preset = (typeof PRESETS)[number]
export type Notice = { id: number; kind: 'scoring' | 'reset' | 'retract' | 'host'; by: string; preset?: Preset; to?: string }

/**
 * Points for finishing `place` (0 = first to guess, -1 = gave up or never guessed) among `dealt` players.
 * Every preset follows one rule: any right guess beats giving up.
 * - simple: 1st 2, any other right guess 1
 * - podium: 5, 4, 3 for up to three places, 1 for any other right guess. The last place is never on the
 *           podium, so small games keep the gap: 2 players 5/1, 3 players 5/4/1, 4 players 5/4/3/1.
 * - race:   N players: N, N-1, … down to 1 (skribbl-style)
 */
export function pointsFor(place: number, dealt: number, preset: Preset = 'simple'): number {
  if (place < 0) return 0
  if (preset === 'podium') return place < Math.min(3, dealt - 1) ? [5, 4, 3][place] : 1
  if (preset === 'race') return Math.max(1, dealt - place)
  return place === 0 ? 2 : 1
}

export type ClientMsg =
  | { t: 'start' }
  | { t: 'pick'; char: Character }
  | { t: 'dealNow' } // host, pick phase: deal to whoever has picked; the rest sit this round out
  | { t: 'next' } // pass: the current player, or the host skipping them
  | { t: 'turn'; player: string } // host hands the turn to anyone still playing
  | { t: 'guess' }
  | { t: 'giveUp' }
  | { t: 'retract' } // take back your own guess before anyone votes on it
  | { t: 'scoring'; preset: Preset } // host, between rounds
  | { t: 'resetScores' } // host, between rounds: a fresh match in the same room
  | { t: 'passOnMiss'; on: boolean; limit: number } // host, any time
  | { t: 'turnGuess'; on: boolean } // host, any time
  | { t: 'raise'; on: boolean } // raise or lower your hand
  | { t: 'makeHost'; player: string } // host hands the role to someone online
  | { t: 'veto'; holder: string }
  | { t: 'ballot'; vote: number; choice: Ballot }
  | { t: 'end' }
  | { t: 'rematch' }
  | { t: 'leave' }
  | { t: 'kick'; player: string }
  | { t: 'profile'; name: string; avatar: Avatar }

export type CardView = { char: Character | null; hidden?: true; swapping?: true; by?: string }
export type View = {
  code: string
  phase: Phase
  me: string
  hostId: string | null
  round: number
  now: number
  players: { id: string; name: string; avatar: Avatar; connected: boolean; spectator: boolean; locked: boolean }[]
  cards: Record<string, CardView>
  winners: string[]
  gaveUp: string[]
  history: RoomState['history']
  scoring: Preset
  notice: Notice | null
  passOnMiss: boolean
  missLimit: number
  turnGuess: boolean
  raised: string[]
  turn: string | null
  vote: { id: number; kind: VoteKind; subject: string; voters: number; cast: number; mine: Ballot | null; canVote: boolean; deadline: number } | null
  queued: number
  result: Result | null
  myPick: Character | null
  repickFor: string | null
  /** My guess is waiting behind another vote (so I can still take it back). */
  myGuessQueued: boolean
}

// ---------- pure helpers ----------

export const HIDDEN_CARD: CardView = { char: null, hidden: true }

/** The same view with every character covered, for a phone left on the table (the Hide button). */
export function coverCards(v: View): View {
  return { ...v, cards: Object.fromEntries(Object.keys(v.cards).map(h => [h, HIDDEN_CARD])) }
}

const segmenter = typeof Intl !== 'undefined' && 'Segmenter' in Intl ? new Intl.Segmenter() : null

/** Trim, collapse whitespace, strip control + bidi-override chars, cap length in graphemes. */
export function cleanText(s: unknown, max: number): string | null {
  if (typeof s !== 'string') return null
  const t = s
    .slice(0, 2000) // cheap guard before the regexes
    .replace(/[\p{Cc}\p{Bidi_Control}\p{Zl}\p{Zp}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (!t) return null
  const parts = segmenter ? Array.from(segmenter.segment(t), x => x.segment) : Array.from(t)
  return parts.slice(0, max).join('').trim()
}

/** `code` is the room, so pictures uploaded to this room are accepted too. */
export function cleanChar(c: unknown, code = ''): Character | null {
  if (!c || typeof c !== 'object') return null
  const o = c as Record<string, unknown>
  const name = cleanText(o.name, CHAR_NAME_MAX)
  if (!name) return null
  const out: Character = { name }
  const desc = cleanText(o.desc, CHAR_DESC_MAX)
  if (desc) out.desc = desc
  // Hotlinks only to known character-data hosts (see sources.ts), or this room's own uploads.
  if (isAllowedImg(o.img, code)) out.img = o.img
  if (isAllowedLink(o.url)) out.url = o.url
  if (isSource(o.src)) out.src = o.src
  return out
}

const norm = (s: string) => s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')

function shuffle<T>(a: T[], rand: () => number): T[] {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

/**
 * Uniform random derangement: holder -> picker, nobody gets their own pick.
 * `clash(holder, picker)` is a soft constraint (e.g. duplicate names) that is dropped if it
 * can't be satisfied. Rejection sampling: ~e tries on average.
 */
export function derange(ids: string[], clash: (holder: string, picker: string) => boolean = () => false, rand = Math.random): Record<string, string> {
  if (ids.length < 2) throw new Error('need at least 2 players')
  for (let attempt = 0; attempt < 600; attempt++) {
    const soft = attempt < 400
    const p = shuffle([...ids], rand)
    if (p.every((picker, i) => picker !== ids[i] && !(soft && clash(ids[i], picker)))) {
      return Object.fromEntries(ids.map((h, i) => [h, p[i]]))
    }
  }
  // Astronomically unlikely; a rotation is always a derangement.
  return Object.fromEntries(ids.map((h, i) => [h, ids[(i + 1) % ids.length]]))
}

/** Strict majority (> 50%) of the voter set, or null while undecided. */
export function resolveVote(voters: string[], ballots: Record<string, Ballot>): Ballot | null {
  let yes = 0
  let no = 0
  for (const v of voters) {
    if (ballots[v] === 'yes') yes++
    else if (ballots[v] === 'no') no++
  }
  if (yes * 2 > voters.length) return 'yes'
  if (no * 2 > voters.length) return 'no'
  return null
}

const newId = () => crypto.randomUUID().replace(/-/g, '').slice(0, 10)

// ---------- the room ----------

export class Game {
  /** Upload ids whose bytes the host (the Durable Object) should delete; see takeDropped(). */
  private dropped: string[] = []
  /** Players the host just removed, so their sockets hear why; see takeKicked(). */
  private kicked: string[] = []

  constructor(public s: RoomState) {
    // Rooms saved by an older version lack newer fields.
    s.uploads ??= {}
    s.hostAwaySince ??= null
    s.gaveUp ??= []
    s.dealt ??= Object.keys(s.cards).length
    s.history ??= []
    s.scoring ??= 'simple'
    s.notice ??= null
    s.passOnMiss ??= true
    s.missLimit ??= 1
    s.turnMisses ??= 0
    s.turnGuess ??= true
    s.raised ??= []
    s.left ??= {}
  }

  takeDropped(): string[] {
    return this.dropped.splice(0)
  }

  takeKicked(): string[] {
    return this.kicked.splice(0)
  }

  /** Reserve an id for a picture this player is adding. The caller stores the bytes. */
  addUpload(playerId: string, id: string): string | null {
    const p = this.player(playerId)
    if (!p || p.spectator || (this.s.phase !== 'pick' && this.s.phase !== 'play')) return 'notAllowed'
    if (Object.values(this.s.uploads).filter(by => by === playerId).length >= UPLOADS_PER_ROUND) return 'tooMany'
    this.s.uploads[id] = playerId
    return null
  }

  hasUpload(id: string) {
    return Object.hasOwn(this.s.uploads, id)
  }

  /** Pictures only last for the round they were added in. */
  private clearUploads() {
    this.dropped.push(...Object.keys(this.s.uploads))
    this.s.uploads = {}
  }

  static create(code: string, now: number): Game {
    return new Game({
      code, phase: 'lobby', hostId: null, players: [], picks: {}, cards: {}, winners: [],
      turn: null, vote: null, queue: [], result: null, seq: 0, round: 0, lastActivity: now, uploads: {},
      hostAwaySince: null, gaveUp: [], dealt: 0, history: [], scoring: 'simple', notice: null, passOnMiss: true, missLimit: 1, turnMisses: 0, turnGuess: true, raised: [], left: {},
    })
  }

  private get active() {
    return this.s.players.filter(p => !p.spectator)
  }
  private player(id: string) {
    return this.s.players.find(p => p.id === id)
  }

  /** Join or rejoin by secret token. Returns the public player id or an error code. */
  join(token: string, name: unknown, avatar: unknown, now: number): { id: string } | { error: string } {
    const nick = cleanText(name, NICK_MAX)
    if (typeof token !== 'string' || token.length < 16 || token.length > 64) return { error: 'badToken' }
    if (!nick || !isAvatar(avatar)) return { error: 'badProfile' }
    this.s.lastActivity = now
    const existing = this.s.players.find(p => p.token === token)
    if (existing) {
      Object.assign(existing, { connected: true, name: nick, avatar })
      this.fixHost(now)
      this.check(now)
      return { id: existing.id }
    }
    if (this.s.players.length >= MAX_PLAYERS) return { error: 'full' }
    // Late joiners watch until the next round.
    const p: Player = { id: this.s.left[token] ?? newId(), token, name: nick, avatar, connected: true, spectator: this.s.phase !== 'lobby' }
    delete this.s.left[token]
    this.s.players.push(p)
    this.fixHost(now)
    this.check(now)
    return { id: p.id }
  }

  disconnect(id: string, now: number) {
    const p = this.player(id)
    if (!p) return
    p.connected = false
    this.fixHost(now)
    this.check(now) // voter set shrank
  }

  /** Returns an error code, or null on success. */
  handle(id: string, m: ClientMsg, now: number): string | null {
    const me = this.player(id)
    if (!me || !m || typeof m !== 'object') return 'unknown'
    this.s.lastActivity = now
    const s = this.s
    switch (m.t) {
      case 'profile': {
        const nick = cleanText(m.name, NICK_MAX)
        if (!nick || !isAvatar(m.avatar)) return 'badProfile'
        me.name = nick
        me.avatar = m.avatar
        return null
      }
      case 'start':
        if (s.phase !== 'lobby' || s.hostId !== id) return 'notAllowed'
        if (this.active.length < MIN_PLAYERS) return 'notEnough'
        s.phase = 'pick'
        s.round++
        return null
      case 'pick': {
        const char = cleanChar(m.char, s.code)
        if (!char) return 'badChar'
        // An uploaded picture must exist in this room and belong to whoever is picking.
        const upload = char.img && uploadIdOf(char.img, s.code)
        if (upload && s.uploads[upload] !== id) delete char.img
        if (s.phase === 'pick' && !me.spectator) {
          s.picks[id] = char
          this.maybeDeal(now)
          return null
        }
        const holder = s.phase === 'play' && Object.keys(s.cards).find(h => s.cards[h].char === null && s.cards[h].by === id)
        if (!holder) return 'notAllowed'
        s.cards[holder] = { char, by: id }
        return null
      }
      case 'dealNow': {
        if (s.phase !== 'pick' || s.hostId !== id) return 'notAllowed'
        if (this.active.filter(p => s.picks[p.id]).length < MIN_PLAYERS) return 'notEnough'
        for (const p of this.active) if (!s.picks[p.id]) p.spectator = true // back in on the next round
        this.maybeDeal(now)
        return null
      }
      case 'next':
        if (s.phase !== 'play' || (s.turn !== id && s.hostId !== id)) return 'notAllowed'
        this.setTurn(this.nextTurn(s.turn), now)
        return null
      case 'turn':
        if (s.phase !== 'play' || s.hostId !== id || !this.canHoldTurn(m.player)) return 'notAllowed'
        this.setTurn(m.player, now)
        return null
      case 'guess':
        // Checked only when called: a guess already waiting in the queue stands even if the turn moves on.
        if (!this.canVoteOn('guess', id) || (s.turnGuess && s.turn && s.turn !== id)) return 'notAllowed'
        s.raised = s.raised.filter(r => r !== id)
        this.openVote('guess', id, now)
        return null
      // Take back your own guess: only while it's queued, or open with no votes cast yet.
      case 'retract': {
        const v = s.vote
        if (v?.kind === 'guess' && v.subject === id) {
          if (Object.keys(v.ballots).length) return 'notAllowed'
          s.vote = null
          this.startQueued(now)
        } else {
          const i = s.queue.findIndex(q => q.kind === 'guess' && q.subject === id)
          if (i < 0) return 'notAllowed'
          s.queue.splice(i, 1)
        }
        s.notice = { id: ++s.seq, kind: 'retract', by: id }
        return null
      }
      case 'giveUp':
        if (s.phase !== 'play' || !s.cards[id] || this.done(id)) return 'notAllowed'
        s.gaveUp.push(id)
        // Their own pending guess or swap vote no longer matters.
        s.queue = s.queue.filter(q => q.subject !== id)
        if (s.vote?.subject === id) {
          s.vote = null
          this.startQueued(now)
        }
        if (s.turn === id) this.setTurn(this.nextTurn(id), now)
        if (this.active.every(p => this.done(p.id))) this.finish()
        return null
      case 'veto':
        if (me.spectator || m.holder === id || !this.canVoteOn('veto', m.holder)) return 'notAllowed'
        this.openVote('veto', m.holder, now)
        return null
      case 'ballot': {
        const v = s.vote
        // Late or stale votes are ignored silently.
        if (!v || v.id !== m.vote || (m.choice !== 'yes' && m.choice !== 'no')) return null
        if (!this.voters(v).includes(id)) return null
        v.ballots[id] = m.choice
        this.check(now)
        return null
      }
      case 'end':
        if (s.hostId !== id || s.phase !== 'play') return 'notAllowed'
        this.finish()
        return null
      case 'rematch':
        if (s.phase !== 'end') return 'notAllowed'
        for (const p of s.players) p.spectator = false
        Object.assign(s, { picks: {}, cards: {}, winners: [], gaveUp: [], turn: null, vote: null, queue: [], result: null })
        this.clearUploads()
        s.phase = this.active.length >= MIN_PLAYERS ? 'pick' : 'lobby'
        if (s.phase === 'pick') s.round++
        return null
      // Rule changes only between rounds, so nobody's points change under them mid-round.
      case 'scoring':
        if (s.hostId !== id || s.phase === 'play' || !PRESETS.includes(m.preset)) return 'notAllowed'
        if (s.scoring === m.preset) return null
        s.scoring = m.preset
        s.notice = { id: ++s.seq, kind: 'scoring', by: id, preset: m.preset }
        return null
      case 'resetScores':
        if (s.hostId !== id || s.phase === 'play') return 'notAllowed'
        s.history = []
        s.notice = { id: ++s.seq, kind: 'reset', by: id }
        return null
      // Doesn't touch points, so it can change mid-round.
      case 'passOnMiss':
        if (s.hostId !== id || typeof m.on !== 'boolean' || !Number.isInteger(m.limit) || m.limit < 1 || m.limit > MISS_LIMIT_MAX) return 'notAllowed'
        s.passOnMiss = m.on
        s.missLimit = m.limit
        return null
      case 'raise':
        if (s.phase !== 'play' || !s.cards[id] || this.done(id) || typeof m.on !== 'boolean') return 'notAllowed'
        s.raised = s.raised.filter(r => r !== id)
        if (m.on) s.raised.push(id)
        return null
      case 'turnGuess':
        if (s.hostId !== id || typeof m.on !== 'boolean') return 'notAllowed'
        s.turnGuess = m.on
        return null
      case 'leave':
        this.remove(id, now)
        return null
      // Anyone but yourself, online or not. Like leaving: coming back (with the room code) restores their points.
      case 'kick': {
        const target = this.player(m.player)
        if (s.hostId !== id || !target || target.id === id) return 'notAllowed'
        this.remove(target.id, now)
        this.kicked.push(target.id)
        return null
      }
      case 'makeHost': {
        const target = this.player(m.player)
        if (s.hostId !== id || !target || !target.connected || target.id === id) return 'notAllowed'
        s.hostId = target.id
        s.hostAwaySince = null
        s.notice = { id: ++s.seq, kind: 'host', by: id, to: target.id }
        return null
      }
      default:
        return 'unknown'
    }
  }

  /** Earliest time `tick` needs to run, if any: a vote timing out, or the host's grace ending. */
  nextDeadline(): number | null {
    const s = this.s
    // Only worth waking for the host handover if someone is online to take over.
    const hostDue = s.hostAwaySince != null && s.players.some(p => p.connected) ? s.hostAwaySince + HOST_GRACE_MS : null
    const due = [s.vote?.deadline ?? null, hostDue].filter((t): t is number => t != null)
    return due.length ? Math.min(...due) : null
  }

  tick(now: number) {
    this.fixHost(now)
    this.check(now)
  }

  // ---------- internals ----------

  /** The host keeps the role through short drops (locked phone, reload). After HOST_GRACE_MS
   *  offline it moves to the first online player. Leaving or being removed moves it at once. */
  private fixHost(now: number) {
    const s = this.s
    const h = s.hostId ? this.player(s.hostId) : undefined
    if (h?.connected) {
      s.hostAwaySince = null
      return
    }
    if (h) {
      s.hostAwaySince ??= now
      if (now - s.hostAwaySince < HOST_GRACE_MS) return
    }
    const next = s.players.find(p => p.connected && !p.spectator) ?? s.players.find(p => p.connected)
    if (next) {
      s.hostId = next.id
      s.hostAwaySince = null
    } else if (!h) s.hostId = s.players[0]?.id ?? null
  }

  /** Finished this round: guessed right or gave up. */
  private done(id: string) {
    return this.s.winners.includes(id) || this.s.gaveUp.includes(id)
  }

  private maybeDeal(now: number) {
    const s = this.s
    const ids = this.active.map(p => p.id)
    if (s.phase !== 'pick' || ids.length < MIN_PLAYERS || !ids.every(i => s.picks[i])) return
    // Avoid handing a duplicate pick back to someone who typed the same name.
    const deal = derange(ids, (h, p) => norm(s.picks[h].name) === norm(s.picks[p].name))
    s.cards = Object.fromEntries(ids.map(h => [h, { char: s.picks[deal[h]], by: deal[h] }]))
    s.picks = {}
    s.dealt = ids.length
    s.gaveUp = []
    s.raised = []
    s.phase = 'play'
    this.setTurn(ids[Math.floor(Math.random() * ids.length)], now)
    s.lastActivity = now
  }

  /** Every turn change goes through here, so the miss count always belongs to the current holder. */
  private setTurn(id: string | null, now: number) {
    const s = this.s
    if (id !== s.turn) s.turnMisses = 0
    s.turn = id
    // A raised hand calls the guess as soon as the turn arrives. Taking it back still works until someone votes.
    if (id && s.turnGuess && s.raised.includes(id) && this.canVoteOn('guess', id)) {
      s.raised = s.raised.filter(r => r !== id)
      this.openVote('guess', id, now)
    }
  }

  /** Still playing this round: seated, dealt a card, hasn't guessed right or given up. */
  private canHoldTurn(id: string) {
    const p = this.player(id)
    return !!p && !p.spectator && !!this.s.cards[id] && !this.done(id)
  }

  private nextTurn(from: string | null): string | null {
    const seats = this.s.players
    const start = seats.findIndex(p => p.id === from)
    for (let k = 1; k <= seats.length; k++) {
      const p = seats[(start + k + seats.length) % seats.length]
      if (this.canHoldTurn(p.id)) return p.id
    }
    return null
  }

  private canVoteOn(kind: VoteKind, subject: string) {
    const s = this.s
    const p = this.player(subject)
    const card = s.cards[subject]
    if (s.phase !== 'play' || !p || p.spectator || !card || !card.char || this.done(subject)) return false
    const dup = (v: { kind: VoteKind; subject: string }) => v.kind === kind && v.subject === subject
    return !(s.vote && dup(s.vote)) && !s.queue.some(dup)
  }

  /** Everyone still playing and online, except the subject. Recomputed on every check. */
  private voters(v: Vote) {
    return this.active.filter(p => p.connected && p.id !== v.subject).map(p => p.id)
  }

  private openVote(kind: VoteKind, subject: string, now: number) {
    if (this.s.vote) {
      // One vote at a time; simultaneous requests queue FIFO.
      this.s.queue.push({ kind, subject })
      return
    }
    this.s.vote = { id: ++this.s.seq, kind, subject, ballots: {}, deadline: now + VOTE_TIMEOUT_MS }
    this.check(now)
  }

  private check(now: number) {
    const v = this.s.vote
    if (!v) return
    const voters = this.voters(v)
    const outcome = voters.length === 0 ? 'no' : resolveVote(voters, v.ballots) ?? (now >= v.deadline ? 'no' : null)
    if (!outcome) return
    let yes = 0
    let no = 0
    for (const id of voters) v.ballots[id] === 'yes' ? yes++ : v.ballots[id] === 'no' && no++
    this.s.result = { id: v.id, kind: v.kind, subject: v.subject, outcome, yes, no }
    this.s.vote = null
    if (outcome === 'yes') this.apply(v, now)
    else if (v.kind === 'guess' && this.s.passOnMiss && this.s.turn === v.subject && ++this.s.turnMisses >= this.s.missLimit) this.setTurn(this.nextTurn(v.subject), now)
    this.startQueued(now)
  }

  private apply(v: Vote, now: number) {
    const s = this.s
    if (v.kind === 'guess') {
      s.winners.push(v.subject)
      if (s.turn === v.subject) this.setTurn(this.nextTurn(v.subject), now)
      if (this.active.every(p => this.done(p.id))) this.finish()
    } else {
      s.cards[v.subject] = { char: null, by: this.repicker(v.subject, s.cards[v.subject].by) }
    }
  }

  private startQueued(now: number) {
    while (!this.s.vote && this.s.queue.length) {
      const q = this.s.queue.shift()!
      // Re-validate: the world may have changed while it waited.
      if (this.canVoteOn(q.kind, q.subject)) this.openVote(q.kind, q.subject, now)
    }
  }

  /** Original picker if they're here and online, else any other online player. */
  private repicker(holder: string, original: string) {
    const o = this.player(original)
    if (o && o.connected && !o.spectator) return original
    return this.active.find(p => p.connected && p.id !== holder)?.id ?? this.active.find(p => p.id !== holder)?.id ?? original
  }

  private finish() {
    const s = this.s
    if (s.phase === 'play') {
      const points = Object.fromEntries(Object.keys(s.cards).map(id => [id, pointsFor(s.winners.indexOf(id), s.dealt, s.scoring)]))
      s.history.push({ round: s.round, points })
    }
    Object.assign(s, { phase: 'end', vote: null, queue: [], turn: null })
  }

  private remove(id: string, now: number) {
    const s = this.s
    const gone = this.player(id)
    if (gone) s.left[gone.token] = id
    s.players = s.players.filter(p => p.id !== id)
    delete s.picks[id]
    delete s.cards[id] // the character they held leaves with them; nobody else's card changes
    for (const [h, c] of Object.entries(s.cards)) if (c.char === null && c.by === id) c.by = this.repicker(h, id)
    s.winners = s.winners.filter(w => w !== id)
    s.gaveUp = s.gaveUp.filter(w => w !== id)
    s.queue = s.queue.filter(q => q.subject !== id)
    if (s.vote?.subject === id) {
      s.vote = null
      this.startQueued(now)
    }
    if (s.turn === id) this.setTurn(this.nextTurn(null), now)
    this.fixHost(now)
    if (s.phase === 'pick') {
      if (this.active.length < MIN_PLAYERS) {
        s.phase = 'lobby'
        s.picks = {}
        this.clearUploads()
      }
      else this.maybeDeal(now)
    } else if (s.phase === 'play') {
      if (this.active.length < MIN_PLAYERS || this.active.every(p => this.done(p.id))) this.finish()
      else this.check(now)
    }
  }

  // ---------- per-player view: the ONLY thing ever sent to a client ----------
  // Spectators get every card hidden until the reveal: leaving the seat, or a second browser, shows nothing.

  viewFor(me: string, now: number): View {
    const s = this.s
    const reveal = s.phase === 'end'
    const watching = !!this.player(me)?.spectator
    const cards: Record<string, CardView> = {}
    for (const [h, c] of Object.entries(s.cards)) {
      if (!reveal && (watching || (h === me && !this.done(me)))) cards[h] = HIDDEN_CARD
      else if (!c.char) cards[h] = { char: null, swapping: true }
      else cards[h] = reveal ? { char: c.char, by: c.by } : { char: c.char }
    }
    const v = s.vote
    const voters = v ? this.voters(v) : []
    return {
      code: s.code,
      phase: s.phase,
      me,
      hostId: s.hostId,
      round: s.round,
      now,
      players: s.players.map(p => ({ id: p.id, name: p.name, avatar: p.avatar, connected: p.connected, spectator: p.spectator, locked: !!s.picks[p.id] })),
      cards,
      winners: s.winners,
      gaveUp: s.gaveUp,
      history: s.history,
      scoring: s.scoring,
      notice: s.notice,
      passOnMiss: s.passOnMiss,
      missLimit: s.missLimit,
      turnGuess: s.turnGuess,
      raised: s.phase === 'play' ? s.raised.filter(r => !this.done(r) && this.player(r)) : [],
      turn: s.turn,
      vote: v && {
        id: v.id, kind: v.kind, subject: v.subject, voters: voters.length,
        cast: voters.filter(x => v.ballots[x]).length, mine: v.ballots[me] ?? null,
        canVote: voters.includes(me), deadline: v.deadline,
      },
      queued: s.queue.length,
      result: s.result,
      myPick: s.picks[me] ?? null,
      // No re-pick owed to someone who has already given up.
      myGuessQueued: s.queue.some(q => q.kind === 'guess' && q.subject === me),
      repickFor: s.phase === 'play' ? Object.keys(s.cards).find(h => s.cards[h].char === null && s.cards[h].by === me && !this.done(h)) ?? null : null,
    }
  }
}
