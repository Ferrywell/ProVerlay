/** The "card" design of the Stream countdown widget: logo, text, clock and a progress line. No DOM access. */

export const COUNTDOWN_DESIGNS = Object.freeze({ plain: 'Clock only', card: 'Card with logo, text and progress line' })

/** Size in % of the design (906 × 861 px on a 1920 canvas). */
export const COUNTDOWN_CARD_SCALE = Object.freeze({ min: 20, max: 200, fallback: 100 })
/** The line fills up during the last minutes before the start. */
export const COUNTDOWN_LINE_MINUTES = Object.freeze({ min: 0, max: 600, fallback: 5 })

/** Colours, with the brand colour (CSS) used when a field is left empty. */
export const COUNTDOWN_CARD_COLORS = Object.freeze({
  box: { label: 'Card background', fallback: '#ffffff' },
  boxText: { label: 'Card text', fallback: 'var(--primary)' },
  clock: { label: 'Clock background', fallback: 'var(--secondary)' },
  clock2: { label: 'Clock, 2nd color', fallback: '' },
  clockText: { label: 'Clock text', fallback: '#ffffff' },
  line: { label: 'Progress line', fallback: 'var(--text)' }
})

/** How full the line is, 0 to 1. It follows the clock, so it does not matter how the countdown was started. */
export function countdownProgress(remainingMs, minutes) {
  const value = Number(minutes ?? COUNTDOWN_LINE_MINUTES.fallback)
  const total = (Number.isFinite(value) ? value : COUNTDOWN_LINE_MINUTES.fallback) * 60000
  if (total <= 0) return 0
  return Math.min(1, Math.max(0, 1 - remainingMs / total))
}
