/** The programme list on the dashboard and the operator page. */
import { escapeHtml, setIfIdle } from '/public/shared/operate-ui.js'
import { PROGRAMME_LIMITS, cleanTime, lateItem, nextItem, remainingText, startMs } from '/public/shared/programme.js'
import { serverNowMs } from '/public/shared/server-time.js'
import { currentProgramme, programmeRequest as request, setProgramme } from '/public/shared/programme-client.js'
import { showToast, withPending } from '/public/shared/toast.js'

const SETTINGS = [
  ['label', 'Text above the time'],
  ['timeLabel', 'Word before the time'],
  ['countdownLabel', 'Text above the countdown'],
  ['nowLabel', 'Text at 0:00'],
  ['nowSeconds', 'Show that text (s)'],
  ['timeSeconds', 'Show the time (s)'],
  ['countdownSeconds', 'Show the countdown (s)'],
  ['finalMinutes', 'Only countdown in the last (min)']
]

const HTML = `
  <div class="programme__head">
    <div><h2>Programme</h2><p class="op-status" data-next></p></div>
    <div class="programme__shift" role="group" aria-label="Move everything that still has to start">
      ${[-5, -1, 1, 5].map((m) => `<button type="button" class="button button--secondary" data-shift="${m}" title="Move everything that still has to start">${m > 0 ? '+' : '−'}${Math.abs(m)} min</button>`).join('')}
    </div>
  </div>
  <div class="programme__late" data-late hidden>
    <span data-late-text></span>
    <button type="button" class="button button--secondary" data-late-shift></button>
  </div>
  <div class="programme__late programme__run" data-run hidden>
    <span>Items were started by hand, so times differ from the plan.</span>
    <button type="button" class="button button--secondary" data-reset>Back to the planned times</button>
  </div>
  <details class="programme__edit" data-edit>
    <summary>Edit programme</summary>
    <ul class="programme__list" data-list></ul>
    <form class="programme__row programme__row--new" data-new>
      <span></span>
      <input name="time" type="text" placeholder="15:20" autocomplete="off" aria-label="Time of the new item" required />
      <input name="title" type="text" placeholder="Title" maxlength="200" autocomplete="off" aria-label="Title of the new item" required />
      <input name="sub" type="text" placeholder="Name (optional)" maxlength="200" autocomplete="off" aria-label="Name of the new item" />
      <button class="button button--primary" type="submit">Add</button>
    </form>
    <details class="programme__settings">
      <summary>Texts and timing</summary>
      <div class="programme__settings-grid">
        ${SETTINGS.map(([key, label]) => {
          const limits = PROGRAMME_LIMITS[key]
          return `<label class="field op-field"><span>${label}</span><input data-setting="${key}" ${limits ? `type="number" min="${limits[0]}" max="${limits[1]}"` : 'type="text" maxlength="40"'} /></label>`
        }).join('')}
      </div>
    </details>
  </details>`

const rowHtml = (it) => `<li class="programme__row" data-item="${escapeHtml(it.id)}">
    <input type="checkbox" class="ticker-msg-row__toggle" data-key="enabled"${it.enabled ? ' checked' : ''} aria-label="Use ${escapeHtml(it.title)}" />
    <input type="text" data-key="time" value="${escapeHtml(it.time)}" autocomplete="off" aria-label="Time"${it.planned && it.planned !== it.time ? ` title="Planned: ${escapeHtml(it.planned)}"` : ''} />
    <input type="text" data-key="title" value="${escapeHtml(it.title)}" maxlength="200" autocomplete="off" aria-label="Title" />
    <input type="text" data-key="sub" value="${escapeHtml(it.sub)}" maxlength="200" autocomplete="off" aria-label="Name" />
    <button type="button" class="button button--tinted button--icon" data-start aria-label="Start ${escapeHtml(it.title)} now" title="Start now">▶</button>
    <button type="button" class="button button--danger button--icon" data-delete aria-label="Remove ${escapeHtml(it.title)}">×</button>
  </li>`

const setLate = (node, text) => {
  if (node.textContent !== text && node.dataset.pending !== '1') node.textContent = text
}

/** One line: what comes next, and in how long. */
export function programmeStatus(programme, now = serverNowMs()) {
  const next = nextItem(programme, now)
  if (next) return `Next: ${next.time} ${next.title}${next.sub ? ` · ${next.sub}` : ''} — ${remainingText(startMs(next, now) - now)}`
  return programme.items.length ? 'Nothing left in the programme' : 'Add what comes next, with its time. Every “up next” graphic follows this list.'
}

/** @param {HTMLElement} root  @param {{ hideWhenEmpty?: boolean, open?: boolean }} options */
export function createProgrammePanel(root, { hideWhenEmpty = false, open = false } = {}) {
  root.innerHTML = HTML
  root.querySelector('[data-edit]').open = open
  const list = root.querySelector('[data-list]')
  const status = root.querySelector('[data-next]')
  const form = root.querySelector('[data-new]')
  let programme = currentProgramme()

  /** Redraw only when something changed, never under a field being typed in. */
  function drawList() {
    const key = JSON.stringify(programme.items)
    const active = list.contains(document.activeElement) ? document.activeElement : null
    if (list.dataset.key === key || active?.type === 'text') return
    const id = active?.closest('[data-item]')?.dataset.item
    list.dataset.key = key
    list.innerHTML = programme.items.map(rowHtml).join('')
    if (id) list.querySelector(`[data-item="${CSS.escape(id)}"] [data-key="enabled"]`)?.focus()
    tick()
  }

  function tick() {
    const now = serverNowMs()
    const next = nextItem(programme, now)
    const text = programmeStatus(programme, now)
    if (status.textContent !== text) status.textContent = text
    root.querySelector('[data-run]').hidden = !programme.run
    const late = lateItem(programme, now)
    root.querySelector('[data-late]').hidden = !late
    if (late) {
      setLate(root.querySelector('[data-late-text]'), `${late.item.time} ${[late.item.title, late.item.sub].filter(Boolean).join(' · ')}`)
      setLate(root.querySelector('[data-late-shift]'), `Not yet: +${late.minutes} min`)
      root.querySelector('[data-late-shift]').title = 'Move this one and everything after it'
    }
    for (const row of list.children) {
      const item = programme.items.find((it) => it.id === row.dataset.item)
      row.classList.toggle('is-next', item === next)
      row.classList.toggle('is-past', Boolean(item) && (!item.enabled || (item !== next && startMs(item, now) <= now)))
    }
  }
  setInterval(tick, 250)

  root.addEventListener('click', async (event) => {
    const shift = event.target.closest('[data-shift]')
    if (shift) return withPending(shift, () => request('POST', '/shift', { minutes: Number(shift.dataset.shift) }))
    const late = event.target.closest('[data-late-shift]')
    if (late) {
      const { item, minutes } = lateItem(programme, serverNowMs()) || {}
      if (item) await withPending(late, () => request('POST', '/shift', { minutes, from: item.id }))
      return
    }
    const reset = event.target.closest('[data-reset]')
    if (reset) return withPending(reset, () => request('POST', '/reset'))
    const start = event.target.closest('[data-start]')
    if (start) {
      const started = programme.items.find((it) => it.id === start.closest('[data-item]').dataset.item)
      if (started && (await withPending(start, () => request('POST', `/items/${encodeURIComponent(started.id)}/start`)))) {
        showToast(`Started: “${started.title}”`, { type: 'success', actionLabel: 'Undo', duration: 8000, onAction: () => request('POST', '/undo') })
      }
      return
    }
    const id = event.target.closest('[data-delete]')?.closest('[data-item]').dataset.item
    const item = id && programme.items.find((it) => it.id === id)
    if (!item || !(await request('DELETE', `/items/${encodeURIComponent(id)}`))) return
    showToast(`Removed from the programme: “${item.title}”`, {
      actionLabel: 'Undo',
      duration: 8000,
      onAction: () => request('POST', '/items', { time: item.time, title: item.title, sub: item.sub, enabled: item.enabled })
    })
  })

  root.addEventListener('change', async (event) => {
    const el = event.target
    if (el.dataset.setting) {
      const value = el.type === 'number' ? Number(el.value) : el.value.trim()
      if (el.checkValidity() && el.value !== '') await request('PATCH', '', { [el.dataset.setting]: value })
      else if (el.type === 'number') el.value = programme[el.dataset.setting]
      else await request('PATCH', '', { [el.dataset.setting]: '' })
      return
    }
    const id = el.closest('[data-item]')?.dataset.item
    if (!id) return
    const value = el.type === 'checkbox' ? el.checked : el.dataset.key === 'time' ? cleanTime(el.value) || el.value : el.value
    const saved = await request('PATCH', `/items/${encodeURIComponent(id)}`, { [el.dataset.key]: value })
    if (!saved) list.dataset.key = '' // put the stored values back
    drawList()
  })
  list.addEventListener('focusout', () => setTimeout(drawList))
  list.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && event.target.type === 'text') event.target.blur()
  })

  form.addEventListener('submit', async (event) => {
    event.preventDefault()
    const { time, title, sub } = form.elements
    if (await request('POST', '/items', { time: time.value, title: title.value, sub: sub.value })) {
      form.reset()
      time.focus()
    }
  })

  return {
    sync(state) {
      programme = setProgramme(state)
      root.hidden = hideWhenEmpty && !programme.items.length
      for (const [key] of SETTINGS) setIfIdle(root, `[data-setting="${key}"]`, String(programme[key]))
      drawList()
      tick()
    }
  }
}
