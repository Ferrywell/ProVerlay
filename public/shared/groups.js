/**
 * Groups of widgets: a heading in the lists, a switch that hides the whole group
 * from the output, and whether it stays when everything is cleared. No DOM access.
 *
 * state.groups = [{ id, name, hidden, keep }], graphic.group = id ('' or unknown: no group).
 * Hiding a group leaves its widgets on: they come back when it is shown again.
 */
export const MAX_GROUPS = 20
export const MAX_GROUP_NAME = 40
export const DEFAULT_GROUPS = Object.freeze([Object.freeze({ id: 'dsk', name: 'DSK', hidden: false, keep: true })])

export function groupsOf(state) {
  const list = Array.isArray(state?.groups) ? state.groups : DEFAULT_GROUPS
  return list
    .filter((group) => group && typeof group.id === 'string' && group.id)
    .map((group) => ({ id: group.id, name: String(group.name || group.id), hidden: group.hidden === true, keep: group.keep === true }))
}

export const groupOf = (state, graphic) => groupsOf(state).find((group) => group.id === graphic?.group) || null
export const isGroupHidden = (state, graphic) => Boolean(groupOf(state, graphic)?.hidden)

/** Everything that Clear takes off: on air (also as a solo source) and not in a group that stays. */
export const clearable = (state) => (state?.graphics || []).filter((g) => (g.visible || g.soloVisible) && !groupOf(state, g)?.keep)

/** The lists in the order of the page: widgets without a group first, then every group. */
export function groupedGraphics(state, graphics = state?.graphics || []) {
  const groups = groupsOf(state)
  const known = new Set(groups.map((group) => group.id))
  return [
    { group: null, graphics: graphics.filter((g) => !known.has(g.group)) },
    ...groups.map((group) => ({ group, graphics: graphics.filter((g) => g.group === group.id) }))
  ]
}
