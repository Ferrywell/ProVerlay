/** "Show data" on the Data page: every list and text of the widgets as an editable table. */
import { DATA_LISTS, DATA_TEXTS, PROGRAMME_COLUMNS, itemToRow, listOf, pastedRows, rowToItem } from '/public/shared/data-lists.js'
import { enqueue, escapeHtml } from '/public/shared/operate-ui.js'
import { patchGraphic } from '/public/shared/client.js'
import { programmeRequest } from '/public/shared/programme-client.js'
import { cleanTime, programmeOf } from '/public/shared/programme.js'
import { rowNotes, textNote } from '/public/shared/project-check.js'
import { showErrorToast, showToast } from '/public/shared/toast.js'

const newId = (prefix) => `${prefix}-${Math.random().toString(36).slice(2, 10)}`
const trimmed = (row) => Object.fromEntries(Object.entries(row).map(([key, value]) => [key, String(value ?? '').trim()]))

export function createShowData({ tabs, table, notesLine, onlyButton, check }) {
  let state = null
  let onlyNotes = new URLSearchParams(location.search).get('look') === '1'
  let selected = location.hash === '#check' ? 'check' : decodeURIComponent(location.hash.match(/^#list-(.+)$/)?.[1] || '')

  const graphicOf = (id) => state.graphics.find((g) => g.id === id)

  /* A list: { id, name, columns, items: [{ id, row, enabled, locked }], toggle, fixed, source, save, add, remove } */

  function programmeList() {
    return {
      id: 'programme',
      name: 'Programme',
      what: 'item',
      kind: 'programme',
      toggle: true,
      columns: PROGRAMME_COLUMNS,
      items: programmeOf(state).items.map((it) => ({ id: it.id, row: it, enabled: it.enabled })),
      save: (id, patch) => programmeRequest('PATCH', `/items/${encodeURIComponent(id)}`, patch.time === undefined ? patch : { ...patch, time: cleanTime(patch.time) || patch.time }),
      async add(rows) {
        for (const row of rows) if (!(await programmeRequest('POST', '/items', { ...row, time: cleanTime(row.time) || row.time }))) return false
        return true
      },
      remove: (id) => programmeRequest('DELETE', `/items/${encodeURIComponent(id)}`),
      restore: ({ row }) => programmeRequest('POST', '/items', { time: row.time, title: row.title, sub: row.sub, enabled: row.enabled })
    }
  }

  function widgetList(g) {
    const spec = DATA_LISTS[g.type]
    // Always change the latest list, one change after the other
    const change = (fn) =>
      enqueue(g.id, () => {
        const items = fn(listOf(graphicOf(g.id)))
        return patchGraphic(g.id, { data: { [spec.list]: items } }).then((saved) => {
          if (saved) state = { ...state, graphics: state.graphics.map((x) => (x.id === g.id ? { ...x, data: { ...x.data, [spec.list]: items } } : x)) }
          return saved
        })
      })
    return {
      id: g.id,
      name: g.name || spec.label,
      live: g.visible,
      what: spec.what,
      kind: g.type,
      toggle: spec.toggle,
      fixed: spec.fixed,
      columns: spec.columns,
      source: g.data?.dataBinding?.sourceId,
      items: listOf(g).map((item) => ({ id: item.id, row: itemToRow(spec, item), enabled: item.enabled !== false, locked: Boolean(spec.onAir?.(g, item)), item })),
      save: (id, patch) => change((items) => items.map((it) => (it.id !== id ? it : 'enabled' in patch ? { ...it, ...patch } : rowToItem(spec, { ...itemToRow(spec, it), ...patch }, it)))),
      add: (rows) => change((items) => [...items, ...rows.map((row) => rowToItem(spec, row, { id: newId(spec.prefix), ...(spec.toggle ? { enabled: false } : {}) }))]),
      remove: (id) => change((items) => items.filter((it) => it.id !== id)),
      restore: ({ item }, at) => change((items) => [...items.slice(0, at), item, ...items.slice(at)])
    }
  }

  // A single logo is no list to fill in
  const hasList = (g) => Object.hasOwn(DATA_LISTS, g.type) && !(DATA_LISTS[g.type].fixed && listOf(g).length < 2)
  const lists = () => [programmeList(), ...state.graphics.filter(hasList).map(widgetList)]
  const texts = () => state.graphics.filter((g) => DATA_TEXTS[g.type])

  /* ------------------------------------------------------------- drawing */

  const cell = (key, label, value, readonly) =>
    `<td><input type="text" data-key="${key}" value="${escapeHtml(value)}" aria-label="${escapeHtml(label)}" autocomplete="off"${readonly ? ' readonly' : ''} /></td>`

  function listHtml(list) {
    const notes = rowNotes(list.kind, list.items)
    const width = list.columns.length + (list.toggle ? 2 : 1)
    const source = list.source && (state.dataSources || []).find((s) => s.id === list.source)
    const rows = list.items
      .filter((it) => !onlyNotes || notes.has(it.id))
      .map(
        (it) => `<tr data-row="${escapeHtml(it.id)}">
          ${list.toggle ? `<td class="show-table__check"><input type="checkbox" data-enabled${it.enabled ? ' checked' : ''} aria-label="Use this ${list.what}" /></td>` : ''}
          ${list.columns.map(([key, label], i) => cell(key, label, it.row[key] ?? '', list.source || (list.fixed && i === 0))).join('')}
          <td class="show-table__end">${it.locked ? '<span class="pill pill--on-air">LIVE</span>' : list.source || list.fixed ? '' : `<button type="button" class="button button--danger button--icon" data-remove aria-label="Remove this ${list.what}">×</button>`}</td>
        </tr>${(notes.get(it.id) || []).map((note) => `<tr class="show-table__note"><td colspan="${width}">! ${escapeHtml(note)}</td></tr>`).join('')}`
      )
      .join('')
    const add = `<tr class="show-table__new" data-new>${list.toggle ? '<td></td>' : ''}${list.columns.map(([key, label]) => `<td><input type="text" data-key="${key}" placeholder="${escapeHtml(label)}" aria-label="New: ${escapeHtml(label)}" autocomplete="off" /></td>`).join('')}<td class="show-table__end"><button type="button" class="button button--primary" data-add>Add</button></td></tr>`
    const note = list.source
      ? `<p class="hint">These rows come from <a href="#source-${escapeHtml(list.source)}">${escapeHtml(source?.name || 'a data source')}</a>. Change them there, or unlink the list below that source.</p>`
      : list.fixed
        ? '<p class="hint">Add or remove the pictures on the widget itself, in the dashboard.</p>'
        : list.toggle && list.id !== 'programme'
          ? '<p class="hint">New lines start switched off.</p>'
          : ''
    return `<div class="show-table-wrap"><table class="show-table show-table--rows"><thead><tr>${list.toggle ? '<th>On</th>' : ''}${list.columns.map(([, label]) => `<th>${escapeHtml(label)}</th>`).join('')}<th></th></tr></thead><tbody>${rows}${list.source || list.fixed || onlyNotes ? '' : add}</tbody></table></div>${onlyNotes && !notes.size ? '<p class="hint">Nothing in this list needs a look.</p>' : note}`
  }

  const textNotes = () => texts().reduce((n, g) => n + DATA_TEXTS[g.type].filter(([key]) => textNote(g.type, key, g.data?.[key])).length, 0)
  const textsHtml = () =>
    `<div class="show-table-wrap"><table class="show-table"><thead><tr><th>Widget</th><th>Text</th><th>Content</th></tr></thead><tbody>${texts()
      .flatMap((g) =>
        DATA_TEXTS[g.type].map(([key, label, lines]) => {
          const value = escapeHtml(g.data?.[key] ?? '')
          const note = textNote(g.type, key, g.data?.[key])
          if (onlyNotes && !note) return ''
          const attrs = `data-text="${key}" data-graphic="${escapeHtml(g.id)}" aria-label="${escapeHtml(`${g.name}: ${label}`)}"`
          return `<tr><th scope="row">${escapeHtml(g.name || g.id)}${g.visible ? ' <span class="pill pill--on-air">LIVE</span>' : ''}</th><td class="show-table__label">${escapeHtml(label)}</td><td>${lines ? `<textarea rows="${Math.max(1, String(g.data?.[key] ?? '').split('\n').length)}" ${attrs}>${value}</textarea>` : `<input type="text" value="${value}" autocomplete="off" ${attrs} />`}</td></tr>${note ? `<tr class="show-table__note"><td colspan="3">! ${escapeHtml(note)}</td></tr>` : ''}`
        })
      )
      .join('')}</tbody></table></div>`

  function draw({ force = false } = {}) {
    if (!state) return
    const all = lists()
    const entries = [...all.map((l) => ({ id: l.id, name: l.name, count: l.items.length, notes: rowNotes(l.kind, l.items).size })), ...(texts().length ? [{ id: 'texts', name: 'Titles and texts', notes: textNotes() }] : [])]
    const total = entries.reduce((n, e) => n + e.notes, 0)
    entries.push({ id: 'check', name: 'Show check' })
    notesLine.textContent = total ? `${total === 1 ? '1 text needs' : `${total} texts need`} a look. It is only advice.` : 'Everything looks fine. Changes are saved as you leave a field, and show at once when the widget is on air.'
    notesLine.hidden = selected === 'check'
    notesLine.classList.toggle('is-warning', total > 0)
    onlyButton.hidden = selected === 'check' || (!total && !onlyNotes)
    onlyButton.setAttribute('aria-pressed', String(onlyNotes))
    if (!entries.some((e) => e.id === selected)) selected = entries[0].id
    const tabsHtml = entries
      .map((e) => `<button type="button" class="list-tab${e.id === 'check' ? ' list-tab--check' : ''}" role="tab" aria-selected="${e.id === selected}" data-tab="${escapeHtml(e.id)}"><span class="list-tab__name">${escapeHtml(e.name)}</span>${e.notes ? `<span class="list-tab__notes"><span aria-hidden="true">!</span> ${e.notes}<span class="visually-hidden"> to look at</span></span>` : e.notes === 0 ? '<span class="list-tab__fine" aria-label="fine">✓</span>' : ''}${e.count === undefined ? '' : `<span class="list-tab__count">${e.count}</span>`}</button>`)
      .join('')
    if (tabs.dataset.html !== tabsHtml) {
      const focused = tabs.contains(document.activeElement)
      tabs.innerHTML = tabs.dataset.html = tabsHtml
      if (focused) tabs.querySelector('[aria-selected="true"]').focus()
    }
    check.show(selected === 'check' ? table : null, state)
    if (selected === 'check') return void delete table.dataset.html
    // Never under a field that is being typed in; focusout draws again
    const active = document.activeElement
    const typing = table.contains(active) && (active.matches('input[type="text"], textarea'))
    const typed = [...table.querySelectorAll('[data-new] input')].some((el) => el.value)
    if (!force && (typing || typed)) return
    const html = selected === 'texts' ? textsHtml() : listHtml(all.find((l) => l.id === selected))
    if (table.dataset.html === html && !force) return
    table.innerHTML = html
    table.dataset.html = html
  }

  const current = () => lists().find((l) => l.id === selected)

  async function add(list, rows) {
    const required = list.columns.filter(([, , need]) => need)
    const good = rows.map(trimmed).filter((row) => required.every(([key]) => row[key]))
    if (!good.length) return showErrorToast(`Fill in: ${required.map(([, label]) => label).join(', ')}`)
    if (!(await list.add(good))) return
    const left = rows.length - good.length
    if (rows.length > 1) showToast(`${good.length} added${left ? `, ${left} left out: ${required.map(([, label]) => label).join(' or ')} is missing` : ''}`, { type: 'success' })
    draw({ force: true })
    table.querySelector('[data-new] input')?.focus()
  }

  const newRow = () => Object.fromEntries([...table.querySelectorAll('[data-new] input')].map((el) => [el.dataset.key, el.value]))

  tabs.addEventListener('click', (event) => {
    const tab = event.target.closest('[data-tab]')
    if (!tab) return
    selected = tab.dataset.tab
    history.replaceState(null, '', selected === 'check' ? '#check' : `#list-${encodeURIComponent(selected)}`)
    draw({ force: true })
  })

  table.addEventListener('click', async (event) => {
    const list = current()
    if (!list) return
    if (event.target.closest('[data-add]')) return add(list, [newRow()])
    const id = event.target.closest('[data-remove]')?.closest('[data-row]').dataset.row
    const at = list?.items.findIndex((it) => it.id === id) ?? -1
    if (at === -1 || !(await list.remove(id))) return
    draw({ force: true })
    showToast(`Removed: “${list.items[at].row[list.columns[list.id === 'programme' ? 1 : 0][0]]}”`, { actionLabel: 'Undo', duration: 8000, onAction: () => list.restore(list.items[at], at) })
  })

  table.addEventListener('change', async (event) => {
    const el = event.target
    if (el.dataset.text) return void enqueue(el.dataset.graphic, () => patchGraphic(el.dataset.graphic, { data: { [el.dataset.text]: el.value } }))
    const id = el.closest('[data-row]')?.dataset.row
    if (!id) return
    const list = current()
    if ('enabled' in el.dataset) return void list.save(id, { enabled: el.checked })
    const column = list.columns.find(([key]) => key === el.dataset.key)
    const value = el.value.trim()
    const before = list.items.find((it) => it.id === id)?.row[column[0]] ?? ''
    if (column[2] && !value) {
      showErrorToast(`${column[1]}: this field cannot be empty`)
      el.value = before
    } else if (!(await list.save(id, { [column[0]]: value }))) el.value = before
  })

  table.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' || event.target.type !== 'text') return
    if (event.target.closest('[data-new]')) return void add(current(), [newRow()])
    event.target.blur()
  })

  table.addEventListener('paste', (event) => {
    const text = event.clipboardData?.getData('text/plain') || ''
    if (!event.target.closest('[data-new]') || !/[\t\n]/.test(text.trim())) return
    event.preventDefault()
    const list = current()
    add(list, pastedRows(text, list.columns, list.columns.findIndex(([key]) => key === event.target.dataset.key)))
  })

  onlyButton.addEventListener('click', () => {
    onlyNotes = !onlyNotes
    draw({ force: true })
  })

  table.addEventListener('focusout', () => setTimeout(draw))
  window.addEventListener('hashchange', () => {
    const id = location.hash.match(/^#list-(.+)$/)?.[1]
    if (id) selected = decodeURIComponent(id)
    if (location.hash === '#check') selected = 'check'
    draw()
  })

  return {
    sync(next) {
      state = next
      draw()
    }
  }
}
