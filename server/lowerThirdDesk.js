/** Lower thirds widget: the list of people and the take. The model is in public/shared/lower-third-desk.js. */
import crypto from 'crypto'
import { DESK_SIDES, MAX_PEOPLE, MAX_TEXT, SIDE_IDS, settleDesk, sideStatus } from '../public/shared/lower-third-desk.js'
import { getState, onStateChange, updateGraphic, updateState } from './state.js'
import { HttpError, badRequest } from './validation.js'

const newId = (kind) => `${kind}-${crypto.randomUUID().slice(0, 8)}`

/** Change `data` of a Lower thirds widget; `fn(graphic)` returns the graphic. */
const change = (id, fn) =>
  updateGraphic(id, (g) => {
    if (g.type !== 'lowerThirds') throw badRequest('This is not a Lower thirds widget')
    return settleDesk(fn(g))
  })

const withData = (g, data) => ({ ...g, data: { ...g.data, ...data } })

function personFields(body) {
  const out = {}
  for (const key of ['name', 'role']) {
    if (body?.[key] === undefined) continue
    if (typeof body[key] !== 'string' || body[key].length > MAX_TEXT) throw badRequest(`${key}: expected at most ${MAX_TEXT} characters`)
    out[key] = body[key].trim()
  }
  if (out.name === '') throw badRequest('name: expected a text')
  return out
}

const requirePerson = (g, personId) => {
  if (!g.data.people.some((p) => p.id === personId)) throw new HttpError(404, 'Person not found')
}

/** A list from a data source is edited there: a change here would be gone at the next update. */
const changePeople = (id, fn) =>
  change(id, (g) => {
    if (g.data.dataBinding) throw new HttpError(409, 'These names come from a data source; change them there, or unlink the list on the Data page')
    return fn(g)
  })

/** `{ people: [{ name, role }], at? }`, added in this order, at the end or at place `at`. */
export function addPeople(id, { people, at }) {
  if (at !== undefined && (!Number.isInteger(at) || at < 0)) throw badRequest('at: expected a place in the list')
  if (!Array.isArray(people) || !people.length) throw badRequest('people: expected a list')
  const added = people.map((p) => ({ role: '', ...personFields({ name: '', ...p }), id: newId('person') }))
  return changePeople(id, (g) => {
    if (g.data.people.length + added.length > MAX_PEOPLE) throw badRequest(`At most ${MAX_PEOPLE} people`)
    const list = [...g.data.people]
    list.splice(at ?? list.length, 0, ...added)
    return withData(g, { people: list })
  })
}

/** A correction shows everywhere, also on air. */
export function updatePerson(id, personId, body) {
  const fields = personFields(body)
  return changePeople(id, (g) => {
    requirePerson(g, personId)
    return withData(g, { people: g.data.people.map((p) => (p.id === personId ? { ...p, ...fields } : p)) })
  })
}

/** Not while in the picture: nobody could correct the name any more. */
export function deletePerson(id, personId) {
  return changePeople(id, (g) => {
    requirePerson(g, personId)
    if (SIDE_IDS.some((side) => sideStatus(g, side).live?.id === personId)) throw new HttpError(409, 'This person is on air; take them off first')
    const sides = Object.fromEntries(SIDE_IDS.filter((side) => g.data[side].personId === personId).map((side) => [side, { ...g.data[side], personId: '' }]))
    return withData(g, { people: g.data.people.filter((p) => p.id !== personId), ...sides })
  })
}

/** `{ left?: personId, right?: personId }`: who is ready where ('' for nobody). */
export function makeReady(id, body) {
  return change(id, (g) => {
    let next = g
    for (const side of SIDE_IDS) {
      const personId = body[side]
      if (personId === undefined) continue
      if (personId !== '') requirePerson(g, personId)
      next = withData(next, { [side]: { ...next.data[side], personId } })
      // The same person is never ready on both sides: the last choice counts
      const other = side === 'left' ? 'right' : 'left'
      if (personId && next.data[other].personId === personId) next = withData(next, { [other]: { ...next.data[other], personId: '' } })
    }
    return next
  })
}

/**
 * `{ on: ['left'], off: ['right'] }`, in one step. A side that is on air with
 * somebody else gets a new `take`: the render plays the exit first.
 */
export function takeSides(id, { on = [], off = [] }) {
  for (const list of [on, off]) if (!Array.isArray(list) || list.some((s) => !SIDE_IDS.includes(s))) throw badRequest('on, off: expected "left" and/or "right"')
  return change(id, (g) => {
    const sides = Object.fromEntries(SIDE_IDS.map((side) => [side, { ...g.data[side], on: sideStatus(g, side).onAir && !off.includes(side) }]))
    for (const side of on) {
      const { src, onAir, ready, swap } = sideStatus(g, side)
      if (!src) throw badRequest(`${DESK_SIDES[side]}: choose its animation in Edit settings first`)
      if (!ready && !onAir) throw badRequest(`${DESK_SIDES[side]}: nobody is ready`)
      sides[side].on = true
      if (!onAir || swap) Object.assign(sides[side], { liveId: ready.id, name: ready.name, role: ready.role }, swap ? { take: newId('take') } : {})
    }
    return { ...withData(g, sides), visible: SIDE_IDS.some((side) => sides[side].on) }
  })
}

let unsubscribe = null

/** The widget can also go off air elsewhere (dashboard, Companion): then who is ready goes into the picture. */
export function initLowerThirdDesk() {
  unsubscribe?.()
  const settle = (g) => (g?.type === 'lowerThirds' ? settleDesk(g) : g)
  const follow = (state) => {
    if (!state?.graphics?.some((g) => settle(g) !== g)) return
    updateState((current) => ({ ...current, graphics: current.graphics.map(settle) })).catch((err) => console.error('[lower thirds]', err.message))
  }
  unsubscribe = onStateChange(follow)
  follow(getState())
}

export function shutdownLowerThirdDesk() {
  unsubscribe?.()
  unsubscribe = null
}
