/** Full screen graphics (results, title card): a moving background with the contents on top. No DOM access. */
export const VIDEO_FILE_RE = /\.webm$/i

/** The value of a field that follows the brand of the project (brand.js). */
export const BRAND = '@brand'

/** Data key → label. Without a loop the picture behind stays visible (a video in vMix or OBS). */
export const BACKGROUND_FIELDS = Object.freeze({
  backgroundIn: 'Entrance',
  background: 'Loop',
  backgroundOut: 'Exit'
})
export const BACKGROUND_DEFAULTS = Object.freeze({ background: BRAND, backgroundIn: BRAND, backgroundOut: BRAND })

export const FULL_SCREEN_TYPES = Object.freeze(['results', 'titleCard', 'programmeBoard'])
export const isFullScreen = (graphic) => FULL_SCREEN_TYPES.includes(graphic?.type)

export const TITLE_SCALE = Object.freeze({ min: 20, max: 300, fallback: 100 })
export const TITLE_COLORS = Object.freeze({ text: { label: 'Text', fallback: '#ffffff' } })
export const TITLE_MAX = 200

/** One line per typed line, empty ones left out. */
export const titleLines = (data) =>
  String(data?.title ?? '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 5)

/**
 * How a line of the title card rises: its distance (px, 1920 design) below its place for every
 * frame at 25 fps, measured in the After Effects export. It overshoots, falls back and settles.
 * Up to two lines move further, with four frames between them instead of three.
 */
const RISE_FEW = [200.8, 86.8, 39.2, 7.5, -12.9, -20.95, -20.3, -15.4, -9.05, -3.35, -0.05, 1.13, 1.83, 1.95, 1.83, 1.4, 0.95, 0.63, 0.3, 0.07, 0]
const RISE_MORE = [139.9, 60.5, 27.3, 5.1, -9.15, -14.75, -14.45, -10.9, -6.53, -2.57, -0.22, 0.61, 1.11, 1.25, 1.13, 0.85, 0.49, 0.3, 0.13, -0.02, -0.05, -0.04, -0.03, -0.02, 0]
export const RISE_FRAME_MS = 40
export const riseOf = (lineCount) => (lineCount > 2 ? { frames: RISE_MORE, stagger: 3 } : { frames: RISE_FEW, stagger: 4 })
