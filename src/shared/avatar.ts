// Avatar = 5 small ints: [color, body, eyes, mouth, accessory bitmask]. Never an image.
export type Avatar = [number, number, number, number, number]

export const COLORS = [
  '#FF6B4A', // tomato
  '#FF9F1C', // tangerine
  '#FFD23F', // sunflower
  '#9BD34D', // lime
  '#3CCB9A', // mint
  '#21B5C9', // teal
  '#5AA9FF', // sky
  '#3D63F5', // cobalt
  '#FF7EB6', // bubblegum
  '#A6764F', // cocoa
  '#8A96A8', // slate
] as const
export const BODIES = 4
export const EYES = 6
export const MOUTHS = 6
// Order matters: it is the bit index stored in the mask.
export const ACCESSORIES = [
  'halo', 'horns', 'bunny', 'puppy', 'cat', 'antennae', 'partyhat',
  'tophat', 'crown', 'bow', 'glasses', 'shades', 'mustache', 'blush',
] as const
export type Accessory = (typeof ACCESSORIES)[number]

export function isAvatar(a: unknown): a is Avatar {
  if (!Array.isArray(a) || a.length !== 5 || !a.every(n => Number.isInteger(n) && n >= 0)) return false
  return a[0] < COLORS.length && a[1] < BODIES && a[2] < EYES && a[3] < MOUTHS && a[4] < 2 ** ACCESSORIES.length
}

export function randomAvatar(): Avatar {
  const r = (n: number) => Math.floor(Math.random() * n)
  // Up to two random accessories keeps random results readable.
  let mask = 0
  for (let i = r(3); i > 0; i--) mask |= 1 << r(ACCESSORIES.length)
  return [r(COLORS.length), r(BODIES), r(EYES), r(MOUTHS), mask]
}
