import { memo } from 'react'
import { ACCESSORIES, COLORS, type Accessory, type Avatar as AvatarData } from '../shared/avatar'

// Pixel art. Everything is drawn as text sprites (one letter = one pixel, '.' = empty) onto a small
// grid, then turned into SVG paths, so it stays sharp at any size. Sizes that are multiples of GRID look best.

export const GRID = 28

const INK = '#1A2140'
const PALETTE: Record<string, string> = {
  k: INK, w: '#FFFFFF',
  p: '#FF8FA8', // pink: tongue, inner ears, blush
  y: '#FFC93C', Y: '#D98E12', // gold
  r: '#E8403A', R: '#A81F2C', // red
  u: '#3D63F5', U: '#2440B8', // blue
  b: '#7A5235', B: '#55351F', // brown
  n: '#3A4570', N: '#66729F', // felt
  q: '#FF4F8B', Q: '#B91F5A', // ribbon
  e: '#FFF8D6', // paper
}

/** Mix two #rrggbb colours: t = 0 gives a, 1 gives b. */
function mix(a: string, b: string, t: number) {
  const ch = (s: string, i: number) => parseInt(s.slice(i, i + 2), 16)
  return `#${[1, 3, 5].map(i => Math.round(ch(a, i) + (ch(b, i) - ch(a, i)) * t).toString(16).padStart(2, '0')).join('')}`
}
/** c = the player's colour, h = its highlight, s = its shadow. */
const tones = (c: string) => ({ ...PALETTE, c, h: mix(c, '#FFFFFF', 0.45), s: mix(c, INK, 0.28) })

type Canvas = string[][]
const canvas = (w: number, h: number): Canvas => Array.from({ length: h }, () => Array<string>(w).fill('.'))

/** Draw a sprite. With `outline`, every empty pixel touching it (not diagonally) becomes ink first. */
function stamp(cv: Canvas, rows: string[], x: number, y: number, outline = true) {
  const put = (px: number, py: number, v: string) => {
    if (cv[py]?.[px] !== undefined) cv[py][px] = v
  }
  const each = (f: (px: number, py: number, v: string) => void) =>
    rows.forEach((row, j) => [...row].forEach((v, i) => v !== '.' && f(x + i, y + j, v)))
  if (outline) each((px, py) => [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(([dx, dy]) => put(px + dx, py + dy, 'k')))
  each(put)
}
/** A sprite and its mirror image on the other side of the head. */
function pair(cv: Canvas, rows: string[], x: number, y: number, outline = true) {
  stamp(cv, rows, x, y, outline)
  stamp(cv, rows.map(r => [...r].reverse().join('')), GRID - x - rows[0].length, y, outline)
}

function paths(cv: Canvas) {
  const out: Record<string, string> = {}
  cv.forEach((row, y) => {
    for (let x = 0; x < row.length; ) {
      let end = x + 1
      while (row[end] === row[x]) end++
      if (row[x] !== '.') out[row[x]] = `${out[row[x]] ?? ''}M${x} ${y}h${end - x}v1h${x - end}z`
      x = end
    }
  })
  return Object.entries(out)
}

// ---------- bodies ----------

const row = (half: number) => 'c'.repeat(half * 2)
const BODIES: { top: number; half: number; rows: string[] }[] = [
  { top: 9, half: 9, rows: [4, 6, 7, 8, 8, 9, 9, 9, 9, 9, 9, 9, 9, 8, 8, 7, 6, 4].map(row) }, // ball
  { top: 10, half: 9, rows: [6, 8, 8, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 8, 8, 6].map(row) }, // block
  { top: 7, half: 8, rows: [3, 5, 6, 6, 7, 7, 7, 8, 8, 8, 8, 8, 8, 8, 8, 7, 7, 6, 5, 3].map(row) }, // egg
  { top: 8, half: 9, rows: [...[4, 6, 7, 8, 8, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9].map(row), 'cccc..cccccc..cccc', '.cc....cccc....cc.'] }, // ghost
]

/** Lit from the top left: a shadow band hugs the right and bottom edges, with a glint on the forehead. */
function shaded({ rows }: (typeof BODIES)[number]): string[] {
  const g = rows.map(r => {
    const pad = (18 - r.length) / 2
    return [...'.'.repeat(pad) + r + '.'.repeat(pad)]
  })
  const solid = (x: number, y: number) => (g[y]?.[x] ?? '.') !== '.'
  return g.map((r, y) =>
    r.map((v, x) => {
      if (v === '.') return v
      if (!solid(x + 2, y) || !solid(x + 1, y + 2)) return 's'
      const left = r.indexOf('c')
      return (y === 2 && x >= left + 1 && x <= left + 3) || (y > 2 && y < 5 && x === left + 1) ? 'h' : v
    }).join(''),
  )
}

// ---------- faces ----------

const EYES = [
  ['..............', '...kw....kw...', '...kk....kk...', '...kk....kk...'],
  ['...ww....ww...', '..wwww..wwww..', '..wkkw..wkkw..', '..wkkw..wkkw..', '...ww....ww...'],
  ['..............', '..............', '..k..k..k..k..', '...kk....kk...'], // sleepy
  ['..............', '...kk....kk...', '..k..k..k..k..'], // happy
  ['..............', '...kw....kk...', '...kk...k..k..', '...kk.........'], // wink
  ['..............', '..kkkk..kkkk..', '..wwkk..wwkk..', '..wwkk..wwkk..'], // side-eye
]
const MOUTHS = [
  ['..k....k..', '...kkkk...'],
  ['..kkkkkk..', '..kwwwwk..', '...kppk...'], // grin
  ['....kk....', '...kppk...', '....kk....'], // o
  ['..........', '..kkkkkk..'], // flat
  ['..k....k..', '...kkkk...', '.....pp...', '.....pp...'], // tongue
  ['.k..kk..k.', '..kk..kk..'], // cat
]

// ---------- cosmetics ----------

const EXTRAS: Record<Accessory, string[]> = {
  bunny: ['.cc.', 'ccpc', 'cppc', 'cppc', 'cppc', 'cppc', 'cppc', 'cppc', 'cppc'],
  cat: ['c.....', 'cc....', 'cpc...', 'cppc..', 'cpppc.', 'cppppc'],
  horns: ['r....', 'rr...', 'rrr..', '.rrrr', '..rRR'],
  antennae: ['wyy', 'yyy', 'yyY'],
  puppy: ['..bbb', '.bbbb', 'bbbbb', 'bbbbB', 'bbbB.', 'bbbB.', 'bbBB.', '.BB..'],
  blush: ['ppp', '.pp'],
  glasses: ['..kkkk..kkkk..', '.kw...kkw...k.', '.k....kk....k.', 'kk....kk....kk', '.k....kk....k.', '.k....kk....k.', '..kkkk..kkkk..'],
  shades: ['kkkkkkkkkkkkkk', '.kwwkkkkwwkkk.', '.kkwwkkkkwwkk.', '.kkkkk..kkkkk.', '..kkk....kkk..'],
  mustache: ['b..bbbb..b', 'bbbbbbbbbb', '.BBB..BBB.'],
  halo: ['..wyyyyyyy..', 'yy........yY', '..yyyyyyYY..'],
  partyhat: ['....rr....', '....rR....', '....uU....', '...uuuU...', '...yyyY...', '..uuuuUU..', '..uuuuUU..', '.yyyyyyYY.', '.uuuuuuUU.'],
  tophat: ['..nNnnnnnnnn..', '..nNnnnnnnnn..', '..nNnnnnnnnn..', '..nNnnnnnnnn..', '..rrrrrrrrRR..', 'nNNnnnnnnnnnnn'],
  crown: ['y....yy....Y', 'yy..wyyy..yY', 'wyyyyyyyyyyY', 'yyryyuuyyryY', 'YYYYYYYYYYYY'],
  bow: ['qq...qq', 'qqqQqqq', 'qqqQqqQ', 'qQ...QQ'],
}

export function drawAvatar([, body, eyes, mouth, mask]: AvatarData): Canvas {
  const cv = canvas(GRID, GRID)
  const has = (x: Accessory) => (mask & (1 << ACCESSORIES.indexOf(x))) !== 0
  const shape = BODIES[body] ?? BODIES[0]
  const { top, half } = shape
  const above = (n: number) => Math.max(1, top - n) // tall things sink into the head rather than leave the grid

  // Behind the head, which overlaps their base.
  if (has('bunny')) pair(cv, EXTRAS.bunny, 8, above(7))
  if (has('cat')) pair(cv, EXTRAS.cat, 14 - half, top - 3)
  if (has('horns')) pair(cv, EXTRAS.horns, 6, top - 3)
  if (has('antennae')) {
    pair(cv, ['k...', '.k..', '.k..', '..k.', '..k.'], 9, top - 4, false)
    pair(cv, EXTRAS.antennae, 7, above(7))
  }
  stamp(cv, shaded(shape), 5, top)
  if (!has('shades')) stamp(cv, EYES[eyes] ?? EYES[0], 7, 14, false)
  stamp(cv, MOUTHS[mouth] ?? MOUTHS[0], 9, 20, false)

  // Worn on the head and face.
  if (has('puppy')) pair(cv, EXTRAS.puppy, 12 - half, top + 2)
  if (has('blush')) pair(cv, EXTRAS.blush, 7, 19, false)
  if (has('glasses')) stamp(cv, EXTRAS.glasses, 7, 13, false)
  if (has('shades')) stamp(cv, EXTRAS.shades, 7, 14, false)
  if (has('mustache')) stamp(cv, EXTRAS.mustache, 9, 18, false)
  if (has('halo')) stamp(cv, EXTRAS.halo, 8, above(6))
  if (has('partyhat')) stamp(cv, EXTRAS.partyhat, 9, above(8))
  if (has('tophat')) stamp(cv, EXTRAS.tophat, 7, above(5))
  if (has('crown')) stamp(cv, EXTRAS.crown, 8, above(4))
  if (has('bow')) stamp(cv, EXTRAS.bow, 7 + half, top - 1)
  return cv
}

/** `face` crops to the eyes and mouth, for the face pickers. */
export const Avatar = memo(function Avatar({ a, size = 56, label, className, face }: { a: AvatarData; size?: number; label?: string; className?: string; face?: boolean }) {
  const fill = tones(COLORS[a[0]] ?? COLORS[0]) as Record<string, string>
  return (
    <svg
      className={className}
      viewBox={face ? '6 13 16 12' : `0 0 ${GRID} ${GRID}`}
      width={size}
      height={face ? (size * 12) / 16 : size}
      shapeRendering="crispEdges"
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      {paths(drawAvatar(a)).map(([k, d]) => <path key={k} d={d} fill={fill[k]} />)}
    </svg>
  )
})

// ---------- small props in the same style ----------

// The finger stands at the hand's edge with the thumb folded across: anywhere nearer the middle reads as a rude gesture.
const HAND = [
  'hcc........',
  'hcc........',
  'hcc........',
  'hcc........',
  'hcckcc.....',
  'hcckcckcc..',
  'hcckcckcckc',
  'hcckcckcckc',
  'hckkkkkcccs',
  'hkccccckccs',
  'cckkkkkccss',
  '.cccccccss.',
  '..cccccss..',
]
const NOTEPAD = [
  '.k..k..k..k...',
  'rkrrkrrkrrk...',
  'rrrrrrrrrrR...',
  'eeeeeeeeeee.qq',
  'eeeeeeeeeeeyyq',
  'elllllleeeyyY.',
  'eeeeeeeeeyyY..',
  'ellllleeyyYe..',
  'eeeeeeewyYee..',
  'ellllleknwee..',
  'eeeeeeeeeee...',
  'eeeeeeeeeee...',
]

function Sprite({ rows, color, height, className }: { rows: string[]; color?: string; height: number; className?: string }) {
  const w = rows[0].length + 2
  const h = rows.length + 2
  const cv = canvas(w, h)
  stamp(cv, rows, 1, 1)
  const fill = tones(color ?? INK) as Record<string, string>
  return (
    <svg className={className} width={(height * w) / h} height={height} viewBox={`0 0 ${w} ${h}`} shapeRendering="crispEdges" aria-hidden="true">
      {paths(cv).map(([k, d]) => <path key={k} d={d} fill={fill[k]} />)}
    </svg>
  )
}

/** A pointing-up hand (☝) in the player's own colour: "I know who I am!" */
export const Hand = (p: { color: string; className?: string }) => <Sprite rows={HAND} height={28} {...p} />

/** Ruled lines go dark once something is written. */
export const NotepadSprite = ({ filled }: { filled: boolean }) => (
  <Sprite height={30} rows={NOTEPAD.map(r => r.replace(/l/g, filled ? 'k' : 'e'))} />
)
