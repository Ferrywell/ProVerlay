/** Edit settings panel for the Lower thirds widget: the animation of each side, the font and the delay. */
import { BRAND } from '/public/shared/full-screen.js'
import { fillLogoSelect } from '/public/control/logo-select.js'
import { DESK_DELAY, SIDE_IDS } from '/public/shared/lower-third-desk.js'
import { MOTION_FILE_RE, editableLayers, motionProblem } from '/public/shared/motion.js'
import { patchData } from '/public/shared/operate-ui.js'
import { showErrorToast } from '/public/shared/toast.js'

export function createLowerThirdsPanel(panel, { getProjectId }) {
  const form = panel.querySelector('form')
  let graphic = null

  /** The text layers of the animation: the first is the name, the second the role. */
  async function textLayers(src) {
    const res = await fetch(`/projects/${encodeURIComponent(getProjectId())}/assets/${encodeURIComponent(src)}`, { cache: 'no-cache' })
    const json = res.ok ? await res.json() : null
    const problem = json ? motionProblem(json) : 'not found'
    if (problem) throw new Error(problem)
    const layers = editableLayers(json).filter((layer) => layer.kind === 'text').map((layer) => layer.name)
    if (!layers.length) throw new Error('an animation without texts')
    return layers.slice(0, 2)
  }

  function fill() {
    const d = graphic?.data || {}
    const values = { delay: d.delay ?? DESK_DELAY.fallback, font: d.font === BRAND ? '' : d.font || '', left: d.left?.src || '', right: d.right?.src || '' }
    for (const [name, value] of Object.entries(values)) if (form.elements[name] !== document.activeElement) form.elements[name].value = value
    form.elements.roleCaps.checked = Boolean(d.roleCaps)
    form.elements.font.placeholder = d.font === BRAND ? 'Font of the brand' : 'As designed'
  }

  form.addEventListener('submit', (event) => event.preventDefault())
  form.addEventListener('change', async ({ target }) => {
    if (!graphic) return
    const { id } = graphic
    if (target.name === 'roleCaps') return patchData(id, { roleCaps: target.checked })
    const value = target.value.trim()
    if (target.name === 'font') return patchData(id, { font: value })
    if (target.name === 'delay') return value !== '' && target.checkValidity() ? patchData(id, { delay: Number(value) }) : fill()
    try {
      await patchData(id, { [target.name]: { src: value, layers: value ? await textLayers(value) : [] } })
    } catch (err) {
      showErrorToast(`${value}: ${err.message}`)
      target.value = graphic?.data?.[target.name]?.src || ''
    }
  })

  return {
    sync(next) {
      const opened = graphic?.id !== next.id
      graphic = next
      fill()
      if (opened) for (const side of SIDE_IDS) fillLogoSelect(form.elements[side], getProjectId(), next.data?.[side]?.src, { re: MOTION_FILE_RE, none: 'Choose a file…' })
    },
    close() {
      graphic = null
    }
  }
}
