/** Results widget: the first few of a race, or the standings of a championship. No DOM access. */

/** Size in % of the design (1400 px wide on a 1920 canvas). */
export const RESULTS_SCALE = Object.freeze({ min: 20, max: 300, fallback: 100 })
export const RESULTS_COUNT = Object.freeze({ min: 1, max: 10, fallback: 3 })
export const RESULTS_SOURCES = Object.freeze({ isu: 'Live from ISU Results', manual: 'Typed in' })
export const RESULTS_LANGUAGES = Object.freeze({ en: 'English (6:01.61)', nl: 'Dutch (6.01,61)' })

/** Who says whether a result is final: the ISU, or the operator. */
export const RESULTS_STATUS = Object.freeze({ auto: 'Automatic', provisional: 'Provisional', final: 'Final' })

/** The event with made-up results (server/demoResults.js). */
export const TEST_EVENT = 'TEST'
export const RESULTS_EVENT_RE = /^(\d{4}_[A-Z]{3}_\d{4}|TEST)$/
export const RESULTS_LIST_RE = /^(competition:\d{1,4}|standings:[A-Za-z0-9_-]{1,80})$/

/** Colours, with the brand colour (CSS) used when a field is left empty. */
export const RESULTS_COLORS = Object.freeze({
  headText: { label: 'Title text', fallback: '#ffffff' },
  clock: { label: 'Label background', fallback: 'var(--secondary)' },
  clock2: { label: 'Label, 2nd color', fallback: '' },
  clockText: { label: 'Label text', fallback: '#ffffff' },
  box: { label: 'Row background', fallback: '#ffffff' },
  boxText: { label: 'Row text', fallback: 'var(--primary)' }
})

const WORDS = {
  en: {
    F: 'Women', M: 'Men', nth: ['1st', '2nd', '3rd'], standings: 'Standings',
    result: 'Result', provisional: 'Provisional', final: 'Final standings',
    after: (n) => `After ${n} distance${n === 1 ? '' : 's'}`
  },
  nl: {
    F: 'Vrouwen', M: 'Mannen', nth: ['1e', '2e', '3e'], standings: 'Klassement',
    result: 'Uitslag', provisional: 'Tussenstand', final: 'Eindstand',
    after: (n) => `Na ${n} afstand${n === 1 ? '' : 'en'}`
  }
}

export const resultsCount = (data) =>
  Math.min(RESULTS_COUNT.max, Math.max(RESULTS_COUNT.min, Math.round(Number(data?.count)) || RESULTS_COUNT.fallback))

const isManual = (data) => data?.source === 'manual'

/** Which live result a widget wants, or '' (typed in, or nothing chosen yet). */
export const resultsKey = (data) =>
  !isManual(data) && RESULTS_EVENT_RE.test(data?.event) && RESULTS_LIST_RE.test(data?.list) ? `${data.event}|${data.list}` : ''

/* ------------------------------------------------- answers of the ISU API */

/** A time as on the scoreboard: hundredths. The API adds a third decimal. */
const cleanResult = (value) => String(value ?? '').replace(/(\.\d\d)\d$/, '$1')

const PREFIXES = /^((van|von|de|den|der|het|'t|ten|ter|te|in|op|la|le)\s+)+/i

function person(row) {
  const who = row.competitor?.skater || row.team || {}
  // The ISU writes "Van De Bunt"; after a first name that is "van de Bunt" in Dutch
  const lastName = who.country === 'NED' ? String(who.lastName ?? '').replace(PREFIXES, (p) => p.toLowerCase()) : who.lastName
  return { name: [who.firstName, lastName].filter(Boolean).join(' ') || String(who.name ?? ''), country: String(who.country ?? '') }
}

/** Ranked rows only: no skaters who still have to start, stopped or were disqualified. */
const ranked = (rows, value) =>
  (Array.isArray(rows) ? rows : [])
    .filter((r) => r && Number(r.rank) > 0 && !r.status)
    .sort((a, b) => a.rank - b.rank)
    .slice(0, RESULTS_COUNT.max)
    .map((r) => ({ rank: Number(r.rank), ...person(r), value: value(r) }))

const stageNumber = (stage) => Number(/\/competitions\/(\d+)\//.exec(stage?.competition)?.[1])

/** One competition, with its place in a championship (such as the 2nd 500 m of the sprint). */
export function competitionSnapshot(number, { rows, competitions = [], championships = [] }) {
  const byNumber = (n) => competitions.find((c) => Number(c.scheduleNumber) === n)
  const competition = byNumber(number)
  const championship = championships.find((c) => c.stages?.some((s) => stageNumber(s) === number))
  const meters = competition?.type === 'ID' ? Number(competition.distance?.distance) || 0 : 0
  const same = (championship?.stages || []).map(stageNumber).filter((n) => meters && Number(byNumber(n)?.distance?.distance) === meters)
  return {
    kind: 'competition',
    meters,
    name: String(competition?.title ?? '').replace(/\s+(wo)?men\b.*$/i, ''),
    nth: same.length > 1 ? same.indexOf(number) + 1 : 0,
    group: championship?.type || '',
    category: competition?.category || '',
    official: Boolean(competition?.isOfficial),
    rows: ranked(rows, (r) => cleanResult(r.time))
  }
}

export function standingsSnapshot(identifier, { rows, competitions = [], championships = [] }) {
  const championship = championships.find((c) => c.identifier === identifier)
  const stages = championship?.stages || []
  const finished = stages.filter((s) => competitions.some((c) => Number(c.scheduleNumber) === stageNumber(s) && c.isOfficial)).length
  const reached = Math.max(0, ...(Array.isArray(rows) ? rows : []).map((r) => Number(r?.lastStage) || 0))
  return {
    kind: 'standings',
    group: championship?.type || '',
    category: championship?.category || '',
    stages: stages.length,
    reached,
    official: reached > 0 && finished >= reached,
    rows: ranked(rows, (r) => String(r.totalPoints ?? ''))
  }
}

/* --------------------------------------------------------- what is shown */

const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1)

function labelOf(snapshot, status, words) {
  const final = status === 'final' || (status !== 'provisional' && snapshot.official)
  if (!final) return words.provisional
  if (snapshot.kind === 'competition') return words.result
  return snapshot.reached >= snapshot.stages ? words.final : words.after(snapshot.reached)
}

/**
 * The texts of the card: `{ title, sub, label, rows }`, or null when there is
 * nothing to show (no result yet, or nothing typed in).
 */
export function resultsContent(data, snapshot) {
  const count = resultsCount(data)
  if (isManual(data)) {
    const typed = data.manual || {}
    const rows = Array.from({ length: count }, (_, i) => ({ rank: i + 1, name: '', country: '', value: '', ...typed.rows?.[i + 1] }))
      .filter((r) => String(r.name).trim())
    return rows.length ? { title: typed.title || '', sub: typed.sub || '', label: typed.label || '', rows } : null
  }
  if (!snapshot?.rows?.length) return null
  const language = Object.hasOwn(WORDS, data?.language) ? data.language : 'en'
  const words = WORDS[language]
  const number = (value) => (language === 'nl' ? value.replace('.', ',').replace(':', '.') : value)
  const race = snapshot.meters ? `${snapshot.meters}M` : snapshot.name
  const people = words[snapshot.category] || ''
  return {
    title: snapshot.kind === 'standings' ? words.standings : [words.nth[snapshot.nth - 1], race].filter(Boolean).join(' '),
    sub: snapshot.group ? [capital(snapshot.group), people.toLowerCase()].filter(Boolean).join(' ') : people,
    label: labelOf(snapshot, data?.status, words),
    rows: snapshot.rows.slice(0, count).map((r) => ({ ...r, value: number(r.value) }))
  }
}
