/** Clear, and showing or hiding a group, on the control pages. */
import { isFullScreen } from '/public/shared/full-screen.js'
import { clearable, groupsOf, isGroupHidden } from '/public/shared/groups.js'
import { escapeHtml } from '/public/shared/operate-ui.js'
import { showErrorToast, showToast, withPending } from '/public/shared/toast.js'

let state = null
export const noteGroups = (next) => { state = next }
/** On air, but its group is hidden: not in the picture. */
export const hiddenByGroup = (graphic) => isGroupHidden(state, graphic)

/** Another full screen graphic is on air: this one takes its place. */
export const takesOver = (graphic) => isFullScreen(graphic) && !graphic.visible && (state?.graphics || []).some((g) => g.id !== graphic.id && g.visible && isFullScreen(g))

export async function groupRequest(method, url, body) {
  const res = await fetch(`/api${url}`, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) }).catch(() => null)
  const json = await res?.json().catch(() => null)
  if (res?.ok) return json
  showErrorToast(res ? json?.error || `HTTP ${res.status}` : 'ProVerlay server unreachable')
  return null
}

const EYE = '<path d="M1.5 12S5.5 5 12 5s10.5 7 10.5 7-4 7-10.5 7S1.5 12 1.5 12Z"/><circle cx="12" cy="12" r="3"/>'
const eyeSvg = (off) => `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">${EYE}${off ? '<path d="M4 4l16 16"/>' : ''}</svg>`

export const groupEyeHtml = (group) =>
  `<button type="button" class="button group-eye${group.hidden ? ' is-hidden' : ''}" data-action="group-eye" data-msg-id="${escapeHtml(group.id)}" data-group-eye="${escapeHtml(group.id)}" aria-pressed="${!group.hidden}" title="${group.hidden ? 'Show this group in the picture again' : 'Hide this whole group from the picture; its widgets stay on'}">${eyeSvg(group.hidden)}<span>${escapeHtml(group.name)} ${group.hidden ? 'hidden' : 'visible'}</span></button>`

export const clearButtonHtml = () => '<button type="button" class="button button--secondary clear-button" data-action="clear" data-clear>Clear</button>'

/** Which widgets Clear takes off, for its tooltip and to switch it off when there is nothing. */
export function syncClearButton(root) {
  const button = root.querySelector('[data-clear]')
  if (!button || button.dataset.pending === '1') return
  const list = clearable(state)
  button.disabled = !list.length
  const stays = groupsOf(state).filter((group) => group.keep).map((group) => group.name).join(', ')
  button.title = list.length ? `Take off air: ${list.map((g) => g.name).join(', ')}${stays ? `. ${stays} stays` : ''}` : `Nothing to clear${stays ? ` (${stays} stays)` : ''}`
}

/** Wire the Clear and eye buttons inside `root`. */
export function wireGroups(root) {
  root.addEventListener('click', async (event) => {
    const eye = event.target.closest('[data-group-eye]')
    if (eye) {
      event.stopPropagation()
      const group = groupsOf(state).find((item) => item.id === eye.dataset.groupEye)
      if (group) await withPending(eye, () => groupRequest('PATCH', `/groups/${encodeURIComponent(group.id)}`, { hidden: !group.hidden }))
      return
    }
    const clear = event.target.closest('[data-clear]')
    if (!clear) return
    const done = await withPending(clear, () => groupRequest('POST', '/clear'))
    if (done?.cleared.length) {
      showToast(`Off air: ${done.cleared.map((g) => g.name).join(', ')}`, { actionLabel: 'Put back', duration: 8000, onAction: () => groupRequest('POST', '/clear/undo') })
    }
    syncClearButton(root)
  })
}
