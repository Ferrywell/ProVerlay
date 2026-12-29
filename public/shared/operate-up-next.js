/** Operate card for the Up next widget, and its texts (also on the info bar card). */
import { escapeHtml, setIfIdle } from '/public/shared/operate-ui.js'
import { currentProgramme, programmeRequest } from '/public/shared/programme-client.js'
import { nextItem, remainingText, startMs } from '/public/shared/programme.js'
import { serverNowMs } from '/public/shared/server-time.js'

/** Settings of the programme, so every "up next" graphic shows the same texts. */
const TEXTS = [
  ['label', 'Text above the time'],
  ['timeLabel', 'Word before the time'],
  ['countdownLabel', 'Text above the countdown'],
  ['nowLabel', 'Text at 0:00']
]
const PREFIX = 'programme-'

export const nextTextsHtml = () => `<div class="pv-group__cell op-grid op-grid--auto">
    ${TEXTS.map(([key, label]) => `<label class="field op-field"><span>${label}</span><input type="text" maxlength="40" data-field="${PREFIX}${key}" value="${escapeHtml(currentProgramme()[key])}" /></label>`).join('')}
  </div>`

export function updateNextTexts(card) {
  for (const [key] of TEXTS) setIfIdle(card, `[data-field="${PREFIX}${key}"]`, currentProgramme()[key])
}

export const isNextText = (field) => field.startsWith(PREFIX)
export const saveNextText = (field, value) => programmeRequest('PATCH', '', { [field.slice(PREFIX.length)]: String(value ?? '').trim() })

export const upNextCard = {
  label: 'Up next',
  status() {
    const now = serverNowMs()
    const next = nextItem(currentProgramme(), now)
    if (!next) return 'Nothing left in the programme, so nothing is shown'
    return `${[next.time, next.title, next.sub].filter(Boolean).join(' · ')} — ${remainingText(startMs(next, now) - now)}`
  },
  primary: nextTextsHtml,
  update: updateNextTexts,
  ticking: () => true,
  tick() {},
  field: (g, field, value) => saveNextText(field, value)
}
