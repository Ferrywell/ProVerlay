/** Operate card for the Lower thirds widget: who is ready where, and each side on and off air. */
import { DESK_SIDES, MAX_TEXT, SIDE_IDS, parsePeople, sideStatus } from '/public/shared/lower-third-desk.js'
import { escapeHtml, replaceHtmlKeepFocus } from '/public/shared/operate-ui.js'
import { hiddenByGroup } from '/public/shared/groups-client.js'
import { onAirBadgeHtml } from '/public/shared/on-air.js'
import { showErrorToast, showToast, withPending } from '/public/shared/toast.js'

async function request(g, method, path, body) {
  const url = `/api/graphics/${encodeURIComponent(g.id)}/lower-thirds${path}`
  const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) }).catch(() => null)
  if (res?.ok) return true
  const json = await res?.json().catch(() => null)
  showErrorToast(`Lower thirds: ${res ? json?.error || `HTTP ${res.status}` : 'ProVerlay server unreachable'}`)
  return false
}

const personHtml = (p) => `<strong>${escapeHtml(p.name)}</strong><span>${escapeHtml(p.role)}</span>`
const PENCIL = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M4 20l1-4.5L16 4.5l3.5 3.5L8.5 19 4 20Z"/></svg>'
const pencilHtml = (p, place) => `<button type="button" class="button button--ghost ltd__pencil" data-action="ltd-edit" data-msg-id="edit-${place}-${escapeHtml(p.id)}" data-person="${escapeHtml(p.id)}" data-place="${place}" aria-label="Correct ${escapeHtml(p.name)}" title="Correct this name">${PENCIL}</button>`
const SLOT = '<div data-ltd-slot></div>'

/** One button that puts sides on air, and takes them off again. */
function takeButton(id, sides, label, on, possible, cls = '') {
  return `<button type="button" class="button ${on ? 'button--take-off' : 'button--go-live'} ${cls}" data-action="ltd-take" data-msg-id="${id}" data-sides="${sides}" data-turn="${on ? 'off' : 'on'}" aria-pressed="${on}"${on || possible ? '' : ' disabled'}>${on ? `Take ${label.toLowerCase()} off` : `${label} live`}</button>`
}

/** Where the correction of a name is open: in the box of a side, or in the list. */
function editPlace(card, g) {
  const edit = card.ltdEdit
  if (!edit) return ''
  if (!SIDE_IDS.includes(edit.place)) return 'list'
  const { live, ready } = sideStatus(g, edit.place)
  return (live || ready)?.id === edit.id ? edit.place : 'list'
}

function sidesHtml(g, place) {
  const status = Object.fromEntries(SIDE_IDS.map((side) => [side, sideStatus(g, side)]))
  const known = (p) => peopleOf(g).some((q) => q.id === p.id)
  const box = (side) => {
    const { src, onAir, ready, live, swap } = status[side]
    const who = live || ready
    const badge = onAir ? onAirBadgeHtml(true, { hidden: hiddenByGroup(g) }) : ready ? '<span class="pill pill--ready">READY</span>' : ''
    return `<div class="ltd__side${onAir ? ' is-live' : ''}">
      <p class="ltd__head"><span class="pv-section-header">${DESK_SIDES[side]}</span>${badge}</p>
      ${place === side ? SLOT : `<div class="ltd__now"><div class="ltd__name">${who ? personHtml(who) : `<span>${src ? 'Choose a name below' : 'Choose its animation in Edit settings'}</span>`}</div>${who && known(who) ? pencilHtml(who, side) : ''}</div>`}
      ${swap ? `<p class="ltd__next"><span class="pill pill--next">Next: ${escapeHtml(ready.name)}</span></p>` : ''}
      <div class="ltd__buttons">
        ${swap ? `<button type="button" class="button button--go-live" data-action="ltd-take" data-msg-id="switch-${side}" data-sides="${side}" data-turn="on">Switch</button>` : ''}
        ${takeButton(side, side, DESK_SIDES[side], onAir, src && ready)}
      </div>
    </div>`
  }
  const all = SIDE_IDS.map((side) => status[side])
  const both = takeButton('both', SIDE_IDS.join(), 'Left + right', all.every((s) => s.onAir), all.every((s) => s.onAir || (s.src && s.ready)), 'ltd__both')
  return box('left') + box('right') + both
}

function rowHtml(g, person, editing) {
  if (editing) return `<li class="ltd__row ltd__row--edit">${SLOT}</li>`
  const button = (side) => {
    const { ready, live } = sideStatus(g, side)
    const isReady = ready?.id === person.id
    const isLive = live?.id === person.id
    return `<button type="button" class="button ltd__pick${isReady ? ' is-ready' : ''}${isLive ? ' is-live' : ''}" data-action="ltd-ready" data-msg-id="${escapeHtml(person.id)}-${side}" data-side="${side}" data-person="${escapeHtml(person.id)}" aria-pressed="${isReady}" aria-label="${escapeHtml(person.name)} ready ${side}${isLive ? ' (live)' : ''}">${DESK_SIDES[side]}${isLive || isReady ? `<small>${isLive ? 'LIVE' : 'READY'}</small>` : ''}</button>`
  }
  return `<li class="ltd__row">${button('left')}<div class="ltd__name">${personHtml(person)}</div>${pencilHtml(person, 'list')}${button('right')}</li>`
}

const isLiveNow = (g, id) => SIDE_IDS.some((side) => sideStatus(g, side).live?.id === id)

function openEdit(card, g, person, place) {
  const form = document.createElement('div')
  form.className = 'ltd__edit'
  form.innerHTML = `<input type="text" data-ltd-name maxlength="${MAX_TEXT}" autocomplete="off" aria-label="Name" placeholder="Name" />
    <input type="text" data-ltd-role maxlength="${MAX_TEXT}" autocomplete="off" aria-label="Role" placeholder="Role" />
    <div class="ltd__buttons">
      <button type="button" class="button button--primary" data-action="ltd-save"></button>
      <button type="button" class="button button--secondary" data-action="ltd-cancel">Cancel</button>
      <button type="button" class="button button--danger" data-action="ltd-delete">Remove</button>
    </div>`
  const [name, role] = form.querySelectorAll('input')
  name.value = person.name
  role.value = person.role
  form.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') form.querySelector('[data-action="ltd-cancel"]').click()
    if (event.key === 'Enter' && event.target.matches('input')) form.querySelector('[data-action="ltd-save"]').click()
  })
  card.ltdEdit = { id: person.id, place, form }
  draw(card, g)
  name.focus()
  name.select()
}

const closeEdit = (card, g) => {
  card.ltdEdit = null
  draw(card, g)
}

/** Put the form (with what is being typed) back into the lists that were just drawn. */
function placeEdit(card, g) {
  const { form, id } = card.ltdEdit
  const live = isLiveNow(g, id)
  form.querySelector('[data-action="ltd-save"]').textContent = live ? 'Correct in the picture' : 'Save'
  const remove = form.querySelector('[data-action="ltd-delete"]')
  remove.disabled = live
  remove.title = live ? 'On air: take it off first' : ''
  const slot = card.querySelector('[data-ltd-slot]')
  if (!slot || slot.contains(form)) return
  const active = form.contains(document.activeElement) || card.ltdTyping
  const field = card.ltdTyping || document.activeElement
  slot.append(form)
  if (active && form.contains(field)) field.focus()
}

const peopleOf = (g) => g.data?.people || []

function draw(card, g) {
  const $ = (selector) => card.querySelector(selector)
  const people = peopleOf(g)
  if (card.ltdEdit && !people.some((p) => p.id === card.ltdEdit.id)) card.ltdEdit = null
  const form = card.ltdEdit?.form
  card.ltdTyping = form?.contains(document.activeElement) ? document.activeElement : null
  const place = editPlace(card, g)
  replaceHtmlKeepFocus($('[data-ltd-sides]'), sidesHtml(g, place))
  const search = $('[data-ltd-search]')
  search.hidden = people.length < 9
  search.oninput = () => draw(card, g)
  const wanted = search.hidden ? '' : search.value.trim().toLowerCase()
  const editing = place === 'list' ? card.ltdEdit.id : ''
  const found = people.filter((p) => p.id === editing || `${p.name} ${p.role}`.toLowerCase().includes(wanted))
  replaceHtmlKeepFocus($('[data-ltd-list]'), found.map((p) => rowHtml(g, p, p.id === editing)).join('') || `<li class="op-status">${people.length ? 'No name found' : 'Add the first name above'}</li>`)
  if (card.ltdEdit) placeEdit(card, g)
  card.ltdTyping = null
}

export const lowerThirdsCard = {
  label: 'Lower thirds',
  /** Its own buttons put it on air, so the card has no Go live button. */
  ownLive: true,
  status: () => 'Choose who is ready, then put that side on air.',
  primary: () => `<div class="pv-group__cell ltd">
      <div class="ltd__sides" data-ltd-sides></div>
      <div class="op-grid ltd__new">
        <textarea rows="1" data-local="names" placeholder="Add a guest: Name; role" aria-label="Add a guest: name; role. One person per line"></textarea>
        <button type="button" class="button button--secondary" data-action="ltd-add">Add</button>
      </div>
      <input type="search" class="ltd__search" data-ltd-search placeholder="Search a name" autocomplete="off" aria-label="Search a name" hidden />
      <ul class="ltd__list" data-ltd-list></ul>
    </div>`,
  update: draw,
  async action(g, action, { card, target }) {
    // The click may land on a text inside the button
    const btn = target.closest('[data-action]')
    const { sides, turn, side, person } = btn.dataset
    if (action === 'ltd-take') return withPending(btn, () => request(g, 'POST', '/take', { [turn]: sides.split(',') }))
    if (action === 'ltd-ready') return request(g, 'POST', '/ready', { [side]: btn.getAttribute('aria-pressed') === 'true' ? '' : person })
    if (action === 'ltd-add') {
      const box = card.querySelector('[data-local="names"]')
      const people = parsePeople(box.value)
      if (people.length && (await request(g, 'POST', '/people', { people, at: 0 }))) box.value = ''
      return box.focus()
    }
    if (action === 'ltd-edit') {
      const found = peopleOf(g).find((p) => p.id === person)
      return found && openEdit(card, g, found, btn.dataset.place)
    }
    const edit = card.ltdEdit
    if (!edit) return
    if (action === 'ltd-cancel') return closeEdit(card, g)
    if (action === 'ltd-save') {
      const [name, role] = [...edit.form.querySelectorAll('input')].map((input) => input.value.trim())
      if (await withPending(btn, () => request(g, 'PATCH', `/people/${encodeURIComponent(edit.id)}`, { name, role }))) {
        card.ltdEdit = null
        draw(card, { ...g, data: { ...g.data, people: peopleOf(g).map((p) => (p.id === edit.id ? { ...p, name, role } : p)) } })
      }
      return
    }
    if (action !== 'ltd-delete') return
    const at = peopleOf(g).findIndex((p) => p.id === edit.id)
    const gone = peopleOf(g)[at]
    if (!gone || !(await request(g, 'DELETE', `/people/${encodeURIComponent(edit.id)}`))) return
    showToast(`Removed: “${gone.name}”`, { actionLabel: 'Undo', duration: 8000, onAction: () => request(g, 'POST', '/people', { people: [{ name: gone.name, role: gone.role }], at }) })
  }
}
