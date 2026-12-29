/**
 * One live vocabulary for every page, never by colour alone:
 * - red + "LIVE" (`.pill--on-air`): on air, on the combined /render output. The
 *   button on it is "Take off" (`.button--take-off`).
 * - blue "Go live" (`.button--go-live`): press to put it on air; "Switch" when it
 *   takes the place of another full screen graphic.
 * - half circle + READY (`.pill--ready`), orange "Next: …" (`.pill--next`): lower thirds.
 * - "Solo source" (`.pill--solo`): visible on its own ?graphic= Browser Source.
 */

import { isFullScreen } from './full-screen.js'

export const GO_LIVE_LABEL = 'Go live'
export const TAKE_OFF_AIR_LABEL = 'Take off'
export const SWITCH_LABEL = 'Switch'
export const LIVE_LABEL = 'LIVE'

export function liveButtonLabel(visible, swap = false) {
  return visible ? TAKE_OFF_AIR_LABEL : swap ? SWITCH_LABEL : GO_LIVE_LABEL
}

export function liveButtonClass(visible) {
  return visible ? 'button--take-off' : 'button--go-live'
}

/** On air, but its group is hidden (see groups.js): not in the picture. */
export const HIDDEN_LABEL = 'ON, HIDDEN'

export function onAirBadgeHtml(visible, { bind = false, hidden = false } = {}) {
  const bindAttr = bind ? ' data-bind="live-pill"' : ''
  return `<span class="pill pill--${hidden ? 'group-hidden' : 'on-air'}"${bindAttr} title="${hidden ? 'On, but its group is hidden' : 'Visible on the combined /render output'}"${visible ? '' : ' hidden'}>${hidden ? HIDDEN_LABEL : LIVE_LABEL}</span>`
}

/** Update a badge rendered by onAirBadgeHtml(…, { bind: true }). */
export function syncOnAirBadge(badge, visible, hidden = false) {
  if (!badge) return
  badge.className = `pill pill--${hidden ? 'group-hidden' : 'on-air'}`
  badge.textContent = hidden ? HIDDEN_LABEL : LIVE_LABEL
  badge.hidden = !visible
}

/** Update a Go live / Take off button in place (keeps extra classes like touch-btn). */
export function syncLiveButton(button, visible, swap = false) {
  if (!button) return
  button.classList.remove('button--take-off', 'button--go-live')
  button.classList.add(liveButtonClass(visible))
  button.textContent = liveButtonLabel(visible, swap)
  button.setAttribute('aria-pressed', String(Boolean(visible)))
}

const POSITION_LABELS = {
  center: 'center',
  'top-center': 'top center',
  'top-left': 'top left',
  'top-right': 'top right',
  'bottom-center': 'bottom center',
  'bottom-left': 'bottom left',
  'bottom-right': 'bottom right',
  'bottom-full': 'bottom (full width)'
}

function freePoint(graphic) {
  const p = graphic?.data?.placementFree
  if (!p || !Number.isFinite(Number(p.x)) || !Number.isFinite(Number(p.y))) return null
  return { x: Number(p.x), y: Number(p.y) }
}

/**
 * On-air graphics that would sit on top of `graphic` when it goes live.
 * Deliberately simple: the same anchor `position`, or
 * two custom placements whose anchor points are within a few percent of each other.
 * After Effects animations fill the canvas, so their position says nothing.
 */
const CANVAS_TYPES = new Set(['lowerThirds', 'motion'])
export function findOnAirOverlaps(graphic, graphics = []) {
  const overlaps = []
  for (const other of graphics) {
    if (!other || other.id === graphic.id || !other.visible) continue
    if (isFullScreen(graphic) || isFullScreen(other)) {
      continue // full screen graphics take turns (server/state.js)
    }
    if (CANVAS_TYPES.has(graphic.type) || CANVAS_TYPES.has(other.type)) continue
    if (graphic.position && graphic.position !== 'custom' && other.position === graphic.position) {
      overlaps.push({ graphic: other, where: POSITION_LABELS[graphic.position] || graphic.position })
      continue
    }
    if (graphic.position === 'custom' && other.position === 'custom') {
      const a = freePoint(graphic)
      const b = freePoint(other)
      if (a && b && Math.abs(a.x - b.x) < 8 && Math.abs(a.y - b.y) < 8) {
        overlaps.push({ graphic: other, where: 'the same custom position' })
      }
    }
  }
  return overlaps
}

export function overlapWarningText(graphic, overlaps) {
  if (!overlaps.length) return ''
  const names = overlaps.map((o) => o.graphic.name || o.graphic.id)
  const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0]
  return `${graphic.name || 'This graphic'} overlaps ${list} at ${overlaps[0].where}`
}
