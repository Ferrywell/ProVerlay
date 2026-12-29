/** Edit settings panel for the info bar, the Up next widget, the Programme board, the Results and the Title card. Texts for the show are on the operate card. */
import { INFO_BAR_COLORS, INFO_BAR_CROSSFADE_MS, INFO_BAR_SPEED } from '/public/shared/info-bar.js'
import { fillLogoSelect } from '/public/control/logo-select.js'
import { BACKGROUND_FIELDS, VIDEO_FILE_RE } from '/public/shared/full-screen.js'
import { UP_NEXT_SCALE } from '/public/shared/up-next.js'
import { fillEventSelect } from '/public/control/event-select.js'
import { escapeHtml, patchData } from '/public/shared/operate-ui.js'

/** Widgets that share the bottom of the picture with the bar. */
const YIELD_TYPES = new Set(['lowerThirds', 'lowerThird', 'lowerThirdShow', 'motion', 'message', 'customTicker', 'quizShow'])

export function createInfoBarPanel(panel, { getGraphics, getProjectId, colorFields = INFO_BAR_COLORS }) {
  if (!panel) return { sync() {}, close() {} }
  const form = panel.querySelector('form')
  const colors = panel.querySelector('[data-info-bar-colors]')
  const yieldBox = panel.querySelector('[data-info-bar-yield]')
  let graphic = null

  colors.innerHTML = Object.entries(colorFields)
    .map(([key, { label, fallback }]) => `<label class="field"><span>${label}</span><input name="color-${key}" type="text" placeholder="${!fallback ? 'None' : fallback.startsWith('var') ? 'Brand color' : 'White'}" spellcheck="false" /></label>`)
    .join('')

  const read = {
    scale: (d) => d.scale ?? UP_NEXT_SCALE.fallback,
    speed: (d) => d.speed ?? INFO_BAR_SPEED,
    crossfadeMs: (d) => d.crossfadeMs ?? INFO_BAR_CROSSFADE_MS,
    uppercase: (d) => d.uppercase !== false
  }

  function fillYield(d) {
    if (!yieldBox) return
    const others = getGraphics().filter((g) => YIELD_TYPES.has(g.type))
    yieldBox.hidden = !others.length
    const html = `<span>Make way (fade out) while one of these is on air:</span>${others
      .map((g) => `<label class="field field--check"><input type="checkbox" data-yield="${escapeHtml(g.id)}" /><span>${escapeHtml(g.name || g.id)}</span></label>`)
      .join('')}`
    if (yieldBox.dataset.html !== html) {
      yieldBox.innerHTML = html
      yieldBox.dataset.html = html
    }
    for (const box of yieldBox.querySelectorAll('[data-yield]')) box.checked = (d.yieldTo || []).includes(box.dataset.yield)
  }

  function fill() {
    const d = graphic?.data || {}
    fillYield(d)
    for (const el of form.elements) {
      if (!el.name || el === document.activeElement) continue
      const value = el.name.startsWith('color-') ? d.colors?.[el.name.slice(6)] : read[el.name] ? read[el.name](d) : d[el.name]
      if (el.type === 'checkbox') el.checked = Boolean(value)
      else el.value = value ?? ''
    }
  }

  form.addEventListener('submit', (event) => event.preventDefault())
  form.addEventListener('change', (event) => {
    const el = event.target
    if (!graphic) return
    if (el.dataset.yield) {
      const yieldTo = [...yieldBox.querySelectorAll('[data-yield]:checked')].map((box) => box.dataset.yield)
      return patchData(graphic.id, { yieldTo })
    }
    if (!el.name) return
    const value = el.value.trim()
    if (el.name.startsWith('color-')) return patchData(graphic.id, { colors: { [el.name.slice(6)]: value } })
    if (el.type === 'number') {
      if (value === '' || !el.checkValidity()) return fill()
      return patchData(graphic.id, { [el.name]: Number(value) })
    }
    // The lists belong to an event: number 10 is another race elsewhere
    if (el.name === 'event') return patchData(graphic.id, { event: value, list: '' })
    if (el.type === 'checkbox') return patchData(graphic.id, { [el.name]: el.checked })
    return patchData(graphic.id, { [el.name]: value })
  })

  return {
    sync(next) {
      const opened = graphic?.id !== next.id
      graphic = next
      fill()
      if (opened && form.elements.event) fillEventSelect(form.elements.event, next.data?.event)
      if (opened && form.elements.logo) fillLogoSelect(form.elements.logo, getProjectId(), next.data?.logo, { brand: true })
      for (const key of Object.keys(BACKGROUND_FIELDS)) {
        if (opened && form.elements[key]) fillLogoSelect(form.elements[key], getProjectId(), next.data?.[key], { re: VIDEO_FILE_RE, none: 'None', brand: true })
      }
    },
    close() {
      graphic = null
    }
  }
}
