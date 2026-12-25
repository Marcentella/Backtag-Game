import { type ReactNode, useEffect, useRef, useState } from 'react'
import type { CardView, Character } from '../shared/game'
import { muteStore, play, setMuted, t } from './lib'

// ---------- icons: drawn for this app, not from an icon library ----------
// Solid, chunky shapes in the same ink as the name tags; a heavy stroke only where a line reads better.
// `f` is filled (even-odd, so inner shapes punch holes), `s` is stroked.

/** A circle as path data, for punching holes (dice pips, door knob). */
const dot = (x: number, y: number, r: number) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0z`
const SPEAKER = 'M3 9.8A1.8 1.8 0 0 1 4.8 8h2.4l4.3-3.6a1 1 0 0 1 1.6.8v13.6a1 1 0 0 1-1.6.8L7.2 16H4.8A1.8 1.8 0 0 1 3 14.2z'

const ICONS: Record<string, { f?: string; s?: string; w?: number }> = {
  sound: { f: SPEAKER, s: 'M16.4 9a4.2 4.2 0 0 1 0 6 M19.2 6.4a7.8 7.8 0 0 1 0 11.2' },
  mute: { f: SPEAKER, s: 'M16.5 9.5l5 5 M21.5 9.5l-5 5' },
  // An open eye with a pupil; a closed one with lashes.
  eye: { f: `M12 4.5c5 0 8.8 3.6 10.3 7.5-1.5 3.9-5.3 7.5-10.3 7.5S3.2 15.9 1.7 12C3.2 8.1 7 4.5 12 4.5z ${dot(12, 12, 4.6)} ${dot(12, 12, 2.4)}` },
  eyeOff: { s: 'M2.5 9.5c2.3 3.6 5.6 5.5 9.5 5.5s7.2-1.9 9.5-5.5 M12 15v4 M6 13.6l-2 3.4 M18 13.6l2 3.4', w: 2.8 },
  dice: {
    f: `M6.5 3h11A3.5 3.5 0 0 1 21 6.5v11a3.5 3.5 0 0 1-3.5 3.5h-11A3.5 3.5 0 0 1 3 17.5v-11A3.5 3.5 0 0 1 6.5 3z ${[
      [8, 8], [16, 8], [12, 12], [8, 16], [16, 16],
    ].map(([x, y]) => dot(x, y, 1.7)).join(' ')}`,
  },
  share: { f: 'M12 2.2l5.2 5.6h-3.3v6.4h-3.8V7.8H6.8z', s: 'M5 12.5v5.5a2.5 2.5 0 0 0 2.5 2.5h9a2.5 2.5 0 0 0 2.5-2.5v-5.5' },
  close: { s: 'M6.5 6.5l11 11 M17.5 6.5l-11 11', w: 3 },
  check: { s: 'M5 12.8l4.3 4.3L19 7.4', w: 3.2 },
  leave: {
    f: `M4.5 3h8A1.5 1.5 0 0 1 14 4.5v15a1.5 1.5 0 0 1-1.5 1.5h-8A1.5 1.5 0 0 1 3 19.5v-15A1.5 1.5 0 0 1 4.5 3z ${dot(11, 12, 1.2)}`,
    s: 'M16.8 12h4.6 M19.2 9.4l2.6 2.6-2.6 2.6',
  },
  qr: { f: 'M3 3h7v7H3z M5.3 5.3v2.4h2.4V5.3z M14 3h7v7h-7z M16.3 5.3v2.4h2.4V5.3z M3 14h7v7H3z M5.3 16.3v2.4h2.4v-2.4z M14 14h3v3h-3z M18 18h3v3h-3z M18 14h3v2.6h-3z M14 18h2.6v3H14z' },
  next: { f: 'M3.5 9.5h9V5.8a.8.8 0 0 1 1.3-.6l6.9 6.2a.8.8 0 0 1 0 1.2l-6.9 6.2a.8.8 0 0 1-1.3-.6v-3.7h-9a1 1 0 0 1-1-1v-3a1 1 0 0 1 1-1z' },
  copy: { f: 'M10 8h9a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2z', s: 'M5 15.5V6a2 2 0 0 1 2-2h9.5', w: 2.4 },
  image: {
    f: `M5 3.5h14A2.5 2.5 0 0 1 21.5 6v12a2.5 2.5 0 0 1-2.5 2.5H5A2.5 2.5 0 0 1 2.5 18V6A2.5 2.5 0 0 1 5 3.5z M5.2 6.2v8.6l3.6-3.6a1 1 0 0 1 1.4 0l3.3 3.3 1.9-1.9a1 1 0 0 1 1.4 0l2.4 2.4V6.2z ${dot(15.5, 9.3, 1.6)}`,
  },
  link: { s: 'M9.5 8.3H6.2a3.7 3.7 0 0 0 0 7.4h3.3 M14.5 8.3h3.3a3.7 3.7 0 0 1 0 7.4h-3.3 M8.6 12h6.8', w: 2.8 },
  trophy: {
    f: 'M7 3h10v6.5a5 5 0 0 1-10 0z M10.6 15.2h2.8v2.6h-2.8z M7.8 18.6h8.4a1.3 1.3 0 0 1 1.3 1.3V21h-11v-1.1a1.3 1.3 0 0 1 1.3-1.3z',
    s: 'M7 5.2H5.2a2.2 2.2 0 0 0 0 4.4h2.2 M17 5.2h1.8a2.2 2.2 0 0 1 0 4.4h-2.2',
    w: 2.2,
  },
  flag: { f: 'M7 3.5h11.2a.8.8 0 0 1 .6 1.3L16.4 8.5l2.4 3.7a.8.8 0 0 1-.6 1.3H7z', s: 'M6 3v18', w: 2.6 },
  // Three separate pieces (eraser, body, tip) with gaps between them.
  pencil: { f: 'M15.6 2.9a2 2 0 0 1 2.8 0l2.7 2.7a2 2 0 0 1 0 2.8l-.8.8-5.5-5.5z M14 4.8l5.2 5.2-9.6 9.6-5.2-5.2z M3.4 15.9l4.7 4.7-5.5.8z' },
}
export type IconName = 'eye' | 'eyeOff' | 'sound' | 'mute' | 'dice' | 'share' | 'close' | 'check' | 'leave' | 'qr' | 'next' | 'copy' | 'image' | 'link' | 'pencil' | 'trophy' | 'flag'

export function Icon({ name, size = 22 }: { name: IconName; size?: number }) {
  const { f, s, w = 2.6 } = ICONS[name]
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      {f && <path d={f} fill="currentColor" fillRule="evenodd" />}
      {s && <path d={s} fill="none" stroke="currentColor" strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" />}
    </svg>
  )
}

export function MuteToggle() {
  const muted = muteStore.use()
  return (
    <button
      className="icon-btn"
      aria-pressed={muted}
      aria-label={muted ? t('soundOff') : t('soundOn')}
      title={muted ? t('soundOff') : t('soundOn')}
      onClick={() => {
        setMuted(!muted)
        if (muted) play('tap')
      }}
    >
      <Icon name={muted ? 'mute' : 'sound'} />
    </button>
  )
}

// ---------- the name tag sticker ----------

/** A hotlinked picture (Wikimedia, Fandom…). Fails quietly to text-only: the game never depends on images. */
export function Thumb({ src, size }: { src?: string; size: number }) {
  // 0 = sharp size, 1 = Wikipedia's original 60px thumbnail, 2 = give up and show text only.
  const [attempt, setAttempt] = useState(0)
  useEffect(() => setAttempt(0), [src])
  if (!src || attempt > 1) return null
  return (
    <img
      className="thumb"
      src={attempt === 0 ? src : src.replace(/\/\d+px-/, '/60px-')}
      width={size}
      height={size}
      alt=""
      loading="lazy"
      decoding="async"
      referrerPolicy="strict-origin" // just our domain, never the room path; Fandom refuses images with no referrer at all
      onError={() => setAttempt(a => a + 1)}
    />
  )
}

/** `onRename` (picker preview only) adds a pencil that turns the name into a text field. */
export function Tag({ card, size = 'sm', mine, onRename }: { card?: CardView | { char: Character }; size?: 'sm' | 'lg'; mine?: boolean; onRename?: (name: string) => void }) {
  const v = card as CardView | undefined
  const state = !v ? 'empty' : v.hidden ? 'hidden' : v.swapping ? 'swapping' : 'shown'
  const [editing, setEditing] = useState(false)
  const canEdit = !!onRename && state === 'shown'
  return (
    <div className="tag" data-size={size} data-state={state} data-mine={mine || undefined}>
      <div className="tag-band">{mine ? t('tagBandYou') : t('tagBand')}</div>
      <div className="tag-body">
        {state === 'hidden' && <span className="tag-q" role="img" aria-label={mine ? t('hiddenCharacter') : t('hiddenOther')}>?</span>}
        {state === 'swapping' && <span className="tag-swap">{t('swapping')}</span>}
        {state === 'shown' && v?.char && (
          <>
            <Thumb src={v.char.img} size={size === 'lg' ? 96 : 36} />
            {canEdit && editing ? (
              <input
                className="tag-name tag-name-input"
                dir="auto"
                autoFocus
                value={v.char.name}
                maxLength={120}
                enterKeyHint="done"
                aria-label={t('editName')}
                onFocus={e => e.currentTarget.select()}
                onChange={e => onRename!(e.target.value)}
                onBlur={() => setEditing(false)}
                onKeyDown={e => {
                  if (e.key === 'Enter' || e.key === 'Escape') {
                    e.preventDefault() // Enter here must not submit the pick
                    setEditing(false)
                  }
                }}
              />
            ) : (
              <span className="tag-name" dir="auto">{v.char.name}</span>
            )}
          </>
        )}
        {canEdit && !editing && (
          <button type="button" className="tag-edit" aria-label={t('editName')} title={t('editName')} onClick={() => setEditing(true)}>
            <Icon name="pencil" size={18} />
          </button>
        )}
      </div>
    </div>
  )
}

// ---------- sheet: native <dialog> for focus trap, Esc and inert background for free ----------

/** `persistent`: no close button, Esc and backdrop do nothing (the player must act). */
export function Sheet({ open, onClose, children, label, wide, persistent }: { open: boolean; onClose: () => void; children: ReactNode; label: string; wide?: boolean; persistent?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) d.showModal()
    else if (!open && d.open) d.close()
  }, [open])
  return (
    <dialog
      ref={ref}
      className="sheet"
      data-wide={wide || undefined}
      aria-label={label}
      onClose={onClose}
      onCancel={e => persistent && e.preventDefault()}
      onClick={e => !persistent && e.target === e.currentTarget && onClose()}
    >
      {open && (
        <div className="sheet-inner">
          {children}
          {/* Last in DOM order so the dialog's initial focus lands on the content, not on Close. */}
          {!persistent && (
            <button className="icon-btn sheet-close" onClick={onClose} aria-label={t('close')}>
              <Icon name="close" />
            </button>
          )}
        </div>
      )}
    </dialog>
  )
}

/** Celebration burst: little name-tag confetti, WAAPI so it never touches React state. */
export function burst(from: HTMLElement | null) {
  if (!from || matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const r = from.getBoundingClientRect()
  const colors = ['#EE3B3B', '#FFD23F', '#3D63F5', '#3CCB9A', '#FF7EB6', '#FF9F1C']
  for (let i = 0; i < 28; i++) {
    const el = document.createElement('i')
    el.className = 'confetti'
    el.style.background = colors[i % colors.length]
    el.style.left = `${r.left + r.width / 2}px`
    el.style.top = `${r.top + r.height / 2}px`
    document.body.appendChild(el)
    const a = (Math.PI * 2 * i) / 28 + Math.random() * 0.4
    const d = 80 + Math.random() * 120
    const x = Math.cos(a) * d
    const y = Math.sin(a) * d - 40
    el.animate(
      [
        { transform: 'translate(-50%,-50%) rotate(0) scale(.6)', opacity: 1 },
        { transform: `translate(calc(-50% + ${x}px), calc(-50% + ${y}px)) rotate(${Math.random() * 540 - 270}deg) scale(1)`, opacity: 1, offset: 0.6 },
        { transform: `translate(calc(-50% + ${x * 1.1}px), calc(-50% + ${y + 90}px)) rotate(${Math.random() * 720}deg) scale(.9)`, opacity: 0 },
      ],
      { duration: 1100 + Math.random() * 500, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' },
    ).onfinish = () => el.remove()
  }
}
