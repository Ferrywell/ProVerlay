/**
 * Programme board, countdown card and results on the render page. All are drawn on a
 * 1920-wide design, scaled to the canvas, and changed in place, so a state
 * update never makes them flicker.
 */
import { digitsHtml, escape, fadeTo, fitTexts, setColors } from '/public/render/info-bar.js'
import { BOARD_COLORS, BOARD_SCALE, boardItems } from '/public/shared/programme-board.js'
import { COUNTDOWN_CARD_COLORS, COUNTDOWN_CARD_SCALE, countdownProgress } from '/public/shared/countdown-card.js'
import { RISE_FRAME_MS, TITLE_COLORS, TITLE_SCALE, riseOf, titleLines } from '/public/shared/full-screen.js'
import { syncBackground } from '/public/render/full-screen.js'
import { formatRemaining } from '/public/shared/programme.js'
import { RESULTS_COLORS, RESULTS_SCALE, resultsContent, resultsCount, resultsKey } from '/public/shared/results.js'
import { serverNowMs } from '/public/shared/server-time.js'

const DESIGN_WIDTH = 1920
const FADE_MS = 400
const boards = new Map() // .programme-board → latest data, while on the page
let boardTimer = null

function setScale(root, value, { min, max, fallback }, canvasWidth) {
  const size = Math.min(max, Math.max(min, Number(value) || fallback)) / 100
  root.style.setProperty('--ib-scale', String((canvasWidth / DESIGN_WIDTH) * size))
}

/** Set a text; true when it changed. */
function setText(node, value) {
  const text = String(value ?? '')
  if (node.textContent === text) return false
  node.textContent = text
  return true
}

function setLogo(root, url) {
  const img = root.querySelector('[data-logo]')
  if (img.dataset.logo === url) return
  img.dataset.logo = url
  img.hidden = !url
  if (url) img.src = url
  else img.removeAttribute('src')
}

/* ------------------------------------------------------- programme board */

function cardsHtml(items) {
  const width = (1528 - 16 * (Math.max(4, items.length) - 1)) / Math.max(4, items.length)
  const pad = items.length > 4 ? 24 : 37
  const room = Math.floor(width - 2 * pad)
  return items
    .map(
      (it) => `<div class="pb-card" style="width:${width}px;--pb-pad:${pad}px">
        <div class="pb-what">
          <div><span class="pb-title" data-fit-box="${room}x140" data-fit-min="0.3">${escape(it.title)}</span></div>
          <div><span class="pb-sub" data-fit-box="${room}x66">${escape(it.sub)}</span></div>
        </div>
        <div class="pb-time ib-shine"><span>${escape(it.time.slice(0, 5))}</span></div>
      </div>`
    )
    .join('')
}

function drawCards(root, board, ms) {
  const items = boardItems(board.programme, board.data, serverNowMs())
  const key = JSON.stringify(items)
  if (board.key === key) return
  board.key = key
  // Old and new row are added up while they fade, as in the info bar
  root.querySelectorAll('.pb-row').forEach((old) => {
    old.classList.add('is-leaving')
    fadeTo(old, 'opacity', 0, ms, () => old.remove())
  })
  if (!items.length) return
  const row = document.createElement('div')
  row.className = 'pb-row'
  row.innerHTML = cardsHtml(items)
  row.style.opacity = '0'
  root.querySelector('.pb-cards').append(row)
  if (row.isConnected) fitTexts(root, row)
  fadeTo(row, 'opacity', 1, ms)
}

/** Draw the board in `.programme-board`, or bring the existing one up to date. */
export function renderProgrammeBoard(root, graphic, { canvasWidth, color, programme, assetUrl, animate }) {
  const data = graphic.data || {}
  const first = !boards.has(root)
  if (first) {
    buildFullScreen(root, 'pb-design')
    root.querySelector('.pb-design').innerHTML = `<div class="pb-box">
        <div class="pb-head"><span data-fit="1528"></span></div>
        <div class="pb-cards"></div>
        <img class="pb-logo" data-logo="" alt="" hidden />
      </div>`
    boards.set(root, {})
  }
  const board = boards.get(root)
  board.data = data
  board.programme = programme
  setScale(root, data.scale, BOARD_SCALE, canvasWidth)
  setColors(root, BOARD_COLORS, data, color)
  setLogo(root, data.logo ? assetUrl(data.logo) : '')
  syncBackground(root, data, assetUrl, animate)
  const changed = setText(root.querySelector('.pb-head span'), data.title)
  drawCards(root, board, first ? 0 : FADE_MS)
  if (changed && !first) fitTexts(root, root.querySelector('.pb-head'))
  if (!first) return
  // Widths can only be measured once the layer is on the page.
  requestAnimationFrame(() => fitTexts(root))
  boardTimer ??= setInterval(() => {
    for (const [root, board] of boards) {
      if (!root.isConnected) boards.delete(root)
      else drawCards(root, board, FADE_MS)
    }
    if (boards.size) return
    clearInterval(boardTimer)
    boardTimer = null
  }, 100)
}

/* -------------------------------------------------------- countdown card */

export function tickCountdownCard(root, data) {
  const target = new Date(data.targetDateTime || NaN).getTime()
  const remaining = Number.isNaN(target) ? 0 : Math.max(0, target - serverNowMs())
  root.classList.toggle('is-over', Boolean(data.hideWhenExpired) && !remaining)
  root.querySelector('.cc-line i').style.transform = `scaleX(${target ? countdownProgress(remaining, data.lineMinutes) : 0})`
  const count = root.querySelector('.cc-time')
  const text = formatRemaining(remaining)
  if (count.dataset.text === text) return
  const refit = count.dataset.text?.length !== text.length
  count.dataset.text = text
  count.innerHTML = digitsHtml(text)
  if (refit && root.isConnected) fitTexts(root, root.querySelector('.cc-clock'))
}

/** Draw the card in `.countdown-card`, or bring the existing one up to date. */
export function renderCountdownCard(root, graphic, { canvasWidth, color, assetUrl }) {
  const data = graphic.data || {}
  const first = !root.firstElementChild
  if (first) {
    root.innerHTML = `<div class="cc-design">
        <img class="cc-logo" data-logo="" alt="" hidden />
        <div class="cc-text"><span data-fit="734"></span></div>
        <div class="cc-clock ib-shine">
          <div class="cc-label"><span data-fit="380"></span></div>
          <div class="cc-count"><span class="cc-time" data-fit="400"></span></div>
          <div class="cc-line"><i></i></div>
        </div>
      </div>`
  }
  setScale(root, data.scale, COUNTDOWN_CARD_SCALE, canvasWidth)
  setColors(root, COUNTDOWN_CARD_COLORS, data, color)
  setLogo(root, data.logo ? assetUrl(data.logo) : '')
  const changed = [setText(root.querySelector('.cc-text span'), data.text), setText(root.querySelector('.cc-label span'), data.label)].some(Boolean)
  tickCountdownCard(root, data)
  if (first) requestAnimationFrame(() => fitTexts(root))
  else if (changed) fitTexts(root)
}

/* --------------------------------------------------------------- results */

function resultsHtml({ title, sub, label, rows }, count) {
  const height = Math.min(112, Math.floor(610 / count))
  return `${title || sub ? `<div class="rs-head"><span class="rs-title" data-fit="1400">${escape(title)}</span><span class="rs-sub" data-fit="1400">${escape(sub)}</span></div>` : ''}
    ${label ? `<div class="rs-label ib-shine"><i class="un-dot"></i><span data-fit="1240">${escape(label)}</span></div>` : ''}
    <div class="rs-rows" style="--rs-row:${height}px">${rows
      .map(
        (r) => `<div class="rs-row"><b>${escape(r.rank)}</b><span class="rs-who"><span data-fit="${r.country ? 740 : 880}" data-fit-min="0.4">${escape(r.name)}</span></span><i>${escape(r.country)}</i><span class="rs-value"><span data-fit="290">${escape(r.value)}</span></span></div>`
      )
      .join('')}</div>`
}

/** The parts of a full screen graphic; false when they were there already. */
function buildFullScreen(root, design) {
  if (root.firstElementChild) return false
  root.innerHTML = `<div class="fs-back"></div><div class="fs-content"><div class="fs-design ${design}"></div></div>`
  return true
}

/** Draw the card in `.results-card`; a change cross-fades. `live` is what the server last sent for it. */
export function renderResults(root, graphic, { canvasWidth, color, live, assetUrl, animate }) {
  const data = graphic.data || {}
  const first = buildFullScreen(root, 'rs-design')
  setScale(root, data.scale, RESULTS_SCALE, canvasWidth)
  syncBackground(root, data, assetUrl, animate)
  setColors(root, RESULTS_COLORS, data, color)
  // Another list was chosen and is still on its way: the old one stays until it is there
  if (resultsKey(data) && !live?.snapshot && !live?.status?.error) return
  const content = resultsContent(data, live?.snapshot)
  const key = JSON.stringify([content, resultsCount(data)])
  if (root.dataset.key === key) return
  root.dataset.key = key
  const ms = first ? 0 : FADE_MS
  root.querySelectorAll('.rs-face').forEach((old) => fadeTo(old, 'opacity', 0, ms, () => old.remove()))
  if (!content) return
  const face = document.createElement('div')
  face.className = 'rs-face'
  face.innerHTML = resultsHtml(content, resultsCount(data))
  face.style.opacity = '0'
  root.querySelector('.rs-design').append(face)
  if (face.isConnected) fitTexts(root, face)
  else requestAnimationFrame(() => fitTexts(root))
  fadeTo(face, 'opacity', 1, ms)
}

/* ------------------------------------------------------------ title card */

const TITLE_CAP = 132 // height of a capital in the design
const TITLE_START_MS = 440 // the first line, after the first frame of the background

/** Capitals get the height of the design, whatever the font. */
function sizeTitle(root) {
  const face = root.querySelector('.tc-face:last-child')
  if (!face) return
  const { fontFamily, fontWeight } = getComputedStyle(face)
  const context = document.createElement('canvas').getContext('2d')
  context.font = `${fontWeight} 1000px ${fontFamily}`
  const cap = context.measureText('H').actualBoundingBoxAscent
  if (cap > 0) root.style.setProperty('--tc-size', `${(TITLE_CAP / cap) * 1000}px`)
  if (face.isConnected) fitTexts(root, face)
}

/** The entrance of the After Effects design, frame by frame. */
function riseTitle(root) {
  const face = root.querySelector('.tc-face.is-rising')
  if (!face) return
  const lines = [...face.querySelectorAll('.tc-line span')]
  const { frames, stagger } = riseOf(lines.length)
  const start = root.classList.contains('has-entrance') ? TITLE_START_MS : 0
  const runs = lines.map((line, i) =>
    line.animate(frames.map((y) => ({ transform: `translateY(${y}px)` })), {
      delay: start + i * stagger * RISE_FRAME_MS,
      duration: (frames.length - 1) * RISE_FRAME_MS,
      fill: 'both'
    })
  )
  // Before its first frame a line is out of sight; at the end the edge it rose from is gone
  lines.forEach((line, i) => {
    line.style.visibility = 'hidden'
    line.animate([{ visibility: 'visible' }, { visibility: 'visible' }], { delay: start + i * stagger * RISE_FRAME_MS, duration: 1, fill: 'forwards' })
  })
  runs.at(-1)?.finished.then(() => {
    lines.forEach((line) => (line.style.visibility = ''))
    face.classList.remove('is-rising')
  }, () => {})
}

/** Draw `.title-card`. On air a new text cross-fades; the lines rise one by one only at the entrance. */
export function renderTitleCard(root, graphic, { canvasWidth, color, assetUrl, animate }) {
  const data = graphic.data || {}
  const first = buildFullScreen(root, 'tc-design')
  if (first) root.addEventListener('contentsin', () => riseTitle(root), { once: true })
  setScale(root, data.scale, TITLE_SCALE, canvasWidth)
  setColors(root, TITLE_COLORS, data, color)
  root.style.setProperty('--tc-font', data.font ? `'${String(data.font).replace(/['"\\\\;{}]/g, '')}', var(--brand-font)` : 'var(--brand-font)')
  const lines = titleLines(data)
  const key = JSON.stringify([lines, data.uppercase !== false, data.font])
  if (root.dataset.key === key) return syncBackground(root, data, assetUrl, animate)
  root.dataset.key = key
  const ms = first ? 0 : FADE_MS
  root.querySelectorAll('.tc-face').forEach((old) => fadeTo(old, 'opacity', 0, ms, () => old.remove()))
  const face = document.createElement('div')
  face.className = `tc-face${first && animate ? ' is-rising' : ''}${data.uppercase === false ? '' : ' is-uppercase'}`
  face.innerHTML = lines.map((line) => `<div class="tc-line"><i></i><span data-fit="1680">${escape(line)}</span></div>`).join('')
  face.style.opacity = '0'
  root.querySelector('.tc-design').append(face)
  if (face.isConnected) sizeTitle(root)
  else requestAnimationFrame(() => sizeTitle(root))
  fadeTo(face, 'opacity', 1, ms)
  syncBackground(root, data, assetUrl, animate)
}

// A font that arrives late changes every width.
document.fonts?.addEventListener?.('loadingdone', () => {
  for (const root of document.querySelectorAll('.countdown-card, .full-screen')) root.matches('.title-card') ? sizeTitle(root) : fitTexts(root)
})
