/**
 * "Open on iPad" in the header: an address for a phone or tablet, with a QR code.
 * It is the page with only the running text, unless the whole show is chosen here.
 */
import { escapeHtml } from '/public/shared/operate-ui.js'
import { qrSvg } from '/public/shared/qr.js'
import { copyTextWithFallback } from '/public/shared/toast.js'

/** Home and office networks first; a VPN or a virtual machine last. */
const rank = (ip) => (/^192\.168\./.test(ip) ? 0 : /^10\./.test(ip) ? 1 : /^172\.(1[6-9]|2\d|3[01])\./.test(ip) ? 2 : 3)

const PAGES = { ticker: 'Only the running text', show: 'The whole show, with all live buttons' }

export function openOnHtml() {
  return `<button type="button" class="button button--secondary button--compact" id="pv-open-on-button" aria-haspopup="dialog" aria-expanded="false" aria-controls="pv-open-on">Open on iPad</button>
    <div class="pv-popover pv-open-on__panel" id="pv-open-on" role="dialog" aria-label="Open on a phone or iPad" hidden></div>`
}

export async function fillOpenOn(panel) {
  let addresses = []
  try {
    const net = await fetch('/api/network').then((r) => r.json())
    addresses = net.urls.lan.filter((u) => u.path === 'show').sort((a, b) => rank(a.ip) - rank(b.ip)).map((u) => u.url.replace(/show$/, ''))
  } catch {
    /* shown below */
  }
  let page = 'ticker'
  const draw = (base) => {
    const url = base && base + page
    panel.innerHTML = url
      ? `<p class="pv-open-on__title">Scan with a phone or iPad</p>
        <div class="pv-open-on__code">${qrSvg(url)}</div>
        <p class="pv-open-on__url">${escapeHtml(url)}</p>
        <label class="field"><span>Opens</span><select data-page>${Object.entries(PAGES).map(([id, label]) => `<option value="${id}"${id === page ? ' selected' : ''}>${label}</option>`).join('')}</select></label>
        <button type="button" class="button button--primary" data-copy>Copy address</button>
        ${addresses.length > 1 ? `<label class="field"><span>Does not open? Try another address</span><select data-address>${addresses.map((a) => `<option${a === base ? ' selected' : ''}>${escapeHtml(a)}</option>`).join('')}</select></label>` : ''}
        <p class="pv-open-on__note">It has to be on the same network as this computer.</p>`
      : '<p class="pv-open-on__title">No network found</p><p class="pv-open-on__note">Connect this computer to the same Wi-Fi or network as the phone or iPad, and open this again.</p>'
    panel.querySelector('[data-copy]')?.addEventListener('click', () => copyTextWithFallback(url))
    panel.querySelector('[data-page]')?.addEventListener('change', (event) => {
      page = event.target.value
      draw(base)
      panel.querySelector('[data-page]').focus()
    })
    panel.querySelector('[data-address]')?.addEventListener('change', (event) => {
      draw(event.target.value)
      panel.querySelector('[data-address]').focus()
    })
  }
  draw(addresses[0])
}
