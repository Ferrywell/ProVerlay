/** Operate card for the Motion widget: the texts of the After Effects design. */
import { escapeHtml, patchData, setIfIdle } from '/public/shared/operate-ui.js'

const fieldsOf = (g) => (Array.isArray(g.data?.fields) ? g.data.fields.filter((f) => f && typeof f.layer === 'string') : [])

/** What is shown for a text layer: the adjusted text, else the one in the design. */
const textFor = (g, field) => g.data?.overrides?.[field.layer]?.text ?? field.text ?? ''

export const motionCard = {
  label: 'Motion',
  status(g) {
    if (!g.data?.src) return 'No animation file yet. Choose one in the dashboard under Edit settings.'
    return fieldsOf(g).map((f) => textFor(g, f)).filter(Boolean).join(' · ') || g.data.src
  },
  shape: (g) => fieldsOf(g).map((f) => f.layer).join('|'),
  primary(g) {
    const fields = fieldsOf(g)
    if (!fields.length) return ''
    return `<div class="pv-group__cell op-grid op-grid--${fields.length > 1 ? 'auto' : '1'}">
      ${fields
        .map(
          (f, i) => `<label class="field op-field">
            <span>${escapeHtml(f.layer)}</span>
            <input type="text" data-field="motion-${i}" value="${escapeHtml(textFor(g, f))}" />
          </label>`
        )
        .join('')}
    </div>`
  },
  update(card, g) {
    fieldsOf(g).forEach((f, i) => setIfIdle(card, `[data-field="motion-${i}"]`, textFor(g, f)))
  },
  field(g, field, value) {
    const target = fieldsOf(g)[Number(String(field).replace('motion-', ''))]
    if (target) return patchData(g.id, { overrides: { [target.layer]: { text: String(value ?? '') } } })
  }
}
