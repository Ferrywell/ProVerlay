/** A small QR code (bytes, error correction M, up to 106 characters) without a library or the internet. No DOM access. */
const VERSIONS = [null, [10, [16]], [16, [28]], [26, [44]], [18, [32, 32]], [24, [43, 43]], [16, [27, 27, 27, 27]]] // [correction bytes per block, data bytes per block]

const EXP = []
const LOG = []
for (let i = 0, x = 1; i < 255; i++) {
  EXP[i] = x
  LOG[x] = i
  x = x & 128 ? (x << 1) ^ 285 : x << 1
}
const times = (a, b) => (a && b ? EXP[(LOG[a] + LOG[b]) % 255] : 0)

function correction(data, count) {
  let generator = [1]
  for (let i = 0; i < count; i++) {
    const next = [...generator, 0]
    generator.forEach((g, j) => (next[j + 1] ^= times(g, EXP[i])))
    generator = next
  }
  const rest = [...data, ...Array(count).fill(0)]
  for (let i = 0; i < data.length; i++) {
    const lead = rest[i]
    generator.forEach((g, j) => (rest[i + j] ^= times(g, lead)))
  }
  return rest.slice(data.length)
}

function codewords(text, [eccCount, blocks]) {
  const bytes = [...new TextEncoder().encode(text)]
  const total = blocks.reduce((a, b) => a + b, 0)
  let bits = '0100' + bytes.length.toString(2).padStart(8, '0') + bytes.map((b) => b.toString(2).padStart(8, '0')).join('')
  bits += '0'.repeat(Math.min(4, total * 8 - bits.length))
  bits += '0'.repeat((8 - (bits.length % 8)) % 8)
  const data = bits.match(/.{8}/g).map((b) => parseInt(b, 2))
  for (let pad = 236; data.length < total; pad ^= 253) data.push(pad)
  let at = 0
  const parts = blocks.map((size) => data.slice(at, (at += size)))
  const ecc = parts.map((part) => correction(part, eccCount))
  const mix = (list) => Array.from({ length: Math.max(...list.map((l) => l.length)) }, (_, i) => list.map((l) => l[i])).flat()
  return [...mix(parts), ...mix(ecc)]
}

const MASKS = [
  (r, c) => (r + c) % 2 === 0,
  (r) => r % 2 === 0,
  (_r, c) => c % 3 === 0,
  (r, c) => (r + c) % 3 === 0,
  (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
  (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
  (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
  (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0
]

function penalty(m) {
  const n = m.length
  let score = 0
  const lines = [...m, ...m.map((_, c) => m.map((row) => row[c]))].map((line) => line.map(Number).join(''))
  for (const line of lines) {
    for (const [run] of line.matchAll(/0{5,}|1{5,}/g)) score += run.length - 2
    score += 40 * [...line.matchAll(/(?=10111010000|00001011101)/g)].length
  }
  for (let r = 1; r < n; r++) for (let c = 1; c < n; c++) if (m[r][c] === m[r - 1][c] && m[r][c] === m[r][c - 1] && m[r][c] === m[r - 1][c - 1]) score += 3
  const dark = m.flat().filter(Boolean).length / (n * n)
  return score + 10 * Math.floor(Math.abs(dark * 20 - 10))
}

/** The code as rows of booleans (true is dark), without the white border. */
export function qrMatrix(text) {
  const length = new TextEncoder().encode(text).length
  const version = VERSIONS.findIndex((v) => v && v[1].reduce((a, b) => a + b, 0) >= length + 2)
  if (version === -1) throw new Error('Too long for a QR code')
  const n = 17 + 4 * version
  const m = Array.from({ length: n }, () => Array(n).fill(null))
  const box = (top, left, size, dark) => {
    for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) if (m[top + r]?.[left + c] !== undefined) m[top + r][left + c] = dark(r, c)
  }
  const ring = (size) => (r, c) => Math.max(Math.abs(r - (size - 1) / 2), Math.abs(c - (size - 1) / 2))
  for (const [top, left] of [[-1, -1], [-1, n - 8], [n - 8, -1]]) box(top, left, 9, (r, c) => ![2, 4].includes(ring(9)(r, c)))
  if (version > 1) box(n - 9, n - 9, 5, (r, c) => ring(5)(r, c) !== 1)
  for (let i = 8; i < n - 8; i++) m[6][i] = m[i][6] = i % 2 === 0
  // Room for the format bits
  const format = []
  for (let i = 0; i < 15; i++) {
    const near = i < 6 ? [i, 8] : i === 6 ? [7, 8] : i === 7 ? [8, 8] : i === 8 ? [8, 7] : [8, 14 - i]
    const far = i < 8 ? [8, n - 1 - i] : [n - 15 + i, 8]
    format.push([near, far])
    for (const [r, c] of [near, far]) m[r][c] = false
  }
  m[n - 8][8] = true

  const bits = codewords(text, VERSIONS[version]).map((b) => b.toString(2).padStart(8, '0')).join('')
  const free = []
  for (let right = n - 1, up = true; right > 0; right -= 2, up = !up) {
    if (right === 6) right--
    for (let i = 0; i < n; i++) for (const c of [right, right - 1]) {
      const r = up ? n - 1 - i : i
      if (m[r][c] === null) free.push([r, c])
    }
  }
  const drawn = MASKS.map((mask, id) => {
    const q = m.map((row) => [...row])
    free.forEach(([r, c], i) => (q[r][c] = (bits[i] === '1') !== mask(r, c)))
    let rest = id << 10 // level M is 00
    for (let i = 14; i >= 10; i--) if (rest & (1 << i)) rest ^= 0x537 << (i - 10)
    const value = ((id << 10) | rest) ^ 0x5412
    format.forEach((cells, i) => cells.forEach(([r, c]) => (q[r][c] = Boolean(value & (1 << i)))))
    q[n - 8][8] = true
    return q
  })
  return drawn.sort((a, b) => penalty(a) - penalty(b))[0]
}

/** As an SVG, with the white border that scanners need. */
export function qrSvg(text) {
  const m = qrMatrix(text)
  const size = m.length + 8
  const path = m.flatMap((row, r) => row.map((dark, c) => (dark ? `M${c + 4} ${r + 4}h1v1h-1z` : ''))).join('')
  return `<svg viewBox="0 0 ${size} ${size}" role="img" aria-label="QR code" shape-rendering="crispEdges"><path fill="#fff" d="M0 0h${size}v${size}H0z"/><path fill="#000" d="${path}"/></svg>`
}
