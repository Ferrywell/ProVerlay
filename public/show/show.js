/**
 * The Show page: everything to run a show, on a Mac, an iPad and an iPhone.
 * Left all widgets, right the controls of the one that is chosen. On a phone
 * there are four tabs instead (On air, Names, Programme, All). Nothing is set
 * up here; that happens on Prepare (/data) and Set up (/control).
 */
import { noteActiveProject } from '/public/shared/active-project.js'
import { toggleGraphic, toggleGraphicSolo } from '/public/shared/client.js'
import { sharedSocket, wireConnectionState } from '/public/shared/connection.js'
import { DATA_LISTS } from '/public/shared/data-lists.js'
import { widgetTypeAvailable } from '/public/shared/experimental.js'
import { groupedGraphics } from '/public/shared/groups.js'
import { clearButtonHtml, groupEyeHtml, hiddenByGroup, noteGroups, syncClearButton, takesOver, wireGroups } from '/public/shared/groups-client.js'
import { SIDE_IDS, sideStatus } from '/public/shared/lower-third-desk.js'
import { liveButtonClass, liveButtonLabel, onAirBadgeHtml } from '/public/shared/on-air.js'
import { ensureTimers, operateCardHtml, operateTypeLabel, refreshOperateCard, warnOnAirOverlap, wireOperateRoot } from '/public/shared/operate-card.js'
import { escapeHtml, replaceHtmlKeepFocus } from '/public/shared/operate-ui.js'
import { currentProgramme } from '/public/shared/programme-client.js'
import { createProgrammePanel } from '/public/shared/programme-panel.js'
import { lateItem, nextItem } from '/public/shared/programme.js'
import { wireRenderPreviewLinks } from '/public/shared/render-preview.js'
import { followResults } from '/public/shared/results-client.js'
import { applyServerTimeFromState, serverNowMs } from '/public/shared/server-time.js'
import { copyTextWithFallback, withPending } from '/public/shared/toast.js'

const $ = (id) => document.getElementById(id)
const [page, top, list, air, panel, title, cards, foot, tabs] = ['show', 'show-top', 'show-list', 'show-air', 'show-panel', 'show-title', 'show-cards', 'show-foot', 'show-tabs'].map($)
const programmeBox = $('show-programme')
const programmePanel = createProgrammePanel(programmeBox, { open: true })

const PROGRAMME = 'programme'
const NAME_TYPES = ['lowerThirds', 'lowerThirdShow']
const TABS = { air: 'On air', names: 'Names', programme: 'Programme', all: 'All' }
const phone = window.matchMedia('(max-width: 699px)')

let state = null
const graphics = () => (state?.graphics || []).filter((g) => widgetTypeAvailable(state, g.type))
const getGraphic = (id) => (state?.graphics || []).find((g) => g.id === id) || null

/* ------------------------------------------------- what is chosen (in the address) */

const CHOICE_KEY = 'pv-show-choice'
const stored = () => {
  try {
    return localStorage.getItem(CHOICE_KEY) || ''
  } catch {
    return ''
  }
}
const view = { tab: 'air', open: false, id: decodeURIComponent(location.hash.slice(1)) || stored() }
if (location.hash) Object.assign(view, view.id === PROGRAMME ? { tab: PROGRAMME } : { tab: 'all', open: true })

/** The chosen widget; the lower thirds (or the first widget) when it is gone. */
function chosenId() {
  if (view.id === PROGRAMME || graphics().some((g) => g.id === view.id)) return view.id
  return (graphics().find((g) => NAME_TYPES.includes(g.type)) || graphics()[0])?.id || PROGRAMME
}

function choose(id) {
  view.id = id
  view.open = true
  try {
    localStorage.setItem(CHOICE_KEY, id)
  } catch {
    /* private mode */
  }
  history.replaceState(null, '', `#${encodeURIComponent(id)}`)
  draw()
  panel.scrollTop = 0
  if (phone.matches) window.scrollTo(0, 0)
}

/* ---------------------------------------------------------------- the list */

const liveNames = (g, key) => SIDE_IDS.map((side) => sideStatus(g, side)[key]?.name).filter(Boolean)

/** off, ready, live or hidden (on, but its group is hidden). */
function stateOf(g) {
  if (g.visible) return hiddenByGroup(g) ? 'hidden' : 'live'
  return g.type === 'lowerThirds' && liveNames(g, 'ready').length ? 'ready' : 'off'
}

function subOf(g) {
  if (g.type !== 'lowerThirds') return operateTypeLabel(g.type) + (g.soloVisible ? ' · solo source' : '')
  return liveNames(g, g.visible ? 'live' : 'ready').join(' + ') || 'Nobody is ready'
}

const STATE_TEXT = { off: 'off', ready: 'ready', live: 'live', hidden: 'on, hidden' }
const liveButton = (g, cls = '') => {
  const possible = g.visible || g.type !== 'lowerThirds' || liveNames(g, 'ready').length
  const label = liveButtonLabel(g.visible, takesOver(g))
  return `<button type="button" class="button ${liveButtonClass(g.visible)} ${cls}" data-action="live" data-msg-id="${escapeHtml(g.id)}" aria-pressed="${Boolean(g.visible)}" aria-label="${label}: ${escapeHtml(g.name || g.id)}"${possible ? '' : ' disabled'}>${label}</button>`
}

const rowHtml = ({ id, name, sub, status, button = '', warn = false }) => `<li class="show-row is-${status}${chosenId() === id ? ' is-chosen' : ''}">
    <button type="button" class="show-row__pick" data-action="pick" data-msg-id="${escapeHtml(id)}" aria-current="${chosenId() === id}">
      <span class="show-row__dot" aria-hidden="true"></span>
      <span class="show-row__text"><strong>${escapeHtml(name)}</strong><span class="${warn ? 'is-warning' : ''}">${escapeHtml(sub)}</span></span>
      <span class="visually-hidden">(${STATE_TEXT[status]})</span>
      ${status === 'live' || status === 'hidden' ? onAirBadgeHtml(true, { hidden: status === 'hidden' }) : ''}
    </button>
    ${button}
  </li>`

function programmeRow() {
  const now = serverNowMs()
  const programme = currentProgramme()
  const late = lateItem(programme, now)?.item
  const item = late || nextItem(programme, now)
  const text = item ? `${item.time.slice(0, 5)} ${[item.title, item.sub].filter(Boolean).join(' · ')}` : programme.items.length ? 'Nothing left' : 'Nothing in it yet'
  return { id: PROGRAMME, name: 'Programme', sub: late ? `Not started yet? ${text}` : text, status: 'off', warn: Boolean(late) }
}

function drawList() {
  if (!state) return
  const items = graphics()
  const sections = groupedGraphics(state, items).filter((s) => s.graphics.length || !s.group)
  replaceHtmlKeepFocus(
    list,
    sections
      .map(({ group, graphics: own }) => {
        const rows = own.map((g) => rowHtml({ id: g.id, name: g.name || g.id, sub: subOf(g), status: stateOf(g), button: liveButton(g, 'show-row__live') }))
        if (!group) rows.unshift(rowHtml(programmeRow()))
        return `${group ? `<div class="show__group"><h2>${escapeHtml(group.name)}</h2>${groupEyeHtml(group)}</div>` : ''}<ul class="show__rows">${rows.join('')}</ul>`
      })
      .join('') + (items.length ? '' : '<p class="show__empty">No widgets yet. Add them on Set up.</p>')
  )
}

/* --------------------------------------------------------- on air (phone) */

function drawAir() {
  const on = graphics().filter((g) => g.visible)
  const eyes = groupedGraphics(state).filter(({ group, graphics: own }) => group && own.length)
  replaceHtmlKeepFocus(
    air,
    `<h2 class="show__title">On air now</h2>
    ${clearButtonHtml()}
    <div class="show__eyes">${eyes.map(({ group }) => groupEyeHtml(group)).join('')}</div>
    <ul class="show__rows">${on.map((g) => rowHtml({ id: g.id, name: g.name || g.id, sub: subOf(g), status: stateOf(g), button: liveButton(g) })).join('')}</ul>
    ${on.length ? '' : '<p class="show__empty">Nothing is on air.</p>'}`
  )
  syncClearButton(air)
}

function drawTabs() {
  const on = graphics().filter((g) => g.visible).length
  const late = Boolean(lateItem(currentProgramme(), serverNowMs()))
  const signs = { air: String(on), names: 'Aa', programme: late ? '!' : '◷', all: '≡' }
  replaceHtmlKeepFocus(
    tabs,
    Object.entries(TABS)
      .map(([id, label]) => `<button type="button" class="show-tab${id === 'air' && on ? ' is-live' : ''}${id === 'programme' && late ? ' is-warning' : ''}" data-action="tab" data-msg-id="${id}" aria-current="${view.tab === id ? 'page' : 'false'}"><span aria-hidden="true">${signs[id]}</span>${label}${id === 'air' ? `<span class="visually-hidden"> (${on})</span>` : ''}${id === 'programme' && late ? '<span class="visually-hidden"> (not started yet?)</span>' : ''}</button>`)
      .join('')
  )
}

/* --------------------------------------------------------------- the panel */

/** Which widgets the panel shows: one, or on the phone all lists of names. */
function panelIds() {
  if (phone.matches && view.tab === PROGRAMME) return [PROGRAMME]
  if (phone.matches && view.tab === 'names') return graphics().filter((g) => NAME_TYPES.includes(g.type)).map((g) => g.id)
  return [chosenId()]
}

function drawFoot(graphic) {
  foot.hidden = !graphic || phone.matches
  if (foot.hidden) return
  const id = encodeURIComponent(graphic.id)
  replaceHtmlKeepFocus(
    foot,
    `<a class="button button--ghost button--compact" href="/control?configure=${id}" data-setup-link>Settings</a>
    ${Object.hasOwn(DATA_LISTS, graphic.type) ? `<a class="button button--ghost button--compact" href="/data#list-${id}">Edit as a table</a>` : ''}
    <a class="button button--ghost button--compact" href="/operate/${id}" target="_blank" rel="noopener">Open in own window</a>
    <button type="button" class="button button--ghost button--compact" data-action="solo-link">Copy solo link</button>
    <button type="button" class="button button--compact ${graphic.soloVisible ? 'button--take-off' : 'button--secondary'}" data-action="solo" aria-pressed="${Boolean(graphic.soloVisible)}" title="Its own browser source, apart from the combined picture">${graphic.soloVisible ? 'Take solo source off' : 'Solo source on'}</button>`
  )
}

function drawPanel() {
  const ids = panelIds()
  const programme = ids[0] === PROGRAMME
  const shown = programme ? [] : ids.map(getGraphic).filter(Boolean)
  const single = shown.length === 1
  programmeBox.hidden = !programme
  title.hidden = programme // the programme has its own heading
  title.textContent = single ? shown[0].name || shown[0].id : phone.matches && view.tab === 'names' ? 'Names' : ''
  const key = JSON.stringify(shown.map((g) => [g.id, g.type, single]))
  if (cards.dataset.key !== key) {
    cards.dataset.key = key
    cards.innerHTML = shown.map((g) => operateCardHtml(g, { showTitle: !single })).join('') || (programme ? '' : '<p class="show__empty">There is no widget with names yet. Add “Lower thirds” on Set up.</p>')
  }
  for (const card of cards.querySelectorAll('[data-graphic-id]')) refreshOperateCard(card, getGraphic(card.dataset.graphicId))
  drawFoot(single ? shown[0] : null)
  ensureTimers()
}

function draw() {
  if (!state) return
  page.dataset.tab = view.tab
  page.dataset.open = String(view.open)
  drawList()
  drawAir()
  drawTabs()
  drawPanel()
}

/* ------------------------------------------------------------------ actions */

async function setLive(button, id) {
  const graphic = getGraphic(id)
  if (!graphic) return
  const updated = await withPending(button, () => toggleGraphic(id, !graphic.visible))
  if (updated?.visible) warnOnAirOverlap({ ...graphic, ...updated }, state.graphics)
}

page.addEventListener('click', (event) => {
  const button = event.target.closest('[data-action]')
  if (!button || cards.contains(button)) return
  const { action, msgId } = button.dataset
  if (action === 'pick') {
    if (phone.matches) view.tab = msgId === PROGRAMME ? PROGRAMME : 'all'
    choose(msgId)
  }
  if (action === 'live') setLive(button, msgId)
  const graphic = getGraphic(chosenId())
  if (action === 'solo') withPending(button, () => toggleGraphicSolo(graphic.id, !graphic.soloVisible))
  if (action === 'solo-link') copyTextWithFallback(`${location.origin}/render?graphic=${encodeURIComponent(graphic.id)}`)
})

tabs.addEventListener('click', (event) => {
  const button = event.target.closest('[data-action="tab"]')
  if (!button) return
  view.tab = button.dataset.msgId
  view.open = false
  history.replaceState(null, '', location.pathname)
  draw()
  window.scrollTo(0, 0)
})

$('show-back').addEventListener('click', () => {
  view.open = false
  history.replaceState(null, '', location.pathname)
  draw()
  list.querySelector('[aria-current="true"]')?.focus()
})
phone.addEventListener('change', draw)

top.innerHTML = clearButtonHtml()
for (const root of [top, list, air]) wireGroups(root)

wireOperateRoot(cards, getGraphic, {
  confirmDecrement: window.matchMedia('(pointer: coarse)').matches,
  onWentLive: (graphic) => warnOnAirOverlap(graphic, state?.graphics)
})
wireRenderPreviewLinks(document, () => state?.settings)

/* The programme moves on by itself */
setInterval(() => {
  if (!state) return
  drawList()
  drawTabs()
}, 1000)

function applyState(next) {
  applyServerTimeFromState(next)
  noteActiveProject(next)
  noteGroups(next)
  state = next
  programmePanel.sync(next)
  syncClearButton(top)
  draw()
}

const socket = sharedSocket()
wireConnectionState(socket, { pill: $('connection-status'), controls: [page] })
socket.on('stateChanged', applyState)
followResults(socket, () => {}) // the cards read the results on every tick

fetch('/api/state')
  .then((r) => r.json())
  .then(applyState)
