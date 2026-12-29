/** Operate card for the Title card: its text. */
import { TITLE_MAX, titleLines } from '/public/shared/full-screen.js'
import { escapeHtml, patchData, setIfIdle } from '/public/shared/operate-ui.js'

export const titleCard = {
  label: 'Title card',
  status: (g) => titleLines(g.data).join(' / ') || 'No text yet',
  primary: (g) => `<div class="pv-group__cell"><label class="field op-field"><span>Text, one line per line on screen</span><textarea rows="3" maxlength="${TITLE_MAX}" data-field="title">${escapeHtml(g.data?.title ?? '')}</textarea></label></div>`,
  update(card, g) {
    setIfIdle(card, '[data-field="title"]', g.data?.title ?? '')
  },
  field: (g, field, value) => patchData(g.id, { [field]: String(value ?? '') })
}
