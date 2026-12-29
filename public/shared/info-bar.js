/**
 * Info bar: shared vocabulary for the server, the render page and the control
 * pages. No DOM access.
 *
 * One bar with a clock, a date, a topic and a running text. On the right there
 * is room for one panel at a time; the bar makes way for it.
 */

import { migrateTickerMessages } from './ticker-messages.js'

/** What is on the right-hand side of the bar. */
export const INFO_BAR_PANELS = Object.freeze({
  none: 'Bar only',
  message: 'Viewer message',
  next: 'Up next'
})

/** Colours, with the brand colour (CSS) used when a field is left empty. */
export const INFO_BAR_COLORS = Object.freeze({
  bar: { label: 'Topic bar', fallback: 'var(--primary)' },
  barText: { label: 'Topic text', fallback: '#ffffff' },
  clock: { label: 'Clock background', fallback: 'var(--secondary)' },
  clock2: { label: 'Clock, 2nd color', fallback: '' },
  clockText: { label: 'Clock text', fallback: '#ffffff' },
  box: { label: 'White boxes', fallback: '#ffffff' },
  boxText: { label: 'Date and ticker text', fallback: 'var(--primary)' },
  messageText: { label: 'Message text', fallback: 'var(--text)' }
})

export const INFO_BAR_CROSSFADE_MS = 500
export const INFO_BAR_SPEED = 60

export function infoBarPanel(data) {
  return Object.hasOwn(INFO_BAR_PANELS, data?.panel) ? data.panel : 'none'
}

/** Running text: { id, text, enabled }[], the same list as the Ticker widget. */
export const infoBarTicker = (data) => migrateTickerMessages(data?.messages)

/** An empty message is never put on air: the bar keeps its full width. ('next' is empty when the programme is.) */
export function shownPanel(data) {
  const panel = infoBarPanel(data)
  return panel === 'message' && !String(data?.message ?? '').trim() ? 'none' : panel
}
