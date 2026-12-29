/**
 * Live results from the ISU Results API (long track speed skating).
 *
 * Only the lists that a Results widget has chosen are fetched. The rows live in
 * memory and go to the pages as the `resultsUpdate` socket event, never into
 * project.json. When the API fails, the last rows stay as they are.
 */
import { getState, onStateChange } from './state.js'
import { HttpError, badRequest } from './validation.js'
import { debugLog } from './debugLog.js'
import { demoLists, demoSnapshot } from './demoResults.js'
import { RESULTS_EVENT_RE, TEST_EVENT, competitionSnapshot, resultsKey, standingsSnapshot } from '../public/shared/results.js'

const ON_AIR_MS = 10_000
const DEMO_MS = 1000
const OFF_AIR_MS = 60_000
const LISTS_MS = 60_000
const TIMEOUT_MS = 8000

const baseUrl = () => process.env.PROVERLAY_ISU_URL || 'https://api.isuresults.eu'

const pollers = new Map() // "event|list" → { timer, nextAt, busy, onAir, snapshot, status }
const known = new Map() // "event|list" → last snapshot, so going back to a list also works offline
const lists = new Map() // path → { at, value }
let io = null
let unsubscribe = null

async function get(path) {
  const res = await fetch(baseUrl() + path, { signal: AbortSignal.timeout(TIMEOUT_MS), redirect: 'error' })
  if (!res.ok) throw new Error(res.status === 404 ? 'Not found at ISU Results' : `ISU Results answered HTTP ${res.status}`)
  return res.json()
}

/** Lists that hardly change are kept for a minute. */
async function getCached(path) {
  const recent = lists.get(path)
  if (recent && Date.now() - recent.at < LISTS_MS) return recent.value
  const value = await get(path)
  lists.set(path, { at: Date.now(), value })
  return value
}

function reason(err) {
  if (err?.name === 'TimeoutError') return 'ISU Results does not answer (timeout)'
  if (err?.cause || err instanceof SyntaxError) return 'ISU Results not reachable, check the internet connection'
  return err?.message || 'Unknown error'
}

const isDemo = (key) => key.startsWith(`${TEST_EVENT}|`)

async function fetchSnapshot(key, poller) {
  const [event, list] = key.split('|')
  if (isDemo(key)) return demoSnapshot(list, poller.onAir ? Date.now() - poller.onAirAt : 0)
  const [kind, id] = list.split(':')
  const root = `/events/${event}/`
  const isRace = kind === 'competition'
  const [rows, competitions, championships] = await Promise.all([
    get(isRace ? `${root}competitions/${id}/results/` : `${root}championships/${id}/standings/`),
    get(`${root}competitions/`), // says which results are official
    getCached(`${root}championships/`)
  ])
  return isRace
    ? competitionSnapshot(Number(id), { rows, competitions, championships })
    : standingsSnapshot(id, { rows, competitions, championships })
}

const payload = (key, { snapshot, status }) => ({ key, snapshot, status })

/** All live results that are in use, for a page that opens. */
export const liveResults = () => [...pollers].map(([key, poller]) => payload(key, poller))

function schedule(key, poller) {
  clearTimeout(poller.timer)
  const wait = isDemo(key) ? DEMO_MS : poller.onAir ? ON_AIR_MS : OFF_AIR_MS
  poller.timer = setTimeout(() => poll(key, poller), Math.max(0, poller.startedAt + wait - Date.now()))
}

async function poll(key, poller) {
  if (poller.busy) return
  poller.busy = true
  poller.startedAt = Date.now()
  const before = JSON.stringify(poller.snapshot)
  const { error } = poller.status
  try {
    poller.snapshot = await fetchSnapshot(key, poller)
    if (!isDemo(key)) known.set(key, poller.snapshot)
    poller.status = { error: '', updatedAt: new Date().toISOString() }
  } catch (err) {
    poller.status = { ...poller.status, error: reason(err) }
  }
  poller.busy = false
  if (pollers.get(key) !== poller) return // no longer wanted
  if (poller.status.error !== error) {
    debugLog('data', poller.status.error ? `ISU Results ${key}: ${poller.status.error}` : `ISU Results ${key}: connected`, {
      level: poller.status.error ? 'warn' : 'info'
    })
  }
  const changed = before !== JSON.stringify(poller.snapshot)
  if (changed && !isDemo(key)) debugLog('data', `ISU Results ${key}: new result (${poller.snapshot.rows.length} rows)`)
  if (changed || !isDemo(key)) io?.emit('resultsUpdate', payload(key, poller))
  schedule(key, poller)
}

/** Follow the state: which lists are chosen, and which of them are on air. */
function reconcile(state) {
  const wanted = new Map()
  for (const g of state?.graphics || []) {
    const key = g.type === 'results' ? resultsKey(g.data) : ''
    if (key) wanted.set(key, wanted.get(key) || Boolean(g.visible))
  }
  for (const [key, poller] of pollers) {
    if (wanted.has(key)) continue
    clearTimeout(poller.timer)
    pollers.delete(key)
  }
  for (const [key, onAir] of wanted) {
    const existing = pollers.get(key)
    if (!existing) {
      const poller = { timer: null, startedAt: 0, busy: false, onAir, onAirAt: Date.now(), snapshot: known.get(key) || null, status: { error: null, updatedAt: null } }
      pollers.set(key, poller)
      poll(key, poller)
    } else if (existing.onAir !== onAir) {
      existing.onAir = onAir
      existing.onAirAt = Date.now()
      if (!existing.busy) schedule(key, existing)
    }
  }
}

const orFail = (promise) =>
  promise.catch((err) => {
    throw new HttpError(502, reason(err))
  })

/** Events to choose from, newest first. */
export async function isuEvents() {
  const answer = await orFail(getCached('/events/?limit=100'))
  return (answer.results || answer).map((e) => ({ id: e.isuId, name: e.name, start: e.start, end: e.end, city: e.track?.city || '' }))
}

/** The distances and standings of an event. */
export async function isuLists(event) {
  if (!RESULTS_EVENT_RE.test(event)) throw badRequest('event: expected an ISU event id such as 2027_NED_0002')
  if (event === TEST_EVENT) return demoLists()
  const [competitions, championships] = await orFail(
    Promise.all([getCached(`/events/${event}/competitions/`), getCached(`/events/${event}/championships/`)])
  )
  return {
    competitions: competitions.map((c) => ({ id: `competition:${c.scheduleNumber}`, name: c.title, start: c.start })),
    standings: championships.map((c) => ({ id: `standings:${c.identifier}`, name: c.name }))
  }
}

export function initIsuResults(server) {
  io = server
  unsubscribe?.()
  unsubscribe = onStateChange(reconcile)
  reconcile(getState())
}

export function shutdownIsuResults() {
  unsubscribe?.()
  unsubscribe = null
  for (const poller of pollers.values()) clearTimeout(poller.timer)
  pollers.clear()
  known.clear()
  lists.clear()
  io = null
}
