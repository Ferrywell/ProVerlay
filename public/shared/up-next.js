/** Up next widget: the next item of the programme as one narrow strip (see programme.js). No DOM access. */

/** Size in % of the design (56 px high on a 1920 canvas, as wide as the texts). */
export const UP_NEXT_SCALE = Object.freeze({ min: 20, max: 300, fallback: 100 })

/** Colours, with the brand colour (CSS) used when a field is left empty. */
export const UP_NEXT_COLORS = Object.freeze({
  box: { label: 'Title background', fallback: '#ffffff' },
  boxText: { label: 'Title text', fallback: 'var(--primary)' },
  dot: { label: 'Dot', fallback: 'var(--primary)' },
  clock: { label: 'Time background', fallback: 'var(--secondary)' },
  clock2: { label: 'Time, 2nd color', fallback: '' },
  clockText: { label: 'Time text', fallback: '#ffffff' }
})
