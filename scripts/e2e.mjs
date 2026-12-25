// End-to-end check against a running server (npm run dev, or a deployed URL):
// real WebSockets, real Durable Object. Records every frame each client receives and
// asserts no client is ever sent its own character.
//   node scripts/e2e.mjs [http://localhost:5173]
const BASE = process.argv[2] ?? 'http://localhost:5173'
const WS = BASE.replace(/^http/, 'ws')
const N = 4
const AV = [1, 0, 1, 0, 0]
const sleep = ms => new Promise(r => setTimeout(r, ms))
const fail = msg => {
  console.error('FAIL:', msg)
  process.exit(1)
}

const { code } = await (await fetch(`${BASE}/api/rooms`, { method: 'POST' })).json()
if (!code) fail('no room code')

function client(i) {
  const c = { frames: [], view: null, ws: new WebSocket(`${WS}/api/rooms/${code}/ws`) }
  c.ws.onopen = () => c.ws.send(JSON.stringify({ t: 'hello', token: `e2e-token-${i}-${code}-xxxxxxxx`, name: `Bot ${i}`, avatar: AV }))
  c.ws.onmessage = e => {
    c.frames.push(String(e.data))
    const m = JSON.parse(e.data)
    if (m.t === 'state') c.view = m.view
  }
  c.send = m => c.ws.send(JSON.stringify(m))
  return c
}

const until = async (pred, what) => {
  for (let i = 0; i < 100; i++) {
    if (pred()) return
    await sleep(50)
  }
  fail(`timed out waiting for ${what}`)
}

const cs = []
for (let i = 0; i < N; i++) {
  cs.push(client(i))
  await until(() => cs[i].view, `client ${i} to join`)
}
await until(() => cs.every(c => c.view.players.length === N), 'everyone to see everyone')
const host = cs.find(c => c.view.hostId === c.view.me)
host.send({ t: 'start' })
await until(() => cs.every(c => c.view.phase === 'pick'), 'pick phase')
// Client 0 uploads its own picture (a 1x1 PNG) for its pick.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')
const tokenOf = i => `e2e-token-${i}-${code}-xxxxxxxx`
const up = await fetch(`${BASE}/api/rooms/${code}/img`, { method: 'POST', body: PNG, headers: { 'Content-Type': 'image/png', 'x-token': tokenOf(0) } })
const { path: picPath } = await up.json()
if (!picPath) fail(`upload refused (${up.status})`)
const notImage = await fetch(`${BASE}/api/rooms/${code}/img`, { method: 'POST', body: '<svg onload=alert(1)>', headers: { 'x-token': tokenOf(0) } })
if (notImage.status !== 415) fail(`non-image upload got ${notImage.status}, expected 415`)
const stranger = await fetch(`${BASE}/api/rooms/${code}/img`, { method: 'POST', body: PNG, headers: { 'x-token': 'not-a-player-token-xxxxxxxxx' } })
if (stranger.status !== 403) fail(`upload without a player token got ${stranger.status}, expected 403`)

cs.forEach((c, i) => c.send({ t: 'pick', char: { name: `Zebra-Secret-${i}`, desc: `Desc-Secret-${i}`, ...(i === 0 ? { img: picPath } : {}) } }))
await until(() => cs.every(c => c.view.phase === 'play'), 'play phase')

// The holder of client 0's pick never receives the picture's path; everyone else does, and it serves.
const picHolder = cs.find(c => cs.some(o => o !== c && o.view.cards[c.view.me]?.char?.name === 'Zebra-Secret-0'))
for (const f of picHolder.frames) if (f.includes(picPath)) fail('picture path leaked to its holder')
if (!cs.some(c => c !== picHolder && JSON.stringify(c.view).includes(picPath))) fail('picture missing for the other players')
const served = await fetch(`${BASE}${picPath}`)
if (served.status !== 200 || served.headers.get('content-type') !== 'image/png') fail(`picture not served (${served.status})`)

// Which name did each client get? Ask everyone else's view.
const nameOf = c => cs.find(o => o !== c).view.cards[c.view.me].char.name
for (const c of cs) {
  const mine = nameOf(c)
  const descOfMine = mine.replace('Zebra', 'Desc')
  if (c.view.cards[c.view.me].char !== null) fail('own card has a char in the view')
  for (const f of c.frames) if (f.includes(mine) || f.includes(descOfMine)) fail(`${c.view.me} was sent its own character`)
}

// Someone who joins mid-round only watches, and is never sent a character.
const late = client(9)
await until(() => late.view, 'late joiner')
if (Object.keys(late.view.cards).length !== N) fail('late joiner should see every seat')
for (const f of late.frames) if (f.includes('Zebra-Secret') || f.includes(picPath)) fail('a spectator was sent a character')
late.send({ t: 'leave' })
await until(() => cs.every(c => c.view.players.length === N), 'late joiner to leave')

// A guess with strict-majority early resolve: 3 voters, 2 yes decides.
const guesser = cs[0]
host.send({ t: 'turnGuess', on: false }) // the first turn is random; let client 0 guess regardless
await until(() => cs.every(c => !c.view.turnGuess), 'the turn-only rule to switch off')
guesser.send({ t: 'guess' })
await until(() => cs.every(c => c.view.vote), 'vote to open')
cs[1].send({ t: 'ballot', vote: cs[1].view.vote.id, choice: 'yes' })
cs[2].send({ t: 'ballot', vote: cs[2].view.vote.id, choice: 'yes' })
await until(() => cs.every(c => !c.view.vote && c.view.winners.includes(guesser.view.me)), 'guess to resolve')
if (guesser.view.cards[guesser.view.me].char?.name !== nameOf(guesser)) fail('winner did not get their character revealed')

// Reconnect keeps the seat.
const id = cs[3].view.me
cs[3].ws.close()
await sleep(200)
let back = client(3)
await until(() => back.view, 'reconnect')
if (back.view.me !== id) fail('reconnect got a new seat')
for (const f of back.frames) if (f.includes(nameOf(back))) fail('leak after reconnect')

// The host's phone locks: they stay host through a short drop and come back as host.
{
  const all = [...cs.slice(0, 3), back]
  const hostC = all.find(c => c.view.hostId === c.view.me)
  const hostIdx = cs.indexOf(hostC) >= 0 ? cs.indexOf(hostC) : 3
  const hostId = hostC.view.me
  const watcher = all.find(c => c !== hostC)
  hostC.ws.close()
  await until(() => !watcher.view.players.find(p => p.id === hostId).connected, 'host to show as offline')
  await sleep(500)
  if (watcher.view.hostId !== hostId) fail('host role moved immediately when the host dropped')
  const again = client(hostIdx)
  await until(() => again.view, 'host to reconnect')
  if (again.view.hostId !== hostId || again.view.me !== hostId) fail('host did not keep the role after reconnecting')
  if (hostC === back) back = again // keep the live handle for the steps below
  else cs[hostIdx] = again
}

// Pictures last for the round: after a rematch the upload is gone.
const hostNow = [...cs.slice(0, 3), back].find(c => c.view.hostId === c.view.me)
hostNow.send({ t: 'end' })
await until(() => hostNow.view.phase === 'end', 'round end')
hostNow.send({ t: 'rematch' })
await until(() => hostNow.view.phase === 'pick', 'rematch')
await sleep(200)
const gone = await fetch(`${BASE}${picPath}`)
if (gone.status !== 404) fail(`picture still served after the round (${gone.status})`)

cs.forEach(c => c.ws.close())
back.ws.close()
console.log(`PASS: ${N} clients, room ${code}, ${cs.reduce((n, c) => n + c.frames.length, 0)} frames checked`)
process.exit(0)
