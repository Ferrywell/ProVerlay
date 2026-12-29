/** Operate card for the Programme board widget: its title, and which items are on the cards. */
import { escapeHtml, patchData, setIfIdle } from '/public/shared/operate-ui.js'
import { boardItems } from '/public/shared/programme-board.js'
import { currentProgramme } from '/public/shared/programme-client.js'
import { serverNowMs } from '/public/shared/server-time.js'

export const programmeBoardCard = {
  label: 'Programme board',
  status(g) {
    const items = boardItems(currentProgramme(), g.data, serverNowMs())
    if (!items.length) return 'Nothing left in the programme, so there are no cards'
    return items.map((it) => [it.time.slice(0, 5), it.title, it.sub].filter(Boolean).join(' ')).join(' · ')
  },
  primary: (g) => `<div class="pv-group__cell op-grid op-grid--1">
      <label class="field op-field"><span>Title</span><input type="text" maxlength="60" data-field="title" value="${escapeHtml(g.data?.title || '')}" /></label>
    </div>`,
  update: (card, g) => setIfIdle(card, '[data-field="title"]', g.data?.title || ''),
  ticking: () => true,
  tick() {},
  field: (g, field, value) => patchData(g.id, { [field]: String(value ?? '').trim() })
}
