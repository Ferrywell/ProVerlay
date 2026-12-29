/** Operate card for the Results widget: choose the list, or type the result in. */
import { escapeHtml, patchData, setIfIdle } from '/public/shared/operate-ui.js'
import { RESULTS_STATUS, resultsContent, resultsCount, resultsKey } from '/public/shared/results.js'
import { liveResult } from '/public/shared/results-client.js'

const manual = (g) => g.data?.source === 'manual'
const lists = new Map() // event → { at, value } or { at, error }
const LISTS_MS = 60_000

const TEXTS = [['title', 'Title'], ['sub', 'Second line'], ['label', 'Label']]
const COLUMNS = [['name', 'Name'], ['country', 'Country'], ['value', 'Time or points']]

const statusOf = (g) => (Object.hasOwn(RESULTS_STATUS, g.data?.status) ? g.data.status : 'auto')

async function loadLists(event) {
  const known = lists.get(event)
  if (!event || (known && Date.now() - known.at < LISTS_MS)) return known
  lists.set(event, { ...known, at: Date.now() })
  const res = await fetch(`/api/results/events/${encodeURIComponent(event)}`).catch(() => null)
  const body = await res?.json().catch(() => null)
  const entry = { at: Date.now(), value: res?.ok ? body : known?.value, error: res?.ok ? '' : body?.error || 'The list could not be loaded' }
  lists.set(event, entry)
  return entry
}

const when = (start) => {
  const date = new Date(start || NaN)
  return Number.isNaN(date.getTime()) ? '' : `${date.toLocaleString('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit' })} · `
}

function optionsHtml(g) {
  const known = lists.get(g.data?.event)?.value
  const current = g.data?.list || ''
  const all = known ? [...known.competitions, ...known.standings] : []
  const option = ({ id, name, start }) => `<option value="${escapeHtml(id)}">${escapeHtml(when(start) + name)}</option>`
  return [
    `<option value="">${known && !all.length ? 'The ISU has not published a programme yet' : 'Choose a distance or standings'}</option>`,
    current && !all.some((it) => it.id === current) ? option({ id: current, name: current }) : '',
    known?.competitions.length ? `<optgroup label="Distances">${known.competitions.map(option).join('')}</optgroup>` : '',
    known?.standings.length ? `<optgroup label="Standings">${known.standings.map(option).join('')}</optgroup>` : ''
  ].join('')
}

function syncOptions(card, g) {
  const select = card.querySelector('[data-field="list"]')
  if (!select) return
  const html = optionsHtml(g)
  if (select.dataset.html !== html && document.activeElement !== select) {
    select.innerHTML = html
    select.dataset.html = html
  }
  setIfIdle(card, '[data-field="list"]', g.data?.list || '')
}

const textHtml = (field, label, value) =>
  `<label class="field op-field"><span>${label}</span><input type="text" maxlength="60" data-field="${field}" value="${escapeHtml(value)}" /></label>`

const typedRow = (g, n, key) => g.data?.manual?.rows?.[n]?.[key] || ''
const rowNumbers = (g) => Array.from({ length: resultsCount(g.data) }, (_, i) => i + 1)

const manualHtml = (g) => `<div class="pv-group__cell op-grid op-grid--auto">${TEXTS.map(([key, label]) => textHtml(`text-${key}`, label, g.data?.manual?.[key] || '')).join('')}</div>
    ${rowNumbers(g)
      .map((n) => `<div class="pv-group__cell op-grid op-grid--auto">${COLUMNS.map(([key, label]) => textHtml(`row-${n}-${key}`, `${n}. ${label}`, typedRow(g, n, key))).join('')}</div>`)
      .join('')}
    <div class="pv-group__cell"><button type="button" class="button button--gray" data-action="results-live">Use live results again</button></div>`

const liveHtml = () => `<div class="pv-group__cell op-grid op-grid--1">
      <label class="field op-field"><span>Distance or standings</span><select data-field="list"></select></label>
    </div>
    <div class="pv-group__cell">
      <p class="pv-section-header">Label</p>
      <div class="pv-segmented pv-segmented--cols-3" role="group" aria-label="Label on the card">
        ${Object.entries(RESULTS_STATUS).map(([key, label]) => `<button type="button" class="pv-segmented__btn" data-action="status-${key}">${label}</button>`).join('')}
      </div>
    </div>
    <div class="pv-group__cell"><button type="button" class="button button--gray" data-action="results-manual">Edit by hand</button></div>`

export const resultsCard = {
  label: 'Results',
  shape: (g) => (manual(g) ? `manual-${resultsCount(g.data)}` : 'live'),
  status(g) {
    const live = liveResult(g.data)
    const content = resultsContent(g.data, live?.snapshot)
    const shown = content && `${[content.title, content.sub, content.label].filter(Boolean).join(' · ')}: ${content.rows.map((r) => `${r.rank}. ${r.name} ${r.value}`).join(', ')}`
    if (manual(g)) return shown ? `By hand · ${shown}` : 'By hand · nothing filled in, so nothing is shown'
    if (!g.data?.event) return 'Choose the event in Edit settings on the dashboard'
    if (!resultsKey(g.data)) return lists.get(g.data.event)?.error || 'Choose a distance or standings'
    const error = live?.status?.error
    if (error) return shown ? `${error}. Last known: ${shown}` : error
    if (shown) return shown
    return live?.snapshot ? 'No results yet, so nothing is shown' : 'Loading…'
  },
  primary: (g) => (manual(g) ? manualHtml(g) : liveHtml()),
  update(card, g) {
    if (manual(g)) {
      for (const [key] of TEXTS) setIfIdle(card, `[data-field="text-${key}"]`, g.data?.manual?.[key] || '')
      for (const n of rowNumbers(g)) for (const [key] of COLUMNS) setIfIdle(card, `[data-field="row-${n}-${key}"]`, typedRow(g, n, key))
      return
    }
    syncOptions(card, g)
    for (const key of Object.keys(RESULTS_STATUS)) {
      const btn = card.querySelector(`[data-action="status-${key}"]`)
      btn?.classList.toggle('is-active', statusOf(g) === key)
      btn?.setAttribute('aria-pressed', String(statusOf(g) === key))
    }
  },
  // The status line follows results that come in between two state updates.
  ticking: () => true,
  tick() {},
  polling: (g) => !manual(g) && Boolean(g.data?.event),
  async poll(card, g) {
    await loadLists(g.data.event)
    if (card.isConnected) syncOptions(card, g)
  },
  action(g, action) {
    if (action === 'results-live') return patchData(g.id, { source: 'isu' })
    if (action === 'results-manual') {
      // Start from what is shown now; the rest is cleared, so no older result comes back.
      const now = resultsContent(g.data, liveResult(g.data)?.snapshot) || { title: '', sub: '', label: '', rows: [] }
      const rows = {}
      for (const n of rowNumbers(g)) {
        const { name = '', country = '', value = '' } = now.rows[n - 1] || {}
        rows[n] = { name, country, value }
      }
      return patchData(g.id, { source: 'manual', manual: { title: now.title, sub: now.sub, label: now.label, rows } })
    }
    const status = action.replace('status-', '')
    if (Object.hasOwn(RESULTS_STATUS, status)) return patchData(g.id, { status })
  },
  field(g, field, value) {
    const text = String(value ?? '').trim()
    if (field === 'list') return patchData(g.id, { list: text })
    const [kind, n, column] = field.split('-')
    if (kind === 'text') return patchData(g.id, { manual: { [n]: text } })
    if (kind === 'row') return patchData(g.id, { manual: { rows: { [n]: { [column]: text } } } })
  }
}
