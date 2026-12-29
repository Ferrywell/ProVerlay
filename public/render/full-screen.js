/**
 * Full screen graphics on the render page. The background is up to three small
 * WebM clips: an entrance and an exit with transparency, and a loop in between.
 * In: entrance → loop, the contents come in on top of it. Out: first the
 * contents, then the background; only then is the layer removed.
 */
import { BACKGROUND_FIELDS } from '/public/shared/full-screen.js'

const BLEND_MS = 400 // entrance → loop
const EXIT_BLEND_MS = 160 // loop → exit
const CONTENT_OUT_MS = 280
const FADE_MS = 400 // where there is no clip
const FRAME_WAIT_MS = 700 // a clip that does not start never holds up the contents

/** Play from the start; `then` runs once, when the first frame is on screen (or did not come in time). */
function play(video, then = () => {}) {
  let done = false
  const go = (shown) => {
    if (done) return
    done = true
    clearTimeout(timer)
    then(shown)
  }
  const timer = setTimeout(() => go(false), FRAME_WAIT_MS)
  if (video.requestVideoFrameCallback) video.requestVideoFrameCallback(() => go(true))
  else video.addEventListener('timeupdate', () => go(true), { once: true })
  video.play().catch(() => go(false))
}

function clip(root, key, url) {
  if (!url) return null
  const video = document.createElement('video')
  Object.assign(video, { muted: true, playsInline: true, preload: 'auto', src: url })
  video.loop = key === 'background'
  video.className = 'fs-clip'
  video.dataset.clip = key
  root.querySelector('.fs-back').append(video)
  return video
}

const show = (video, on, ms = 0) => {
  video.style.transition = ms ? `opacity ${ms}ms linear` : 'none'
  video.style.opacity = on ? '1' : '0'
}

function enter(root, clips, animate) {
  const { backgroundIn: first, background: loop } = clips
  const contents = () => {
    root.classList.add('is-in')
    root.dispatchEvent(new Event('contentsin'))
  }
  // The whole picture is covered: what was on air below can go
  const covered = (ms) => setTimeout(() => root.dispatchEvent(new Event('covered', { bubbles: true })), ms)
  if (!animate || !first) {
    if (loop) play(loop, () => { show(loop, true, animate ? FADE_MS : 0); covered(FADE_MS) })
    return contents()
  }
  if (loop) loop.play().catch(() => {})
  play(first, (shown) => {
    contents()
    if (!shown) {
      if (loop) show(loop, true, FADE_MS)
      covered(FADE_MS)
      return
    }
    show(first, true)
    const left = Math.max(0, (first.duration - first.currentTime) * 1000 - BLEND_MS) || 0
    root.fsTimer = setTimeout(() => {
      if (root.classList.contains('is-out') || !loop) return
      show(loop, true) // still behind the entrance, which covers the picture by now
      show(first, false, BLEND_MS)
      covered(0)
    }, left)
  })
}

/** Bring the background of `.full-screen` up to date; the first call starts the entrance. */
export function syncBackground(root, data, assetUrl, animate) {
  const urls = Object.fromEntries(Object.keys(BACKGROUND_FIELDS).map((key) => [key, data[key] ? assetUrl(data[key]) : '']))
  const key = JSON.stringify(urls)
  if (root.dataset.background === key) return
  const first = root.dataset.background === undefined
  root.dataset.background = key
  clearTimeout(root.fsTimer)
  root.querySelector('.fs-back').replaceChildren()
  // Bottom to top: loop, entrance, exit
  const clips = Object.fromEntries(['background', 'backgroundIn', 'backgroundOut'].map((k) => [k, clip(root, k, urls[k])]))
  root.classList.toggle('has-entrance', Boolean(first && animate && clips.backgroundIn))
  enter(root, clips, first && animate)
}

/** Contents out, then the background. Returns how long that takes (ms). */
export function leaveFullScreen(root) {
  clearTimeout(root.fsTimer)
  root.classList.add('is-out')
  const back = root.querySelector('.fs-back')
  const exit = back.querySelector('[data-clip="backgroundOut"]')
  const others = [...back.children].filter((video) => video !== exit)
  const fade = () => {
    back.style.transition = `opacity ${FADE_MS}ms linear`
    back.style.opacity = '0'
  }
  if (!exit || !(exit.duration > 0)) {
    if (!back.children.length) return CONTENT_OUT_MS + 20
    setTimeout(fade, CONTENT_OUT_MS)
    return CONTENT_OUT_MS + FADE_MS + 40
  }
  setTimeout(() => {
    exit.addEventListener('ended', () => show(exit, false), { once: true })
    play(exit, (shown) => {
      if (!shown) return fade()
      show(exit, true, EXIT_BLEND_MS)
      setTimeout(() => others.forEach((video) => show(video, false)), EXIT_BLEND_MS)
    })
  }, CONTENT_OUT_MS)
  return CONTENT_OUT_MS + Math.max(exit.duration * 1000, FADE_MS) + FRAME_WAIT_MS
}

/** Free the decoders: a removed <video> may keep playing until it is collected. */
export function stopBackground(layer) {
  for (const video of layer.querySelectorAll('.fs-clip')) {
    video.pause()
    video.removeAttribute('src')
    video.load()
  }
}
