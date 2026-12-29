/** Programme board widget: the programme as a row of cards (see programme.js). No DOM access. */
import { nextItem, startMs } from './programme.js'

/** Size in % of the design (1528 × 774 px on a 1920 canvas). */
export const BOARD_SCALE = Object.freeze({ min: 20, max: 200, fallback: 100 })
export const BOARD_COUNT = Object.freeze({ min: 1, max: 6, fallback: 4 })

/** Which part of the list is on the cards. */
export const BOARD_SHOW = Object.freeze({
  upcoming: 'What still has to start',
  first: 'From the start of the list'
})

/** Colours, with the brand colour (CSS) used when a field is left empty. */
export const BOARD_COLORS = Object.freeze({
  title: { label: 'Title', fallback: '#ffffff' },
  box: { label: 'Card background', fallback: '#ffffff' },
  boxText: { label: 'Card text', fallback: 'var(--primary)' },
  clock: { label: 'Time background', fallback: 'var(--secondary)' },
  clock2: { label: 'Time, 2nd color', fallback: '' },
  clockText: { label: 'Time text', fallback: '#ffffff' }
})

/** The items on the cards (items that are switched off are skipped). */
export function boardItems(programme, data, nowMs) {
  const count = Math.min(BOARD_COUNT.max, Math.max(BOARD_COUNT.min, Math.round(Number(data?.count)) || BOARD_COUNT.fallback))
  const current = nextItem(programme, nowMs)
  return programme.items
    .filter((it) => it.enabled && (data?.show === 'first' || it === current || startMs(it, nowMs) > nowMs))
    .slice(0, count)
}
