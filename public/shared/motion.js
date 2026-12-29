/**
 * Motion widget: After Effects animations as Lottie JSON (Bodymovin export).
 * Pure functions, shared by the server (upload check), the dashboard (layer
 * list) and the render (overrides).
 *
 * The template file is never changed. What the user adjusts is stored per
 * layer name in `graphic.data.overrides` and applied to a copy when it plays,
 * so "back to the design" and importing a newer export both keep working.
 *
 * Conventions in the After Effects file:
 *   markers `in`, `hold`, `out`   entrance, still while on air, exit
 *   precomp named `[loop] …`      keeps running in real time during the hold
 * ProVerlay extension in the JSON: `proverlay.grow` (boxes that follow the text).
 */

export const MOTION_FILE_RE = /\.json$/i
export const MOTION_LOOP_RE = /^\[loop\]/i

const TYPE_PRECOMP = 0
const TYPE_NULL = 3
const TYPE_SHAPE = 4
const TYPE_TEXT = 5

const isObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v)
const asArray = (v) => (Array.isArray(v) ? v : [])
const clone = (v) => JSON.parse(JSON.stringify(v))

/** Why this is not a usable animation; '' when it is fine. */
export function motionProblem(json) {
  if (!isObject(json)) return 'not a Lottie animation'
  if (!Array.isArray(json.layers) || !json.layers.length) return 'not a Lottie animation (no layers)'
  for (const key of ['fr', 'w', 'h', 'op']) {
    if (!(Number(json[key]) > 0)) return `not a Lottie animation (no valid "${key}")`
  }
  if (!json.layers.every(isObject)) return 'not a Lottie animation (invalid layer)'
  return ''
}

/** Copy without anything that could load from another host or run code. */
export function sanitizeMotion(json) {
  const copy = clone(json)
  for (const asset of asArray(copy.assets)) {
    if (isObject(asset) && typeof asset.p === 'string' && !/^data:image\//i.test(asset.p)) {
      asset.p = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw=='
      asset.u = ''
      asset.e = 1
    }
  }
  for (const font of asArray(copy.fonts?.list)) {
    if (!isObject(font)) continue
    delete font.fPath
    delete font.origin
  }
  return copy
}

/** Visit every layer, precomps included. */
function eachLayer(json, fn) {
  asArray(json.layers).forEach(fn)
  for (const asset of asArray(json.assets)) asArray(asset?.layers).forEach(fn)
}

const isMatte = (layer) => Boolean(layer.td)

function eachPaint(items, fn) {
  for (const item of asArray(items)) {
    if (item?.ty === 'gr') eachPaint(item.it, fn)
    else if (item?.ty === 'fl' || item?.ty === 'gf') fn(item)
  }
}

const toHex = (rgb) =>
  `#${[0, 1, 2]
    .map((i) => Math.round(Math.min(1, Math.max(0, Number(rgb?.[i]) || 0)) * 255).toString(16).padStart(2, '0'))
    .join('')}`

function fromHex(hex) {
  const m = /^#([0-9a-f]{6})$/i.exec(String(hex || '').trim())
  return m ? [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16) / 255) : null
}

const gradientStops = (paint) => {
  const k = paint.g?.k
  return isObject(k) && !k.a && Array.isArray(k.k) ? { list: k.k, count: Number(paint.g.p) || 0 } : null
}

/** Distinct colours of a shape layer, first to last. */
function layerColors(layer) {
  const colors = []
  const add = (hex) => colors.includes(hex) || colors.push(hex)
  eachPaint(layer.shapes, (paint) => {
    if (paint.ty === 'fl') {
      if (!paint.c?.a && Array.isArray(paint.c?.k)) add(toHex(paint.c.k))
      return
    }
    const stops = gradientStops(paint)
    for (let i = 0; stops && i < stops.count; i++) add(toHex(stops.list.slice(i * 4 + 1, i * 4 + 4)))
  })
  return colors
}

const textStyle = (layer) => layer.t?.d?.k?.[0]?.s

/**
 * Layers a user can adjust: texts and coloured shapes, top to bottom, one row
 * per name. Mattes, nulls and precomps are how the design is built, not content.
 */
export function editableLayers(json) {
  const rows = []
  const seen = new Set()
  const fonts = asArray(json.fonts?.list)
  eachLayer(json, (layer) => {
    const name = typeof layer?.nm === 'string' ? layer.nm : ''
    if (!name || seen.has(name) || isMatte(layer)) return
    if (layer.ty === TYPE_TEXT && textStyle(layer)) {
      const s = textStyle(layer)
      const font = fonts.find((f) => f?.fName === s.f)
      seen.add(name)
      rows.push({
        name,
        kind: 'text',
        text: String(s.t ?? '').replaceAll('\r', '\n'),
        fontFamily: font?.fFamily || '',
        fontSize: Number(s.s) || 0,
        colors: [toHex(s.fc)]
      })
    } else if (layer.ty === TYPE_SHAPE) {
      seen.add(name)
      rows.push({ name, kind: 'shape', colors: layerColors(layer).slice(0, 2) })
    }
  })
  return rows
}

/**
 * Playback parts in frames. Without markers: play once, stay on the last
 * frame, and leave with the widget's own transition (`out: null`).
 */
export function motionSegments(json) {
  const first = Number(json.ip) || 0
  const last = Math.max(first, Number(json.op) - 1)
  const clamp = (f) => Math.min(last, Math.max(first, Number(f) || 0))
  const marker = (name) => asArray(json.markers).find((m) => String(m?.cm ?? '').trim().toLowerCase() === name)
  const into = marker('in')
  const hold = marker('hold')
  const out = marker('out')
  const start = into ? clamp(into.tm) : first
  const holdAt = hold ? clamp(hold.tm) : out ? clamp(out.tm) : last
  return {
    fps: Number(json.fr) || 25,
    start,
    hold: Math.max(start, holdAt),
    out: out ? { from: clamp(out.tm), to: Number(out.dr) > 0 ? clamp(Number(out.tm) + Number(out.dr)) : last } : null
  }
}

/** Run fn over a transform/size value, animated or not. */
function mapProp(prop, fn) {
  if (!isObject(prop)) return
  if (!prop.a) {
    prop.k = fn(prop.k)
    return
  }
  for (const key of asArray(prop.k)) {
    if (key.s) key.s = fn(key.s)
    if (key.e) key.e = fn(key.e)
  }
}

function moveLayer(layer, dx, dy) {
  const p = layer.ks?.p
  if (!p || (!dx && !dy)) return
  if (p.s) {
    const shift = (d) => (v) => (Array.isArray(v) ? v.map((n) => n + d) : v + d)
    mapProp(p.x, shift(dx))
    mapProp(p.y, shift(dy))
    return
  }
  mapProp(p, (v) => [v[0] + dx, v[1] + dy, ...v.slice(2)])
}

function restValue(prop) {
  if (!isObject(prop)) return []
  const value = prop.a ? asArray(prop.k).findLast((k) => k.s)?.s : prop.k
  return Array.isArray(value) ? value : [value]
}

function stretchShapes(items, factor) {
  for (const item of asArray(items)) {
    if (item?.ty === 'gr') stretchShapes(item.it, factor)
    else if (item?.ty === 'rc') mapProp(item.s, (v) => [v[0] * factor, ...v.slice(1)])
  }
}

/**
 * Widen the boxes to fit the text. After Effects boxes have a fixed width; the
 * template says which layers stretch, which ones stay put on the left (or, with
 * `side: 'right'` and right-aligned text, on the right) and up to which width. Text that still does not fit is made smaller.
 */
function growToText(json, measure) {
  const grow = json.proverlay?.grow
  if (!isObject(grow) || !measure) return
  const width = Number(grow.width)
  const max = Math.max(width, Number(grow.max) || width)
  const padding = Number(grow.padding) || 0
  if (!(width > 0)) return
  const side = grow.side === 'right' ? -1 : 1
  const named = (names) => json.layers.filter((l) => asArray(names).includes(l.nm))

  const texts = named(grow.texts)
    .filter((l) => l.ty === TYPE_TEXT && textStyle(l) && Number(l.ks?.o?.k) !== 0)
    .map((layer) => {
      const style = textStyle(layer)
      const scale = (Number(restValue(layer.ks?.s)[0]) || 100) / 100
      const edge = side * (Number(restValue(layer.ks?.p)[0]) || 0) + width / 2
      return { style, edge, size: measure(style, json.fonts?.list) * scale }
    })
  const needed = Math.max(width, ...texts.map((t) => t.edge + t.size + padding))
  const target = Math.min(max, needed)
  for (const t of texts) {
    const room = target - padding - t.edge
    if (t.size > room && room > 0) t.style.s *= room / t.size
  }
  const delta = target - width
  if (delta <= 0) return
  named(grow.stretch).forEach((l) => stretchShapes(l.shapes, target / width))
  named(grow.shift).forEach((l) => moveLayer(l, (-side * delta) / 2, 0))
  named([grow.anchor]).forEach((l) => moveLayer(l, (side * delta) / 2, 0))
}

const finite = (v) => typeof v === 'number' && Number.isFinite(v)

function recolor(layer, override) {
  const wanted = [fromHex(override.color), fromHex(override.color2)]
  if (!wanted.some(Boolean)) return
  const original = layerColors(layer)
  const replacement = (rgb) => wanted[original.indexOf(toHex(rgb))] || null
  eachPaint(layer.shapes, (paint) => {
    if (paint.ty === 'fl') {
      const next = !paint.c?.a && replacement(paint.c?.k)
      if (next) paint.c.k = [...next, ...paint.c.k.slice(3)]
      return
    }
    const stops = gradientStops(paint)
    for (let i = 0; stops && i < stops.count; i++) {
      const next = replacement(stops.list.slice(i * 4 + 1, i * 4 + 4))
      if (next) stops.list.splice(i * 4 + 1, 3, ...next)
    }
  })
}

/**
 * The animation to play: a sanitized copy with the overrides applied.
 * @param {object} json      the template
 * @param {object} overrides { [layer name]: { text, fontFamily, fontWeight, fontSize, color, color2, x, y, hidden } }
 * @param {{ measure?: (style, fonts) => number, resolveFont?: (family: string) => string }} env
 */
export function applyMotion(json, overrides, { measure, resolveFont = (f) => f } = {}) {
  const out = sanitizeMotion(json)
  const all = isObject(overrides) ? overrides : {}
  out.fonts = { ...out.fonts, list: asArray(out.fonts?.list).filter(isObject) }
  let n = 0
  eachLayer(out, (layer) => {
    if (!isObject(layer)) return
    const o = Object.hasOwn(all, layer.nm) && isObject(all[layer.nm]) && !isMatte(layer) ? all[layer.nm] : {}
    if (layer.ty === TYPE_TEXT && textStyle(layer)) {
      // Whole lines instead of loose letters, so the font's kerning is used.
      if (!asArray(layer.t.a).length) layer.singleShape = true
      for (const key of layer.t.d.k) {
        if (!isObject(key?.s)) continue
        if (typeof o.text === 'string') key.s.t = o.text.replaceAll('\n', '\r')
        if (finite(o.fontSize) && o.fontSize > 0) {
          if (Number(key.s.lh)) key.s.lh *= o.fontSize / (Number(key.s.s) || o.fontSize)
          key.s.s = o.fontSize
        }
        const color = fromHex(o.color)
        if (color) key.s.fc = color
        if (o.fontFamily || finite(o.fontWeight)) {
          const base = out.fonts.list.find((f) => f.fName === key.s.f) || { fFamily: '', fStyle: '', ascent: 75 }
          const fName = `pv-font-${n++}`
          out.fonts.list.push({
            ...base,
            fName,
            fFamily: o.fontFamily || base.fFamily,
            fWeight: String(finite(o.fontWeight) ? o.fontWeight : base.fWeight || '')
          })
          key.s.f = fName
        }
      }
    } else if (layer.ty === TYPE_SHAPE) {
      recolor(layer, o)
    }
    if (layer.ty !== TYPE_NULL && layer.ty !== TYPE_PRECOMP) {
      moveLayer(layer, finite(o.x) ? o.x : 0, finite(o.y) ? o.y : 0)
      if (o.hidden === true) layer.ks = { ...layer.ks, o: { a: 0, k: 0 } }
    }
  })
  for (const font of out.fonts.list) font.fFamily = resolveFont(font.fFamily || '')
  // Glyph outlines would win from real text, and only hold the letters used in the design.
  delete out.chars
  growToText(out, measure)
  return out
}
