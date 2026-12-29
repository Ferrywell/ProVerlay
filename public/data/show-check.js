/** The show check on Prepare: one list of what needs a look before the show. It only looks. */
import { itemToRow } from '/public/shared/data-lists.js'
import { loadMotionFonts } from '/public/shared/motion-fonts.js'
import { escapeHtml } from '/public/shared/operate-ui.js'
import { countNotes, showCheck } from '/public/shared/project-check.js'
import { applyServerTimeFromState, serverNowMs } from '/public/shared/server-time.js'

const REFRESH_MS = 5000
const json = (url, other) => fetch(url).then((r) => (r.ok ? r.json() : other), () => other)

export function createShowCheck() {
  let box = null
  let state = null
  let events // asked once: it comes from the internet
  let run = 0

  async function refresh() {
    if (!box || !state) return
    const turn = ++run
    const now = state
    const [assets, outputs] = await Promise.all([json(`/api/projects/${encodeURIComponent(now.projectId)}/assets`, []), json('/api/outputs', [])])
    if (events === undefined && now.graphics.some((g) => g.type === 'results')) events = await json('/api/results/events', null)
    const motionFonts = await loadMotionFonts(assets)
    if (!box || turn !== run) return
    const checks = showCheck({ state: now, assets, motionFonts, outputs, events, now: serverNowMs(), notes: countNotes(now, itemToRow) })
    const look = checks.filter((c) => !c.ok).length
    const html = `<h3 class="checks__title">${look ? `${look} ${look === 1 ? 'thing needs' : 'things need'} a look` : 'Ready for the show'}</h3>
      <p class="hint">Only advice: nothing is changed or blocked. This list keeps itself up to date.</p>
      <ul class="checks">${checks
        .map((c) => `<li><span class="checks__sign${c.ok ? '' : ' is-look'}" aria-hidden="true">${c.ok ? '✓' : '!'}</span><div><strong>${c.ok ? '' : '<span class="visually-hidden">Look at this: </span>'}${escapeHtml(c.title)}</strong>${c.detail ? `<p>${escapeHtml(c.detail)}</p>` : ''}</div>${c.href && !c.ok ? `<a class="button button--secondary button--compact" href="${escapeHtml(c.href)}">${escapeHtml(c.link)}</a>` : ''}</li>`)
        .join('')}</ul>`
    if (box.dataset.check !== html) box.innerHTML = box.dataset.check = html
  }
  setInterval(refresh, REFRESH_MS)

  return {
    /** `container` is where to draw, or null when another list is open. */
    show(container, next) {
      const opened = container && !box
      if (next !== state) applyServerTimeFromState(next)
      if (!container && box) delete box.dataset.check
      const changed = next !== state
      box = container
      state = next
      if (opened) box.innerHTML = '<p class="hint">Checking…</p>'
      if (box && (opened || changed)) void refresh()
    }
  }
}

