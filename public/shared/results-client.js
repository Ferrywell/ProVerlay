/** The live results on the pages: fetched when the page (re)connects, then kept up to date by the server. */
import { resultsKey } from '/public/shared/results.js'

const results = new Map() // "event|list" → { snapshot, status }

/** The live result a widget has chosen; undefined while it is not there yet. */
export const liveResult = (data) => results.get(resultsKey(data))

export function followResults(socket, onChange) {
  socket.on('resultsUpdate', (update) => {
    if (!update?.key) return
    results.set(update.key, update)
    onChange()
  })
  const load = async () => {
    const list = await fetch('/api/results').then((r) => (r.ok ? r.json() : []), () => [])
    for (const update of list) results.set(update.key, update)
    if (list.length) onChange()
  }
  socket.on('connect', load)
  // The page header shares this socket, so it can be connected already
  if (socket.connected) load()
}
