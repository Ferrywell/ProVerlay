/**
 * Edit settings panel for the Motion widget: choose or upload a Lottie file,
 * then adjust text, font, colour, size and position per After Effects layer.
 * An empty field follows the design; only what differs is stored.
 */
import { patchGraphic } from '/public/shared/client.js'
import { enqueue, escapeHtml } from '/public/shared/operate-ui.js'
import { showErrorToast, showToast } from '/public/shared/toast.js'
import { editableLayers, MOTION_FILE_RE, motionProblem } from '/public/shared/motion.js'

const OVERRIDE_KEYS = ['text', 'fontFamily', 'fontWeight', 'fontSize', 'color', 'color2', 'x', 'y', 'hidden']
const NUMBERS = new Set(['fontWeight', 'fontSize', 'x', 'y'])
const WEIGHTS = [300, 400, 500, 600, 700, 800, 900]

export function createMotionPanel(panel, { getProjectId }) {
  if (!panel) return { sync() {}, close() {} }
  const select = panel.querySelector('#motion-src')
  const fileInput = panel.querySelector('#motion-file')
  const status = panel.querySelector('#motion-status')
  const general = panel.querySelector('#motion-general')
  const list = panel.querySelector('#motion-layers')
  let graphic = null
  let rows = []
  let loaded = '' // graphic + file the rows belong to

  const assetsUrl = () => `/api/projects/${encodeURIComponent(getProjectId())}/assets`
  const fileUrl = (src) => `/projects/${encodeURIComponent(getProjectId())}/assets/${encodeURIComponent(src)}`
  const save = (data) => {
    const id = graphic.id
    return enqueue(id, () => patchGraphic(id, { data }))
  }
  const overrideOf = (name) => graphic?.data?.overrides?.[name] || {}
  const isSet = (v) => v !== undefined && v !== null && v !== ''

  async function fetchTemplate(src) {
    const res = await fetch(fileUrl(src), { cache: 'no-cache' })
    if (!res.ok) throw new Error('file not found in the project assets')
    const json = await res.json()
    const problem = motionProblem(json)
    if (problem) throw new Error(problem)
    return editableLayers(json)
  }

  async function loadFiles() {
    const assets = await fetch(assetsUrl())
      .then((r) => (r.ok ? r.json() : []))
      .catch(() => [])
    const files = assets.map((a) => a.filename).filter((f) => MOTION_FILE_RE.test(f))
    const current = graphic?.data?.src || ''
    if (current && !files.includes(current)) files.unshift(current)
    select.innerHTML = `<option value="">Choose a file…</option>${files
      .map((f) => `<option value="${escapeHtml(f)}">${escapeHtml(f)}</option>`)
      .join('')}`
    select.value = current
  }

  /* ------------------------------------------------------------ layers */

  const input = (row, key, label, attrs, cls = '') =>
    `<label class="field ${cls}"><span>${label}</span><input data-key="${key}" aria-label="${escapeHtml(`${row.name}: ${label}`)}" ${attrs} /></label>`

  function rowHtml(row, i) {
    const text = row.kind === 'text'
    return `<fieldset class="widget-fieldset motion-layer" data-row="${i}">
      <legend>${escapeHtml(row.name)}</legend>
      <div class="motion-row">
        ${text ? input(row, 'text', 'Text', 'type="text"', 'field--wide') : ''}
        ${text ? input(row, 'fontFamily', 'Font', `type="text" placeholder="${escapeHtml(row.fontFamily)}"`, 'field--wide') : ''}
        ${text ? input(row, 'fontSize', 'Font size', `type="number" min="1" max="600" step="0.5" placeholder="${Math.round(row.fontSize * 10) / 10}"`) : ''}
        ${
          text
            ? `<label class="field"><span>Weight</span><select data-key="fontWeight"><option value="">As designed</option>${WEIGHTS.map((w) => `<option>${w}</option>`).join('')}</select></label>`
            : ''
        }
        ${row.colors[0] ? input(row, 'color', row.colors[1] ? 'Color 1' : 'Color', 'type="color"') : ''}
        ${row.colors[1] ? input(row, 'color2', 'Color 2', 'type="color"') : ''}
        ${input(row, 'x', 'Move right (px)', 'type="number" step="1" placeholder="0"')}
        ${input(row, 'y', 'Move down (px)', 'type="number" step="1" placeholder="0"')}
        <label class="field field--check"><input type="checkbox" data-key="hidden" /><span>Hide</span></label>
      </div>
      <button type="button" class="button button--ghost button--compact" data-motion-reset>Back to the design</button>
    </fieldset>`
  }

  function fill() {
    const d = graphic.data || {}
    const values = { x: d.placement?.x ?? 0, y: d.placement?.y ?? 0, scale: d.placement?.scale ?? 100, speed: Math.round((d.speed ?? 1) * 100) }
    for (const [name, value] of Object.entries(values)) {
      const el = general.elements.namedItem(name)
      if (el !== document.activeElement) el.value = value
    }
    list.querySelectorAll('[data-row]').forEach((box) => {
      const row = rows[Number(box.dataset.row)]
      const o = overrideOf(row.name)
      const design = { text: row.text, color: row.colors[0], color2: row.colors[1] }
      const changed = OVERRIDE_KEYS.some((k) => isSet(o[k]) && o[k] !== false)
      box.classList.toggle('is-changed', changed)
      box.querySelector('[data-motion-reset]').hidden = !changed
      box.querySelectorAll('[data-key]').forEach((el) => {
        if (el === document.activeElement) return
        const key = el.dataset.key
        if (el.type === 'checkbox') el.checked = o[key] === true
        else el.value = o[key] ?? design[key] ?? ''
      })
    })
  }

  async function loadRows() {
    const src = graphic?.data?.src || ''
    const key = `${graphic?.id}:${src}`
    if (loaded === key) return
    loaded = key
    rows = []
    list.innerHTML = ''
    status.textContent = src ? '' : 'Upload a file exported with Bodymovin, or choose one from the project assets.'
    loadFiles()
    if (!src) return
    try {
      const next = await fetchTemplate(src)
      if (loaded !== key) return
      rows = next
      list.innerHTML = rows.map(rowHtml).join('')
      fill()
    } catch (err) {
      if (loaded === key) status.textContent = `Could not read ${src}: ${err.message}`
    }
  }

  list.addEventListener('change', (event) => {
    const el = event.target.closest('[data-key]')
    const row = rows[Number(el?.closest('[data-row]')?.dataset.row)]
    if (!el || !row || !graphic) return
    const key = el.dataset.key
    let value = el.value
    if (el.type === 'checkbox') value = el.checked || null
    else if (NUMBERS.has(key)) value = value === '' || !Number.isFinite(Number(value)) ? null : Number(value)
    else if (key !== 'text') value = value.trim() || null
    save({ overrides: { [row.name]: { [key]: value } } })
  })

  list.addEventListener('click', (event) => {
    const box = event.target.closest('[data-motion-reset]')?.closest('[data-row]')
    const row = rows[Number(box?.dataset.row)]
    if (row) save({ overrides: { [row.name]: Object.fromEntries(OVERRIDE_KEYS.map((k) => [k, null])) } })
  })

  /* ----------------------------------------------------- file, general */

  async function useFile(src) {
    try {
      const layers = src ? await fetchTemplate(src) : []
      loaded = ''
      await save({ src, fields: layers.filter((l) => l.kind === 'text').map((l) => ({ layer: l.name, text: l.text })) })
    } catch (err) {
      showErrorToast(`Animation not loaded: ${err.message}`)
      select.value = graphic?.data?.src || ''
    }
  }

  select.addEventListener('change', () => useFile(select.value))

  fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0]
    fileInput.value = ''
    if (!file || !graphic) return
    status.textContent = 'Uploading…'
    try {
      const body = new FormData()
      body.append('file', file, file.name)
      const res = await fetch(assetsUrl(), { method: 'POST', body })
      const json = await res.json().catch(() => null)
      if (!res.ok) throw new Error(json?.error || `HTTP ${res.status}`)
      await useFile(json.filename)
      showToast(`${json.filename} added`, { type: 'success', duration: 2500 })
    } catch (err) {
      showErrorToast(`Animation not uploaded: ${err.message}`)
    }
    status.textContent = ''
  })

  general.addEventListener('submit', (event) => event.preventDefault())
  general.addEventListener('change', (event) => {
    const { name, value } = event.target
    const n = Number(value)
    if (!graphic || value === '' || !Number.isFinite(n)) return fill()
    if (name === 'speed') save({ speed: Math.min(400, Math.max(25, n)) / 100 })
    else save({ placement: { [name]: name === 'scale' ? Math.min(500, Math.max(5, n)) : n } })
  })

  return {
    sync(next) {
      graphic = next
      loadRows()
      fill()
    },
    close() {
      graphic = null
      loaded = ''
    }
  }
}
