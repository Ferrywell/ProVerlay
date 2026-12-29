/**
 * The brand of a project: colours, font and files that are chosen once and
 * that widgets follow. No DOM access.
 *
 * - Colours: a widget with an empty colour already uses the brand colour (CSS
 *   fallback in the *_COLORS lists); a colour of its own is an exception.
 * - Files and fonts: a widget follows the brand when the field holds BRAND.
 *   An empty field means "none", so older projects look exactly as before.
 */
import { COUNTDOWN_CARD_COLORS } from './countdown-card.js'
import { BACKGROUND_FIELDS, BRAND, FULL_SCREEN_TYPES, TITLE_COLORS } from './full-screen.js'
import { INFO_BAR_COLORS } from './info-bar.js'
import { BOARD_COLORS } from './programme-board.js'
import { RESULTS_COLORS } from './results.js'
import { UP_NEXT_COLORS } from './up-next.js'

export { BRAND }

export const BRAND_COLORS = Object.freeze({
  primary: 'Main',
  secondary: 'Clock and labels',
  secondary2: 'Clock, second color',
  text: 'Text'
})

export const BRAND_FILES = Object.freeze({
  logo: 'Logo on white',
  logoOnBrand: 'Logo on the background',
  backgroundIn: 'Background: entrance',
  background: 'Background: loop',
  backgroundOut: 'Background: exit'
})

const COLORS_OF = {
  infoBar: INFO_BAR_COLORS,
  upNext: UP_NEXT_COLORS,
  programmeBoard: BOARD_COLORS,
  results: RESULTS_COLORS,
  streamCountdown: COUNTDOWN_CARD_COLORS,
  titleCard: TITLE_COLORS
}

/** Widget colours that follow the brand: key → brand colour. */
export function colorSlots(type) {
  const slots = {}
  for (const [key, { fallback }] of Object.entries(COLORS_OF[type] || {})) {
    const name = key === 'clock2' ? 'secondary2' : fallback.match(/^var\(--(\w+)\)$/)?.[1]
    if (name) slots[key] = name
  }
  return slots
}

/** Widget files that can follow the brand: field → brand file. */
export function fileSlots(type) {
  const slots = FULL_SCREEN_TYPES.includes(type) ? Object.fromEntries(Object.keys(BACKGROUND_FIELDS).map((key) => [key, key])) : {}
  if (type === 'streamCountdown') slots.logo = 'logo'
  if (type === 'programmeBoard') slots.logo = 'logoOnBrand'
  return slots
}

export const firstFamily = (value) => String(value ?? '').split(',')[0].trim().replace(/^['"]|['"]$/g, '')
const FONT_TYPES = ['lowerThirds', 'titleCard']
const same = (a, b) => String(a ?? '').trim().toLowerCase() === String(b ?? '').trim().toLowerCase()
const labelOf = (type, key) => COLORS_OF[type][key].label

/** The widget as it is drawn: BRAND replaced by the file or font of the brand. */
export function withBrand(brand, g) {
  const data = g?.data
  if (!data || typeof data !== 'object') return g
  const changes = {}
  for (const [field, slot] of Object.entries(fileSlots(g.type))) {
    if (data[field] === BRAND) changes[field] = brand?.files?.[slot] || ''
  }
  if (data.font === BRAND) changes.font = g.type === 'titleCard' ? '' : firstFamily(brand?.fontFamily)
  return Object.keys(changes).length ? { ...g, data: { ...data, ...changes } } : g
}

/**
 * Where a widget differs from the brand:
 * { kind, field, slot, label, value }[]. Nothing is reported for what the brand does not have.
 */
export function exceptionsOf(brand, g) {
  const own = []
  const data = g?.data || {}
  for (const [field, slot] of Object.entries(colorSlots(g?.type))) {
    const value = data.colors?.[field]
    if (value && brand?.colors?.[slot]) own.push({ kind: 'color', field, slot, label: labelOf(g.type, field), value, same: same(value, brand.colors[slot]) })
  }
  for (const [field, slot] of Object.entries(fileSlots(g?.type))) {
    const file = brand?.files?.[slot]
    if (file && data[field] !== BRAND) own.push({ kind: 'file', field, slot, label: BRAND_FILES[slot], value: data[field] || 'none', same: data[field] === file })
  }
  if (FONT_TYPES.includes(g?.type) && data.font && data.font !== BRAND && firstFamily(brand?.fontFamily)) {
    own.push({ kind: 'font', field: 'font', slot: 'font', label: 'Font', value: data.font, same: same(data.font, firstFamily(brand.fontFamily)) })
  }
  return own
}

/** The data patch that makes a widget follow the brand, and the one that undoes it; null when it already does. */
export function followPatch(brand, g) {
  const own = exceptionsOf(brand, g)
  if (!own.length) return null
  const patch = {}
  const undo = {}
  for (const { kind, field } of own) {
    if (kind === 'color') {
      patch.colors = { ...patch.colors, [field]: '' }
      undo.colors = { ...undo.colors, [field]: g.data.colors[field] }
    } else {
      patch[field] = BRAND
      undo[field] = g.data[field] ?? ''
    }
  }
  return { patch, undo }
}

const most = (values) => {
  const count = new Map()
  for (const value of values.filter(Boolean)) count.set(value, (count.get(value) || 0) + 1)
  return [...count].sort((a, b) => b[1] - a[1])[0]?.[0] || ''
}

/** Guess what a file is for by its name (English and Dutch). */
function guessFiles(files) {
  const find = (re, not = /^$/) => files.find((f) => re.test(f) && !not.test(f)) || ''
  const clips = files.filter((f) => /\.webm$/i.test(f))
  const pictures = files.filter((f) => /\.(png|svg|webp)$/i.test(f) && /logo/i.test(f))
  const part = (words) => clips.find((f) => new RegExp(`[-_ ](${words})\\.webm$`, 'i').test(f)) || ''
  const backgroundIn = part('in|intro|entrance')
  const backgroundOut = part('out|uit|outro|exit')
  const light = /wit|white|light|neg|diap/i
  return {
    backgroundIn,
    backgroundOut,
    background: clips.find((f) => f !== backgroundIn && f !== backgroundOut) || '',
    logoOnBrand: pictures.find((f) => light.test(f)) || '',
    logo: find(/logo.*\.(png|svg|webp)$/i, light)
  }
}

/**
 * What the brand probably is: first what most widgets use now, then the names
 * of the files. { colors, files, fontFamily }, only what was found.
 */
export function suggestBrand(graphics, files = [], families = []) {
  const colors = {}
  const used = {}
  for (const slot of Object.keys(BRAND_COLORS)) {
    const value = most(graphics.flatMap((g) => Object.entries(colorSlots(g.type)).filter(([, s]) => s === slot).map(([key]) => g.data?.colors?.[key])))
    if (value) colors[slot] = value
  }
  const guessed = guessFiles(files)
  for (const slot of Object.keys(BRAND_FILES)) {
    const now = most(graphics.flatMap((g) => Object.entries(fileSlots(g.type)).filter(([, s]) => s === slot).map(([key]) => g.data?.[key])).filter((f) => f !== BRAND))
    const value = files.includes(now) ? now : guessed[slot]
    if (value) used[slot] = value
  }
  return { colors, files: used, ...(families.length ? { fontFamily: families[0] } : {}) }
}
