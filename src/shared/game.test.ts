import { describe, expect, it } from 'vitest'
import { cleanChar, cleanText, coverCards, derange, Game, PRESETS, pointsFor, resolveVote, type Ballot } from './game'
import { HOST_GRACE_MS, VOTE_TIMEOUT_MS } from './config'
import { type Avatar, COLOR_ORDER, COLORS } from './avatar'

const AV: Avatar = [0, 0, 0, 0, 0]
const tok = (i: number) => `token-${i}-xxxxxxxxxxxxxxxx`

/** N players in a fresh room; returns the game and their ids. */
function room(n: number) {
  const g = Game.create('ABCD', 0)
  const ids = Array.from({ length: n }, (_, i) => (g.join(tok(i), `P${i}`, AV, 0) as { id: string }).id)
  g.s.turnGuess = false // most tests guess whenever they like; the turn-only rule has its own test
  return { g, ids }
}
function dealt(n: number, names?: string[]) {
  const r = room(n)
  r.g.handle(r.ids[0], { t: 'start' }, 0)
  r.ids.forEach((id, i) => r.g.handle(id, { t: 'pick', char: { name: names?.[i] ?? `Secret-${i}-Q7` } }, 0))
  return r
}

describe('avatar colours', () => {
  it('the picker order lists every colour exactly once', () => {
    expect([...COLOR_ORDER].sort((x, y) => x - y)).toEqual(COLORS.map((_, i) => i))
  })
})

describe('derange', () => {
  it('never assigns anyone their own pick, for N = 2..12', () => {
    for (let n = 2; n <= 12; n++) {
      const ids = Array.from({ length: n }, (_, i) => `p${i}`)
      for (let k = 0; k < 300; k++) {
        const d = derange(ids)
        expect(Object.keys(d).sort()).toEqual([...ids].sort())
        expect(new Set(Object.values(d)).size).toBe(n) // a permutation
        for (const h of ids) expect(d[h]).not.toBe(h)
      }
    }
  })
  it('N=2 is always a swap', () => {
    expect(derange(['a', 'b'])).toEqual({ a: 'b', b: 'a' })
  })
  it('N=3 produces both 3-cycles', () => {
    const seen = new Set<string>()
    for (let k = 0; k < 200; k++) seen.add(JSON.stringify(derange(['a', 'b', 'c'])))
    expect(seen.size).toBe(2)
  })
  it('honours the soft clash constraint when possible', () => {
    // a and b picked the same name; neither may receive the other's copy.
    const name: Record<string, string> = { a: 'x', b: 'x', c: 'y', d: 'z' }
    for (let k = 0; k < 300; k++) {
      const d = derange(['a', 'b', 'c', 'd'], (h, p) => name[h] === name[p])
      for (const h of Object.keys(d)) expect(name[d[h]]).not.toBe(name[h])
    }
  })
  it('drops an impossible clash constraint but stays a derangement', () => {
    const d = derange(['a', 'b'], () => true)
    expect(d).toEqual({ a: 'b', b: 'a' })
  })
})

describe('resolveVote', () => {
  const b = (...xs: (Ballot | undefined)[]) => Object.fromEntries(xs.map((x, i) => [`v${i}`, x]).filter(([, x]) => x)) as Record<string, Ballot>
  const voters = (n: number) => Array.from({ length: n }, (_, i) => `v${i}`)
  it('single voter decides (2 players)', () => {
    expect(resolveVote(voters(1), b('yes'))).toBe('yes')
    expect(resolveVote(voters(1), b('no'))).toBe('no')
  })
  it('resolves early on strict majority (5 players -> 4 voters needs 3)', () => {
    expect(resolveVote(voters(4), b('yes', 'yes'))).toBe(null)
    expect(resolveVote(voters(4), b('yes', 'yes', 'yes'))).toBe('yes')
  })
  it('even split stays open', () => {
    expect(resolveVote(voters(4), b('yes', 'yes', 'no', 'no'))).toBe(null)
  })
  it('3 voters resolve at 2', () => {
    expect(resolveVote(voters(3), b('no', 'no'))).toBe('no')
  })
  it('ignores ballots from non-voters', () => {
    expect(resolveVote(['v0'], { v0: 'no', ghost: 'yes', ghost2: 'yes' })).toBe('no')
  })
})

describe('game flow', () => {
  it('guess: early resolve, late votes ignored, winner recorded', () => {
    const { g, ids } = dealt(5)
    g.handle(ids[0], { t: 'guess' }, 0)
    const vote = g.s.vote!.id
    g.handle(ids[1], { t: 'ballot', vote, choice: 'yes' }, 0)
    g.handle(ids[2], { t: 'ballot', vote, choice: 'yes' }, 0)
    g.handle(ids[0], { t: 'ballot', vote, choice: 'yes' }, 0) // guesser can't vote
    expect(g.s.vote).not.toBeNull()
    g.handle(ids[3], { t: 'ballot', vote, choice: 'yes' }, 0)
    expect(g.s.vote).toBeNull()
    expect(g.s.winners).toEqual([ids[0]])
    g.handle(ids[4], { t: 'ballot', vote, choice: 'no' }, 0) // late
    expect(g.s.result).toMatchObject({ outcome: 'yes', yes: 3, no: 0 })
  })

  it('timeout resolves as no, even split included', () => {
    const { g, ids } = dealt(5)
    g.handle(ids[0], { t: 'guess' }, 1000)
    const vote = g.s.vote!.id
    ;[1, 2].forEach(i => g.handle(ids[i], { t: 'ballot', vote, choice: 'yes' }, 1000))
    ;[3, 4].forEach(i => g.handle(ids[i], { t: 'ballot', vote, choice: 'no' }, 1000))
    g.tick(1000 + VOTE_TIMEOUT_MS - 1)
    expect(g.s.vote).not.toBeNull()
    g.tick(1000 + VOTE_TIMEOUT_MS)
    expect(g.s.result?.outcome).toBe('no')
    expect(g.s.winners).toEqual([])
  })

  it('a changed vote can break a tie', () => {
    const { g, ids } = dealt(5)
    g.handle(ids[0], { t: 'guess' }, 0)
    const vote = g.s.vote!.id
    ;[1, 2].forEach(i => g.handle(ids[i], { t: 'ballot', vote, choice: 'yes' }, 0))
    ;[3, 4].forEach(i => g.handle(ids[i], { t: 'ballot', vote, choice: 'no' }, 0))
    g.handle(ids[4], { t: 'ballot', vote, choice: 'yes' }, 0)
    expect(g.s.result?.outcome).toBe('yes')
  })

  it('voter disconnecting mid-vote shrinks the voter set and can resolve it', () => {
    const { g, ids } = dealt(4) // 3 voters, need 2
    g.handle(ids[0], { t: 'guess' }, 0)
    const vote = g.s.vote!.id
    g.handle(ids[1], { t: 'ballot', vote, choice: 'yes' }, 0)
    expect(g.s.vote).not.toBeNull()
    g.disconnect(ids[2], 0)
    g.disconnect(ids[3], 0) // 1 voter left, who already said yes
    expect(g.s.result?.outcome).toBe('yes')
  })

  it('simultaneous requests queue and run in order, duplicates dropped', () => {
    const { g, ids } = dealt(4)
    g.handle(ids[0], { t: 'guess' }, 0)
    g.handle(ids[1], { t: 'guess' }, 0)
    g.handle(ids[1], { t: 'guess' }, 0)
    g.handle(ids[2], { t: 'veto', holder: ids[3] }, 0)
    expect(g.s.queue).toHaveLength(2)
    const v1 = g.s.vote!.id
    ;[1, 2].forEach(i => g.handle(ids[i], { t: 'ballot', vote: v1, choice: 'no' }, 0))
    expect(g.s.vote).toMatchObject({ kind: 'guess', subject: ids[1] })
  })

  it('veto: the original picker re-picks, holder never learns either name', () => {
    const { g, ids } = dealt(3)
    const holder = ids[0]
    const picker = g.s.cards[holder].by
    g.handle(ids[1], { t: 'veto', holder }, 0)
    const vote = g.s.vote!.id
    ids.filter(i => i !== holder).forEach(i => g.handle(i, { t: 'ballot', vote, choice: 'yes' }, 0))
    expect(g.viewFor(picker, 0).repickFor).toBe(holder)
    expect(g.viewFor(ids.find(i => i !== holder && i !== picker)!, 0).cards[holder]).toEqual({ char: null, swapping: true })
    expect(g.handle(holder, { t: 'pick', char: { name: 'Hack' } }, 0)).toBe('notAllowed')
    g.handle(picker, { t: 'pick', char: { name: 'Replacement-Z9' } }, 0)
    expect(g.s.cards[holder].char?.name).toBe('Replacement-Z9')
  })

  it('leaving mid-round keeps everyone else’s assignment intact', () => {
    const { g, ids } = dealt(5)
    const before = structuredClone(g.s.cards)
    g.handle(ids[2], { t: 'leave' }, 0)
    expect(g.s.cards[ids[2]]).toBeUndefined()
    for (const h of ids.filter(i => i !== ids[2])) expect(g.s.cards[h]).toEqual(before[h])
  })

  it('only the current player can pass; the host can skip or hand the turn to anyone playing', () => {
    const { g, ids } = dealt(4)
    const host = g.s.hostId!
    g.s.turn = ids.find(i => i !== host)!
    const current = g.s.turn
    const bystander = ids.find(i => i !== host && i !== current)!
    expect(g.handle(bystander, { t: 'next' }, 0)).toBe('notAllowed')
    expect(g.s.turn).toBe(current)
    expect(g.handle(current, { t: 'next' }, 0)).toBeNull()
    expect(g.s.turn).not.toBe(current)
    expect(g.handle(host, { t: 'next' }, 0)).toBeNull() // skip whoever is up
    expect(g.handle(bystander, { t: 'turn', player: bystander }, 0)).toBe('notAllowed')
    expect(g.handle(host, { t: 'turn', player: bystander }, 0)).toBeNull()
    expect(g.s.turn).toBe(bystander)
    // A winner can't be handed the turn.
    g.s.winners.push(current)
    expect(g.handle(host, { t: 'turn', player: current }, 0)).toBe('notAllowed')
  })

  it('host can deal without players who never picked; they sit the round out', () => {
    const { g, ids } = room(4)
    const host = g.s.hostId!
    g.handle(host, { t: 'start' }, 0)
    g.handle(ids[0], { t: 'pick', char: { name: 'A' } }, 0)
    expect(g.handle(host, { t: 'dealNow' }, 0)).toBe('notEnough')
    g.handle(ids[1], { t: 'pick', char: { name: 'B' } }, 0)
    expect(g.handle(ids[1], { t: 'dealNow' }, 0)).toBe('notAllowed')
    expect(g.handle(host, { t: 'dealNow' }, 0)).toBeNull()
    expect(g.s.phase).toBe('play')
    expect(Object.keys(g.s.cards).sort()).toEqual([ids[0], ids[1]].sort())
    expect(g.s.players.filter(p => p.spectator).map(p => p.id).sort()).toEqual([ids[2], ids[3]].sort())
    g.handle(host, { t: 'end' }, 0)
    g.handle(host, { t: 'rematch' }, 0)
    expect(g.s.players.every(p => !p.spectator)).toBe(true)
  })

  it('a wrong guess by whoever holds the turn passes it, unless the host turns that off', () => {
    const { g, ids } = dealt(3)
    const host = g.s.hostId!
    const miss = (who: string) => {
      g.handle(who, { t: 'guess' }, 0)
      for (const v of ids) if (v !== who) g.handle(v, { t: 'ballot', vote: g.s.vote!.id, choice: 'no' }, 0)
    }
    g.s.turn = ids[1]
    miss(ids[2]) // not their turn: nothing moves
    expect(g.s.turn).toBe(ids[1])
    miss(ids[1])
    expect(g.s.turn).toBe(ids[2])
    // Two guesses per turn: the first miss keeps it, the second passes it.
    expect(g.handle(ids[1], { t: 'passOnMiss', on: true, limit: 2 }, 0)).toBe('notAllowed')
    expect(g.handle(host, { t: 'passOnMiss', on: true, limit: 0 }, 0)).toBe('notAllowed')
    expect(g.handle(host, { t: 'passOnMiss', on: true, limit: 2 }, 0)).toBeNull()
    miss(ids[2])
    expect(g.s.turn).toBe(ids[2])
    miss(ids[2])
    expect(g.s.turn).toBe(ids[0])
    // The count starts over on a new turn, even one handed over by a pass.
    miss(ids[0])
    g.handle(ids[0], { t: 'next' }, 0)
    miss(g.s.turn!)
    expect(g.s.turnMisses).toBe(1)
    expect(g.handle(host, { t: 'passOnMiss', on: false, limit: 2 }, 0)).toBeNull()
    const holder = g.s.turn
    miss(holder!)
    expect(g.s.turn).toBe(holder)
  })

  it('host keeps the role through a short drop, then it moves; leaving moves it at once', () => {
    const { g, ids } = room(3)
    expect(g.s.hostId).toBe(ids[0])
    // Phone locks: still host during the grace period, and back in time keeps it.
    g.disconnect(ids[0], 1000)
    g.tick(1000 + HOST_GRACE_MS - 1)
    expect(g.s.hostId).toBe(ids[0])
    g.join(tok(0), 'P0', AV, 1000 + HOST_GRACE_MS - 1)
    g.tick(1000 + HOST_GRACE_MS * 3)
    expect(g.s.hostId).toBe(ids[0])
    // Gone for good: the server wakes at the deadline and hands it over.
    g.disconnect(ids[0], 5000)
    expect(g.nextDeadline()).toBe(5000 + HOST_GRACE_MS)
    g.tick(5000 + HOST_GRACE_MS)
    expect(g.s.hostId).toBe(ids[1])
    // Leaving on purpose hands over immediately.
    g.handle(ids[1], { t: 'leave' }, 6000)
    expect(g.s.hostId).toBe(ids[2])
  })

  it('no wake-up for the handover when nobody else is online to take it', () => {
    const { g, ids } = room(2)
    g.disconnect(ids[1], 0)
    g.disconnect(ids[0], 0)
    expect(g.nextDeadline()).toBeNull()
  })

  it('reconnecting with the same token restores the same seat and card', () => {
    const { g, ids } = dealt(3)
    const card = g.s.cards[ids[1]]
    g.disconnect(ids[1], 0)
    const again = g.join(tok(1), 'P1', AV, 0) as { id: string }
    expect(again.id).toBe(ids[1])
    expect(g.s.players.map(p => p.id)).toEqual(ids)
    expect(g.s.cards[ids[1]]).toBe(card)
  })

  it('late joiners spectate until the rematch', () => {
    const { g } = dealt(2)
    const late = (g.join(tok(9), 'Late', AV, 0) as { id: string }).id
    expect(g.s.players.find(p => p.id === late)?.spectator).toBe(true)
    g.handle(g.s.hostId!, { t: 'end' }, 0)
    g.handle(late, { t: 'rematch' }, 0)
    expect(g.s.phase).toBe('pick')
    expect(g.s.players.every(p => !p.spectator)).toBe(true)
  })

  it('spectators never receive a character before the reveal, even after leaving their seat', () => {
    const { g, ids } = dealt(4)
    const secret = /Secret-/
    const late = (g.join(tok(9), 'Second phone', AV, 0) as { id: string }).id
    expect(JSON.stringify(g.viewFor(late, 0))).not.toMatch(secret)
    g.handle(ids[1], { t: 'leave' }, 0)
    const back = (g.join(tok(1), 'P1', AV, 0) as { id: string }).id
    expect(back).toBe(ids[1])
    const v = g.viewFor(back, 0)
    expect(Object.keys(v.cards)).toHaveLength(3)
    expect(JSON.stringify(v)).not.toMatch(secret)
    g.handle(ids[2], { t: 'giveUp' }, 0) // a finished player's card stays covered for them too
    expect(JSON.stringify(g.viewFor(back, 0))).not.toMatch(secret)
    g.handle(g.s.hostId!, { t: 'end' }, 0)
    expect(g.viewFor(back, 0).cards[ids[2]].char?.name).toMatch(secret)
  })

  it('the Hide button covers every character, your own revealed one included', () => {
    const { g, ids } = dealt(3)
    g.handle(ids[0], { t: 'giveUp' }, 0)
    const v = g.viewFor(ids[0], 0)
    expect(JSON.stringify(v)).toContain('Secret-')
    expect(JSON.stringify(coverCards(v))).not.toContain('Secret-')
  })

  it('giving up: out of the turn order, sees their character, can’t guess, scores 0', () => {
    const { g, ids } = dealt(3)
    g.s.turn = ids[0]
    expect(g.viewFor(ids[0], 0).cards[ids[0]].hidden).toBe(true)
    expect(g.handle(ids[0], { t: 'giveUp' }, 0)).toBeNull()
    expect(g.s.turn).not.toBe(ids[0])
    expect(g.viewFor(ids[0], 0).cards[ids[0]].char?.name).toBe(g.s.cards[ids[0]].char!.name)
    expect(g.handle(ids[0], { t: 'guess' }, 0)).toBe('notAllowed')
    expect(g.handle(ids[0], { t: 'giveUp' }, 0)).toBe('notAllowed') // only once
    for (let k = 0; k < 6; k++) {
      g.handle(g.s.turn!, { t: 'next' }, 0)
      expect(g.s.turn).not.toBe(ids[0])
    }
    // The other two guess right: round over, gave-up player scores 0.
    // (Someone who gave up still votes on the others' guesses: they're still at the table.)
    for (const guesser of [ids[1], ids[2]]) {
      g.handle(guesser, { t: 'guess' }, 0)
      const vote = g.s.vote!.id
      for (const v of ids.filter(i => i !== guesser)) g.handle(v, { t: 'ballot', vote, choice: 'yes' }, 0)
    }
    expect(g.s.phase).toBe('end')
    expect(g.s.history).toEqual([{ round: 1, points: { [ids[1]]: 2, [ids[2]]: 1, [ids[0]]: 0 } }]) // default preset: simple
  })

  it('with turn-only guessing, only whoever holds the turn can call a guess; one already queued stands', () => {
    const { g, ids } = dealt(3)
    const host = g.s.hostId!
    expect(Game.create('WXYZ', 0).s.turnGuess).toBe(true) // the default
    expect(g.handle(ids[1], { t: 'turnGuess', on: true }, 0)).toBe('notAllowed') // host only
    expect(g.handle(host, { t: 'turnGuess', on: true }, 0)).toBeNull()
    g.s.turn = ids[0]
    expect(g.handle(ids[1], { t: 'guess' }, 0)).toBe('notAllowed')
    g.handle(ids[0], { t: 'veto', holder: ids[2] }, 0) // something to queue behind
    expect(g.handle(ids[0], { t: 'guess' }, 0)).toBeNull()
    expect(g.s.queue).toEqual([{ kind: 'guess', subject: ids[0] }])
    g.handle(ids[0], { t: 'next' }, 0)
    expect(g.handle(ids[1], { t: 'guess' }, 0)).toBeNull() // their turn now
    expect(g.s.queue.map(q => q.subject)).toEqual([ids[0], ids[1]]) // the earlier guess wasn't dropped
    expect(g.handle(host, { t: 'turnGuess', on: false }, 0)).toBeNull()
    expect(g.handle(ids[2], { t: 'guess' }, 0)).toBeNull() // anyone, any time
  })

  it('a raised hand can be lowered, clears when you call your guess, and hides once you are done', () => {
    const { g, ids } = dealt(3)
    g.s.turnGuess = true
    g.s.turn = ids[1]
    expect(g.handle(ids[0], { t: 'raise', on: true }, 0)).toBeNull()
    expect(g.viewFor(ids[2], 0).raised).toEqual([ids[0]])
    expect(g.handle(ids[0], { t: 'raise', on: false }, 0)).toBeNull() // changed their mind
    expect(g.s.raised).toEqual([])
    g.handle(ids[0], { t: 'raise', on: true }, 0)
    g.s.turn = ids[0]
    g.handle(ids[0], { t: 'guess' }, 0)
    expect(g.s.raised).toEqual([])
    g.handle(ids[2], { t: 'raise', on: true }, 0)
    g.handle(ids[2], { t: 'giveUp' }, 0)
    expect(g.viewFor(ids[1], 0).raised).toEqual([])
    expect(g.handle(ids[2], { t: 'raise', on: true }, 0)).toBe('notAllowed')
  })

    it('a raised hand calls the guess when the turn arrives, and can still be taken back before any vote', () => {
    const { g, ids } = dealt(3)
    g.s.turnGuess = true
    g.s.turn = ids[0]
    g.handle(ids[1], { t: 'raise', on: true }, 0)
    g.handle(ids[0], { t: 'next' }, 0)
    expect(g.s.turn).toBe(ids[1])
    expect(g.s.vote).toMatchObject({ kind: 'guess', subject: ids[1] })
    expect(g.s.raised).toEqual([])
    expect(g.handle(ids[1], { t: 'retract' }, 0)).toBeNull()
    expect(g.s.vote).toBeNull()
    // With a vote already running, the auto-called guess waits in the queue instead.
    g.handle(ids[2], { t: 'raise', on: true }, 0)
    g.handle(ids[0], { t: 'veto', holder: ids[1] }, 0)
    expect(g.s.vote?.kind).toBe('veto')
    g.handle(ids[1], { t: 'next' }, 0)
    expect(g.s.queue).toEqual([{ kind: 'guess', subject: ids[2] }])
  })

    it('the host can hand over the role to someone online, and remove anyone but themselves', () => {
    const { g, ids } = room(3)
    const [host, a, b] = ids
    expect(g.s.hostId).toBe(host)
    expect(g.handle(a, { t: 'makeHost', player: b }, 0)).toBe('notAllowed') // only the host
    expect(g.handle(host, { t: 'makeHost', player: host }, 0)).toBe('notAllowed')
    g.disconnect(b, 0)
    expect(g.handle(host, { t: 'makeHost', player: b }, 0)).toBe('notAllowed') // not to someone offline
    expect(g.handle(host, { t: 'makeHost', player: a }, 0)).toBeNull()
    expect(g.s.hostId).toBe(a)
    expect(g.s.notice).toMatchObject({ kind: 'host', by: host, to: a })
    expect(g.handle(host, { t: 'kick', player: a }, 0)).toBe('notAllowed') // no longer the host
    expect(g.handle(a, { t: 'kick', player: a }, 0)).toBe('notAllowed')
    expect(g.handle(a, { t: 'kick', player: host }, 0)).toBeNull() // online players too
    expect(g.s.players.map(p => p.id)).toEqual([a, b])
    expect(g.takeKicked()).toEqual([host])
    expect(g.takeKicked()).toEqual([])
  })

    it('leaving and coming back keeps your id, so your points stay yours', () => {
    const { g, ids } = dealt(2)
    g.handle(ids[0], { t: 'end' }, 0)
    g.handle(ids[1], { t: 'leave' }, 0)
    expect((g.join(tok(1), 'P1', AV, 0) as { id: string }).id).toBe(ids[1])
    expect(g.s.history[0].points).toHaveProperty(ids[1])
  })

  it('giving up cancels your own open guess vote, and the last one standing giving up ends the round', () => {
    const { g, ids } = dealt(2)
    g.handle(ids[0], { t: 'guess' }, 0)
    expect(g.s.vote?.subject).toBe(ids[0])
    g.handle(ids[0], { t: 'giveUp' }, 0)
    expect(g.s.vote).toBeNull()
    g.handle(ids[1], { t: 'giveUp' }, 0)
    expect(g.s.phase).toBe('end')
  })

  it('scores by finishing place, keeps a log across rounds, and the host ending a round scores who guessed', () => {
    const { g, ids } = dealt(4)
    g.s.scoring = 'race'
    const win = (who: string) => {
      g.handle(who, { t: 'guess' }, 0)
      const vote = g.s.vote!.id
      for (const v of ids.filter(i => i !== who)) g.handle(v, { t: 'ballot', vote, choice: 'yes' }, 0)
    }
    win(ids[2])
    win(ids[0])
    g.handle(g.s.hostId!, { t: 'end' }, 0)
    expect(g.s.history[0].points).toEqual({ [ids[2]]: 4, [ids[0]]: 3, [ids[1]]: 0, [ids[3]]: 0 }) // race, 4 players
    // Second round is logged separately.
    g.handle(ids[0], { t: 'rematch' }, 0)
    ids.forEach((id, i) => g.handle(id, { t: 'pick', char: { name: `R2-${i}` } }, 0))
    win(ids[1])
    g.handle(g.s.hostId!, { t: 'end' }, 0)
    expect(g.s.history.map(h => h.round)).toEqual([1, 2])
    expect(g.s.history[1].points[ids[1]]).toBe(4)
    expect(g.viewFor(ids[3], 0).history).toHaveLength(2)
  })

  it('presets: every right guess beats giving up', () => {
    const table = (preset: 'simple' | 'podium' | 'race', dealt: number) => Array.from({ length: dealt }, (_, place) => pointsFor(place, dealt, preset))
    expect(table('simple', 6)).toEqual([2, 1, 1, 1, 1, 1])
    expect(table('podium', 6)).toEqual([5, 4, 3, 1, 1, 1])
    // Small games: the last place is never on the podium.
    expect(table('podium', 2)).toEqual([5, 1])
    expect(table('podium', 3)).toEqual([5, 4, 1])
    expect(table('podium', 4)).toEqual([5, 4, 3, 1])
    expect(table('race', 6)).toEqual([6, 5, 4, 3, 2, 1])
    for (const preset of PRESETS) expect(pointsFor(-1, 6, preset)).toBe(0)
  })

  it('only the host changes scoring or resets, only between rounds; everyone gets a notice; past rounds keep their points', () => {
    const { g, ids } = dealt(3)
    const host = g.s.hostId!
    const other = ids.find(i => i !== host)!
    expect(g.handle(host, { t: 'scoring', preset: 'podium' }, 0)).toBe('notAllowed') // mid-round
    g.handle(other, { t: 'guess' }, 0)
    const vote = g.s.vote!.id
    ids.filter(i => i !== other).forEach(i => g.handle(i, { t: 'ballot', vote, choice: 'yes' }, 0))
    g.handle(host, { t: 'end' }, 0)
    expect(g.s.history[0].points[other]).toBe(2) // played under simple
    expect(g.handle(other, { t: 'scoring', preset: 'podium' }, 0)).toBe('notAllowed') // not the host
    expect(g.handle(host, { t: 'scoring', preset: 'nonsense' as never }, 0)).toBe('notAllowed')
    expect(g.handle(host, { t: 'scoring', preset: 'podium' }, 0)).toBeNull()
    expect(g.viewFor(other, 0).notice).toMatchObject({ kind: 'scoring', by: host, preset: 'podium' })
    expect(g.s.history[0].points[other]).toBe(2) // unchanged by the switch
    expect(g.handle(other, { t: 'resetScores' }, 0)).toBe('notAllowed')
    expect(g.handle(host, { t: 'resetScores' }, 0)).toBeNull()
    expect(g.s.history).toEqual([])
    expect(g.viewFor(other, 0).notice).toMatchObject({ kind: 'reset', by: host })
  })

  it('a guess can be taken back before anyone votes, or while queued; not after a vote', () => {
    const { g, ids } = dealt(4)
    g.handle(ids[0], { t: 'guess' }, 0)
    g.handle(ids[1], { t: 'guess' }, 0) // queued behind ids[0]
    expect(g.viewFor(ids[1], 0).myGuessQueued).toBe(true)
    expect(g.handle(ids[1], { t: 'retract' }, 0)).toBeNull()
    expect(g.s.queue).toEqual([])
    expect(g.viewFor(ids[2], 0).notice).toMatchObject({ kind: 'retract', by: ids[1] })
    // Open with no votes: retract closes it without a result.
    expect(g.handle(ids[0], { t: 'retract' }, 0)).toBeNull()
    expect(g.s.vote).toBeNull()
    expect(g.s.result).toBeNull()
    // Once someone has voted, it's too late.
    g.handle(ids[0], { t: 'guess' }, 0)
    g.handle(ids[1], { t: 'ballot', vote: g.s.vote!.id, choice: 'no' }, 0)
    expect(g.handle(ids[0], { t: 'retract' }, 0)).toBe('notAllowed')
    expect(g.s.vote).not.toBeNull()
    // Nothing to take back.
    expect(g.handle(ids[2], { t: 'retract' }, 0)).toBe('notAllowed')
  })

  it('round ends when everyone has guessed right', () => {
    const { g, ids } = dealt(2)
    for (const i of [0, 1]) {
      g.handle(ids[i], { t: 'guess' }, 0)
      g.handle(ids[1 - i], { t: 'ballot', vote: g.s.vote!.id, choice: 'yes' }, 0)
    }
    expect(g.s.phase).toBe('end')
    expect(g.s.winners).toEqual(ids)
  })

  it('duplicate picks never hand a player the name they typed', () => {
    for (let k = 0; k < 100; k++) {
      const { g, ids } = dealt(4, ['Batman', 'batman ', 'Robin', 'Alfred'])
      for (const h of ids.slice(0, 2)) expect(g.s.cards[h].char!.name.trim().toLowerCase()).not.toBe('batman')
    }
  })
})

describe('own character is never sent to its holder (multi-client)', () => {
  it('holds through deal, votes, veto, repick, leave, reconnect; revealed only on win or round end', () => {
    const n = 6
    const { g, ids } = room(n)
    const sent: Record<string, string[]> = Object.fromEntries(ids.map(i => [i, []]))
    // Every "broadcast" serialises a view for every client, exactly like the Durable Object.
    const broadcast = () => ids.forEach(i => g.s.players.some(p => p.id === i) && sent[i].push(JSON.stringify(g.viewFor(i, 0))))
    const assertNoLeak = () => {
      for (const h of ids) {
        const card = g.s.cards[h]
        if (!card?.char || g.s.winners.includes(h) || g.s.phase === 'end') continue
        for (const msg of sent[h]) expect(msg).not.toContain(card.char.name)
      }
    }
    g.handle(ids[0], { t: 'start' }, 0)
    broadcast()
    ids.forEach((id, i) => {
      g.handle(id, { t: 'pick', char: { name: `Hidden-${i}-K3`, desc: `desc-${i}`, url: `https://en.wikipedia.org/wiki/Hidden_${i}` } }, 0)
      broadcast()
    })
    assertNoLeak()
    // Veto a card, then repick with a new secret.
    const holder = ids[2]
    g.handle(ids[3], { t: 'veto', holder }, 0)
    broadcast()
    const v = g.s.vote!.id
    ids.filter(i => i !== holder).forEach(i => {
      g.handle(i, { t: 'ballot', vote: v, choice: 'yes' }, 0)
      broadcast()
    })
    const repicker = g.s.cards[holder].by
    g.handle(repicker, { t: 'pick', char: { name: 'Fresh-Secret-W2', desc: 'fresh-desc' } }, 0)
    broadcast()
    assertNoLeak()
    // Wrong guess, reconnect, someone leaves.
    g.handle(ids[1], { t: 'guess' }, 0)
    broadcast()
    g.tick(VOTE_TIMEOUT_MS + 1)
    g.disconnect(ids[4], 0)
    broadcast()
    g.join(tok(4), 'P4', AV, 0)
    broadcast()
    g.handle(ids[5], { t: 'leave' }, 0)
    broadcast()
    assertNoLeak()
    // Descriptions and links must not leak either.
    for (const h of ids.slice(0, 5)) {
      const c = g.s.cards[h]?.char
      if (!c) continue
      for (const msg of sent[h]) {
        if (c.desc) expect(msg).not.toContain(c.desc)
        if (c.url) expect(msg).not.toContain(c.url)
      }
    }
    // A correct guess reveals it to the winner.
    g.handle(ids[0], { t: 'guess' }, 0)
    const w = g.s.vote!.id
    ids.slice(1, 5).forEach(i => g.handle(i, { t: 'ballot', vote: w, choice: 'yes' }, 0))
    expect(g.viewFor(ids[0], 0).cards[ids[0]].char?.name).toBe(g.s.cards[ids[0]].char!.name)
  })

  it('pick phase never exposes other players’ picks', () => {
    const { g, ids } = room(3)
    g.handle(ids[0], { t: 'start' }, 0)
    g.handle(ids[0], { t: 'pick', char: { name: 'Pick-A-M5' } }, 0)
    expect(JSON.stringify(g.viewFor(ids[1], 0))).not.toContain('Pick-A-M5')
    expect(g.viewFor(ids[0], 0).myPick?.name).toBe('Pick-A-M5')
  })
})

describe('uploaded pictures', () => {
  const ID = '0123456789abcdef'
  it('only the uploader can use them, and they are dropped when the next round starts', () => {
    const { g, ids } = room(3)
    g.handle(ids[0], { t: 'start' }, 0)
    expect(g.addUpload(ids[0], ID)).toBeNull()
    const img = `/api/rooms/ABCD/img/${ID}`
    g.handle(ids[1], { t: 'pick', char: { name: 'Thief', img } }, 0)
    expect(g.s.picks[ids[1]].img).toBeUndefined() // not theirs
    g.handle(ids[0], { t: 'pick', char: { name: 'Mine', img } }, 0)
    expect(g.s.picks[ids[0]].img).toBe(img)
    g.handle(ids[2], { t: 'pick', char: { name: 'Other room', img: `/api/rooms/ZZZZ/img/${ID}` } }, 0)
    expect(g.s.picks[ids[2]]?.img).toBeUndefined()
    // Round ends, rematch: the picture is gone.
    g.handle(g.s.hostId!, { t: 'end' }, 0)
    g.handle(ids[0], { t: 'rematch' }, 0)
    expect(g.takeDropped()).toEqual([ID])
    expect(g.hasUpload(ID)).toBe(false)
  })
  it('caps uploads per player per round and refuses them outside a round', () => {
    const { g, ids } = room(2)
    expect(g.addUpload(ids[0], 'a'.repeat(16))).toBe('notAllowed') // lobby
    g.handle(ids[0], { t: 'start' }, 0)
    for (let i = 0; i < 6; i++) expect(g.addUpload(ids[0], `${i}`.repeat(16))).toBeNull()
    expect(g.addUpload(ids[0], 'f'.repeat(16))).toBe('tooMany')
  })
})

describe('sanitising', () => {
  it('trims, collapses, strips control chars and caps by grapheme', () => {
    expect(cleanText('  a\u0000b\n\n c\u202E ', 20)).toBe('a b c')
    expect(cleanText('   ', 20)).toBeNull()
    expect(cleanText('👩‍👩‍👧‍👦👩‍👩‍👧‍👦👩‍👩‍👧‍👦', 2)).toBe('👩‍👩‍👧‍👦👩‍👩‍👧‍👦')
    expect(cleanText(42, 20)).toBeNull()
  })
  it('only keeps Wikimedia images and Wikipedia links', () => {
    expect(cleanChar({ name: 'X', img: 'https://evil.example/x.png', url: 'javascript:alert(1)' })).toEqual({ name: 'X' })
    expect(cleanChar({ name: 'X', img: 'https://upload.wikimedia.org/a.jpg' })?.img).toBe('https://upload.wikimedia.org/a.jpg')
    expect(cleanChar({ name: 'X', img: 'https://thumb.wikimedia.org/w/c/a.jpg/250px-a.jpg' })?.img).toBeDefined()
    expect(cleanChar({ name: 'X', img: 'https://thumb.wikimedia.org.evil.example/a.jpg' })?.img).toBeUndefined()
    expect(cleanChar({ name: 'X', img: 'https://s4.anilist.co/file/a.png', url: 'https://anilist.co/character/17', src: 'anilist' })).toMatchObject({ src: 'anilist', url: 'https://anilist.co/character/17' })
    expect(cleanChar({ name: 'X', img: 'http://s4.anilist.co/a.png', src: 'nope' })).toEqual({ name: 'X' })
    expect(cleanChar({ name: 'X', img: 'https://user@s4.anilist.co/a.png' })?.img).toBeUndefined()
    expect(cleanChar({ name: '<b>' })?.name).toBe('<b>') // rendered as text, never HTML
  })
})
