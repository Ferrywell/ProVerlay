/**
 * Playback of the Motion widget in the render: entrance, hold while the
 * graphic is on air, exit when it is taken off. See public/shared/motion.js.
 */
import { applyMotion, MOTION_LOOP_RE, motionProblem, motionSegments } from '/public/shared/motion.js'
import { resolveRenderFontFamily } from '/public/shared/project-fonts.js'

const LIBRARY = '/public/shared/vendor/lottie/lottie_light.min.js'
const players = new Map() // graphicId -> player
const files = new Map() // url -> last good template (used when a refetch fails on air)
let library = null

function loadLibrary() {
  library ??= new Promise((resolve, reject) => {
    const script = document.createElement('script')
    script.src = LIBRARY
    script.onload = () => resolve(window.lottie)
    script.onerror = () => {
      library = null
      reject(new Error('Could not load the motion player'))
    }
    document.head.appendChild(script)
  })
  return library
}

async function loadTemplate(url) {
  try {
    const res = await fetch(url, { cache: 'no-cache' })
    if (!res.ok) throw new Error(`Motion file not found (HTTP ${res.status})`)
    const json = await res.json()
    const problem = motionProblem(json)
    if (problem) throw new Error(`Motion file: ${problem}`)
    files.set(url, json)
  } catch (err) {
    if (!files.has(url)) throw err
  }
  return files.get(url)
}

/** Load the player and template ahead of a take. Never throws. */
export function preloadMotion(url) {
  return Promise.all([loadLibrary(), files.has(url) || loadTemplate(url)]).catch(() => {})
}

/* ----------------------------------------------------------------- fonts */

const plain = (name) => name.replace(/['"\s]/g, '').toLowerCase()

/** Use the uploaded project font even when its name is spaced differently. */
function resolveFont(family) {
  if (/[,]/.test(family)) return family
  const loaded = [...document.fonts].map((f) => f.family.replace(/^['"]|['"]$/g, ''))
  const match = loaded.find((name) => plain(name) === plain(family))
  if (match) return `'${match}', 'Inter', sans-serif`
  const own = resolveRenderFontFamily(family)
  return own && own !== family ? own : `'${family.replace(/['"]/g, '') || 'Inter'}', 'Inter', sans-serif`
}

const ruler = document.createElement('canvas').getContext('2d')

const fontOf = (style, fonts) => {
  const font = fonts?.find((f) => f.fName === style.f)
  return `${Number(font?.fWeight) || 400} ${Number(style.s) || 10}px ${font?.fFamily || 'Inter'}`
}

function measure(style, fonts) {
  ruler.font = fontOf(style, fonts)
  const spacing = ((Number(style.tr) || 0) / 1000) * (Number(style.s) || 0)
  return Math.max(0, ...String(style.t ?? '').split(/[\r\n\u0003]/).map((line) => ruler.measureText(line).width + spacing * line.length))
}

/** Text is measured, so its font has to be there first. */
async function loadFonts(animation) {
  const wanted = new Set()
  for (const layer of animation.layers) {
    const style = layer.ty === 5 && layer.t?.d?.k?.[0]?.s
    if (style) wanted.add(fontOf(style, animation.fonts?.list))
  }
  const all = Promise.all([...wanted].map((font) => document.fonts.load(font).catch(() => {})))
  await Promise.race([all, new Promise((resolve) => setTimeout(resolve, 1500))])
}

/**
 * lottie-web 5.13 draws a text layer as whole lines (with kerning) when
 * `singleShape` is set, but crashes on the text spans it never created.
 * Hand it one span per character up front.
 */
function prepareText(elements) {
  for (const el of elements || []) {
    if (el?.data?.ty === 0) prepareText(el.elements)
    if (el?.data?.ty !== 5 || !el.data.singleShape || el.textSpans?.length) continue
    const longest = Math.max(1, ...el.data.t.d.k.map((key) => String(key.s?.t ?? '').length))
    el.textSpans = Array.from({ length: longest }, () => ({
      span: document.createElementNS('http://www.w3.org/2000/svg', 'tspan'),
      glyph: null
    }))
  }
}

/* -------------------------------------------------------------- playback */

function draw(player) {
  const { item } = player
  if (!item?.renderer) return
  const loopSeconds = player.clock / 1000
  let loops = false
  for (const el of item.renderer.elements || []) {
    if (el?.data?.ty !== 0 || !MOTION_LOOP_RE.test(el.data.nm || '') || !el.layers) continue
    const length = Math.max(1, Math.max(...el.layers.map((l) => l.op)) - 1)
    el.tm = { v: (loopSeconds * player.parts.fps) % length }
    loops = true
  }
  player.loops = loops
  // Same frame, but a loop inside it moved on: make lottie draw it again.
  if (loops) item.renderer.renderedFrame = -1
  item.goToAndStop(player.frame, true)
}

function tick(player, now) {
  player.raf = 0
  if (player.stopped) return
  const dt = Math.min(250, now - (player.last ?? now))
  player.last = now
  player.clock += dt
  const { parts } = player
  let step = (dt / 1000) * parts.fps * player.speed
  if (player.phase === 'in') {
    // Taken off air during the entrance: finish it quickly instead of jumping.
    if (player.leaving) step *= 4
    player.frame = Math.min(parts.hold, player.frame + step)
    if (player.frame >= parts.hold) player.phase = 'hold'
  } else if (player.phase === 'out') {
    player.frame = Math.min(parts.out.to, player.frame + step)
  }
  if (player.phase === 'hold' && player.leaving) {
    player.phase = 'out'
    player.frame = parts.out.from
  }
  draw(player)
  const done = (player.phase === 'hold' && !player.loops) || (player.phase === 'out' && player.frame >= parts.out.to)
  if (!done) schedule(player)
}

function schedule(player) {
  if (!player.raf && !player.stopped) player.raf = requestAnimationFrame((now) => tick(player, now))
}

const speedOf = (data) => Math.min(4, Math.max(0.25, Number(data?.speed) || 1))
const signature = (data, url) => JSON.stringify([url, data?.overrides || {}])

function place(root, data) {
  const p = data?.placement || {}
  const scale = Math.min(5, Math.max(0.05, (Number(p.scale) || 100) / 100))
  root.style.transform = `translate(${Number(p.x) || 0}px, ${Number(p.y) || 0}px) scale(${scale})`
}

async function build(player, root, data, url) {
  const wanted = signature(data, url)
  if (player.signature === wanted) return
  player.signature = wanted
  const [lottie, template] = await Promise.all([loadLibrary(), loadTemplate(url)])
  let animationData = applyMotion(template, data?.overrides, { resolveFont })
  await loadFonts(animationData)
  animationData = applyMotion(template, data?.overrides, { resolveFont, measure })
  if (player.stopped || player.signature !== wanted) return

  const holder = document.createElement('div')
  holder.className = 'motion-canvas'
  const item = lottie.loadAnimation({
    container: holder,
    renderer: 'svg',
    loop: false,
    autoplay: false,
    animationData,
    rendererSettings: { preserveAspectRatio: 'xMidYMid meet' }
  })
  await new Promise((resolve) => (item.isLoaded ? resolve() : item.addEventListener('DOMLoaded', resolve)))
  if (player.stopped || player.signature !== wanted) return item.destroy()

  item.addEventListener('error', (event) => player.onError?.(event.nativeError || new Error('Playback failed')))
  prepareText(item.renderer.elements)

  const first = !player.item
  player.item?.destroy()
  player.item = item
  player.parts = motionSegments(template)
  if (first) {
    player.frame = player.skipIn ? player.parts.hold : player.parts.start
    player.phase = player.skipIn ? 'hold' : 'in'
    player.clock = (player.frame / player.parts.fps) * 1000
  } else if (player.phase === 'hold') {
    player.frame = player.parts.hold
  }
  draw(player)
  root.replaceChildren(holder)
  player.last = undefined
  schedule(player)
}

/** Start or update a motion graphic. The old picture stays until the new one is ready. */
export function mountMotion(layer, graphic, url, { skipIn = false, onError } = {}) {
  const root = layer.querySelector('.motion-root')
  if (!root) return
  let player = players.get(graphic.id)
  if (!player || player.root !== root) {
    stopMotion(graphic.id)
    player = { root, frame: 0, clock: 0, phase: 'in', skipIn, speed: 1 }
    players.set(graphic.id, player)
  }
  player.speed = speedOf(graphic.data)
  player.onError = onError
  place(root, graphic.data)
  build(player, root, graphic.data, url).catch((err) => {
    player.signature = null
    onError?.(err)
  })
}

/** Play the exit. Returns how long it takes in ms, or 0 when the design has none. */
export function leaveMotion(id) {
  const player = players.get(id)
  if (!player?.item || !player.parts?.out) return 0
  const { parts, speed } = player
  player.leaving = true
  schedule(player)
  const entrance = player.phase === 'in' ? (parts.hold - player.frame) / 4 : 0
  return ((entrance + parts.out.to - parts.out.from) / parts.fps / speed) * 1000 + 80
}

export function stopMotion(id) {
  const player = players.get(id)
  if (!player) return
  player.stopped = true
  cancelAnimationFrame(player.raf)
  player.item?.destroy()
  players.delete(id)
}

/** Show one frame and stand still (used to compare with the original video). */
export function seekMotion(id, frame) {
  const player = players.get(id)
  if (!player?.item) return false
  cancelAnimationFrame(player.raf)
  player.stopped = true
  player.frame = frame
  player.clock = (frame / player.parts.fps) * 1000
  draw(player)
  return true
}
