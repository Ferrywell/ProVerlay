/**
 * The programme: one list per project with what comes next and when. Every
 * "up next" graphic reads it, so a time is changed in one place. Shared by the
 * server, the render page and the control pages. No DOM access.
 *
 * state.programme = { items: [{ id, time, title, sub, enabled }], ...settings }
 * `time` is a time of day, 'HH:MM' or 'HH:MM:SS', on the current day.
 *
 * An item can be started by hand. From then on `run` is the day of that run,
 * `planned` the time (and `plannedOff` whether it was off) as it was before,
 * and `started` says that somebody started it. The next day the plan is back.
 */
export const PROGRAMME_DEFAULTS = Object.freeze({
  label: 'Up next',
  timeLabel: 'at',
  countdownLabel: 'Up next in',
  nowLabel: 'Now',
  timeSeconds: 10,
  countdownSeconds: 20,
  finalMinutes: 3,
  nowSeconds: 60
})
/** Lowest and highest value of the number settings. */
export const PROGRAMME_LIMITS = Object.freeze({ timeSeconds: [1, 600], countdownSeconds: [1, 600], finalMinutes: [0, 60], nowSeconds: [2, 1800] })
export const MAX_PROGRAMME_ITEMS = 200
const pad = (n) => String(n).padStart(2, '0')

/** '1520', '15.20', '9:05' or '15:20:30' → 'HH:MM' or 'HH:MM:SS'; null when it is not a time. */
export function cleanTime(value) {
  const text = String(value ?? '').trim()
  const m = text.match(/^(\d{1,2})[:.](\d{2})(?:[:.](\d{2}))?$/) || text.match(/^(\d{1,2})(\d{2})$/)
  if (!m) return null
  const [h, min, s] = [Number(m[1]), Number(m[2]), Number(m[3] || 0)]
  if (h > 23 || min > 59 || s > 59) return null
  return `${pad(h)}:${pad(min)}${s ? `:${pad(s)}` : ''}`
}

/** Move a time of day; null when it would leave the day. */
export function shiftTime(time, minutes) {
  const [h, m, s = 0] = time.split(':').map(Number)
  const total = h * 60 + m + minutes
  if (total < 0 || total >= 1440) return null
  return cleanTime(`${Math.floor(total / 60)}:${pad(total % 60)}:${pad(s)}`)
}

const runFields = (it) => ({
  ...(cleanTime(it.planned) ? { planned: cleanTime(it.planned) } : {}),
  ...(it.plannedOff ? { plannedOff: true } : {}),
  ...(it.started ? { started: true } : {})
})

/** The day of a run, as 'YYYY-MM-DD'. */
export function dayOf(ms) {
  const d = new Date(ms)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/**
 * Start an item now. What comes after it keeps its time, unless one of those
 * has passed already: then all of them move, so the time in between stays.
 */
export function startItems(items, id, nowMs) {
  const seconds = (time) => time.split(':').reduce((sum, n, i) => sum + Number(n) * [3600, 60, 1][i], 0)
  const plan = (it) => seconds(it.planned || it.time)
  const timeAt = (s) => (s < 86400 ? cleanTime(`${Math.floor(s / 3600)}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`) : null)
  const d = new Date(nowMs)
  const now = d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds()
  const item = items.find((it) => it.id === id)
  const follows = (it) => it.id !== id && plan(it) > plan(item)
  const move = items.some((it) => it.enabled && follows(it) && seconds(it.time) <= now)
  return items.map(({ started, ...it }) => {
    const kept = { ...it, planned: it.planned || it.time }
    if (it.id === id) return { ...kept, time: timeAt(now), started: true, enabled: true, ...(it.enabled ? {} : { plannedOff: true }) }
    if (move && follows(it)) return { ...kept, time: timeAt(now + plan(it) - plan(item)) || it.time }
    return { ...kept, ...(started && !follows(it) ? { started } : {}) }
  })
}

/** The planned times back. */
export const plannedItems = (items) =>
  items.map(({ planned, plannedOff, started, ...it }) => ({ ...it, time: planned || it.time, enabled: plannedOff ? false : it.enabled }))

/** Settings with defaults, and the valid items in order of time. */
export function programmeOf(state) {
  const p = state?.programme && typeof state.programme === 'object' ? state.programme : {}
  const items = (Array.isArray(p.items) ? p.items : [])
    .filter((it) => it && it.id && cleanTime(it.time))
    .map((it) => ({ id: it.id, time: cleanTime(it.time), title: String(it.title ?? ''), sub: String(it.sub ?? ''), enabled: it.enabled !== false, ...(p.run ? runFields(it) : {}) }))
  const seconds = (it) => it.time.padEnd(8, ':00')
  items.sort((a, b) => (seconds(a) < seconds(b) ? -1 : seconds(a) > seconds(b) ? 1 : 0))
  const settings = Object.fromEntries(Object.entries(PROGRAMME_DEFAULTS).map(([key, value]) => [key, p[key] ?? value]))
  return { ...settings, ...(p.run ? { run: String(p.run) } : {}), items }
}

/** When an item starts, on the day of `nowMs`. */
export function startMs(item, nowMs) {
  const [h, m, s = 0] = item.time.split(':').map(Number)
  return new Date(nowMs).setHours(h, m, s, 0)
}

/**
 * The item for the "up next" graphics: the first one that still has to start.
 * One that has just started stays for `nowSeconds` (its countdown then says
 * `nowLabel`), or until the next one starts. Items that are switched off are skipped.
 */
export function nextItem(programme, nowMs) {
  const items = programme.items.filter((it) => it.enabled)
  const started = items.filter((it) => startMs(it, nowMs) <= nowMs).at(-1)
  if (started && nowMs < startMs(started, nowMs) + programme.nowSeconds * 1000) return started
  return items.find((it) => startMs(it, nowMs) > nowMs) || null
}

/** What the countdown shows: the time left, or `nowLabel` from the start on. */
export const countdownText = (programme, remainingMs) => (remainingMs <= 0 && programme.nowLabel) || formatRemaining(remainingMs)

/** For the control pages. */
export const remainingText = (remainingMs) => (remainingMs > 0 ? `in ${formatRemaining(remainingMs)}` : 'now')

/** How long after its start an item can still be reported as "not started yet". */
export const LATE_MS = 30 * 60000

/**
 * The item that should have started, as long as the next one has not: `{ item, minutes }`,
 * with the steps of five minutes that put its start in the future again. Else null.
 */
export function lateItem(programme, nowMs) {
  const item = programme.items.filter((it) => it.enabled && startMs(it, nowMs) <= nowMs).at(-1)
  if (!item || item.started || nowMs - startMs(item, nowMs) > LATE_MS) return null
  return { item, minutes: (Math.floor((nowMs - startMs(item, nowMs)) / 300000) + 1) * 5 }
}

/** 'MM:SS'; from 100 minutes on 'H:MM:SS'. Rounded up, so 00:00 is the start itself. */
export function formatRemaining(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000))
  const minutes = Math.floor(total / 60)
  if (minutes < 100) return `${pad(minutes)}:${pad(total % 60)}`
  return `${Math.floor(minutes / 60)}:${pad(minutes % 60)}:${pad(total % 60)}`
}

/**
 * Which side of an "up next" graphic is on: 'time' ("Up next at 15:20") or
 * 'countdown'. They take turns, starting with the time at `sinceMs` (when this
 * item came on screen). In the last minutes the countdown stays, and a turn of
 * the time that would be cut short by that is skipped.
 */
export function nextFace(programme, remainingMs, sinceMs, nowMs) {
  const time = programme.timeSeconds * 1000
  const final = programme.finalMinutes * 60000
  const turn = Math.max(0, nowMs - sinceMs) % (time + programme.countdownSeconds * 1000)
  if (turn >= time) return 'countdown'
  return remainingMs + turn - time >= final ? 'time' : 'countdown'
}
