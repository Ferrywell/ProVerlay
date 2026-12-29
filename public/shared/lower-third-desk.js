/**
 * Lower thirds widget: one list of people, somebody ready on the left and on the
 * right, and both sides on and off air by themselves. No DOM access.
 *
 * data = { people: [{ id, name, role }], delay, font, left: side, right: side }
 * side = { src, layers: [name layer, role layer], personId (ready), liveId, name, role (in the picture), on, take }
 * A side is on air when the widget is visible and the side is `on`.
 */
export const DESK_SIDES = Object.freeze({ left: 'Left', right: 'Right' })
export const SIDE_IDS = Object.freeze(Object.keys(DESK_SIDES))
export const MAX_PEOPLE = 200
export const MAX_TEXT = 120

/** Frames (25 per second) that the right side comes in after, and goes out before, the left one. */
export const DESK_DELAY = Object.freeze({ min: 0, max: 50, fallback: 4 })
export const delayMs = (data) => Math.min(DESK_DELAY.max, Math.max(DESK_DELAY.min, Number(data?.delay ?? DESK_DELAY.fallback) || 0)) * 40

const peopleOf = (g) => (Array.isArray(g?.data?.people) ? g.data.people : [])
const personOf = (g, id) => (id && peopleOf(g).find((p) => p?.id === id)) || null

/** What is going on at one side of the widget. */
export function sideStatus(g, side) {
  const s = g?.data?.[side] || {}
  const onAir = Boolean(g?.visible && s.on)
  const ready = personOf(g, s.personId)
  return { src: s.src || '', onAir, ready, live: onAir ? { id: s.liveId, name: s.name || '', role: s.role || '' } : null, swap: onAir && Boolean(ready) && s.personId !== s.liveId }
}

/**
 * Bring the texts in the picture in line: a side that is off air shows who is
 * ready, one that is on air follows corrections of that person only. Off air,
 * both sides are `on`, so "Go live" elsewhere (Companion) brings both.
 * Returns the same object when nothing changes.
 */
export function settleDesk(g) {
  const data = { ...g.data }
  let changed = false
  for (const side of SIDE_IDS) {
    const s = data[side] || {}
    const onAir = Boolean(g.visible && s.on)
    const person = personOf(g, onAir ? s.liveId : s.personId)
    if (onAir && !person) continue
    const next = { liveId: person?.id || '', name: person?.name || '', role: person?.role || '', on: g.visible ? Boolean(s.on) : true }
    if (Object.keys(next).every((key) => s[key] === next[key])) continue
    data[side] = { ...s, ...next }
    changed = true
  }
  return changed ? { ...g, data } : g
}

/** The widget as the render draws it: one Motion graphic per side that is on. */
export function deskGraphics(g) {
  return SIDE_IDS.flatMap((side) => {
    const s = g.data?.[side]
    if (!s?.on || !s.src || !s.name) return []
    const font = g.data.font ? { fontFamily: g.data.font } : {}
    const [nameLayer, roleLayer] = s.layers || []
    const overrides = {}
    if (nameLayer) overrides[nameLayer] = { text: s.name, ...font }
    if (roleLayer) overrides[roleLayer] = { text: g.data.roleCaps ? (s.role || '').toUpperCase() : s.role || '', ...font }
    return [{ ...g, id: `${g.id}:${side}`, owner: g.id, type: 'motion', position: 'center', name: `${g.name} (${side})`, data: { src: s.src, overrides, take: s.take } }]
  })
}

/** One person per line: "Name; role" (also a tab or " - " in between). */
export function parsePeople(value) {
  return String(value ?? '')
    .split(/\r?\n/)
    .map((line) => {
      const [name, ...role] = line.split(/\s*[;\t]\s*|\s+[-–—|]\s+/)
      return { name: name.trim().slice(0, MAX_TEXT), role: role.join(' ').trim().slice(0, MAX_TEXT) }
    })
    .filter((p) => p.name)
}
