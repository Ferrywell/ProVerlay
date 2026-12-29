/**
 * The brand of the project on /project: drop the files, choose colours, font
 * and backgrounds once, see what is missing and which widgets differ.
 * What is not saved yet only shows in the example on the right.
 */
import { BRAND, BRAND_COLORS, BRAND_FILES, colorSlots, exceptionsOf, fileSlots, firstFamily, suggestBrand } from '/public/shared/brand.js'
import { hexFromColor, hexToColor, patchGraphic } from '/public/shared/client.js'
import { isFullScreen } from '/public/shared/full-screen.js'
import { IMAGE_FILE_RE } from '/public/shared/image-list.js'
import { loadMotionFonts } from '/public/shared/motion-fonts.js'
import { escapeHtml } from '/public/shared/operate-ui.js'
import { FONT_FILE_RE, fileUsage, fontUsage, missingAssets } from '/public/shared/project-check.js'
import { fontFamilyOfFile } from '/public/shared/project-fonts.js'
import { showErrorToast, showToast, withPending } from '/public/shared/toast.js'

const ALLOWED_RE = /\.(png|apng|jpe?g|webp|gif|svg|ttf|otf|woff2?|json|webm)$/i
const SORTS = [
  ['Logos and pictures', IMAGE_FILE_RE],
  ['Fonts', FONT_FILE_RE],
  ['Animations from After Effects', /\.json$/i],
  ['Moving backgrounds', /\.webm$/i]
]
const isDesign = (a) => /^design-/i.test(a.filename)
const sizeText = (bytes) => (bytes < 1048576 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1048576).toFixed(1)} MB`)
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`
const names = (list) => (list.length > 4 ? `${list.slice(0, 4).join(', ')} and ${list.length - 4} more` : list.join(', '))

/** All files of a drop, also those inside folders. */
async function droppedFiles(transfer) {
  const entries = [...transfer.items].map((item) => item.webkitGetAsEntry?.()).filter(Boolean)
  if (!entries.length) return [...transfer.files]
  const files = []
  async function read(entry) {
    if (entry.isFile) return files.push(await new Promise((ok, fail) => entry.file(ok, fail)))
    const reader = entry.createReader()
    for (;;) {
      const part = await new Promise((ok, fail) => reader.readEntries(ok, fail)) // at most 100 at a time
      if (!part.length) return
      for (const child of part) await read(child)
    }
  }
  for (const entry of entries) await read(entry)
  return files
}

export function createBrandPage(root) {
  const $ = (selector) => root.querySelector(selector)
  const form = $('#brand-form')
  const [filesBox, missingBox, ownBox, statusLine] = ['#brand-files', '#brand-missing', '#brand-own', '#brand-status'].map($)
  const frames = [...root.querySelectorAll('[data-example]')]
  let state = null
  let assets = []
  let css = ''
  let motionFonts = {}
  let dirty = false
  let replacing = ''

  /* --------------------------------------------------------------- the form */

  $('#brand-colors').innerHTML = Object.entries(BRAND_COLORS)
    .map(([key, label]) => `<div class="brand-color"><span id="label-${key}">${label}</span><div><input type="color" data-color="${key}" aria-labelledby="label-${key}" /><input type="text" name="color-${key}" maxlength="9" spellcheck="false" placeholder="${key === 'secondary2' ? 'None' : '#000000'}" aria-label="${label}: code" /></div></div>`)
    .join('')
  $('#brand-slots').innerHTML = Object.entries(BRAND_FILES)
    .map(([key, label]) => `<label class="field"><span>${label}</span><select name="file-${key}"></select></label>`)
    .join('')

  const families = () => [...new Set(assets.filter((a) => FONT_FILE_RE.test(a.filename)).map((a) => fontFamilyOfFile(a.filename)))]
  const files = () => assets.filter((a) => !isDesign(a)).map((a) => a.filename)
  const options = (list, none, current) =>
    `${none ? `<option value="">${none}</option>` : ''}${[...new Set([...list, current].filter(Boolean))].map((v) => `<option value="${escapeHtml(v)}">${escapeHtml(v)}${list.includes(v) ? '' : ' (missing)'}</option>`).join('')}`

  function fillChoices(values) {
    for (const key of Object.keys(BRAND_FILES)) {
      const select = form.elements[`file-${key}`]
      const re = key.startsWith('background') ? /\.webm$/i : IMAGE_FILE_RE
      const value = values.files?.[key] || ''
      select.innerHTML = options(files().filter((f) => re.test(f)), 'None', value)
      select.value = value
    }
    const font = firstFamily(values.fontFamily) || 'Inter'
    form.elements.font.innerHTML = options([...families(), 'Inter', ...(font.startsWith('-apple') ? [font] : [])], '', font)
    form.elements.font.value = font
  }

  function setColor(key, value) {
    form.elements[`color-${key}`].value = value ? hexFromColor(value).toUpperCase() : ''
    $(`[data-color="${key}"]`).value = hexFromColor(value || form.elements['color-secondary'].value || '#000000')
  }

  function fillForm() {
    const brand = state.brand || {}
    for (const key of Object.keys(BRAND_COLORS)) setColor(key, brand.colors?.[key])
    fillChoices(brand)
    form.elements.brandName.value = brand.name || ''
    form.elements.fontUrl.value = brand.fontUrl || ''
    form.elements.background.value = hexFromColor(brand.colors?.background || '#ffffff')
    form.elements.fontSize.value = state.settings?.fontSize ?? 2.2
    setDirty(false)
  }

  /** The brand as it is in the form. Only what was changed differs from the saved one. */
  function draft() {
    const brand = state.brand || {}
    const colors = { ...brand.colors }
    for (const key of Object.keys(BRAND_COLORS)) {
      const value = form.elements[`color-${key}`].value.trim()
      if (value.toLowerCase() !== (brand.colors?.[key] ? hexFromColor(brand.colors[key]) : '').toLowerCase()) colors[key] = value
    }
    if (form.elements.background.value !== hexFromColor(brand.colors?.background || '#ffffff')) colors.background = hexToColor(form.elements.background.value, 0.78)
    const font = form.elements.font.value
    return {
      name: form.elements.brandName.value,
      fontUrl: form.elements.fontUrl.value.trim(),
      fontFamily: font === (firstFamily(brand.fontFamily) || 'Inter') ? brand.fontFamily : font === 'Inter' ? "'Inter', system-ui, sans-serif" : `'${font.replace(/'/g, '')}', 'Inter', sans-serif`,
      colors,
      files: Object.fromEntries(Object.keys(BRAND_FILES).map((key) => [key, form.elements[`file-${key}`].value]))
    }
  }

  const followers = () => state.graphics.filter((g) => Object.keys(colorSlots(g.type)).length || Object.keys(fileSlots(g.type)).length || g.type === 'lowerThirds')

  function setDirty(on) {
    dirty = on
    const live = followers().filter((g) => g.visible)
    $('#brand-save').disabled = !on
    $('#brand-undo').hidden = !on
    statusLine.textContent = !on ? '' : live.length ? `Not saved. On air now: ${names(live.map((g) => g.name))}. What follows the brand there changes when you save.` : 'Not saved. Only the example shows it.'
    drawFollow()
    showExample()
  }

  /* ------------------------------------------------------------ the example */

  const exampleLayers = [
    () => state.graphics.filter((g) => ['infoBar', 'lowerThirds'].includes(g.type) || (g.type === 'image' && g.data?.variant === 'fullScreen')),
    () => state.graphics.filter((g) => g.type === 'titleCard' || isFullScreen(g)).slice(0, 1)
  ]

  function showExample() {
    if (!state) return
    const { canvasWidth: w = 1920, canvasHeight: h = 1080 } = state.settings || {}
    frames.forEach((frame, i) => {
      const shown = new Set(exampleLayers[i]().map((g) => g.id))
      const box = frame.parentElement
      box.hidden = !shown.size
      if (box.hidden) return
      box.style.aspectRatio = `${w} / ${h}`
      frame.style.width = `${w}px`
      frame.style.height = `${h}px`
      frame.style.transform = `scale(${box.clientWidth / w})`
      frame.contentWindow?.postMessage({ type: 'pv-preview-layers', layers: Object.fromEntries(state.graphics.map((g) => [g.id, shown.has(g.id)])) }, location.origin)
      frame.contentWindow?.postMessage({ type: 'pv-preview-brand', brand: dirty ? draft() : null }, location.origin)
    })
    $('#brand-example-empty').hidden = frames.some((frame) => !frame.parentElement.hidden)
  }
  for (const frame of frames) frame.addEventListener('load', () => state && showExample())
  window.addEventListener('resize', showExample)

  /* ------------------------------------------------------------------ files */

  const thumb = (a) =>
    IMAGE_FILE_RE.test(a.filename)
      ? `<img src="${a.url}?v=${a.size}" alt="" loading="lazy" />`
      : /\.webm$/i.test(a.filename)
        ? `<video src="${a.url}#t=1" muted playsinline preload="metadata" aria-hidden="true"></video>`
        : FONT_FILE_RE.test(a.filename)
          ? `<div class="asset-icon" aria-hidden="true">Aa</div>`
          : `<div class="asset-icon" aria-hidden="true">${escapeHtml(a.filename.split('.').pop().toUpperCase())}</div>`

  function drawFiles() {
    const used = fileUsage(state, css)
    const fonts = fontUsage(state, motionFonts)
    const where = (a) => (FONT_FILE_RE.test(a.filename) ? fonts.get(fontFamilyOfFile(a.filename)) : used.get(a.filename)) || []
    const own = assets.filter((a) => !isDesign(a))
    const row = (a) => `<li>
        ${thumb(a)}
        <div class="asset-meta"><strong>${escapeHtml(a.filename)}</strong><span>${sizeText(a.size)} · ${where(a).length ? `used in ${escapeHtml(names(where(a)))}` : 'not used'}</span></div>
        <div class="brand-file__buttons">
          <button type="button" class="button button--secondary button--compact" data-replace="${escapeHtml(a.filename)}" aria-label="Replace ${escapeHtml(a.filename)}">Replace</button>
          <button type="button" class="button button--danger button--compact" data-delete="${escapeHtml(a.filename)}" data-where="${escapeHtml(where(a).join(', '))}" aria-label="Delete ${escapeHtml(a.filename)}">Delete</button>
        </div>
      </li>`
    const html = SORTS.map(([label, re]) => [label, own.filter((a) => re.test(a.filename))])
      .filter(([, list]) => list.length)
      .map(([label, list]) => `<h4>${label} <span>${list.length}</span></h4><ul class="asset-list">${list.map(row).join('')}</ul>`)
      .join('')
    if (filesBox.dataset.html !== html) filesBox.innerHTML = filesBox.dataset.html = html
    $('#brand-files-count').textContent = own.length ? plural(own.length, 'file') : ''
    root.classList.toggle('is-empty', !own.length)
  }

  function drawMissing() {
    const missing = missingAssets(state, assets, motionFonts)
    const brandFont = firstFamily(state.brand?.fontFamily)
    const box = ({ name, where }, font) => {
      const usable = font && brandFont && brandFont !== name
      return `<div class="brand-missing" role="status">
        <strong>${escapeHtml(name)} is missing</strong>
        <p>Used in ${escapeHtml(names(where))}. ${font ? 'Without the file, another font shows in the picture.' : 'Without the file, that part stays empty.'}</p>
        <div class="action-group">
          ${usable ? `<button type="button" class="button button--primary" data-use-brand-font="${escapeHtml(name)}">Use ${escapeHtml(brandFont)} instead</button>` : ''}
          <button type="button" class="button button--secondary" data-add>${font ? 'Add the font file…' : 'Add the file…'}</button>
        </div>
      </div>`
    }
    const html = [...missing.fonts.map((m) => box(m, true)), ...missing.files.map((m) => box(m, false))].join('')
    if (missingBox.dataset.html !== html) missingBox.innerHTML = missingBox.dataset.html = html
  }

  /** Widgets with colours or files of their own. */
  function drawFollow() {
    const own = followers().map((g) => ({ g, list: exceptionsOf(state.brand, g) })).filter(({ list }) => list.length)
    const all = $('#brand-use')
    all.textContent = own.length ? `Use in all widgets (${own.length} to change)` : 'All widgets follow the brand'
    all.disabled = !own.length || dirty
    all.title = dirty ? 'Save the brand first' : ''
    const swatch = (e) => (e.kind === 'color' ? `<i style="background:${escapeHtml(hexFromColor(e.value))}"></i>` : '')
    const different = own.map(({ g, list }) => ({ g, differs: list.filter((e) => !e.same) })).filter(({ differs }) => differs.length)
    const html = different
      .map(({ g, differs }) => {
        const text = differs.map((e) => `<span class="brand-own__value">${swatch(e)}${escapeHtml(e.label)}: ${escapeHtml(e.value)}</span>`).join('')
        return `<li><div><strong>${escapeHtml(g.name)}</strong><p>${text}</p></div><button type="button" class="button button--secondary button--compact" data-follow="${escapeHtml(g.id)}" aria-label="${escapeHtml(g.name)}: follow the brand"${dirty ? ' disabled title="Save the brand first"' : ''}>Follow the brand</button></li>`
      })
      .join('')
    if (ownBox.dataset.html !== html) ownBox.innerHTML = ownBox.dataset.html = html
    $('#brand-own-section').hidden = !different.length
    const equal = own.length - different.length
    $('#brand-equal').textContent = equal ? `${plural(equal, 'widget')} already ${equal === 1 ? 'looks' : 'look'} like the brand, but ${equal === 1 ? 'does' : 'do'} not change along with it yet. “Use in all widgets” does that.` : ''
  }

  function suggestion() {
    const found = suggestBrand(state.graphics, files(), families())
    const now = draft()
    const differs =
      Object.entries(found.colors).some(([key, value]) => hexFromColor(value).toLowerCase() !== hexFromColor(now.colors[key] || '#').toLowerCase() || !now.colors[key]) ||
      Object.entries(found.files).some(([key, value]) => now.files[key] !== value)
    return differs ? found : null
  }

  function draw() {
    if (!state) return
    drawFiles()
    drawMissing()
    drawFollow()
    $('#brand-suggest').hidden = !suggestion()
  }

  /* ---------------------------------------------------------------- actions */

  const url = (file = '') => `/api/projects/${encodeURIComponent(state.projectId)}/assets${file ? `/${encodeURIComponent(file)}` : ''}`

  async function reload() {
    const id = state.projectId
    const [list, sheet] = await Promise.all([fetch(url()).then((r) => (r.ok ? r.json() : [])), fetch(`/api/projects/${encodeURIComponent(id)}/custom-css`).then((r) => (r.ok ? r.json() : {}))])
    const fonts = await loadMotionFonts(list)
    if (id !== state.projectId) return
    assets = list.sort((a, b) => a.filename.localeCompare(b.filename))
    css = sheet.css || ''
    motionFonts = fonts
    fillChoices(dirty ? draft() : state.brand || {})
    draw()
  }

  async function send(file, name = file.name) {
    const body = new FormData()
    body.append('file', file, name)
    const res = await fetch(url(), { method: 'POST', body })
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `Upload failed (${res.status})`)
  }

  async function addFiles(list) {
    const wanted = list.filter((f) => !f.name.startsWith('.'))
    const good = wanted.filter((f) => ALLOWED_RE.test(f.name))
    const problems = wanted.filter((f) => !ALLOWED_RE.test(f.name)).map((f) => `${f.name}: this kind of file is not used`)
    const seen = new Set()
    let done = 0
    for (const file of good) {
      if (seen.has(file.name)) {
        problems.push(`${file.name}: twice in the folder, the first one is used`)
        continue
      }
      seen.add(file.name)
      statusLine.textContent = `Adding ${done + 1} of ${good.length}: ${file.name}`
      try {
        await send(file)
        done++
      } catch (err) {
        problems.push(`${file.name}: ${err.message}`)
      }
    }
    await reload()
    // Only fill in what the brand does not have yet; it is not saved by itself
    const empty = Object.entries(suggestBrand([], files()).files).filter(([key]) => !form.elements[`file-${key}`].value)
    if (done && empty.length) {
      for (const [key, value] of empty) form.elements[`file-${key}`].value = value
    }
    setDirty(dirty || (done > 0 && empty.length > 0))
    if (done) showToast(`${plural(done, 'file')} added`, { type: 'success' })
    $('#brand-problems').innerHTML = problems.length ? `<p>${plural(problems.length, 'file')} left out:</p><ul>${problems.map((p) => `<li>${escapeHtml(p)}</li>`).join('')}</ul>` : ''
  }

  for (const input of root.querySelectorAll('[data-pick]')) {
    input.addEventListener('change', async () => {
      const picked = [...input.files]
      input.value = ''
      if (picked.length) await addFiles(picked)
    })
  }

  const replaceInput = $('#brand-replace')
  replaceInput.addEventListener('change', async () => {
    const file = replaceInput.files[0]
    replaceInput.value = ''
    if (!file) return
    const ext = (name) => name.split('.').pop().toLowerCase()
    if (ext(file.name) !== ext(replacing)) return showErrorToast(`Choose a .${ext(replacing)} file, or add the new one and delete the old one`)
    try {
      await send(file, replacing)
      await reload()
      showToast(`${replacing} is replaced. A widget shows it the next time it goes live`, { type: 'success' })
      for (const frame of frames) frame.contentWindow?.location.reload()
    } catch (err) {
      showErrorToast(err.message)
    }
  })

  let depth = 0
  const hasFiles = (event) => [...(event.dataTransfer?.types || [])].includes('Files')
  root.addEventListener('dragenter', (event) => {
    if (!hasFiles(event)) return
    depth++
    root.classList.add('is-dropping')
  })
  root.addEventListener('dragleave', () => {
    depth = Math.max(0, depth - 1)
    if (!depth) root.classList.remove('is-dropping')
  })
  // A file that lands next to the box must not replace the page
  window.addEventListener('dragover', (event) => hasFiles(event) && event.preventDefault())
  window.addEventListener('drop', (event) => {
    if (!hasFiles(event)) return
    event.preventDefault()
    depth = 0
    root.classList.remove('is-dropping')
    if (state && root.contains(event.target)) droppedFiles(event.dataTransfer).then(addFiles, (err) => showErrorToast(err.message))
  })

  async function follow(button, id) {
    const target = state.graphics.filter((g) => (!id || g.id === id) && g.visible && exceptionsOf(state.brand, g).some((e) => !e.same))
    if (target.length && !window.confirm(`${names(target.map((g) => g.name))} is on air and changes at once. Go on?`)) return
    await withPending(button, async () => {
      const res = await fetch('/api/brand/follow', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(id ? { id } : {}) })
      const { changed, undo, error } = await res.json()
      if (!res.ok) return showErrorToast(error)
      showToast(changed === 1 ? '1 widget follows the brand' : `${changed} widgets follow the brand`, {
        type: 'success',
        duration: 10000,
        actionLabel: 'Undo',
        onAction: async () => {
          for (const { id: g, data } of undo) await patchGraphic(g, { data })
        }
      })
    })
  }

  /** Text layers of a design of its own: give each of them the font of the brand. */
  async function useBrandFont(family) {
    const where = fontUsage(state, motionFonts).get(family) || []
    for (const g of state.graphics.filter((x) => where.includes(x.name || x.id))) {
      const data = {}
      if (g.type === 'lowerThirds') data.font = BRAND
      else if (g.type === 'motion') {
        data.overrides = Object.fromEntries((motionFonts[g.data.src] || []).filter((f) => f.family === family || g.data.overrides?.[f.layer]?.fontFamily === family).map((f) => [f.layer, { fontFamily: firstFamily(state.brand.fontFamily) }]))
      } else {
        for (const key of ['font', 'fontFamily']) if (firstFamily(g.data?.[key]) === family) data[key] = ''
      }
      if (Object.keys(data).length) await patchGraphic(g.id, { data })
      else showErrorToast(`${g.name}: change the font in its settings`)
    }
  }

  root.addEventListener('click', async (event) => {
    const button = event.target.closest('button')
    if (!button || !state) return
    const { replace, follow: followId, useBrandFont: family } = button.dataset
    if (replace) {
      replacing = replace
      replaceInput.accept = `.${replace.split('.').pop()}`
      return replaceInput.click()
    }
    if (button.dataset.delete) {
      const file = button.dataset.delete
      const where = button.dataset.where
      if (!window.confirm(where ? `${file} is used in: ${where}.\n\nDelete it anyway? That part then stays empty. The file goes to the trash folder of ProVerlay.` : `Delete ${file}? It goes to the trash folder of ProVerlay.`)) return
      return void withPending(button, async () => {
        const res = await fetch(`${url(file)}?force=1`, { method: 'DELETE' })
        if (!res.ok) return showErrorToast((await res.json().catch(() => ({}))).error || 'The file could not be deleted')
        await reload()
        showToast(`${file} is in the trash folder`, { type: 'success' })
      })
    }
    if ('add' in button.dataset) return $('#brand-pick').click()
    if (family) return void withPending(button, () => useBrandFont(family))
    if (followId) return follow(button, followId)
    if (button.id === 'brand-use') return follow(button)
    if (button.id === 'brand-undo') return fillForm()
    if (button.id === 'brand-suggest') {
      const found = suggestion()
      for (const [key, value] of Object.entries(found?.colors || {})) setColor(key, value)
      for (const [key, value] of Object.entries(found?.files || {})) form.elements[`file-${key}`].value = value
      setDirty(true)
      button.hidden = true
    }
  })

  form.addEventListener('input', (event) => {
    const { color } = event.target.dataset
    if (color) form.elements[`color-${color}`].value = event.target.value.toUpperCase()
    const typed = event.target.name?.match(/^color-(.+)$/)?.[1]
    if (typed && /^#[0-9a-f]{6}$/i.test(event.target.value)) $(`[data-color="${typed}"]`).value = event.target.value
    if (event.target.name !== 'brandPreset') setDirty(true)
  })

  form.addEventListener('submit', async (event) => {
    event.preventDefault()
    for (const key of Object.keys(BRAND_COLORS)) {
      const value = form.elements[`color-${key}`].value.trim()
      if (!(key === 'secondary2' && !value) && !/^#[0-9a-f]{6}$/i.test(value)) return showErrorToast(`${BRAND_COLORS[key]}: use a code such as #FF5A00`)
    }
    await withPending($('#brand-save'), async () => {
      const res = await fetch('/api/state', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ brand: draft(), settings: { fontSize: Number(form.elements.fontSize.value) || 2.2 } })
      })
      const saved = await res.json()
      if (!res.ok) return showErrorToast(saved.error || 'Saving failed')
      state = saved
      dirty = false
      showToast('Brand saved', { type: 'success' })
    })
    if (!dirty) fillForm()
    draw()
  })

  window.addEventListener('beforeunload', (event) => {
    if (dirty) event.preventDefault()
  })

  /* ------------------------------------------------------------------ state */

  return {
    reload: () => state && reload(),
    async sync(next) {
      const changed = state?.projectId !== next.projectId
      state = next
      if (changed) dirty = false
      if (!dirty) fillForm()
      if (changed) await reload()
      else draw()
    }
  }
}
