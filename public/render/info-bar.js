/**
 * Info bar on the render page. Drawn on a 1920-wide design and scaled to the
 * canvas. State updates change the existing elements, so the running text never
 * restarts; switching the right-hand panel is a cross-fade between the right
 * end of the bar and the panel, while the rest of the bar stays put.
 */
import {
  INFO_BAR_COLORS,
  INFO_BAR_CROSSFADE_MS,
  INFO_BAR_SPEED,
  infoBarTicker,
  shownPanel
} from '/public/shared/info-bar.js'
import { UP_NEXT_COLORS, UP_NEXT_SCALE } from '/public/shared/up-next.js'
import { countdownText, nextFace, nextItem, startMs } from '/public/shared/programme.js'
import { serverNowMs } from '/public/shared/server-time.js'

const DESIGN_WIDTH = 1920
const TICKER_WIDTH = 1500
const TAIL = '--ib-tail'
const bars = new WeakMap() // .info-bar or .up-next → what is on screen now
const clocks = new Map() // the same, while on the page
let clockTimer = null

export const escape = (value) =>
  String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const TIP = 'M0 0C4 8 16 27 60 27H0Z'
const tipSvg = (side) => `<svg class="ib-tip ib-tip--${side}" viewBox="0 0 60 27" aria-hidden="true"><path d="${TIP}"/></svg>`

const BAR_HTML = `
  <div class="ib-clock ib-shine"><span data-ib="time"></span></div>
  <div class="ib-date"><span data-ib="date"></span></div>
  <div class="ib-mix">
    <div class="ib-main">
      ${tipSvg('left')}
      <div class="ib-topic"><i class="ib-dot"></i><span data-ib="topic" data-fit="860"></span></div>
      <div class="ib-ticker"><div class="ib-track"></div></div>
    </div>
  </div>`

function panelHtml(kind, texts) {
  if (kind === 'message') {
    return `${tipSvg('right')}<div class="ib-message"><span data-fit-box="452x124">${escape(texts[0])}</span></div>`
  }
  const [title, sub, label, time, countdownLabel] = texts
  return `<div class="ib-next-when ib-shine">
      <div class="ib-face ib-face--time"><span data-fit="140">${escape(label)}</span><span data-fit="140">${escape(time)}</span><i class="ib-play"></i></div>
      <div class="ib-face ib-face--countdown"><span data-fit="140">${escape(countdownLabel)}</span><span class="ib-count" data-fit="140"></span></div>
    </div>
    <div class="ib-next-what"><span class="ib-next-title" data-fit="258">${escape(title)}</span><span class="ib-next-sub" data-fit="258">${escape(sub)}</span></div>`
}

/** Every digit in a box of the same width: the clock does not shake. */
export const digitsHtml = (text) => [...text].map((c) => `<i${c === ':' ? ' class="ib-colon"' : ''}>${escape(c)}</i>`).join('')

/** The Up next widget: time or countdown, and the title, on one line. */
function stripHtml([title, sub, timeLabel, time, countdownLabel]) {
  return `<div class="un-when ib-shine">
      <i class="un-dot"></i>
      <div class="un-faces">
        <div class="ib-face ib-face--time"><span data-fit="260">${escape(timeLabel)}</span><span class="un-time">${digitsHtml(time)}</span></div>
        <div class="ib-face ib-face--countdown"><span data-fit="260">${escape(countdownLabel)}</span><span class="ib-count un-time"></span></div>
      </div>
    </div>
    <div class="un-what"><span class="ib-next-title" data-fit="480">${escape(title)}</span>${sub ? `<span class="un-sub" data-fit="330">${escape(sub)}</span>` : ''}</div>`
}

/** The strip is as wide as its texts; the widget takes that size, so it can be placed and dragged. */
function sizeStrip(root) {
  const panel = root.querySelector('.ib-panel:not(.is-leaving)')
  if (root.matches('.up-next') && panel?.isConnected) root.style.setProperty('--un-width', `${panel.offsetWidth}px`)
}

/** Make long texts smaller (to 55%, or data-fit-min) so they stay inside their box. */
export function fitTexts(root, box = root) {
  for (const node of box.querySelectorAll('[data-fit], [data-fit-box]')) {
    node.style.fontSize = ''
    const base = parseFloat(getComputedStyle(node).fontSize)
    const [w, h] = (node.dataset.fitBox || `${node.dataset.fit}x0`).split('x').map(Number)
    const least = base * (Number(node.dataset.fitMin) || 0.55)
    let size = base
    while (size > least && (node.offsetWidth > w || (h && node.offsetHeight > h))) {
      size -= 1
      node.style.fontSize = `${size}px`
    }
  }
  sizeStrip(root)
}

const copyHtml = (bar, messages) =>
  `<span class="ib-copy">${messages.map((m) => `<span data-id="${escape(m.id)}">${escape(m.text)}</span><b>${escape(bar.separator)}</b>`).join('')}</span>`

const switchedOn = (messages) => messages.filter((m) => m.enabled)

/** How far the running text has moved, in design pixels. */
const travelledBy = (bar) => (bar.run ? bar.runFrom + ((Number(bar.run.currentTime) || 0) / 1000) * bar.speed : 0)

/** Build the running text as repeated copies and move it by exactly one copy. */
function startTicker(root, bar, travelled = 0) {
  const track = root.querySelector('.ib-track')
  bar.run?.cancel()
  bar.run = null
  bar.runFrom = 0
  bar.gliding = false
  const messages = switchedOn(bar.messages)
  root.querySelector('.ib-ticker').classList.toggle('is-empty', !messages.length)
  track.innerHTML = messages.length ? copyHtml(bar, messages) : ''
  const width = messages.length ? track.firstElementChild.getBoundingClientRect().width / bar.scale : 0
  if (!width) return
  track.innerHTML = track.innerHTML.repeat(Math.ceil(TICKER_WIDTH / width) + 1)
  if (!bar.speed) return
  bar.run = track.animate([{ transform: 'translateX(0)' }, { transform: `translateX(${-width}px)` }], {
    duration: (width / bar.speed) * 1000,
    iterations: Infinity
  })
  bar.run.currentTime = ((travelled % width) / bar.speed) * 1000
  bar.width = width
}

/** Where the list goes on after message `id`, also when that one was just removed from it. */
function placeAfter(id, before, after) {
  for (let i = before.findIndex((m) => m.id === id); i >= 0; i--) {
    const place = after.findIndex((m) => m.id === before[i].id)
    if (place !== -1) return place + 1
  }
  return 0
}

/**
 * The list changed. What is in view runs on until it has left the picture;
 * behind it the new list goes on from the same place, so nothing ever jumps.
 */
function changeTicker(root, bar, before) {
  const track = root.querySelector('.ib-track')
  const messages = switchedOn(bar.messages)
  if (!bar.speed || (!bar.run && !messages.length)) return startTicker(root, bar)
  // Nothing was running: the text comes in from the right
  const from = !bar.run ? -TICKER_WIDTH : bar.gliding ? travelledBy(bar) : travelledBy(bar) % bar.width
  const edge = root.querySelector('.ib-ticker').getBoundingClientRect().right
  const items = [...track.querySelectorAll('[data-id]')]
  const inView = bar.run ? items.filter((el) => el.getBoundingClientRect().left < edge) : []
  for (const el of items) {
    if (inView.includes(el)) continue
    el.nextElementSibling?.remove()
    el.remove()
  }
  const place = inView.length ? placeAfter(inView.at(-1).dataset.id, before, bar.messages) : 0
  track.insertAdjacentHTML('beforeend', copyHtml(bar, place ? switchedOn(bar.messages.slice(place)) : []))
  const left = track.getBoundingClientRect().left
  // From here on the whole list repeats (or, with nothing switched on, the text has left)
  const end = (track.lastElementChild.getBoundingClientRect().right - left) / bar.scale
  if (messages.length) {
    const copy = copyHtml(bar, messages)
    track.insertAdjacentHTML('beforeend', copy)
    const width = track.lastElementChild.getBoundingClientRect().width / bar.scale
    track.insertAdjacentHTML('beforeend', copy.repeat(Math.ceil(TICKER_WIDTH / width)))
    root.querySelector('.ib-ticker').classList.remove('is-empty')
  }
  bar.run?.cancel()
  bar.gliding = true
  bar.runFrom = from
  bar.run = track.animate([{ transform: `translateX(${-from}px)` }, { transform: `translateX(${-end}px)` }], {
    duration: Math.max(0, (end - from) / bar.speed) * 1000,
    fill: 'forwards'
  })
  bar.run.onfinish = () => startTicker(root, bar)
}

/** Animate from the value on screen now, so quick switching never jumps. */
export function fadeTo(node, property, target, ms, done) {
  const from = Number(getComputedStyle(node).getPropertyValue(property))
  for (const a of node.getAnimations()) a.cancel()
  node.style.setProperty(property, String(target))
  if (!ms || from === target) return done?.()
  const anim = node.animate([{ [property]: from }, { [property]: target }], { duration: ms, easing: 'linear' })
  if (done) anim.onfinish = done
}

/** What belongs on the right now: { kind, texts, item } (item: the next one in the programme). */
function wantedPanel(bar) {
  const kind = shownPanel(bar.data)
  if (kind === 'message') return { kind, texts: [String(bar.data.message).trim()] }
  const item = kind === 'next' ? nextItem(bar.programme, serverNowMs()) : null
  if (!item) return { kind: 'none', texts: [] }
  const { label, timeLabel, countdownLabel } = bar.programme
  const time = item.time.slice(0, 5)
  if (bar.strip) return { kind, item, texts: [item.title, item.sub, `${label} ${timeLabel}`.trim(), time, countdownLabel] }
  return { kind, item, texts: [item.title, item.sub, label, `${timeLabel} ${time}`.trim(), countdownLabel] }
}

function switchPanel(root, bar, ms) {
  const { kind, texts, item } = wantedPanel(bar)
  if (item?.id !== bar.next?.id) {
    // Two graphics with the same item take turns at the same moment
    const other = [...clocks.values()].find((b) => b !== bar && b.next && b.next.id === item?.id)
    bar.nextSince = other?.nextSince ?? serverNowMs()
  }
  bar.next = item
  const key = JSON.stringify([kind, texts])
  if (bar.panelKey === key) return
  bar.panelKey = key
  const mix = root.querySelector('.ib-mix')
  // Everything fades linearly over the same time and is added up (plus-lighter,
  // see render.css), so the picture behind never shines through halfway.
  mix.querySelectorAll('.ib-panel').forEach((old) => {
    old.classList.add('is-leaving')
    fadeTo(old, 'opacity', 0, ms, () => old.remove())
  })
  const main = mix.querySelector('.ib-main')
  if (main) fadeTo(main, TAIL, kind === 'none' ? 1 : 0, ms)
  if (kind === 'none') return
  const panel = document.createElement('div')
  panel.className = `ib-panel ib-panel--${kind}`
  panel.innerHTML = bar.strip ? stripHtml(texts) : panelHtml(kind, texts)
  panel.style.opacity = '0'
  mix.append(panel)
  updateCountdown(root, bar)
  if (panel.isConnected) fitTexts(root, panel)
  fadeTo(panel, 'opacity', 1, ms)
}

/** The countdown, and which of the two texts is on (they fade out and in, see render.css). */
function updateCountdown(root, bar) {
  const panel = root.querySelector('.ib-panel--next:not(.is-leaving)')
  if (!panel || !bar.next) return
  const now = serverNowMs()
  const remaining = startMs(bar.next, now) - now
  const face = nextFace(bar.programme, remaining, bar.nextSince, now)
  panel.querySelector('.ib-face--time').classList.toggle('is-on', face === 'time')
  panel.querySelector('.ib-face--countdown').classList.toggle('is-on', face === 'countdown')
  const count = panel.querySelector('.ib-count')
  panel.classList.toggle('is-now', remaining <= 0 && Boolean(bar.programme.nowLabel))
  const text = countdownText(bar.programme, remaining)
  if (count.dataset.text === text) return
  const refit = count.dataset.text?.length !== text.length
  count.dataset.text = text
  count.innerHTML = /^[\d:]+$/.test(text) ? digitsHtml(text) : escape(text)
  if (refit && panel.isConnected) fitTexts(root, panel)
}

const crossfadeMs = (bar) => Math.min(5000, Math.max(0, Number(bar.data.crossfadeMs ?? INFO_BAR_CROSSFADE_MS) || 0))

/** Follow the clock while on the page: countdown, and on to the next item. One timer, so all graphics change together. */
function runClock(root, bar) {
  clocks.set(root, bar)
  clockTimer ??= setInterval(() => {
    for (const [root, bar] of clocks) {
      if (!root.isConnected) clocks.delete(root)
      else if (bar.next) {
        switchPanel(root, bar, crossfadeMs(bar))
        updateCountdown(root, bar)
      }
    }
    if (clocks.size) return
    clearInterval(clockTimer)
    clockTimer = null
  }, 100)
}

export function setColors(root, colors, data, color) {
  for (const [key, { fallback }] of Object.entries(colors)) {
    const value = color(data.colors?.[key], fallback)
    // A second colour of the brand goes with the clock of the brand, not with a colour of its own
    root.style.setProperty(`--ib-${key.toLowerCase()}`, value || (data.colors?.clock ? 'var(--ib-clock)' : 'var(--secondary2, var(--ib-clock))'))
  }
}

function update(root, graphic, { canvasWidth, color, programme, first = false }) {
  const data = graphic.data || {}
  const bar = bars.get(root)
  bar.data = data
  bar.programme = programme
  bar.scale = canvasWidth / DESIGN_WIDTH
  root.style.setProperty('--ib-scale', String(bar.scale))
  root.classList.toggle('ib--caps', data.uppercase !== false)
  setColors(root, INFO_BAR_COLORS, data, color)
  let refit = false
  for (const key of ['time', 'date', 'topic']) {
    const node = root.querySelector(`[data-ib="${key}"]`)
    const text = String(data[key] ?? '')
    if (bar[key] === text) continue
    bar[key] = text
    node.textContent = text
    node.parentElement.hidden = !text.trim()
    refit = true
  }
  if (refit && !first) fitTexts(root, root.querySelector('.ib-topic'))

  switchPanel(root, bar, first ? 0 : crossfadeMs(bar))

  const travelled = travelledBy(bar)
  const before = bar.messages || []
  bar.messages = infoBarTicker(data)
  bar.separator = String(data.separator ?? '•')
  bar.speed = Math.min(1000, Math.max(0, Number(data.speed ?? INFO_BAR_SPEED) || 0))
  const look = JSON.stringify([bar.separator, bar.speed, bar.scale, data.uppercase])
  const sameLook = bar.look === look
  bar.look = look
  if (first) return
  if (!sameLook) startTicker(root, bar, travelled)
  else if (JSON.stringify(before) !== JSON.stringify(bar.messages)) changeTicker(root, bar, before)
}

// A font that arrives late changes every width.
document.fonts?.addEventListener?.('loadingdone', () => {
  for (const root of document.querySelectorAll('.info-bar, .up-next')) {
    const bar = bars.get(root)
    if (!bar) continue
    fitTexts(root)
    if (root.matches('.info-bar')) startTicker(root, bar, travelledBy(bar))
  }
})

/** Draw the bar in `.info-bar`, or bring the existing one up to date. */
export function renderInfoBar(root, graphic, options) {
  if (bars.has(root)) return update(root, graphic, options)
  root.innerHTML = BAR_HTML
  bars.set(root, {})
  update(root, graphic, { ...options, first: true })
  // Widths can only be measured once the layer is on the page.
  requestAnimationFrame(() => {
    if (!root.isConnected) return
    fitTexts(root)
    startTicker(root, bars.get(root))
    runClock(root, bars.get(root))
  })
}

/** Up next as a graphic of its own, in `.up-next`: same source and rhythm as the block in the bar. */
export function renderUpNext(root, graphic, { canvasWidth, color, programme }) {
  const data = graphic.data || {}
  const first = !bars.has(root)
  if (first) {
    root.innerHTML = '<div class="ib-mix"></div>'
    bars.set(root, { strip: true })
  }
  const bar = bars.get(root)
  bar.data = { ...data, panel: 'next' }
  bar.programme = programme
  const { min, max, fallback } = UP_NEXT_SCALE
  const size = Math.min(max, Math.max(min, Number(data.scale) || fallback)) / 100
  root.style.setProperty('--ib-scale', String((canvasWidth / DESIGN_WIDTH) * size))
  setColors(root, UP_NEXT_COLORS, data, color)
  switchPanel(root, bar, first ? 0 : crossfadeMs(bar))
  if (!first) return
  requestAnimationFrame(() => {
    if (!root.isConnected) return
    fitTexts(root)
    runClock(root, bar)
  })
}
