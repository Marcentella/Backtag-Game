import { memo } from 'react'
import { ACCESSORIES, COLORS, type Accessory, type Avatar as AvatarData } from '../shared/avatar'

const INK = '#1A2140'
const PINK = '#FF8FA8'
const GOLD = '#FFC93C'

// Where the top of the head sits for each body, so hats and ears land on it.
const HEAD_TOP = [33, 36, 25, 30]
const HEAD_HALF = [36, 36, 31, 35] // half-width at ear height

function Body({ kind, color }: { kind: number; color: string }) {
  const shade = 'rgba(26,33,64,.13)'
  switch (kind) {
    case 1:
      return (
        <g>
          <rect x="23" y="36" width="74" height="72" rx="28" fill={color} />
          <path d="M23 80 v0 a28 28 0 0 0 28 28 h18 a28 28 0 0 0 28-28 v-4 c-10 14 -64 14 -74 0z" fill={shade} />
        </g>
      )
    case 2:
      return (
        <g>
          <ellipse cx="60" cy="68" rx="31" ry="43" fill={color} />
          <path d="M29.6 76 a31 43 0 0 0 60.8 0 c-12 16 -48.8 16 -60.8 0z" fill={shade} />
        </g>
      )
    case 3:
      return (
        <g>
          <path d="M25 66 a35 36 0 0 1 70 0 v38 l-8.75-7 -8.75 7 -8.75-7 -8.75 7 -8.75-7 -8.75 7 -8.75-7 -8.75 7z" fill={color} />
          <path d="M25 92 c12 8 58 8 70 0 v12 l-8.75-7 -8.75 7 -8.75-7 -8.75 7 -8.75-7 -8.75 7 -8.75-7 -8.75 7z" fill={shade} />
        </g>
      )
    default:
      return (
        <g>
          <circle cx="60" cy="70" r="37" fill={color} />
          <path d="M23.4 74 a37 37 0 0 0 73.2 0 c-14 16 -59.2 16 -73.2 0z" fill={shade} />
        </g>
      )
  }
}

function Eyes({ kind }: { kind: number }) {
  const L = 47
  const R = 73
  const Y = 64
  const s = { stroke: INK, strokeWidth: 3.6, strokeLinecap: 'round' as const, fill: 'none' }
  switch (kind) {
    case 1:
      return (
        <g>
          {[L, R].map(x => (
            <g key={x}>
              <circle cx={x} cy={Y} r="9" fill="#fff" />
              <circle cx={x + 1} cy={Y + 2} r="4.6" fill={INK} />
              <circle cx={x + 2.6} cy={Y} r="1.5" fill="#fff" />
            </g>
          ))}
        </g>
      )
    case 2: // sleepy
      return (
        <g {...s}>
          <path d={`M${L - 6} ${Y} q6 5 12 0`} />
          <path d={`M${R - 6} ${Y} q6 5 12 0`} />
        </g>
      )
    case 3: // happy
      return (
        <g {...s}>
          <path d={`M${L - 6} ${Y + 2} q6 -8 12 0`} />
          <path d={`M${R - 6} ${Y + 2} q6 -8 12 0`} />
        </g>
      )
    case 4: // wink
      return (
        <g>
          <circle cx={L} cy={Y} r="4.8" fill={INK} />
          <path d={`M${R - 6} ${Y + 1} q6 -7 12 0`} {...s} />
        </g>
      )
    case 5: // side-eye
      return (
        <g>
          {[L, R].map(x => (
            <g key={x}>
              <ellipse cx={x} cy={Y} rx="8.5" ry="7" fill="#fff" />
              <circle cx={x + 4} cy={Y + 1} r="3.8" fill={INK} />
            </g>
          ))}
          <path d={`M${L - 8} ${Y - 10} l13 2 M${R - 5} ${Y - 8} l13 -2`} {...s} strokeWidth={3} />
        </g>
      )
    default:
      return (
        <g fill={INK}>
          <circle cx={L} cy={Y} r="5" />
          <circle cx={R} cy={Y} r="5" />
        </g>
      )
  }
}

function Mouth({ kind }: { kind: number }) {
  const s = { stroke: INK, strokeWidth: 3.6, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, fill: 'none' }
  switch (kind) {
    case 1: // grin
      return (
        <g>
          <path d="M48 79 h24 a12 12 0 0 1 -24 0z" fill={INK} />
          <path d="M53 86.5 a7 5 0 0 1 14 0 a12 12 0 0 1 -14 0z" fill={PINK} />
        </g>
      )
    case 2: // o
      return <ellipse cx="60" cy="84" rx="5" ry="6" fill={INK} />
    case 3: // flat
      return <path d="M52 83 h16" {...s} />
    case 4: // tongue
      return (
        <g>
          <path d="M60 85 v4 a5 5 0 0 0 10 0 v-6z" fill={PINK} stroke={INK} strokeWidth="2.4" />
          <path d="M49 80 q11 9 22 0" {...s} />
        </g>
      )
    case 5: // cat
      return <path d="M50 81 q5 6 10 0 q5 6 10 0" {...s} />
    default:
      return <path d="M50 80 q10 9 20 0" {...s} />
  }
}

/** Ears, horns: drawn before the body so the head overlaps their base. */
function Behind({ has, body, color }: { has: (a: Accessory) => boolean; body: number; color: string }) {
  const top = HEAD_TOP[body]
  const half = HEAD_HALF[body]
  return (
    <g>
      {has('bunny') && (
        <g>
          {[-1, 1].map(d => (
            <g key={d} transform={`rotate(${d * 10} ${60 + d * 15} ${top + 10})`}>
              <ellipse cx={60 + d * 15} cy={top - 14} rx="9.5" ry="24" fill={color} />
              <ellipse cx={60 + d * 15} cy={top - 12} rx="4.5" ry="17" fill={PINK} />
            </g>
          ))}
        </g>
      )}
      {has('cat') && (
        <g strokeLinejoin="round">
          <path d={`M${60 - half + 4} ${top + 16} L${60 - half + 6} ${top - 10} L${60 - 8} ${top + 4}z`} fill={color} stroke={color} strokeWidth="5" />
          <path d={`M${60 + half - 4} ${top + 16} L${60 + half - 6} ${top - 10} L${60 + 8} ${top + 4}z`} fill={color} stroke={color} strokeWidth="5" />
          <path d={`M${60 - half + 9} ${top + 9} L${60 - half + 9} ${top - 3} L${60 - 13} ${top + 5}z`} fill={PINK} />
          <path d={`M${60 + half - 9} ${top + 9} L${60 + half - 9} ${top - 3} L${60 + 13} ${top + 5}z`} fill={PINK} />
        </g>
      )}
      {has('horns') && (
        <g fill="#E8403A">
          <path d={`M${60 - 20} ${top + 9} q-12 -8 -10 -24 q8 10 20 14z`} />
          <path d={`M${60 + 20} ${top + 9} q12 -8 10 -24 q-8 10 -20 14z`} />
        </g>
      )}
      {has('antennae') && (
        <g stroke={INK} strokeWidth="3" strokeLinecap="round" fill="none">
          <path d={`M54 ${top + 4} q-6 -14 -14 -20`} />
          <path d={`M66 ${top + 4} q6 -14 14 -20`} />
          <circle cx="40" cy={top - 17} r="5" fill={GOLD} stroke="none" />
          <circle cx="80" cy={top - 17} r="5" fill={GOLD} stroke="none" />
        </g>
      )}
    </g>
  )
}

/** Things worn on or over the head and face. */
function Front({ has, body }: { has: (a: Accessory) => boolean; body: number }) {
  const top = HEAD_TOP[body]
  const half = HEAD_HALF[body]
  return (
    <g>
      {has('puppy') && (
        <g fill="#7A5235">
          <path d={`M${60 - half + 6} ${top + 8} q-14 6 -12 30 q2 8 9 4 q6 -14 12 -28z`} />
          <path d={`M${60 + half - 6} ${top + 8} q14 6 12 30 q-2 8 -9 4 q-6 -14 -12 -28z`} />
        </g>
      )}
      {has('blush') && (
        <g fill={PINK} opacity=".75">
          <ellipse cx="38" cy="76" rx="6.5" ry="4" />
          <ellipse cx="82" cy="76" rx="6.5" ry="4" />
        </g>
      )}
      {has('glasses') && (
        <g fill="rgba(255,255,255,.25)" stroke={INK} strokeWidth="3">
          <circle cx="47" cy="64" r="11" />
          <circle cx="73" cy="64" r="11" />
          <path d="M58 63 q2 -2 4 0" fill="none" />
        </g>
      )}
      {has('shades') && (
        <g fill={INK}>
          <path d="M34 58 h22 a2 2 0 0 1 2 2 q0 12 -12 12 q-12 0 -12 -12z" />
          <path d="M62 58 h22 a2 2 0 0 1 2 2 q0 12 -12 12 q-12 0 -12 -12z" />
          <rect x="54" y="58" width="12" height="3" />
          <path d="M39 61 l5 0" stroke="#fff" strokeWidth="2" strokeLinecap="round" opacity=".7" />
        </g>
      )}
      {has('mustache') && <path d="M60 77 c-4 -5 -14 -6 -20 2 c8 -2 12 4 20 1 c8 3 12 -3 20 -1 c-6 -8 -16 -7 -20 -2z" fill="#5A3A24" />}
      {has('halo') && <ellipse cx="60" cy={top - 11} rx="21" ry="6" fill="none" stroke={GOLD} strokeWidth="4.5" />}
      {has('partyhat') && (
        <g>
          <path d={`M44 ${top + 6} L60 ${top - 30} L76 ${top + 6}z`} fill="#3D63F5" />
          <path d={`M50.5 ${top - 8} L69.5 ${top - 8} L72.5 ${top - 1} L47.5 ${top - 1}z M55.5 ${top - 19} L64.5 ${top - 19} L66.5 ${top - 14} L53.5 ${top - 14}z`} fill={GOLD} />
          <circle cx="60" cy={top - 31} r="5" fill="#FF6B4A" />
        </g>
      )}
      {has('tophat') && (
        <g>
          <rect x="35" y={top - 2} width="50" height="7" rx="3.5" fill={INK} />
          <rect x="43" y={top - 30} width="34" height="30" rx="3" fill={INK} />
          <rect x="43" y={top - 9} width="34" height="5" fill="#E8403A" />
        </g>
      )}
      {has('crown') && (
        <path d={`M42 ${top + 4} L40 ${top - 16} L50 ${top - 6} L60 ${top - 20} L70 ${top - 6} L80 ${top - 16} L78 ${top + 4}z`} fill={GOLD} stroke="#E0A419" strokeWidth="2" strokeLinejoin="round" />
      )}
      {has('bow') && (
        <g transform={`translate(${60 + half - 14} ${top + 4}) rotate(18)`}>
          <path d="M0 0 L-14 -9 Q-17 0 -14 9z M0 0 L14 -9 Q17 0 14 9z" fill="#FF4F8B" />
          <circle r="4.5" fill="#E8336F" />
        </g>
      )}
    </g>
  )
}

/** `face` crops to the eyes and mouth, for the face pickers. */
export const Avatar = memo(function Avatar({ a, size = 64, label, className, face }: { a: AvatarData; size?: number; label?: string; className?: string; face?: boolean }) {
  const [c, body, eyes, mouth, mask] = a
  const color = COLORS[c] ?? COLORS[0]
  const has = (x: Accessory) => (mask & (1 << ACCESSORIES.indexOf(x))) !== 0
  return (
    <svg
      className={className}
      viewBox={face ? '26 46 68 50' : '0 -8 120 124'}
      width={size}
      height={face ? Math.round((size * 50) / 68) : size}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      <Behind has={has} body={body} color={color} />
      <Body kind={body} color={color} />
      <Eyes kind={eyes} />
      <Mouth kind={mouth} />
      <Front has={has} body={body} />
    </svg>
  )
})
