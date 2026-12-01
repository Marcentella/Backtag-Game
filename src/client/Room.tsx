import { type CSSProperties, type ReactNode, useEffect, useId, useMemo, useRef, useState } from 'react'
import { encode } from 'uqr'
import { MIN_PLAYERS, MISS_LIMIT_MAX, RESULT_SHOW_MS, RING_MAX, VOTE_TIMEOUT_MS } from '../shared/config'
import { type Character, type ClientMsg, PRESETS, type Result, type View } from '../shared/game'
import { Avatar } from './Avatar'
import { langStore, local, type MsgKey, navigate, play, type Profile, t, unlockAudio, useNow, useWakeLock } from './lib'
import { useRoom } from './useRoom'
import { burst, Icon, MuteToggle, Sheet, Tag, Thumb } from './ui'
import { linkPicture, searchAll, uploadPicture } from './characters'
import { type Source, SOURCES } from '../shared/sources'
import { COLORS } from '../shared/avatar'

type P = View['players'][number]
type Send = (m: ClientMsg) => void

export function Room({ code, profile, nav }: { code: string; profile: Profile; nav: ReactNode }) {
  const { view, online, fatal, notice, send } = useRoom(code, profile)
  useWakeLock()
  // Audio unlock on the first tap anywhere in the room (iOS needs a gesture).
  useEffect(() => {
    addEventListener('pointerdown', unlockAudio, { once: true })
    return () => removeEventListener('pointerdown', unlockAudio)
  }, [])
  useEffect(() => {
    if (fatal === 'gone') navigate('/')
  }, [fatal])
  const toast = useNoticeToast(view)
  const [leaving, setLeaving] = useState(false)

  if (fatal && fatal !== 'gone') {
    return (
      <main className="screen screen-center">
        {nav}
        <div className="notice-card" role="alert">
          <h1 className="notice-title">{t(`fatal_${fatal}` as MsgKey)}</h1>
          <p className="notice-body">{t(`fatalHelp_${fatal}` as MsgKey)}</p>
          <button className="btn btn-primary" onClick={() => navigate('/')}>{t('backToStart')}</button>
        </div>
      </main>
    )
  }
  if (!view) {
    return (
      <main className="screen screen-center">
        {nav}
        <p className="loading" role="status">{t('joiningRoom', { code })}</p>
      </main>
    )
  }

  const onLeave = () => setLeaving(true)
  const confirmLeave = (
    <Confirm
      open={leaving}
      title={t('leaveConfirmTitle')}
      body={t('leaveConfirmBody')}
      action={t('leaveConfirmAction')}
      onClose={() => setLeaving(false)}
      onConfirm={() => {
        send({ t: 'leave' })
        navigate('/')
      }}
    />
  )
  const offline = !online && <div className="offline-bar" role="status">{t('reconnecting')}</div>
  const me = view.players.find(p => p.id === view.me)

  if (view.phase === 'play' || (view.phase === 'pick' && me?.spectator)) {
    return (
      <>
        {offline}
        {toast}
        {confirmLeave}
        <Table view={view} send={send} code={code} onLeave={onLeave} notice={notice} />
      </>
    )
  }
  return (
    <main className="screen screen-room">
      {offline}
      {toast}
      {confirmLeave}
      {nav}
      {view.phase === 'lobby' && <Lobby view={view} send={send} code={code} onLeave={onLeave} notice={notice} />}
      {view.phase === 'pick' && <PickPhase view={view} send={send} onLeave={onLeave} />}
      {view.phase === 'end' && <Reveal view={view} send={send} onLeave={onLeave} />}
    </main>
  )
}

/** A yes/cancel sheet for actions that are hard to undo. */
function Confirm({ open, title, body, action, onConfirm, onClose }: { open: boolean; title: string; body: string; action: string; onConfirm: () => void; onClose: () => void }) {
  return (
    <Sheet open={open} onClose={onClose} label={title}>
      <h2 className="sheet-title">{title}</h2>
      <p className="screen-sub">{body}</p>
      <div className="actions-row">
        <button className="btn btn-primary btn-block" onClick={() => (onConfirm(), onClose())}>{action}</button>
        <button className="btn btn-ghost" onClick={onClose}>{t('cancel')}</button>
      </div>
    </Sheet>
  )
}

// ---------- invite: QR + typed code + share ----------

function roomUrl(code: string) {
  return `${location.origin}/r/${code}`
}

function QR({ text }: { text: string }) {
  const path = useMemo(() => {
    const { data } = encode(text, { ecc: 'M', border: 0 })
    let d = ''
    data.forEach((row, y) => row.forEach((on, x) => on && (d += `M${x} ${y}h1v1h-1z`)))
    return { d, size: data.length }
  }, [text])
  return (
    <svg className="qr" viewBox={`-2 -2 ${path.size + 4} ${path.size + 4}`} role="img" aria-label={t('qrLabel')} shapeRendering="crispEdges">
      <rect x="-2" y="-2" width={path.size + 4} height={path.size + 4} fill="#fff" />
      <path d={path.d} fill="currentColor" />
    </svg>
  )
}

function Invite({ code }: { code: string }) {
  const [copied, setCopied] = useState(false)
  const url = roomUrl(code)
  const canShare = 'share' in navigator
  const share = async () => {
    try {
      if (canShare) await navigator.share({ url, title: t('shareTitle') })
      else {
        await navigator.clipboard.writeText(url)
        setCopied(true)
        setTimeout(() => setCopied(false), 1800)
      }
    } catch {}
  }
  return (
    <div className="invite">
      <QR text={url} />
      <div className="invite-side">
        <p className="invite-label">{t('roomCode')}</p>
        <p className="room-code" aria-label={code.split('').join(' ')}>{code}</p>
        <button className="btn btn-secondary btn-small" onClick={share}>
          <Icon name={canShare ? 'share' : 'copy'} size={18} />
          {copied ? t('linkCopied') : canShare ? t('shareLink') : t('copyLink')}
        </button>
      </div>
    </div>
  )
}

// ---------- lobby ----------

function Lobby({ view, send, code, onLeave, notice }: { view: View; send: Send; code: string; onLeave: () => void; notice: ReturnType<typeof useRoom>['notice'] }) {
  const isHost = view.hostId === view.me
  const host = view.players.find(p => p.id === view.hostId)
  const count = view.players.filter(p => !p.spectator).length
  const [managing, setManaging] = useState<string | null>(null)
  return (
    <div className="lobby">
      <PlayerSheet id={managing} view={view} send={send} onClose={() => setManaging(null)} />
      <Invite code={code} />
      <section className="panel">
        <h2 className="panel-title">{t('playersCount', { count })}</h2>
        <ul className="roster">
          {view.players.map(p => (
            <li key={p.id} className="roster-item" data-offline={!p.connected || undefined}>
              {isHost && p.id !== view.me ? (
                <button className="avatar-btn" onClick={() => setManaging(p.id)} aria-label={t('managePlayer', { name: p.name })}>
                  <Avatar a={p.avatar} size={56} />
                </button>
              ) : (
                <Avatar a={p.avatar} size={56} />
              )}
              <span className="roster-name" dir="auto">{p.name}</span>
              {p.id === view.hostId && <span className="pill">{t('host')}</span>}
              {p.id === view.me && <span className="pill pill-quiet">{t('you')}</span>}
              {!p.connected && <span className="pill pill-quiet">{t('offline')}</span>}
              {isHost && !p.connected && (
                <button className="link-btn" onClick={() => send({ t: 'kick', player: p.id })}>{t('remove')}</button>
              )}
            </li>
          ))}
        </ul>
        {isHost && view.players.length > 1 && <p className="hint roster-hint">{t('hostTapHint')}</p>}
      </section>
      <ScoringChip view={view} send={send} />
      <TurnRule view={view} send={send} />
      <div className="actions-row">
        {isHost ? (
          <button className="btn btn-primary btn-block" disabled={count < MIN_PLAYERS} onClick={() => send({ t: 'start' })}>
            {count < MIN_PLAYERS ? t('needMorePlayers', { count: MIN_PLAYERS - count }) : t('startGame')}
          </button>
        ) : (
          <p className="waiting" role="status">{t('waitingForHost', { name: host?.name ?? '' })}</p>
        )}
        <button className="btn btn-ghost" onClick={onLeave}>
          <Icon name="leave" size={18} />
          {t('leaveRoom')}
        </button>
      </div>
      {notice?.code === 'notEnough' && <p className="hint hint-error" role="alert">{t('needMorePlayers', { count: 1 })}</p>}
    </div>
  )
}

// ---------- character picker (pick phase + re-pick after a swap) ----------

/** Results are held back (with a spinner) until every source answers or SETTLE_MS passes, so rows
 *  don't reorder or swap pictures under a fast tap. Sources slower than that still land after. */
const SETTLE_MS = 800
function useSuggestions(q: string) {
  const [items, setItems] = useState<Character[]>([])
  const [loading, setLoading] = useState(false)
  const lang = langStore.use()
  useEffect(() => {
    const query = q.trim()
    setItems([])
    setLoading(query.length >= 2)
    if (query.length < 2) return
    const ac = new AbortController()
    let latest: Character[] = []
    let shown = false
    const show = () => {
      if (ac.signal.aborted) return
      shown = true
      setItems(latest)
      setLoading(false)
    }
    const timers = [
      setTimeout(() => void searchAll(query, lang, ac.signal, r => ((latest = r), shown && setItems(r))).then(show), 220),
      setTimeout(show, 220 + SETTLE_MS),
    ]
    return () => {
      timers.forEach(clearTimeout)
      ac.abort()
    }
  }, [q, lang])
  return { items, loading }
}

/** Each API's attribution, for the sources actually shown. */
function SourceCredit({ items }: { items: Character[] }) {
  const used = [...new Set(items.map(c => c.src).filter((s): s is Source => !!s))]
  if (!used.length) return null
  const list = new Intl.ListFormat(langStore.get(), { type: 'conjunction' }).format(used.map(s => SOURCES[s].label))
  return (
    <li className="combo-credit" aria-hidden="true">
      {t('sourcesCredit', { sources: list })}
    </li>
  )
}

const PICTURE_ERRORS = new Set(['tooBig', 'notImage', 'badLink', 'tooMany'])

/** Upload a photo or paste an image link. Pictures live in the room and are deleted when the round ends. */
function PictureControls({ code, value, onChange }: { code: string; value: Character; onChange: (c: Character) => void }) {
  const [linkOpen, setLinkOpen] = useState(false)
  const [link, setLink] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  const run = async (task: () => Promise<string>) => {
    setBusy(true)
    setError(null)
    try {
      onChange({ ...value, img: await task() })
      setLinkOpen(false)
      setLink('')
    } catch (e) {
      const code = (e as Error).message
      setError(t(`pictureErr_${PICTURE_ERRORS.has(code) ? code : 'generic'}` as MsgKey))
    } finally {
      setBusy(false)
    }
  }
  const submitLink = () => link.trim() && run(() => linkPicture(code, link.trim()))
  const uploadBlob = (b: Blob) => void run(() => uploadPicture(code, b))
  // With the field empty the button reads the clipboard: a copied picture is uploaded, a copied link used.
  const pasteClipboard = async () => {
    try {
      for (const item of await navigator.clipboard.read()) {
        const type = item.types.find(x => x.startsWith('image/'))
        if (type) return uploadBlob(await item.getType(type))
      }
    } catch {}
    try {
      const text = (await navigator.clipboard.readText()).trim()
      if (text) return void run(() => linkPicture(code, text))
    } catch {}
    setError(t('pictureErr_clipboard'))
  }

  return (
    <div className="pic">
      <div className="pic-row">
        <button type="button" className="btn btn-ghost btn-small" disabled={busy} onClick={() => fileRef.current?.click()}>
          <Icon name="image" size={18} />
          {t('addPicture')}
        </button>
        <button type="button" className="btn btn-ghost btn-small" disabled={busy} aria-expanded={linkOpen} onClick={() => setLinkOpen(o => !o)}>
          <Icon name="link" size={18} />
          {t('pasteLink')}
        </button>
        {value.img && (
          <button type="button" className="btn btn-ghost btn-small" disabled={busy} onClick={() => onChange({ ...value, img: undefined })}>
            {t('removePicture')}
          </button>
        )}
      </div>
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        hidden
        onChange={e => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (f) void run(() => uploadPicture(code, f))
        }}
      />
      {linkOpen && (
        <div className="pic-link">
          <input
            className="input"
            type="url"
            inputMode="url"
            autoComplete="off"
            aria-label={t('linkPlaceholder')}
            placeholder={t('linkPlaceholder')}
            value={link}
            onChange={e => setLink(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && (e.preventDefault(), void submitLink())}
            onPaste={e => {
              const f = Array.from(e.clipboardData.files).find(x => x.type.startsWith('image/'))
              if (f) (e.preventDefault(), uploadBlob(f))
            }}
          />
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => void (link.trim() ? submitLink() : pasteClipboard())}>
            {link.trim() ? t('useLink') : t('pasteClipboard')}
          </button>
        </div>
      )}
      {busy && <p className="hint" role="status">{t('addingPicture')}</p>}
      {error && <p className="hint hint-error" role="alert">{error}</p>}
    </div>
  )
}

function CharacterPicker({ code, initial, submitLabel, onPick }: { code: string; initial?: Character | null; submitLabel: string; onPick: (c: Character) => void }) {
  // `q` is the search box. `draft` is what goes on the tag: a chosen suggestion (renameable with
  // the pencil, keeping its picture), or just the typed text. Typing a new search starts over.
  const [q, setQ] = useState(initial?.name ?? '')
  const [draft, setDraft] = useState<Character | null>(initial ?? null)
  const [picked, setPicked] = useState(!!initial) // a suggestion is chosen: stop searching until they type
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const { items, loading } = useSuggestions(picked ? '' : q)
  const listId = useId()
  const value: Character | null = draft && draft.name.trim() ? draft : null
  const showList = open && items.length > 0

  const choose = (c: Character) => {
    setDraft(c)
    setQ(c.name)
    setPicked(true)
    setOpen(false)
    setActive(-1)
  }

  return (
    <form
      className="picker"
      onSubmit={e => {
        e.preventDefault()
        if (!value) return
        // Sent exactly as shown: a typed name stays typed, never swapped for a suggestion.
        // The description only helps choose in the list, so it isn't sent.
        const { desc: _, ...char } = value
        onPick({ ...char, name: char.name.trim() })
      }}
    >
      <div className="combo">
        <input
          className="input"
          role="combobox"
          aria-expanded={showList}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
          aria-label={t('characterName')}
          placeholder={t('characterPlaceholder')}
          value={q}
          maxLength={120}
          autoComplete="off"
          enterKeyHint="done"
          onChange={e => {
            setQ(e.target.value)
            setDraft(e.target.value.trim() ? { name: e.target.value.trim() } : null)
            setPicked(false)
            setOpen(true)
            setActive(-1)
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 120)}
          onKeyDown={e => {
            // Enter never locks in (phone keyboards put it right under your thumb): it picks the
            // highlighted suggestion, or just closes the list so the name can be edited.
            if (e.key === 'Enter') {
              e.preventDefault()
              if (showList && active >= 0) choose(items[active])
              else setOpen(false)
              return
            }
            if (!showList) return
            if (e.key === 'ArrowDown') (e.preventDefault(), setActive(a => (a + 1) % items.length))
            else if (e.key === 'ArrowUp') (e.preventDefault(), setActive(a => (a - 1 + items.length) % items.length))
            else if (e.key === 'Escape') setOpen(false)
          }}
        />
        {open && loading && (
          <div className="combo-list combo-loading" role="status">
            <span className="spinner" aria-hidden="true" />
            {t('searching')}
          </div>
        )}
        {showList && (
          <ul className="combo-list" id={listId} role="listbox">
            {items.map((c, i) => (
              <li
                key={`${c.src}:${c.url ?? c.name}`}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === active}
                className="combo-item"
                onPointerDown={e => e.preventDefault()}
                onClick={() => choose(c)}
              >
                <Thumb src={c.img} size={40} />
                <span className="combo-text">
                  <span className="combo-name" dir="auto">{c.name}</span>
                  {c.desc && <span className="combo-desc" dir="auto">{c.desc}</span>}
                </span>
                {c.src && <span className="combo-src">{SOURCES[c.src].label}</span>}
              </li>
            ))}
            <SourceCredit items={items} />
          </ul>
        )}
      </div>
      {/* Follows the draft, not `value`, so clearing the name while renaming doesn't close the editor. */}
      {draft && (
        <div className="picker-preview">
          <Tag card={{ char: draft }} size="lg" onRename={name => setDraft({ ...draft, name })} />
          <PictureControls code={code} value={draft} onChange={setDraft} />
        </div>
      )}
      <button className="btn btn-primary btn-block" disabled={!value}>{submitLabel}</button>
    </form>
  )
}

function PickPhase({ view, send, onLeave }: { view: View; send: Send; onLeave: () => void }) {
  const [editing, setEditing] = useState(false)
  const active = view.players.filter(p => !p.spectator)
  const waiting = active.filter(p => !p.locked).length
  const locked = view.myPick && !editing
  const [managing, setManaging] = useState<string | null>(null)
  const isHost = view.hostId === view.me
  return (
    <div className="pick">
      <PlayerSheet id={managing} view={view} send={send} onClose={() => setManaging(null)} />
      <h1 className="screen-title">{t('pickTitle')}</h1>
      <p className="screen-sub">{t('pickSub')}</p>
      {locked ? (
        <div className="locked">
          <Tag card={{ char: view.myPick! }} size="lg" />
          <p className="locked-note">{t('lockedIn')}</p>
          <button className="btn btn-ghost btn-small" onClick={() => setEditing(true)}>{t('changePick')}</button>
        </div>
      ) : (
        <CharacterPicker
          code={view.code}
          initial={view.myPick}
          submitLabel={t('lockIn')}
          onPick={c => {
            send({ t: 'pick', char: c })
            setEditing(false)
            play('tap')
          }}
        />
      )}
      <section className="panel">
        <h2 className="panel-title">{waiting ? t('waitingForCount', { count: waiting }) : t('dealing')}</h2>
        <ul className="lock-row">
          {active.map(p => (
            <li key={p.id} className="lock-item" data-locked={p.locked || undefined} data-offline={!p.connected || undefined}>
              <span className="lock-avatar">
                {isHost && p.id !== view.me ? (
                  <button className="avatar-btn" onClick={() => setManaging(p.id)} aria-label={t('managePlayer', { name: p.name })}>
                    <Avatar a={p.avatar} size={44} />
                  </button>
                ) : (
                  <Avatar a={p.avatar} size={44} label={p.name} />
                )}
                <span className="lock-mark" aria-label={p.locked ? t('lockedFor', { name: p.name }) : t('pickingFor', { name: p.name })}>
                  {p.locked ? <Icon name="check" size={14} /> : null}
                </span>
              </span>
              <span className="lock-name" dir="auto" aria-hidden="true">{p.name}</span>
              {p.id === view.hostId && <span className="host-tag">{t('host')}</span>}
            </li>
          ))}
        </ul>
        {view.hostId === view.me && waiting > 0 && active.length - waiting >= MIN_PLAYERS && (
          <button className="btn btn-secondary btn-block" onClick={() => send({ t: 'dealNow' })}>
            {t('dealNow', { count: waiting })}
          </button>
        )}
      </section>
      <button className="btn btn-ghost" onClick={onLeave}>
        <Icon name="leave" size={18} />
        {t('leaveRoom')}
      </button>
    </div>
  )
}

// ---------- the table ----------

// Ring geometry, in % of the table box. The viewer always sits at the bottom.
const RX = 35
const RY = 35
const CY = 53

function useEvents(view: View) {
  const prev = useRef<View | null>(null)
  const [shown, setShown] = useState<Result | null>(null)
  useEffect(() => {
    const p = prev.current
    prev.current = view
    if (!p) return
    if (view.vote && view.vote.id !== p.vote?.id) play('vote')
    if (view.result && view.result.id !== p.result?.id) {
      const r = view.result
      setShown(r)
      if (r.kind === 'guess' && r.outcome === 'yes') {
        play('win')
        burst(document.querySelector<HTMLElement>(`[data-seat="${r.subject}"] .seat-avatar`))
      } else if (r.kind === 'guess') play('nope')
      else if (r.outcome === 'yes') play('swap')
      else play('tap')
    }
    if (view.turn === view.me && p.turn !== view.me) play('turn')
    if (view.repickFor && !p.repickFor) play('swap')
    if (view.gaveUp.length > p.gaveUp.length) play('nope')
  }, [view])
  useEffect(() => {
    if (!shown) return
    const id = setTimeout(() => setShown(null), RESULT_SHOW_MS)
    return () => clearTimeout(id)
  }, [shown])
  return shown
}

function Table({ view, send, code, onLeave, notice }: { view: View; send: Send; code: string; onLeave: () => void; notice: ReturnType<typeof useRoom>['notice'] }) {
  const [focus, setFocus] = useState<string | null>(null)
  const [inviteOpen, setInviteOpen] = useState(false)
  const [confirmEnd, setConfirmEnd] = useState(false)
  const [confirmGiveUp, setConfirmGiveUp] = useState(false)
  const [scoresOpen, setScoresOpen] = useState(false)
  const result = useEvents(view)
  const seated = view.players.filter(p => !p.spectator)
  const watchers = view.players.filter(p => p.spectator)
  const me = view.players.find(p => p.id === view.me)!
  const isHost = view.hostId === view.me
  const myIdx = Math.max(0, seated.findIndex(p => p.id === view.me))
  const n = seated.length
  const layout = n > RING_MAX ? 'grid' : 'ring'
  const won = view.winners.includes(view.me)
  const gaveUp = view.gaveUp.includes(view.me)
  const voteOnMe = view.vote?.kind === 'guess' && view.vote.subject === view.me
  const notMyTurn = view.turnGuess && !!view.turn && view.turn !== view.me
  const handUp = view.raised.includes(view.me)
  const myHand = <Hand color={COLORS[me.avatar[0]] ?? COLORS[0]} size={26} />
  const name = (id: string) => view.players.find(p => p.id === id)?.name ?? '?'

  // Two-tap confirmations disarm themselves after 3 s.
  useEffect(() => {
    if (!confirmEnd && !confirmGiveUp) return
    const id = setTimeout(() => (setConfirmEnd(false), setConfirmGiveUp(false)), 3000)
    return () => clearTimeout(id)
  }, [confirmEnd, confirmGiveUp])

  // Seat order in the ring: me first (bottom), then clockwise.
  const ordered = layout === 'ring' ? seated.map((_, k) => seated[(myIdx + k) % n]) : [...seated.filter(p => p.id !== view.me), ...seated.filter(p => p.id === view.me)]
  const pos = (k: number) => {
    const a = Math.PI / 2 + (k * 2 * Math.PI) / n
    return { x: 50 + RX * Math.cos(a), y: CY + RY * Math.sin(a) }
  }
  const turnK = ordered.findIndex(p => p.id === view.turn)
  // The middle card takes the felt's width, less any seat level with it (a seat's name reaches ~58px past its centre).
  const beside = ordered.map((_, k) => pos(k)).filter(p => Math.abs(p.y - CY) < RY * 0.6).map(p => Math.abs(p.x - 50))
  const centerW = beside.length ? `max(41cqw, ${2 * Math.min(...beside)}cqw - 116px)` : '62cqw'

  return (
    <main className="screen screen-table">
      <header className="gamebar">
        <button className="code-chip" onClick={() => setInviteOpen(true)} aria-label={t('inviteMore')}>
          <Icon name="qr" size={18} />
          <span>{code}</span>
        </button>
        <div className="nav-tools">
          <MuteToggle />
          <button className="icon-btn" onClick={onLeave} aria-label={t('leaveRoom')} title={t('leaveRoom')}>
            <Icon name="leave" />
          </button>
        </div>
        {/* Hangs under the leave button, in the table's empty top corner. */}
        {view.history.length > 0 && (
          <button className="icon-btn scores-btn" onClick={() => setScoresOpen(true)} aria-label={t('scores')} title={t('scores')}>
            <Icon name="trophy" />
          </button>
        )}
      </header>

      {me.spectator && <p className="banner" role="status">{view.phase === 'pick' ? t('spectatingPick') : t('spectating')}</p>}

      <div className="table" data-layout={layout}>
        {layout === 'ring' && <div className="felt" aria-hidden="true" />}
        {layout === 'ring' && turnK >= 0 && (
          <div className="turn-dot" aria-hidden="true" style={{ '--x': pos(turnK).x, '--y': pos(turnK).y } as CSSProperties} />
        )}
        <ul className="seats" aria-label={t('tableLabel')}>
          {ordered.map((p, k) => (
            <Seat
              key={p.id}
              p={p}
              view={view}
              style={layout === 'ring' ? ({ '--x': pos(k).x, '--y': pos(k).y } as CSSProperties) : undefined}
              onOpen={() => setFocus(p.id)}
            />
          ))}
        </ul>
        <div className="center" aria-live="polite" style={layout === 'ring' ? ({ '--cw': centerW } as CSSProperties) : undefined}>
          <Center view={view} send={send} result={result} name={name} />
        </div>
      </div>

      {watchers.length > 0 && (
        <p className="watchers">
          {t('watchingCount', { count: watchers.length })}
          {watchers.map(w => (
            <Avatar key={w.id} a={w.avatar} size={22} label={w.name} />
          ))}
        </p>
      )}

      {(!me.spectator || isHost) && view.phase === 'play' && (
        <footer className="actions">
          {!me.spectator && (
          <div className="actions-main">
            {/* Only whoever is asking can pass; the host can skip anyone (bathroom break, phone call). */}
            {view.turn && (view.turn === view.me || isHost) && (
              <button className="btn btn-secondary" onClick={() => send({ t: 'next' })}>
                {view.turn === view.me ? t('pass') : t('skipTurn')}
                <Icon name="next" size={18} />
              </button>
            )}
            {won ? (
              <p className="won-chip" role="status">
                <Icon name="check" size={18} />
                {t('youGotIt')}
              </p>
            ) : gaveUp ? (
              <p className="won-chip" data-gave-up role="status">
                <Icon name="flag" size={18} />
                {t('youGaveUp')}
              </p>
            ) : (
              // Taking a guess back is allowed while it's queued, or open with nobody having voted yet.
              (voteOnMe && view.vote!.cast === 0) || view.myGuessQueued ? (
                <button className="btn btn-secondary btn-guess" onClick={() => send({ t: 'retract' })}>
                  {t('takeBack')}
                </button>
              ) : notMyTurn && !voteOnMe ? (
                // Same "I know!" button: off-turn it only raises your finger for everyone to see (or bluff); you call it on your turn.
                <button className={`btn ${handUp ? 'btn-secondary' : 'btn-primary'} btn-guess`} aria-pressed={handUp} onClick={() => send({ t: 'raise', on: !handUp })}>
                  {myHand}
                  {handUp ? t('lowerHand') : t('guess')}
                </button>
              ) : (
                <button className="btn btn-primary btn-guess" disabled={voteOnMe} onClick={() => send({ t: 'guess' })}>
                  {!voteOnMe && myHand}
                  {voteOnMe ? t('guessPending') : t('guess')}
                </button>
              )
            )}
          </div>
          )}
          {/* Host's End round on the left, Give up on the right: down here no tag can cover them. */}
          <div className="actions-sub">
          {isHost && (
            <button
              className="btn btn-ghost btn-small"
              data-armed={confirmEnd || undefined}
              onClick={() => (confirmEnd ? send({ t: 'end' }) : setConfirmEnd(true))}
            >
              {confirmEnd ? t('endRoundConfirm') : t('endRound')}
            </button>
          )}
          {!me.spectator && !won && !gaveUp && (
            <button
              className="btn btn-ghost btn-small give-up"
              data-armed={confirmGiveUp || undefined}
              onClick={() => (confirmGiveUp ? (send({ t: 'giveUp' }), setConfirmGiveUp(false)) : setConfirmGiveUp(true))}
            >
              <Icon name="flag" size={16} />
              {confirmGiveUp ? t('giveUpConfirm') : t('giveUp')}
            </button>
          )}
          </div>
        </footer>
      )}
      {notice && notice.code === 'notAllowed' && <span className="sr-only" role="status">{t('notAllowed')}</span>}

      <SeatSheet id={focus} view={view} send={send} onClose={() => setFocus(null)} />
      <Sheet open={inviteOpen} onClose={() => setInviteOpen(false)} label={t('inviteMore')}>
        <h2 className="sheet-title">{t('inviteMore')}</h2>
        <p className="screen-sub">{t('lateJoinNote')}</p>
        <Invite code={code} />
      </Sheet>
      <RepickSheet view={view} send={send} name={name} />
      <Sheet open={scoresOpen} onClose={() => setScoresOpen(false)} label={t('scores')} wide>
        <h2 className="sheet-title">{t('scores')}</h2>
        <ScoreTable view={view} />
        <ScoringChip view={view} send={send} />
        <TurnRule view={view} send={send} />
      </Sheet>
    </main>
  )
}

/** Gold, silver, bronze for the first three to guess; a plain number after that. */
function Medal({ place, size = 'sm' }: { place: number; size?: 'sm' | 'lg' }) {
  return (
    <span className="medal" data-place={Math.min(place, 4)} data-size={size} aria-hidden="true">
      {place}
    </span>
  )
}

function Seat({ p, view, style, onOpen }: { p: P; view: View; style?: CSSProperties; onOpen: () => void }) {
  const mine = p.id === view.me
  const place = view.winners.indexOf(p.id) + 1 // 0 = hasn't guessed
  const gaveUp = view.gaveUp.includes(p.id)
  const turn = view.turn === p.id
  const card = view.cards[p.id]
  const scored = view.history.length > 0
  const host = p.id === view.hostId
  const raised = view.raised.includes(p.id)
  const status = [mine && t('you'), host && t('host'), raised && t('handRaised'), scored && t('pointsN', { count: totalOf(view, p.id) }), turn && t('turnBadge'), place > 0 && t('placeN', { count: place, ordinal: 1 }), gaveUp && t('gaveUp'), !p.connected && t('offline')]
    .filter(Boolean)
    .join(', ')
  return (
    <li className="seat" data-seat={p.id} data-turn={turn || undefined} data-won={place > 0 || undefined} data-offline={!p.connected || undefined} style={style}>
      <button className="seat-hit" onClick={onOpen} aria-label={`${p.name}${status ? `, ${status}` : ''}`}>
        <Tag card={card} mine={mine} />
        <span className="seat-avatar">
          <Avatar a={p.avatar} size={56} />
          {raised && <Hand color={COLORS[p.avatar[0]] ?? COLORS[0]} size={30} className="seat-hand" />}
          {place > 0 && <Medal place={place} />}
          {gaveUp && <span className="badge badge-gaveup" aria-hidden="true">{t('gaveUpBadge')}</span>}
          {turn && <span className="badge badge-turn" aria-hidden="true">{t('turnBadge')}</span>}
          {!p.connected && <span className="badge badge-off" aria-hidden="true">{t('offline')}</span>}
        </span>
        <span className="seat-name">
          <span className="seat-name-text" dir="auto">{p.name}</span>
          {scored && <span className="seat-score" aria-hidden="true">{totalOf(view, p.id)}</span>}
        </span>
        {host && <span className="host-tag seat-host" aria-hidden="true">{t('host')}</span>}
      </button>
      {mine && <Notepad code={view.code} round={view.round} />}
    </li>
  )
}

/** A pointing-up hand (☝) in the player's own colour: "I know who I am!" */
function Hand({ color, size, className }: { color: string; size: number; className?: string }) {
  return (
    <svg className={className} width={(size * 19) / 27} height={size} viewBox="6 1.5 19 27" aria-hidden="true">
      <g fill={color} stroke="var(--ink)" strokeWidth="1.3" strokeLinejoin="round" strokeLinecap="round">
        <path d="M8.6 14V21.5c0 2.2 1.4 3.6 2 6h8.7v-3l1.8-2.2L23.2 18c.4-1.6-.4-3-1.9-3.4L8.6 13.4z" />
        <rect x="8.6" y="11" width="3.4" height="7.2" rx="1.7" />
        <rect x="12" y="10.2" width="3.1" height="7.6" rx="1.55" />
        <rect x="15.1" y="9.4" width="2.9" height="7.8" rx="1.45" />
        <rect x="18" y="3" width="3.6" height="13.6" rx="1.8" />
        <path d="M15.8 15.8c0-1.1 1-1.8 2-1.5l4.5 1.3c1 .3 1.4 1.3 1.1 2.3l-.5 1.4c-1.5.3-3.2 0-4.6-.5l-1.4-.6c-.8-.5-1.1-1.4-1.1-2.4z" />
        <path d="M19.2 18.4c-2.6.9-4.2 3-3.9 5.4" fill="none" />
      </g>
    </svg>
  )
}

/** A private notepad held at your own seat, for keeping track of your questions. Stays on this phone
 *  (survives a reload) and starts blank each round. */
function Notepad({ code, round }: { code: string; round: number }) {
  const key = `notes:${code}`
  const [open, setOpen] = useState(false)
  const [text, setText] = useState(() => {
    try {
      const n = JSON.parse(local.get(key) ?? 'null')
      return n?.round === round ? String(n.text) : ''
    } catch {
      return ''
    }
  })
  return (
    <>
      <button className="notepad-btn" data-filled={text.trim() ? true : undefined} onClick={() => setOpen(true)} aria-label={t('notes')} title={t('notes')}>
        <svg width="36" height="36" viewBox="0 0 44 44" aria-hidden="true">
          <rect x="3" y="6" width="28" height="35" rx="4" fill="#fff8d6" stroke="currentColor" strokeWidth="2.4" />
          <path d="M3 13.5V10a4 4 0 0 1 4-4h20a4 4 0 0 1 4 4v3.5z" fill="var(--tag)" stroke="currentColor" strokeWidth="2.4" strokeLinejoin="round" />
          <path d="M9 3.5v6 M17 3.5v6 M25 3.5v6" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
          <path className="notepad-lines" d="M8.5 21h16 M8.5 27h16 M8.5 33h10" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          <g transform="rotate(35 31 25)">
            <rect x="28" y="10" width="6" height="22" rx="1.5" fill="var(--mark)" stroke="currentColor" strokeWidth="2" />
            <path d="M28 32h6l-3 6z" fill="currentColor" />
          </g>
        </svg>
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} label={t('notes')}>
        <h2 className="sheet-title">{t('notes')}</h2>
        <textarea
          className="notepad"
          dir="auto"
          value={text}
          placeholder={t('notesPlaceholder')}
          aria-label={t('notes')}
          maxLength={4000}
          spellCheck={false}
          onChange={e => {
            setText(e.target.value)
            local.set(key, JSON.stringify({ round, text: e.target.value }))
          }}
        />
      </Sheet>
    </>
  )
}

function Center({ view, send, result, name }: { view: View; send: Send; result: Result | null; name: (id: string) => string }) {
  const v = view.vote
  const now = useNow(!!v, 200)
  const offset = useRef(view.now - Date.now())
  if (result && !v) {
    const mine = result.subject === view.me
    const title =
      result.kind === 'guess'
        ? result.outcome === 'yes'
          ? mine ? t('resultYouGotIt') : t('resultGotIt', { name: name(result.subject) })
          : mine ? t('resultNotQuiteYou') : t('resultNotQuite', { name: name(result.subject) })
        : result.outcome === 'yes'
          ? mine ? t('resultSwapYou') : t('resultSwap', { name: name(result.subject) })
          : mine ? t('resultKeepYou') : t('resultKeep', { name: name(result.subject) })
    const myChar = mine && result.kind === 'guess' && result.outcome === 'yes' ? view.cards[view.me]?.char : null
    return (
      <div className="card card-result" key={`r${result.id}`} data-outcome={result.outcome} data-kind={result.kind}>
        <p className="card-title">{title}</p>
        {myChar && <p className="card-reveal" dir="auto">{t('youWere', { name: myChar.name })}</p>}
        <p className="card-meta">{t('tally', { yes: result.yes, no: result.no })}</p>
      </div>
    )
  }
  if (v) {
    const left = Math.max(0, v.deadline - (now + offset.current))
    const pct = Math.min(1, left / VOTE_TIMEOUT_MS)
    const subject = name(v.subject)
    const mine = v.subject === view.me
    const title =
      v.kind === 'guess'
        ? mine ? t('voteWaitingYou') : t('voteGuessQ', { name: subject })
        : mine ? t('voteVetoYou') : t('voteVetoQ', { name: subject })
    const char = v.kind === 'veto' && !mine ? view.cards[v.subject]?.char : null
    return (
      <div className="card card-vote" key={`v${v.id}`}>
        <p className="card-title">{title}</p>
        {char && <p className="card-char" dir="auto">{char.name}</p>}
        {v.canVote && (
          <div className="vote-btns">
            {(['yes', 'no'] as const).map(c => (
              <button
                key={c}
                className="btn btn-vote"
                data-choice={c}
                aria-pressed={v.mine === c}
                onClick={() => {
                  send({ t: 'ballot', vote: v.id, choice: c })
                  play('tap')
                }}
              >
                {c === 'yes' ? t('yes') : t('no')}
              </button>
            ))}
          </div>
        )}
        <p className="card-meta">{t('votedCount', { count: v.cast, total: v.voters })}</p>
        <div className="timer" aria-hidden="true" style={{ '--p': pct } as CSSProperties} />
        {view.queued > 0 && <p className="card-meta">{t('queuedCount', { count: view.queued })}</p>}
      </div>
    )
  }
  const turn = view.turn
  if (!turn) return null
  return (
    <div className="card card-idle" key={`t${turn}`}>
      <p className="card-title">{turn === view.me ? t('yourTurn') : t('theirTurn', { name: name(turn) })}</p>
      <p className="card-meta">{turn === view.me ? t('yourTurnHint') : t('theirTurnHint')}</p>
    </div>
  )
}

function SeatSheet({ id, view, send, onClose }: { id: string | null; view: View; send: Send; onClose: () => void }) {
  const p = id ? view.players.find(x => x.id === id) : null
  const card = id ? view.cards[id] : undefined
  const mine = id === view.me
  // Finished this round: guessed right or gave up (mirrors the server's done()).
  const done = !!id && (view.winners.includes(id) || view.gaveUp.includes(id))
  const meSpectating = view.players.find(x => x.id === view.me)?.spectator
  const canVeto = !mine && !done && !meSpectating && !!card?.char && view.phase === 'play' && !(view.vote?.kind === 'veto' && view.vote.subject === id)
  // Host only: hand the turn to anyone still playing (mirrors the server's canHoldTurn).
  const canGiveTurn = view.hostId === view.me && view.phase === 'play' && !!p && !p.spectator && !!card && !done && view.turn !== id
  return (
    <Sheet open={!!p} onClose={onClose} label={p?.name ?? ''}>
      {p && (
        <div className="seat-sheet">
          <div className="seat-sheet-head">
            <Avatar a={p.avatar} size={64} />
            <h2 className="sheet-title" dir="auto">{p.name}</h2>
          </div>
          <Tag card={card} size="lg" mine={mine} />
          {mine && card?.hidden && <p className="screen-sub">{t('ownHiddenHelp')}</p>}
          {card?.char?.url && (
            <a className="wiki-link" href={card.char.url} target="_blank" rel="noopener noreferrer">{t('seeOn', { site: SOURCES[card.char.src ?? 'wikipedia'].label })}</a>
          )}
          {canVeto && (
            <button
              className="btn btn-secondary btn-block"
              onClick={() => {
                send({ t: 'veto', holder: p.id })
                onClose()
              }}
            >
              {t('vetoAction')}
            </button>
          )}
          {canVeto && <p className="hint">{t('vetoHelp')}</p>}
          {canGiveTurn && (
            <button
              className="btn btn-ghost btn-block"
              onClick={() => {
                send({ t: 'turn', player: p.id })
                onClose()
              }}
            >
              {mine ? t('takeTurn') : t('giveTurn', { name: p.name })}
            </button>
          )}
          <HostActions p={p} view={view} send={send} onDone={onClose} />
        </div>
      )}
    </Sheet>
  )
}

/** Host only, for anyone else: hand over the host role, or remove them (asked twice, in place). */
function HostActions({ p, view, send, onDone }: { p: P; view: View; send: Send; onDone: () => void }) {
  const [confirming, setConfirming] = useState(false)
  if (view.hostId !== view.me || p.id === view.me) return null
  if (confirming) {
    return (
      <div className="host-actions" role="group" aria-label={t('removeConfirmTitle', { name: p.name })}>
        <p className="host-actions-q" dir="auto">{t('removeConfirmTitle', { name: p.name })}</p>
        <p className="hint">{t('removeConfirmBody')}</p>
        <button className="btn btn-primary btn-block" onClick={() => (send({ t: 'kick', player: p.id }), onDone())}>{t('removeConfirmAction')}</button>
        <button className="btn btn-ghost" onClick={() => setConfirming(false)}>{t('cancel')}</button>
      </div>
    )
  }
  return (
    <div className="host-actions">
      {p.connected && (
        <button className="btn btn-secondary btn-block" onClick={() => (send({ t: 'makeHost', player: p.id }), onDone())}>
          {t('makeHost')}
        </button>
      )}
      <button className="btn btn-ghost btn-small host-remove" onClick={() => setConfirming(true)}>{t('removePlayer')}</button>
    </div>
  )
}

/** Lobby and pick screen: tap someone (as the host) for the same tools as at the table. */
function PlayerSheet({ id, view, send, onClose }: { id: string | null; view: View; send: Send; onClose: () => void }) {
  const p = id ? view.players.find(x => x.id === id) : null
  return (
    <Sheet open={!!p} onClose={onClose} label={p?.name ?? ''}>
      {p && (
        <div className="seat-sheet">
          <div className="seat-sheet-head">
            <Avatar a={p.avatar} size={64} />
            <h2 className="sheet-title" dir="auto">{p.name}</h2>
          </div>
          <HostActions p={p} view={view} send={send} onDone={onClose} />
        </div>
      )}
    </Sheet>
  )
}

function RepickSheet({ view, send, name }: { view: View; send: Send; name: (id: string) => string }) {
  const holder = view.repickFor
  return (
    <Sheet open={!!holder} onClose={() => {}} label={t('repickTitle')} persistent>
      {holder && (
        <div className="repick">
          <h2 className="sheet-title">{t('repickTitle')}</h2>
          <p className="screen-sub">{t('repickSub', { name: name(holder) })}</p>
          <CharacterPicker code={view.code} submitLabel={t('repickSubmit')} onPick={c => send({ t: 'pick', char: c })} />
        </div>
      )}
    </Sheet>
  )
}

// ---------- round end ----------

const totalOf = (view: View, id: string) => view.history.reduce((n, h) => n + (h.points[id] ?? 0), 0)

/** Running score log for the room: one column per finished round, plus the total. */
function ScoreTable({ view }: { view: View }) {
  const total = (id: string) => totalOf(view, id)
  // Everyone still in the room who played at least one round, best total first.
  const rows = view.players.filter(p => view.history.some(h => p.id in h.points)).sort((a, b) => total(b.id) - total(a.id))
  if (!rows.length) return null
  return (
    <div className="scores">
      <div className="scores-scroll" role="region" aria-label={t('scores')} tabIndex={0}>
        <table className="scores-table">
          <thead>
            <tr>
              <th scope="col" className="scores-player">{t('player')}</th>
              {/* Numbered by position: a round abandoned in the pick phase never scores, and a reset starts over. */}
              {view.history.map((h, i) => (
                <th key={h.round} scope="col">
                  <abbr title={t('roundN', { n: i + 1 })}>{t('roundShort', { n: i + 1 })}</abbr>
                </th>
              ))}
              <th scope="col" className="scores-total">{t('total')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(p => (
              <tr key={p.id} data-me={p.id === view.me || undefined}>
                <th scope="row" className="scores-player">
                  <span className="scores-who">
                    <Avatar a={p.avatar} size={28} />
                    <span dir="auto">{p.name}</span>
                  </span>
                </th>
                {view.history.map(h => (
                  <td key={h.round}>{h.points[p.id] ?? '–'}</td>
                ))}
                <td className="scores-total">{total(p.id)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

/** The active scoring rule, visible to everyone. The host taps it to pick a preset, between rounds only. */
function ScoringChip({ view, send }: { view: View; send: Send }) {
  const [open, setOpen] = useState(false)
  const editable = view.hostId === view.me && view.phase !== 'play'
  const text = (
    <span className="scoring-text">
      <span className="scoring-name">{t('scoringChip', { name: t(`preset_${view.scoring}` as MsgKey) })}</span>
      <span className="scoring-desc">{t(`presetDesc_${view.scoring}` as MsgKey)}</span>
    </span>
  )
  if (!editable) {
    return (
      <div className="scoring-chip" data-static>
        <Icon name="trophy" size={20} />
        {text}
      </div>
    )
  }
  return (
    <>
      <button className="scoring-chip" onClick={() => setOpen(true)}>
        <Icon name="trophy" size={20} />
        {text}
        <span className="scoring-change">{t('changeScoring')}</span>
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} label={t('chooseScoring')}>
        <h2 className="sheet-title">{t('chooseScoring')}</h2>
        <div className="presets" role="radiogroup" aria-label={t('chooseScoring')}>
          {PRESETS.map(p => (
            <button
              key={p}
              role="radio"
              aria-checked={view.scoring === p}
              className="preset"
              onClick={() => {
                send({ t: 'scoring', preset: p })
                setOpen(false)
              }}
            >
              <span className="preset-name">{t(`preset_${p}` as MsgKey)}</span>
              <span className="preset-desc">{t(`presetDesc_${p}` as MsgKey)}</span>
            </button>
          ))}
        </div>
        {view.history.length > 0 && <p className="hint">{t('scoringAppliesNext')}</p>}
      </Sheet>
    </>
  )
}

/** Whether wrong guesses pass the turn, and after how many. Everyone sees it; the host can change it any time. */
function TurnRule({ view, send }: { view: View; send: Send }) {
  const host = view.hostId === view.me
  const set = (on: boolean, limit: number) => send({ t: 'passOnMiss', on, limit })
  return (
    <div className="scoring-chip turn-rule" data-static={!host || undefined}>
      <label className="turn-rule-row">
        <Icon name="check" size={20} />
        <span className="scoring-text">
          <span className="scoring-name">{t('turnGuess')}</span>
          <span className="scoring-desc">{t('turnGuessDesc')}</span>
        </span>
        <input type="checkbox" checked={view.turnGuess} disabled={!host} onChange={e => send({ t: 'turnGuess', on: e.target.checked })} />
      </label>
      <label className="turn-rule-row">
        <Icon name="next" size={20} />
        <span className="scoring-text">
          <span className="scoring-name">{t('passOnMiss')}</span>
          <span className="scoring-desc">{t('passOnMissDesc', { count: view.missLimit })}</span>
        </span>
        <input type="checkbox" checked={view.passOnMiss} disabled={!host} onChange={e => set(e.target.checked, view.missLimit)} />
      </label>
      <label className="turn-rule-row turn-misses">
        {t('missLimit')}
        {/* Uncontrolled so the field can be cleared mid-edit; remounts when the room's value changes. */}
        <input
          key={view.missLimit}
          className="input"
          type="number"
          inputMode="numeric"
          min={1}
          max={MISS_LIMIT_MAX}
          defaultValue={view.missLimit}
          disabled={!host || !view.passOnMiss}
          onChange={e => {
            const n = e.target.valueAsNumber
            if (Number.isInteger(n) && n >= 1 && n <= MISS_LIMIT_MAX && n !== view.missLimit) set(view.passOnMiss, n)
          }}
          onBlur={e => (e.target.value = String(view.missLimit))}
        />
      </label>
    </div>
  )
}

/** Host only, confirmed: clear the score log for a fresh match without leaving the room. */
function ResetScores({ view, send }: { view: View; send: Send }) {
  const [open, setOpen] = useState(false)
  if (view.hostId !== view.me || view.phase === 'play' || !view.history.length) return null
  return (
    <>
      <button className="btn btn-ghost btn-small reset-scores" onClick={() => setOpen(true)}>
        {t('resetScores')}
      </button>
      <Confirm
        open={open}
        title={t('resetConfirmTitle')}
        body={t('resetConfirmBody')}
        action={t('resetConfirmAction')}
        onClose={() => setOpen(false)}
        onConfirm={() => send({ t: 'resetScores' })}
      />
    </>
  )
}

/** Room-wide announcements (scoring changed, scores reset) as a short toast for everyone but the host
 *  who did it. Notices already in the room when you join aren't replayed. */
function useNoticeToast(view: View | null) {
  const seen = useRef<number | null | undefined>(undefined)
  const [shown, setShown] = useState<View['notice']>(null)
  const n = view?.notice ?? null
  useEffect(() => {
    if (!view) return
    if (seen.current === undefined) {
      seen.current = n?.id ?? null
      return
    }
    if (n && n.id !== seen.current) {
      seen.current = n.id
      if (n.by !== view.me) setShown(n)
    }
  }, [view, n])
  useEffect(() => {
    if (!shown) return
    const id = setTimeout(() => setShown(null), 4000)
    return () => clearTimeout(id)
  }, [shown])
  if (!shown || !view) return null
  const who = view.players.find(p => p.id === shown.by)?.name ?? '?'
  return (
    <div className="toast" role="status" key={shown.id}>
      {shown.kind === 'scoring'
        ? t('noticeScoring', { name: who, preset: t(`preset_${shown.preset}` as MsgKey) })
        : shown.kind === 'retract'
          ? t('noticeRetract', { name: who })
          : shown.kind === 'host'
            ? shown.to === view.me
              ? t('noticeHostYou', { name: who })
              : t('noticeHost', { name: who, to: view.players.find(p => p.id === shown.to)?.name ?? '?' })
            : t('noticeReset', { name: who })}
    </div>
  )
}

function Reveal({ view, send, onLeave }: { view: View; send: Send; onLeave: () => void }) {
  const name = (id: string) => view.players.find(p => p.id === id)?.name ?? t('someoneWhoLeft')
  const thisRound = view.history.at(-1)?.points ?? {}
  const rows = Object.keys(view.cards)
    .map(id => ({ p: view.players.find(x => x.id === id), id, card: view.cards[id], place: view.winners.indexOf(id) }))
    .filter(r => r.p)
    .sort((a, b) => (a.place < 0 ? 99 : a.place) - (b.place < 0 ? 99 : b.place))
  return (
    <div className="reveal">
      <h1 className="screen-title">{t('roundOver')}</h1>
      <p className="screen-sub">{view.winners.length ? t('revealSub', { count: view.winners.length }) : t('revealSubNone')}</p>
      <ol className="reveal-list">
        {rows.map(({ p, id, card, place }, i) => (
          <li key={id} className="reveal-row" style={{ '--i': i } as CSSProperties}>
            <span className="reveal-place" aria-label={place >= 0 ? t('placeN', { count: place + 1, ordinal: 1 }) : view.gaveUp.includes(id) ? t('gaveUp') : t('didNotGuess')}>
              {place >= 0 ? <Medal place={place + 1} size="lg" /> : view.gaveUp.includes(id) ? <Icon name="flag" size={18} /> : '–'}
            </span>
            <Avatar a={p!.avatar} size={48} />
            <div className="reveal-text">
              <p className="reveal-name" dir="auto">{p!.name}</p>
              <p className="reveal-char" dir="auto">{card.char?.name ?? t('swapping')}</p>
              {card.by && <p className="reveal-by" dir="auto">{t('pickedBy', { name: name(card.by) })}</p>}
            </div>
            <Thumb src={card.char?.img} size={44} />
            <span className="reveal-points" aria-label={t('pointsN', { count: thisRound[id] ?? 0 })}>+{thisRound[id] ?? 0}</span>
          </li>
        ))}
      </ol>
      <section className="panel">
        <h2 className="panel-title">{t('scores')}</h2>
        <ScoreTable view={view} />
        <ScoringChip view={view} send={send} />
        <TurnRule view={view} send={send} />
        <ResetScores view={view} send={send} />
      </section>
      <div className="actions-row">
        <button className="btn btn-primary btn-block" onClick={() => send({ t: 'rematch' })}>{t('rematch')}</button>
        <button className="btn btn-ghost" onClick={onLeave}>
          <Icon name="leave" size={18} />
          {t('leaveRoom')}
        </button>
      </div>
    </div>
  )
}
