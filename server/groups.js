/** Groups of widgets, their order, and Clear. The model is in public/shared/groups.js. */
import crypto from 'crypto'
import { MAX_GROUPS, MAX_GROUP_NAME, clearable, groupsOf, isGroupHidden } from '../public/shared/groups.js'
import { isFullScreen } from '../public/shared/full-screen.js'
import { SIDE_IDS } from '../public/shared/lower-third-desk.js'
import { getState, updateState } from './state.js'
import { HttpError, badRequest } from './validation.js'

const changeGroups = async (fn) => {
  await updateState((current) => ({ ...current, ...fn(groupsOf(current), current) }))
  return groupsOf(getState())
}

function groupFields(body) {
  const out = {}
  if (body.name !== undefined) {
    out.name = typeof body.name === 'string' ? body.name.trim() : ''
    if (!out.name || out.name.length > MAX_GROUP_NAME) throw badRequest(`name: expected 1 to ${MAX_GROUP_NAME} characters`)
  }
  for (const key of ['hidden', 'keep']) {
    if (body[key] === undefined) continue
    if (typeof body[key] !== 'boolean') throw badRequest(`${key}: expected true or false`)
    out[key] = body[key]
  }
  return out
}

const requireGroup = (groups, id) => {
  const group = groups.find((item) => item.id === id)
  if (!group) throw new HttpError(404, 'Group not found')
  return group
}

export const listGroups = () => groupsOf(getState())

export function addGroup(body) {
  const group = { hidden: false, keep: false, ...groupFields({ name: '', ...body }), id: `group-${crypto.randomUUID().slice(0, 8)}` }
  return changeGroups((groups) => {
    if (groups.length >= MAX_GROUPS) throw badRequest(`At most ${MAX_GROUPS} groups`)
    return { groups: [...groups, group] }
  })
}

/** `{ hidden: 'toggle' }` flips it here, so two quick presses on a Stream Deck never get lost. */
export function updateGroup(id, body) {
  const toggle = body.hidden === 'toggle'
  const fields = groupFields(toggle ? { ...body, hidden: undefined } : body)
  return changeGroups((groups) => {
    const group = requireGroup(groups, id)
    const next = { ...group, ...fields, ...(toggle ? { hidden: !group.hidden } : {}) }
    return { groups: groups.map((item) => (item === group ? next : item)) }
  })
}

const onAir = (g) => g.visible || g.soloVisible

/** The widgets stay, without a group. */
export function deleteGroup(id) {
  return changeGroups((groups, state) => {
    const group = requireGroup(groups, id)
    if (group.hidden && state.graphics.some((g) => g.group === id && onAir(g))) {
      throw new HttpError(409, `Show “${group.name}” first: removing it now would put its widgets in the picture`)
    }
    return {
      groups: groups.filter((item) => item !== group),
      graphics: state.graphics.map((g) => (g.group === id ? { ...g, group: '' } : g))
    }
  })
}

/** `{ group: id | '', before: graphicId | null }`: another place in the lists (null: the end of the group). */
export async function moveGraphic(id, { group = '', before = null }) {
  const next = await updateState((state) => {
    const graphic = state.graphics.find((g) => g.id === id)
    if (!graphic) return null
    if (group !== '') requireGroup(groupsOf(state), group)
    const moved = { ...graphic, group }
    if (onAir(graphic) && isGroupHidden(state, graphic) !== isGroupHidden(state, moved)) {
      throw new HttpError(409, 'This widget is on air and one of the groups is hidden: moving it would change the picture')
    }
    const rest = state.graphics.filter((g) => g !== graphic)
    const at = before === null ? -1 : rest.findIndex((g) => g.id === before)
    if (before !== null && at === -1) throw badRequest('before: no such graphic')
    if (at === -1) rest.push(moved)
    else rest.splice(at, 0, moved)
    return { ...state, graphics: rest }
  })
  return next?.graphics || null
}

/* --------------------------------------------------------------- clear */

/** How long the last Clear can be put back. */
export const PUT_BACK_MS = 60000
let lastClear = null

const liveSides = (g) => Object.fromEntries(SIDE_IDS.map((side) => { const { on, liveId, name, role } = g.data[side]; return [side, { on, liveId, name, role }] }))

/** Everything off air in one step, except the groups that stay. */
export async function clearAll() {
  let cleared = []
  await updateState((state) => {
    const list = clearable(state)
    if (!list.length) return null
    cleared = list.map((g) => ({ id: g.id, name: g.name, visible: Boolean(g.visible), soloVisible: Boolean(g.soloVisible), ...(g.type === 'lowerThirds' ? { sides: liveSides(g) } : {}) }))
    lastClear = { at: Date.now(), projectId: getState().projectId, cleared }
    const ids = new Set(cleared.map((c) => c.id))
    return { ...state, graphics: state.graphics.map((g) => (ids.has(g.id) ? { ...g, visible: false, soloVisible: false } : g)) }
  })
  return { cleared: cleared.map(({ id, name }) => ({ id, name })) }
}

/** Undo the last Clear. What went on air since then stays as it is. */
export async function putBack() {
  const last = lastClear
  if (!last || Date.now() - last.at > PUT_BACK_MS || last.projectId !== getState().projectId) throw new HttpError(409, 'There is nothing to put back')
  lastClear = null
  const before = new Map(last.cleared.map((c) => [c.id, c]))
  await updateState((state) => ({
    ...state,
    graphics: state.graphics.map((g) => {
      const was = before.get(g.id)
      if (!was || onAir(g)) return g
      // Another full screen graphic went on air since: one at a time
      if (isFullScreen(g) && state.graphics.some((other) => other.visible && isFullScreen(other))) return g
      const data = was.sides ? { ...g.data, ...Object.fromEntries(SIDE_IDS.map((side) => [side, { ...g.data[side], ...was.sides[side] }])) } : g.data
      return { ...g, visible: was.visible, soloVisible: was.soloVisible, data }
    })
  }))
  return { ok: true }
}
