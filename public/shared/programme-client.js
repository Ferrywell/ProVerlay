/** The programme on the control pages: the latest version from the state, and saving changes. */
import { programmeOf } from '/public/shared/programme.js'
import { showErrorToast } from '/public/shared/toast.js'

let programme = programmeOf(null)

export const currentProgramme = () => programme
export const setProgramme = (state) => (programme = programmeOf(state))

export async function programmeRequest(method, path, body) {
  let res
  try {
    res = await fetch(`/api/programme${path}`, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body)
    })
  } catch {
    showErrorToast('Programme not saved — ProVerlay server unreachable')
    return null
  }
  const json = await res.json().catch(() => null)
  if (res.ok) return json
  showErrorToast(`Programme not saved: ${json?.error || `HTTP ${res.status}`}`)
  return null
}
