/**
 * What is not ready yet: files and fonts that are missing, rows that need a
 * look, and the show check. Only advice; nothing here changes or blocks
 * anything. No DOM access.
 */
import { firstFamily, withBrand } from './brand.js'
import { DATA_LISTS, DATA_TEXTS, listOf } from './data-lists.js'
import { clearable, groupsOf } from './groups.js'
import { TEST_EVENT } from './results.js'
import { lateItem, nextItem, programmeOf, startMs } from './programme.js'
import { fontFamilyOfFile } from './project-fonts.js'

/* ---------------------------------------------------------- files and fonts */

const FILE_RE = /^[^/\\{}:]+\.(png|apng|jpe?g|webp|gif|svg|json|webm)$/i
const FILE_KEYS = new Set(['src', 'logo', 'logoOnBrand', 'background', 'backgroundIn', 'backgroundOut'])
export const FONT_FILE_RE = /\.(ttf|otf|woff2?)$/i

/** A file name of this project, also from an old full address; '' for anything else. */
function fileName(value) {
  if (typeof value !== 'string') return ''
  const own = value.match(/^\/projects\/[^/]+\/assets\/([^/?#]+)/)?.[1]
  try {
    return own ? decodeURIComponent(own) : FILE_RE.test(value.trim()) ? value.trim() : ''
  } catch {
    return ''
  }
}

function walk(value, visit, key = '') {
  if (Array.isArray(value)) value.forEach((v) => walk(v, visit, key))
  else if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) walk(v, visit, k)
  else visit(key, value)
}

/** file name → [where it is used] (widget names, "Brand", "Custom CSS"). */
export function fileUsage(state, css = '') {
  const used = new Map()
  const add = (file, where) => file && used.set(file, [...new Set([...(used.get(file) || []), where])])
  walk(state.brand?.files, (key, value) => add(fileName(value), 'Brand'))
  add(fileName(state.brand?.fontUrl), 'Brand')
  for (const raw of state.graphics || []) {
    const g = withBrand(state.brand, raw)
    walk(g.data, (key, value) => FILE_KEYS.has(key) && add(fileName(value), g.name || g.id))
  }
  for (const [, file] of css.matchAll(/assets\/([^)"'\s?#]+)/g)) {
    try {
      add(decodeURIComponent(file), 'Custom CSS')
    } catch {
      /* not a file name */
    }
  }
  return used
}

const plain = (name) => String(name).replace(/['"\s_-]/g, '').toLowerCase()
const ALWAYS_THERE = new Set(['', 'inter', 'applesystem', 'blinkmacsystemfont', 'systemui', 'sansserif', 'serif', 'monospace', 'inherit'])

/** family → [where it is used]. `motionFonts`: file → [{ layer, family }] from the After Effects files. */
export function fontUsage(state, motionFonts = {}) {
  const used = new Map()
  const add = (family, where) => {
    const name = firstFamily(family)
    if (name) used.set(name, [...new Set([...(used.get(name) || []), where])])
  }
  add(state.brand?.fontFamily, 'Brand')
  for (const raw of state.graphics || []) {
    const g = withBrand(state.brand, raw)
    const where = g.name || g.id
    walk(g.data, (key, value) => (key === 'font' || key === 'fontFamily') && typeof value === 'string' && add(value, where))
    const parts =
      g.type === 'motion'
        ? [{ src: g.data?.src, own: (layer) => g.data?.overrides?.[layer]?.fontFamily }]
        : g.type === 'lowerThirds'
          ? ['left', 'right'].map((side) => ({ src: g.data?.[side]?.src, own: (layer) => g.data?.font && g.data[side].layers?.includes(layer) }))
          : []
    for (const { src, own } of parts) for (const { layer, family } of motionFonts[src] || []) if (!own(layer)) add(family, where)
  }
  return used
}

/** { files: [{ name, where }], fonts: [{ name, where }] } that are used, but not in the project. */
export function missingAssets(state, assets, motionFonts) {
  const there = new Set(assets.map((a) => a.filename))
  const families = new Set(assets.filter((a) => FONT_FILE_RE.test(a.filename)).map((a) => plain(fontFamilyOfFile(a.filename))))
  if (state.brand?.fontUrl) families.add(plain(firstFamily(state.brand.fontFamily)))
  const known = (family) => ALWAYS_THERE.has(plain(family)) || families.has(plain(family)) || families.has(plain(fontFamilyOfFile(`${family}.otf`)))
  const list = (used, ok) => [...used].filter(([name]) => !ok(name)).map(([name, where]) => ({ name, where }))
  return { files: list(fileUsage(state), (f) => there.has(f) || FONT_FILE_RE.test(f)), fonts: list(fontUsage(state, motionFonts), known) }
}

/* ------------------------------------------------------------- rows (Prepare) */

export const LONG_NAME = 28
const TEST_RE = /\b(test|lorem|ipsum|xxx+|asdf\w*)\b/i
const text = (value) => String(value ?? '').trim()

/** Notes for one list: row id → [note]. `kind` is a widget type or 'programme'. */
export function rowNotes(kind, rows) {
  const notes = new Map()
  const add = (id, note) => notes.set(id, [...(notes.get(id) || []), note])
  const active = rows.filter((r) => r.enabled !== false)
  const double = (key, note) => {
    const seen = new Set()
    for (const r of active) {
      const value = text(r.row[key]).toLowerCase()
      if (value && seen.has(value)) add(r.id, note)
      seen.add(value)
    }
  }
  if (kind === 'programme') double('time', 'Same time as another item: only the last one counts')
  if (kind === 'lowerThirds' || kind === 'lowerThirdShow') {
    const role = kind === 'lowerThirds' ? 'role' : 'title'
    double('name', 'This name is in the list twice')
    for (const r of active) {
      if (!text(r.row[role])) add(r.id, 'No role: the second line stays empty')
      const long = text(r.row.name).length
      if (long > LONG_NAME) add(r.id, `Long name (${long} characters): check how it looks`)
    }
  }
  if (kind === 'infoBar' || kind === 'customTicker') {
    const key = DATA_LISTS[kind].columns[0][0]
    double(key, 'This line is in the list twice')
    for (const r of active) if (text(r.row[key]) && !/\s/.test(text(r.row[key]))) add(r.id, 'Only one word: is this a test line?')
  }
  if (kind === 'quizShow') double('question', 'This question is in the list twice')
  for (const r of active) if (Object.values(r.row).some((v) => typeof v === 'string' && TEST_RE.test(v))) add(r.id, 'Looks like a test')
  return notes
}

/** Note for a single text of a widget ('' when it is fine). */
export function textNote(type, key, value) {
  if (type === 'titleCard' && !text(value)) return 'Empty: only the background would show'
  return TEST_RE.test(text(value)) ? 'Looks like a test' : ''
}

/** How many rows and texts need a look, in the whole project. */
export function countNotes(state, itemToRow) {
  let count = rowNotes('programme', programmeOf(state).items.map((it) => ({ id: it.id, row: it, enabled: it.enabled }))).size
  for (const g of state.graphics || []) {
    const spec = DATA_LISTS[g.type]
    if (spec) count += rowNotes(g.type, listOf(g).map((it) => ({ id: it.id, row: itemToRow(spec, it), enabled: it.enabled !== false }))).size
    for (const [key] of DATA_TEXTS[g.type] || []) if (textNote(g.type, key, g.data?.[key])) count++
  }
  return count
}

/* --------------------------------------------------------------- show check */

const list = (names) => (names.length > 3 ? `${names.slice(0, 3).join(', ')} and ${names.length - 3} more` : names.join(', '))
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const localDay = (ms) => {
  const d = new Date(ms)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/**
 * The show check: { id, ok, title, detail, href, link }[], what needs a look first.
 * outputs: open render pages; notes: countNotes(); events: ISU events, or null when they could not be read.
 */
export function showCheck({ state, assets, motionFonts, outputs, notes, now, events = null }) {
  const checks = []
  const add = (id, ok, title, detail = '', href = '', link = '') => checks.push({ id, ok, title, detail, href, link })
  const graphics = state.graphics || []

  const missing = missingAssets(state, assets, motionFonts)
  const gone = [...missing.files, ...missing.fonts.map((f) => ({ ...f, name: `${f.name} (font)` }))]
  add('files', !gone.length, gone.length ? `Missing: ${list(gone.map((m) => m.name))}` : 'All files and fonts are there', gone.map((m) => `${m.name}: ${list(m.where)}`).join('. '), '/project', 'Brand and files')

  const real = outputs.filter((o) => !o.preview)
  add('output', real.length > 0, real.length ? `${plural(real.length, 'output')} open` : 'No output is open: is vMix or OBS running?', real.map((o) => o.label).join(', '), '', '')

  const programme = programmeOf(state)
  const items = programme.items.filter((it) => it.enabled)
  if (programme.items.length) {
    const late = lateItem(programme, now)?.item
    const next = nextItem(programme, now)
    const nameOf = (it) => `${it.time.slice(0, 5)} ${it.title}`
    const title = !items.length ? 'Every item of the programme is switched off' : late && late !== next ? `${nameOf(late)} should have started` : !next ? 'The programme is over for today' : `Next in the programme: ${nameOf(next)}`
    add('programme', Boolean(next) && (!late || late === next), title, next ? `${plural(items.filter((it) => startMs(it, now) > now).length, 'item')} still to come` : '', '/show#programme', 'Programme')
  }

  if (programme.run) add('run', false, 'The programme runs on other times than planned', 'Items were started by hand.', '/show#programme', 'Programme')

  const on = clearable(state)
  add('onair', !on.length, on.length ? `Already on air: ${list(on.map((g) => g.name || g.id))}` : 'Nothing is on air that should be off', '', '/show', 'Show')
  const hidden = groupsOf(state).filter((group) => group.hidden)
  if (hidden.length) add('groups', false, `Hidden: ${list(hidden.map((g) => g.name))}`, 'What is in this group does not show, also when it is on.', '/show', 'Show')

  for (const g of graphics.filter((x) => x.type === 'results' && x.data?.source === 'isu')) {
    if (g.data.event === TEST_EVENT) {
      add(`results-${g.id}`, !g.visible, `${g.name} uses made-up test results`, 'Only for a demo. Do not put it on air in the show.', `/control?configure=${encodeURIComponent(g.id)}`, 'Settings')
      continue
    }
    const event = events?.find((e) => e.id === g.data.event)
    const today = localDay(now)
    const right = event && today >= event.start && today <= event.end
    const detail = event ? `${event.name}, ${event.start} to ${event.end}` : g.data.event ? `Event ${g.data.event}${events ? '' : '. The list of events could not be read'}` : 'No event chosen'
    add(`results-${g.id}`, Boolean(right), right ? `${g.name} follows the event of today` : `${g.name}: the chosen event is not today`, detail, `/control?configure=${encodeURIComponent(g.id)}`, 'Settings')
  }

  for (const g of graphics.filter((x) => x.type === 'infoBar')) {
    const [, day, month] = text(g.data?.date).match(/\b(\d{1,2})[/.-](\d{1,2})\b/) || []
    const d = new Date(now)
    if (day && (Number(day) !== d.getDate() || Number(month) !== d.getMonth() + 1)) {
      add(`date-${g.id}`, false, `${g.name} shows ${text(g.data.date)}`, 'That is not the date of today.', `/control?configure=${encodeURIComponent(g.id)}`, 'Settings')
    }
  }

  for (const g of graphics.filter((x) => x.type === 'streamCountdown')) {
    const target = Date.parse(g.data?.targetDateTime)
    if (!(target > now)) add(`countdown-${g.id}`, false, `${g.name} is at zero`, 'Set the time before it goes on air.', `/show#${encodeURIComponent(g.id)}`, 'Countdown')
  }

  const broken = (state.dataSources || []).filter((s) => s.status?.error)
  if (broken.length) add('sources', false, `Not updated: ${list(broken.map((s) => s.name))}`, 'The last good copy is used.', `/data#source-${broken[0].id}`, 'Data source')

  const tests = graphics.filter((g) => TEST_RE.test(g.name || ''))
  if (tests.length) add('names', false, `Still a test: ${list(tests.map((g) => g.name))}`, '', '/control', 'Widgets')

  add('rows', !notes, notes ? `${plural(notes, 'text')} to look at` : 'Names, texts and times look fine', '', notes ? '/data?look=1' : '/data', 'Prepare')

  return checks.sort((a, b) => a.ok - b.ok)
}

