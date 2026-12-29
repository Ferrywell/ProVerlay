/**
 * Only the running text, for whoever scans the QR code. Nothing here takes a
 * graphic on or off air, and there are no links to the other pages.
 */
import { sharedSocket, wireConnectionState } from '/public/shared/connection.js'
import { wireOperateRoot } from '/public/shared/operate-card.js'
import { escapeHtml } from '/public/shared/operate-ui.js'
import { tickerMessagesHtml, updateTickerMessages } from '/public/shared/operate-widgets.js'

const root = document.getElementById('tickers')
const TYPES = ['infoBar', 'customTicker']
let state = null

const tickers = () => (state?.graphics || []).filter((g) => TYPES.includes(g.type))

function draw() {
  const list = tickers()
  const key = JSON.stringify(list.map((g) => [g.id, g.type]))
  if (root.dataset.key !== key) {
    root.dataset.key = key
    root.innerHTML =
      list
        .map((g) => `<section class="ticker-page__card" data-graphic-id="${escapeHtml(g.id)}" data-type="${g.type}"><h2></h2><p class="op-status" data-air></p><div class="pv-group">${tickerMessagesHtml(g)}</div></section>`)
        .join('') || '<p class="op-status">There is no running text in this project yet.</p>'
  }
  for (const g of list) {
    const card = root.querySelector(`[data-graphic-id="${CSS.escape(g.id)}"]`)
    card.querySelector('h2').textContent = g.name || g.id
    card.querySelector('[data-air]').textContent = g.visible ? 'In the picture now: a tick shows at once.' : 'Not in the picture now. You can prepare texts.'
    updateTickerMessages(card, g)
  }
}

const applyState = (next) => {
  state = next
  draw()
}

wireOperateRoot(root, (id) => tickers().find((g) => g.id === id) || null)
const socket = sharedSocket()
wireConnectionState(socket, { pill: document.getElementById('connection-status'), controls: [root] })
socket.on('stateChanged', applyState)
fetch('/api/state')
  .then((r) => r.json())
  .then(applyState)
