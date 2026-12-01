import { DurableObject } from 'cloudflare:workers'
import { BRAND, CODE_ALPHABET, CODE_LENGTH, CREATE_PER_MIN, JOINS_PER_MIN, LINK_MAX_BYTES, ROOM_TTL_MS, STALE_MS, UPLOAD_MAX_BYTES } from '../shared/config'
import { Game, type ClientMsg, type RoomState } from '../shared/game'
import { uploadPath } from '../shared/sources'
import { enabledProviders, type ProviderEnv, searchProviders } from './providers'

interface Env extends ProviderEnv {
  ROOMS: DurableObjectNamespace<Room>
}

const CODE_RE = new RegExp(`^[${CODE_ALPHABET}]{${CODE_LENGTH}}$`)
const json = (body: unknown, status = 200) => Response.json(body, { status })

// ---------- pictures added by players ----------

/** Raster images only (no SVG: it can carry script). Returns the MIME type or null. */
function sniff(b: Uint8Array): string | null {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg'
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png'
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return 'image/gif'
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return 'image/webp'
  return null
}

/** Read a body but stop (and fail) as soon as it passes `max` bytes. */
async function readLimited(body: ReadableStream<Uint8Array> | null, max: number): Promise<Uint8Array> {
  if (!body) throw new Error('empty')
  const chunks: Uint8Array[] = []
  let size = 0
  const reader = body.getReader()
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > max) {
      await reader.cancel()
      throw new Error('tooBig')
    }
    chunks.push(value)
  }
  const out = new Uint8Array(size)
  let at = 0
  for (const c of chunks) {
    out.set(c, at)
    at += c.byteLength
  }
  return out
}

/** Public https only: no credentials, odd ports, IP literals or local names. */
function safeRemote(raw: unknown): URL | null {
  if (typeof raw !== 'string' || raw.length > 2000) return null
  try {
    const u = new URL(raw)
    const h = u.hostname
    if (u.protocol !== 'https:' || u.username || u.password || u.port) return null
    if (!h.includes('.') || /^[\d.]+$/.test(h) || h.includes(':') || /(^|\.)(localhost|local|internal)$/.test(h)) return null
    return u
  } catch {
    return null
  }
}

const hex16 = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), b => b.toString(16).padStart(2, '0')).join('')

/** One instance per room code. Owns the room; clients only ever receive their own filtered view. */
export class Room extends DurableObject<Env> {
  game: Game | null = null
  joins: number[] = []

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    // Heartbeat answered by the runtime itself, so pings never wake the room; sweep() reads the timestamps.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'))
    ctx.blockConcurrencyWhile(async () => {
      const s = await ctx.storage.get<RoomState>('room')
      if (s) this.game = new Game(s)
    })
  }

  async fetch(req: Request) {
    const url = new URL(req.url)
    if (url.pathname === '/create') {
      if (this.game) return new Response('taken', { status: 409 })
      this.game = Game.create(url.searchParams.get('code')!, Date.now())
      await this.commit()
      return new Response('ok', { status: 201 })
    }

    const img = url.pathname.match(/\/img\/([0-9a-f]{16})$/)
    if (img && req.method === 'GET') return this.serveImage(img[1])
    if (req.method === 'POST' && /\/img(-url)?$/.test(url.pathname)) return this.addImage(req, url.pathname.endsWith('-url'))

    if (req.headers.get('Upgrade') !== 'websocket') return new Response('expected websocket', { status: 426 })
    const [client, server] = Object.values(new WebSocketPair())
    // Hibernatable socket: the object can sleep between messages and costs nothing idle.
    this.ctx.acceptWebSocket(server)
    if (!this.game) {
      server.send(JSON.stringify({ t: 'error', code: 'notFound' }))
      server.close(4004, 'notFound')
    }
    return new Response(null, { status: 101, webSocket: client })
  }

  private async serveImage(id: string) {
    if (!this.game?.hasUpload(id)) return new Response('gone', { status: 404 })
    const blob = await this.ctx.storage.get<{ type: string; data: ArrayBuffer }>(`img:${id}`)
    if (!blob) return new Response('gone', { status: 404 })
    return new Response(blob.data, {
      headers: {
        'Content-Type': blob.type,
        'Cache-Control': 'private, max-age=86400, immutable',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'",
      },
    })
  }

  /** A player adds a picture: uploaded bytes (already shrunk on the phone) or an image link we fetch once. */
  private async addImage(req: Request, isLink: boolean) {
    const g = this.game
    const player = g?.s.players.find(p => p.token === req.headers.get('x-token'))
    if (!g || !player) return json({ error: 'notAllowed' }, 403)
    let bytes: Uint8Array
    try {
      if (isLink) {
        const target = safeRemote(((await req.json()) as { url?: unknown }).url)
        if (!target) return json({ error: 'badLink' }, 400)
        // Many image hosts (Wikimedia included) refuse requests without a User-Agent.
        const r = await fetch(target, { headers: { Accept: 'image/*', 'User-Agent': `${BRAND.name}/1.0 (image link)` }, redirect: 'follow', signal: AbortSignal.timeout(6000) })
        if (!r.ok) return json({ error: 'badLink' }, 422)
        bytes = await readLimited(r.body, LINK_MAX_BYTES)
      } else {
        bytes = await readLimited(req.body, UPLOAD_MAX_BYTES)
      }
    } catch (e) {
      return json({ error: (e as Error).message === 'tooBig' ? 'tooBig' : 'badLink' }, 413)
    }
    const type = sniff(bytes)
    if (!type) return json({ error: 'notImage' }, 415)
    const id = hex16()
    const err = g.addUpload(player.id, id)
    if (err) return json({ error: err }, 409)
    await this.ctx.storage.put(`img:${id}`, { type, data: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) })
    g.s.lastActivity = Date.now()
    await this.commit()
    return json({ path: uploadPath(g.s.code, id) })
  }

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    if (!this.game || typeof raw !== 'string' || raw.length > 4096) return
    let msg: any
    try {
      msg = JSON.parse(raw)
    } catch {
      return
    }
    const now = Date.now()
    const att = ws.deserializeAttachment() as { id: string } | null
    if (!att) {
      if (msg?.t !== 'hello') return
      this.joins = this.joins.filter(t => now - t < 60_000)
      if (this.joins.length >= JOINS_PER_MIN) return this.reject(ws, 'rateLimited')
      this.joins.push(now)
      const r = this.game.join(msg.token, msg.name, msg.avatar, now)
      if ('error' in r) return this.reject(ws, r.error)
      ws.serializeAttachment({ id: r.id })
    } else {
      const err = this.game.handle(att.id, msg as ClientMsg, now)
      if (err) ws.send(JSON.stringify({ t: 'error', code: err }))
    }
    await this.commit()
  }

  async webSocketClose(ws: WebSocket) {
    const id = (ws.deserializeAttachment() as { id: string } | null)?.id
    if (!this.game || !id) return
    // Same player may have a second tab open; only mark offline when the last socket goes.
    const others = this.ctx.getWebSockets().some(s => s !== ws && (s.deserializeAttachment() as { id: string } | null)?.id === id)
    if (others) return
    this.game.disconnect(id, Date.now())
    await this.commit()
  }

  async webSocketError(ws: WebSocket) {
    await this.webSocketClose(ws)
  }

  async alarm() {
    if (!this.game) return
    const now = Date.now()
    if (now - this.game.s.lastActivity >= ROOM_TTL_MS) {
      for (const ws of this.ctx.getWebSockets()) this.reject(ws, 'expired')
      this.game = null
      await this.ctx.storage.deleteAll() // state and every uploaded picture
      return
    }
    this.sweep(now)
    this.game.tick(now)
    await this.commit()
  }

  /** A sleeping PC or dropped network can leave a socket open with nobody behind it, and no close
   *  event ever comes. Sockets that stopped pinging are closed and their players marked offline.
   *  Sockets that never pinged (a page loaded before the heartbeat existed) are left alone. */
  private sweep(now: number) {
    const g = this.game!
    const live = new Set<string>()
    for (const ws of this.ctx.getWebSockets()) {
      const id = (ws.deserializeAttachment() as { id: string } | null)?.id
      if (!id) continue
      const seen = this.ctx.getWebSocketAutoResponseTimestamp(ws)
      if (seen && now - seen.getTime() > STALE_MS) {
        try {
          ws.close(4001, 'stale')
        } catch {}
      } else live.add(id)
    }
    for (const p of g.s.players) if (p.connected && !live.has(p.id)) g.disconnect(p.id, now)
  }

  private reject(ws: WebSocket, code: string) {
    try {
      ws.send(JSON.stringify({ t: 'error', code }))
      ws.close(4000, code)
    } catch {}
  }

  /** Broadcast per-player views, persist, delete pictures from finished rounds, schedule the next wake-up. */
  private async commit() {
    const g = this.game!
    const now = Date.now()
    const kicked = new Set(g.takeKicked())
    for (const ws of this.ctx.getWebSockets()) {
      const id = (ws.deserializeAttachment() as { id: string } | null)?.id
      if (!id) continue
      if (!g.s.players.some(p => p.id === id)) {
        this.reject(ws, kicked.has(id) ? 'kicked' : 'gone') // removed by the host, or left
        continue
      }
      try {
        ws.send(JSON.stringify({ t: 'state', view: g.viewFor(id, now) }))
      } catch {}
    }
    await this.ctx.storage.put('room', g.s)
    const dropped = g.takeDropped().map(id => `img:${id}`)
    for (let i = 0; i < dropped.length; i += 128) await this.ctx.storage.delete(dropped.slice(i, i + 128))
    const expiry = g.s.lastActivity + ROOM_TTL_MS
    // While anyone is online, wake every half STALE_MS to sweep dead sockets.
    const sweepAt = g.s.players.some(p => p.connected) ? now + STALE_MS / 2 : expiry
    await this.ctx.storage.setAlarm(Math.min(g.nextDeadline() ?? expiry, expiry, sweepAt))
  }
}

// ponytail: per-isolate memory, so limits are best effort. Use the Workers Rate Limiting binding if abuse shows up.
const hits = new Map<string, number[]>()
function limited(key: string, perMin: number) {
  const now = Date.now()
  const recent = (hits.get(key) ?? []).filter(t => now - t < 60_000)
  if (recent.length >= perMin) return true
  hits.set(key, [...recent, now])
  return false
}

const SEARCH_CACHE_V = 3

// The DOM lib in tsconfig hides the Workers-only `caches.default`.
const edgeCache = () => (caches as unknown as { default: Cache }).default

function newCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(CODE_LENGTH))
  return Array.from(bytes, b => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('')
}

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext) {
    const url = new URL(req.url)
    const ip = req.headers.get('cf-connecting-ip') ?? 'local'

    if (url.pathname === '/api/rooms' && req.method === 'POST') {
      if (limited(`create:${ip}`, CREATE_PER_MIN)) return json({ error: 'rateLimited' }, 429)
      for (let i = 0; i < 12; i++) {
        const code = newCode()
        const stub = env.ROOMS.get(env.ROOMS.idFromName(code))
        const r = await stub.fetch(`https://room/create?code=${code}`)
        if (r.status === 201) return json({ code })
      }
      return json({ error: 'busy' }, 503)
    }

    // Character search on keyed providers. Responses are cached at the edge for a day to spare their quotas.
    if (url.pathname === '/api/search') {
      const enabled = enabledProviders(env)
      const q = (url.searchParams.get('q') ?? '').trim().slice(0, 80)
      const lang = (url.searchParams.get('lang') ?? 'en').replace(/[^a-z-]/gi, '').slice(0, 5) || 'en'
      if (!enabled.length || q.length < 2) return json({ enabled, results: [] })
      if (limited(`search:${ip}`, 120)) return json({ enabled, results: [] }, 429)
      // Bump SEARCH_CACHE_V when result parsing changes, so cached answers from older code are skipped.
      const key = new Request(`https://search.cache/v${SEARCH_CACHE_V}/${lang}/${encodeURIComponent(q.toLowerCase())}?p=${enabled.join(',')}`)
      // The day-long cache is ours (edge), to spare the providers' quotas. Browsers must not keep
      // answers that long, or they'd show stale results after a fix or a newly enabled provider.
      const forBrowser = (r: Response) => {
        const out = new Response(r.body, r)
        out.headers.set('Cache-Control', 'no-store')
        return out
      }
      const cached = await edgeCache().match(key)
      if (cached) return forBrowser(cached)
      const res = json({ enabled, results: await searchProviders(q, lang, env) })
      res.headers.set('Cache-Control', 'public, max-age=86400')
      ctx.waitUntil(edgeCache().put(key, res.clone()))
      return forBrowser(res)
    }

    // Everything under a room (socket, pictures) goes to that room's Durable Object.
    const m = url.pathname.match(/^\/api\/rooms\/([A-Z0-9]+)\/(ws|img|img-url|img\/[0-9a-f]{16})$/)
    if (m) {
      if (!CODE_RE.test(m[1])) return json({ error: 'notFound' }, 404)
      if (req.method === 'POST' && limited(`img:${ip}`, 20)) return json({ error: 'rateLimited' }, 429)
      return env.ROOMS.get(env.ROOMS.idFromName(m[1])).fetch(req)
    }

    return json({ error: 'notFound' }, 404)
  },
} satisfies ExportedHandler<Env>
