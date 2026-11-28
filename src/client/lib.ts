// Small client utilities: storage, i18n, sound, wake lock. No libraries.
import { useEffect, useState, useSyncExternalStore } from 'react'
import type { Avatar } from '../shared/avatar'
import en from './locales/en.json'
import es from './locales/es.json'

// ---------- storage (every access can throw in private mode or with blocked storage) ----------

export const local = {
  get(k: string): string | null {
    try {
      return localStorage.getItem(k)
    } catch {
      return null
    }
  },
  set(k: string, v: string) {
    try {
      localStorage.setItem(k, v)
    } catch {}
  },
}

export type Profile = { name: string; avatar: Avatar }
const PROFILE_KEY = 'profile'
let memoryProfile: Profile | null = null

function idb<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('backtag', 1)
    open.onupgradeneeded = () => open.result.createObjectStore('kv')
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const req = fn(open.result.transaction('kv', mode).objectStore('kv'))
      req.onsuccess = () => resolve(req.result as T)
      req.onerror = () => reject(req.error)
    }
  })
}

/** Profile lives in IndexedDB; falls back to localStorage, then memory. Missing = run creation again. */
export async function loadProfile(): Promise<Profile | null> {
  try {
    const p = await idb<Profile | undefined>('readonly', s => s.get(PROFILE_KEY))
    if (p?.name && Array.isArray(p.avatar)) return p
  } catch {}
  try {
    return JSON.parse(local.get(PROFILE_KEY) ?? 'null') ?? memoryProfile
  } catch {
    return memoryProfile
  }
}

export async function saveProfile(p: Profile) {
  memoryProfile = p
  local.set(PROFILE_KEY, JSON.stringify(p))
  try {
    await idb('readwrite', s => s.put(p, PROFILE_KEY))
  } catch {}
}

/** Secret per-room identity, so a reload or a locked phone rejoins as the same player. */
const memTokens: Record<string, string> = {}
export function roomToken(code: string) {
  const key = `tok:${code}`
  let t = local.get(key) ?? memTokens[key]
  if (!t) {
    t = crypto.randomUUID()
    local.set(key, t)
    memTokens[key] = t
  }
  return t
}

// ---------- tiny reactive store ----------

function store<T>(initial: T) {
  let value = initial
  const subs = new Set<() => void>()
  return {
    get: () => value,
    set(v: T) {
      value = v
      subs.forEach(f => f())
    },
    use: () =>
      useSyncExternalStore(
        f => (subs.add(f), () => subs.delete(f)),
        () => value,
      ),
  }
}

// ---------- i18n ----------

type Dict = Record<string, string | Record<string, string>>
const dicts: Record<string, Dict> = { en, es }
export const LANGS = { en: 'English', es: 'Español' } as const
export type Lang = keyof typeof LANGS
export type MsgKey = keyof typeof en

const initialLang = ((): Lang => {
  const saved = local.get('lang')
  if (saved && saved in LANGS) return saved as Lang
  // First of the browser's preferred languages we have, e.g. ['ca', 'es-ES', 'en'] -> es.
  const prefs = typeof navigator !== 'undefined' ? (navigator.languages?.length ? navigator.languages : [navigator.language]) : []
  return (prefs.map(l => l.slice(0, 2).toLowerCase()).find(l => l in LANGS) as Lang | undefined) ?? 'en'
})()
export const langStore = store<Lang>(initialLang)
export function setLang(l: Lang) {
  local.set('lang', l)
  document.documentElement.lang = l
  langStore.set(l)
}

/** Message lookup. Plural entries are objects keyed by Intl.PluralRules category; pass `count`
 *  (and `ordinal: 1` for 1st/2nd/3rd-style entries). */
export function t(key: MsgKey, vars: Record<string, string | number> = {}): string {
  const lang = langStore.get()
  let e = dicts[lang][key] ?? dicts.en[key] ?? key
  if (typeof e === 'object') e = e[new Intl.PluralRules(lang, { type: vars.ordinal ? 'ordinal' : 'cardinal' }).select(Number(vars.count ?? 0))] ?? e.other
  return (e as string).replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ''))
}

// ---------- sound: synthesised blips, no audio files ----------

let ctx: AudioContext | null = null
export const muteStore = store(local.get('muted') === '1')
export function setMuted(m: boolean) {
  local.set('muted', m ? '1' : '0')
  muteStore.set(m)
}

/** iOS needs a user gesture before audio can start; call from any tap. */
export function unlockAudio() {
  try {
    ctx ??= new AudioContext()
    if (ctx.state === 'suspended') void ctx.resume()
  } catch {}
}

type Note = [freq: number, at: number, dur: number, type?: OscillatorType, gain?: number, slideTo?: number]
const SOUNDS = {
  tap: [[660, 0, 0.06, 'triangle', 0.12]],
  vote: [[520, 0, 0.08, 'triangle'], [780, 0.07, 0.1, 'triangle']],
  turn: [[880, 0, 0.12, 'sine', 0.18], [1320, 0.11, 0.18, 'sine', 0.14]],
  win: [[523, 0, 0.12], [659, 0.1, 0.12], [784, 0.2, 0.12], [1047, 0.3, 0.32]],
  nope: [[392, 0, 0.14, 'square', 0.06], [294, 0.15, 0.24, 'square', 0.06]],
  swap: [[300, 0, 0.28, 'sine', 0.16, 900]],
} satisfies Record<string, Note[]>
export type Sound = keyof typeof SOUNDS

export function play(name: Sound) {
  if (muteStore.get() || !ctx || ctx.state !== 'running') return
  const t0 = ctx.currentTime + 0.01
  for (const [f, at, dur, type = 'triangle', g = 0.16, slide] of SOUNDS[name] as Note[]) {
    const o = ctx.createOscillator()
    const v = ctx.createGain()
    o.type = type
    o.frequency.setValueAtTime(f, t0 + at)
    if (slide) o.frequency.exponentialRampToValueAtTime(slide, t0 + at + dur)
    v.gain.setValueAtTime(0, t0 + at)
    v.gain.linearRampToValueAtTime(g, t0 + at + 0.012)
    v.gain.exponentialRampToValueAtTime(0.0001, t0 + at + dur)
    o.connect(v).connect(ctx.destination)
    o.start(t0 + at)
    o.stop(t0 + at + dur + 0.02)
  }
}

// ---------- screen wake lock ----------

export function useWakeLock() {
  useEffect(() => {
    let lock: WakeLockSentinel | null = null
    const grab = async () => {
      try {
        if (document.visibilityState === 'visible' && 'wakeLock' in navigator) lock = await navigator.wakeLock.request('screen')
      } catch {}
    }
    void grab()
    document.addEventListener('visibilitychange', grab)
    return () => {
      document.removeEventListener('visibilitychange', grab)
      void lock?.release().catch(() => {})
    }
  }, [])
}

export const reducedMotion = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches

/** Re-render on an interval (for countdowns). */
export function useNow(active: boolean, ms = 250) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    if (!active) return
    const id = setInterval(() => setNow(Date.now()), ms)
    return () => clearInterval(id)
  }, [active, ms])
  return now
}

export function navigate(path: string) {
  history.pushState(null, '', path)
  dispatchEvent(new PopStateEvent('popstate'))
}
