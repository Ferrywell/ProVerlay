/** Fill a dropdown with files of the project: the images (for a logo), or those that match `re`. */
import { IMAGE_FILE_RE } from '/public/shared/image-list.js'
import { BRAND } from '/public/shared/full-screen.js'
import { escapeHtml } from '/public/shared/operate-ui.js'

export async function fillLogoSelect(select, projectId, current = '', { re = IMAGE_FILE_RE, none = 'No logo', brand = false } = {}) {
  const assets = await fetch(`/api/projects/${encodeURIComponent(projectId)}/assets`)
    .then((r) => (r.ok ? r.json() : []))
    .catch(() => [])
  const files = assets.map((a) => a.filename).filter((f) => re.test(f))
  if (current && current !== BRAND && !files.includes(current)) files.unshift(current)
  const html = `${brand ? `<option value="${BRAND}">From the brand</option>` : ''}<option value="">${none}</option>${files.map((f) => `<option value="${escapeHtml(f)}">${escapeHtml(f)}</option>`).join('')}`
  if (select.dataset.html === html) return
  const value = select.dataset.html ? select.value : current
  select.innerHTML = html
  select.dataset.html = html
  select.value = value
}
