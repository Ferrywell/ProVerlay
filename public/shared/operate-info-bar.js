/** Operate card for the info bar: choose what is on the right, edit the texts. */
import { INFO_BAR_PANELS, infoBarPanel, shownPanel } from '/public/shared/info-bar.js'
import { escapeHtml, patchData, setIfIdle } from '/public/shared/operate-ui.js'
import { isNextText, nextTextsHtml, saveNextText, updateNextTexts } from '/public/shared/operate-up-next.js'
import { tickerCard, tickerMessagesHtml, updateTickerMessages } from '/public/shared/operate-widgets.js'

const TEXTS = [
  ['topic', 'Topic'],
  ['message', 'Viewer message']
]
const textOf = (g, key) => String(g.data?.[key] ?? '')

const fieldHtml = (g, [key, label]) => `<label class="field op-field">
    <span>${label}</span>
    ${
      key === 'message'
        ? `<textarea rows="2" data-field="message">${escapeHtml(textOf(g, key))}</textarea>`
        : `<input type="text" data-field="${key}" value="${escapeHtml(textOf(g, key))}" />`
    }
  </label>`

const emptyPanel = (g) => shownPanel(g.data) !== infoBarPanel(g.data)

/** The variants of the bar; also shown in its card on the dashboard. */
export const infoBarVariantsHtml = (g) => `<div class="pv-segmented pv-segmented--cols-3" role="group" aria-label="Variant of the bar">
        ${Object.entries(INFO_BAR_PANELS)
          .map(([key, label]) => {
            const on = infoBarPanel(g.data) === key
            return `<button type="button" class="pv-segmented__btn${on ? ' is-active' : ''}" data-action="panel-${key}" aria-pressed="${on}">${label}</button>`
          })
          .join('')}
      </div>`

export const infoBarCard = {
  label: 'Info bar',
  status(g) {
    const panel = INFO_BAR_PANELS[infoBarPanel(g.data)]
    return emptyPanel(g) ? `${panel} is empty, so only the bar is shown` : [panel, textOf(g, 'topic')].filter(Boolean).join(' · ')
  },
  primary: (g) => `<div class="pv-group__cell">
      ${infoBarVariantsHtml(g)}
    </div>
    <div class="pv-group__cell op-grid op-grid--auto">${TEXTS.map((f) => fieldHtml(g, f)).join('')}</div>
    <div class="pv-group__cell"><p class="pv-section-header">Up next</p></div>
    ${nextTextsHtml()}
    <div class="pv-group__cell"><p class="pv-section-header">Running text</p></div>
    ${tickerMessagesHtml(g)}`,
  update(card, g) {
    for (const key of Object.keys(INFO_BAR_PANELS)) {
      const btn = card.querySelector(`[data-action="panel-${key}"]`)
      const on = infoBarPanel(g.data) === key
      btn?.classList.toggle('is-active', on)
      btn?.setAttribute('aria-pressed', String(on))
    }
    for (const [key] of TEXTS) setIfIdle(card, `[data-field="${key}"]`, textOf(g, key))
    updateNextTexts(card)
    updateTickerMessages(card, g)
  },
  action(g, action, ctx) {
    if (action.startsWith('ticker-')) return tickerCard.action(g, action, ctx)
    const panel = action.replace('panel-', '')
    if (Object.hasOwn(INFO_BAR_PANELS, panel)) return patchData(g.id, { panel })
  },
  // Saved when leaving the field, not while typing: half a message never goes on air.
  field: (g, field, value) => isNextText(field) ? saveNextText(field, value) : patchData(g.id, { [field]: String(value ?? '') })
}
