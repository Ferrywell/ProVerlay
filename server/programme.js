/** The programme (what comes next, and when). The model is in public/shared/programme.js. */
import crypto from 'crypto'
import {
  MAX_PROGRAMME_ITEMS,
  PROGRAMME_DEFAULTS,
  PROGRAMME_LIMITS,
  cleanTime,
  dayOf,
  plannedItems,
  programmeOf,
  shiftTime,
  startItems,
  startMs
} from '../public/shared/programme.js'
import { sourceTable } from './dataSources.js'
import { getState, updateState } from './state.js'
import { HttpError, badRequest } from './validation.js'

export const getProgramme = () => programmeOf(getState())

async function change(fn) {
  await updateState((current) => {
    const programme = programmeOf(current)
    return { ...current, programme: { ...programme, ...fn(programme) } }
  })
  return getProgramme()
}

/** The valid fields of an item in `body` (only those that are there). */
function itemFields(body) {
  const out = {}
  if (body.time !== undefined) {
    out.time = cleanTime(body.time)
    if (!out.time) throw badRequest('time: expected a time of day such as 15:20')
  }
  for (const key of ['title', 'sub']) {
    if (body[key] === undefined) continue
    if (typeof body[key] !== 'string' || body[key].length > 200) throw badRequest(`${key}: expected at most 200 characters`)
    out[key] = body[key].trim()
  }
  if (out.title === '') throw badRequest('title: expected a text')
  if (body.enabled !== undefined) {
    if (typeof body.enabled !== 'boolean') throw badRequest('enabled: expected true or false')
    out.enabled = body.enabled
  }
  return out
}

export function addProgrammeItem(body) {
  const fields = itemFields({ time: '', title: '', ...body })
  const item = { sub: '', enabled: true, ...fields, id: `item-${crypto.randomUUID().slice(0, 8)}` }
  return change(({ items }) => {
    if (items.length >= MAX_PROGRAMME_ITEMS) throw badRequest(`At most ${MAX_PROGRAMME_ITEMS} programme items`)
    return { items: [...items, item] }
  })
}

/** Replace the list by the rows of a data source. Rows without a time or title are left out. */
export async function importProgramme({ sourceId, columns }) {
  const table = sourceTable(String(sourceId || ''))
  if (!columns?.time || !columns?.title) throw badRequest('Choose the columns for the time and the title')
  const cell = (row, field) => (columns[field] ? String(row[columns[field]] ?? '').trim() : '')
  const items = table.rows
    .map((row) => ({ time: cleanTime(cell(row, 'time')), title: cell(row, 'title').slice(0, 200), sub: cell(row, 'sub').slice(0, 200) }))
    .filter((it) => it.time && it.title)
    .slice(0, MAX_PROGRAMME_ITEMS)
    .map((it) => ({ ...it, enabled: true, id: `item-${crypto.randomUUID().slice(0, 8)}` }))
  if (!items.length) throw badRequest('No row has both a time such as 15:20 and a title')
  return { programme: await change(() => ({ items })), added: items.length, skipped: table.rows.length - items.length }
}

const requireItem = (items, id) => {
  if (!items.some((it) => it.id === id)) throw new HttpError(404, 'Programme item not found')
}

export function updateProgrammeItem(id, body) {
  const fields = itemFields(body)
  return change(({ items }) => {
    requireItem(items, id)
    // A time that is typed in is the new plan
    return { items: items.map((it) => (it.id === id ? { ...it, ...fields, ...(fields.time ? { planned: undefined, started: undefined } : {}) } : it)) }
  })
}

export function deleteProgrammeItem(id) {
  return change(({ items }) => {
    requireItem(items, id)
    return { items: items.filter((it) => it.id !== id) }
  })
}

/** Running late or early: move everything that still has to start, and with `from` also that item and all after it. */
export function shiftProgramme({ minutes, from }) {
  if (!Number.isInteger(minutes) || !minutes || Math.abs(minutes) > 720) throw badRequest('minutes: expected a whole number')
  const now = Date.now()
  return change(({ items }) => {
    if (from !== undefined) requireItem(items, from)
    const first = from === undefined ? items.length : items.findIndex((it) => it.id === from)
    return {
      items: items.map((it, i) => {
        if (startMs(it, now) <= now && i < first) return it
        const time = shiftTime(it.time, minutes)
        if (!time) throw badRequest(`"${it.title}" would move to another day`)
        return { ...it, time, started: undefined }
      })
    }
  })
}

let before = null // the items before the last start, for Undo

/** Start an item now, whatever its time was. */
export function startProgrammeItem(id) {
  const now = Date.now()
  return change((programme) => {
    requireItem(programme.items, id)
    before = { projectId: getState().projectId, run: programme.run, items: programme.items }
    return { run: dayOf(now), items: startItems(programme.items, id, now) }
  })
}

export function undoProgrammeStart() {
  if (!before || before.projectId !== getState().projectId) throw new HttpError(409, 'There is nothing to undo')
  const { run, items } = before
  before = null
  return change(() => ({ run, items }))
}

/** Back to the planned times. */
export const resetProgramme = () => change(({ items }) => ({ run: undefined, items: plannedItems(items) }))

/** A run by hand is for one day: the next day the plan is back. */
export function endOldRun() {
  const { run } = getProgramme()
  if (run && run !== dayOf(Date.now())) return resetProgramme()
}

export function updateProgrammeSettings(body) {
  const out = {}
  for (const key of Object.keys(PROGRAMME_DEFAULTS)) {
    if (body[key] === undefined) continue
    const limits = PROGRAMME_LIMITS[key]
    if (limits) {
      if (!Number.isFinite(body[key]) || body[key] < limits[0] || body[key] > limits[1]) {
        throw badRequest(`${key}: expected ${limits[0]} to ${limits[1]}`)
      }
    } else if (typeof body[key] !== 'string' || body[key].length > 40) {
      throw badRequest(`${key}: expected at most 40 characters`)
    }
    out[key] = body[key]
  }
  return change(() => out)
}
