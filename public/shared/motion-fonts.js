/** The fonts that the After Effects files of the project ask for: file → [{ layer, family }]. */
import { MOTION_FILE_RE, editableLayers } from '/public/shared/motion.js'

const read = new Map() // url and size → fonts

export async function loadMotionFonts(assets) {
  const files = assets.filter((a) => MOTION_FILE_RE.test(a.filename))
  const entries = await Promise.all(
    files.map(async ({ filename, url, size }) => {
      const key = `${url}|${size}`
      if (!read.has(key)) {
        read.set(key, fetch(url)
          .then((r) => r.json())
          .then((json) => editableLayers(json).filter((l) => l.kind === 'text' && l.fontFamily).map((l) => ({ layer: l.name, family: l.fontFamily })))
          .catch(() => []))
      }
      return [filename, await read.get(key)]
    })
  )
  return Object.fromEntries(entries)
}
