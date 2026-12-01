import { useCallback, useEffect, useRef, useState } from 'react'
import type { ClientMsg, View } from '../shared/game'
import { HEARTBEAT_MS } from '../shared/config'
import { type Profile, roomToken } from './lib'

// Errors after which reconnecting is pointless.
const FATAL = new Set(['notFound', 'full', 'expired', 'gone', 'kicked', 'badProfile', 'badToken', 'rateLimited'])

export type RoomConn = {
  view: View | null
  online: boolean
  fatal: string | null
  /** Last non-fatal error from the server, e.g. 'notEnough'. */
  notice: { code: string; at: number } | null
  send: (m: ClientMsg) => void
}

export function useRoom(code: string, profile: Profile): RoomConn {
  const [view, setView] = useState<View | null>(null)
  const [online, setOnline] = useState(false)
  const [fatal, setFatal] = useState<string | null>(null)
  const [notice, setNotice] = useState<RoomConn['notice']>(null)
  const ws = useRef<WebSocket | null>(null)
  const profileRef = useRef(profile)
  profileRef.current = profile

  useEffect(() => {
    let stopped = false
    let retry = 0
    let timer: ReturnType<typeof setTimeout> | undefined
    let beat: ReturnType<typeof setInterval> | undefined

    const connect = () => {
      clearTimeout(timer)
      if (stopped || (ws.current && ws.current.readyState <= WebSocket.OPEN)) return
      const sock = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/rooms/${code}/ws`)
      ws.current = sock
      sock.onopen = () => {
        retry = 0
        setOnline(true)
        const { name, avatar } = profileRef.current
        sock.send(JSON.stringify({ t: 'hello', token: roomToken(code), name, avatar }))
        // Heartbeat: the server marks us offline if these stop (see sweep() in the worker).
        sock.send('ping')
        clearInterval(beat)
        beat = setInterval(() => sock.readyState === WebSocket.OPEN && sock.send('ping'), HEARTBEAT_MS)
      }
      sock.onmessage = e => {
        let m: any
        try {
          m = JSON.parse(e.data)
        } catch {
          return
        }
        if (m?.t === 'state') setView(m.view)
        else if (m.t === 'error') {
          if (FATAL.has(m.code)) {
            stopped = true
            setFatal(m.code)
          } else setNotice({ code: m.code, at: Date.now() })
        }
      }
      sock.onclose = () => {
        if (ws.current === sock) ws.current = null
        clearInterval(beat)
        setOnline(false)
        if (stopped) return
        // Back off: 0.5s, 1s, 2s ... capped at 8s.
        timer = setTimeout(connect, Math.min(500 * 2 ** retry++, 8000))
      }
    }

    // A phone waking up should reconnect straight away rather than wait out the backoff.
    const wake = () => document.visibilityState === 'visible' && connect()
    connect()
    document.addEventListener('visibilitychange', wake)
    addEventListener('online', wake)
    return () => {
      stopped = true
      clearTimeout(timer)
      clearInterval(beat)
      document.removeEventListener('visibilitychange', wake)
      removeEventListener('online', wake)
      ws.current?.close()
      ws.current = null
    }
  }, [code])

  // Profile edits made while in the room.
  useEffect(() => {
    if (ws.current?.readyState === WebSocket.OPEN && view) {
      ws.current.send(JSON.stringify({ t: 'profile', name: profile.name, avatar: profile.avatar }))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile])

  const send = useCallback((m: ClientMsg) => {
    if (ws.current?.readyState === WebSocket.OPEN) ws.current.send(JSON.stringify(m))
  }, [])

  return { view, online, fatal, notice, send }
}
