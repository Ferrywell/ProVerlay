import assert from 'node:assert/strict'
import { test } from 'node:test'
import { applyMotion, editableLayers, motionProblem, motionSegments } from '../public/shared/motion.js'
import { startTestServer } from './helpers.js'

const fixed = (k) => ({ a: 0, k })
const ks = (p = [0, 0, 0]) => ({ o: fixed(100), r: fixed(0), p: fixed(p), a: fixed([0, 0, 0]), s: fixed([100, 100, 100]) })

/** A small lower third: a box, a text on it and a looping gradient. */
function template() {
  return {
    v: '5.13.0', fr: 25, ip: 0, op: 100, w: 1920, h: 1080,
    assets: [
      {
        id: 'gold',
        layers: [
          {
            ty: 4, nm: 'Gradient', ks: ks(), ip: 0, op: 51, st: 0,
            shapes: [{ ty: 'gr', it: [{ ty: 'gf', g: { p: 3, k: fixed([0, 1, 0, 0, 0.5, 0, 0, 1, 1, 1, 0, 0]) } }] }]
          }
        ]
      },
      { id: 'img', p: 'logo.png', u: 'https://example.com/', w: 10, h: 10 }
    ],
    fonts: { list: [{ fName: 'F', fFamily: 'Brand', fStyle: 'Bold', fWeight: '700', fPath: 'https://example.com/font.css', origin: 1 }] },
    layers: [
      { ty: 5, nm: 'Name', ks: ks([-90, 0, 0]), ip: 0, op: 100, st: 0, t: { a: [], p: {}, d: { k: [{ t: 0, s: { t: 'Design', f: 'F', s: 40, lh: 48, fc: [1, 1, 1] } }] } } },
      { ty: 4, nm: 'Mask', td: 1, ks: ks(), ip: 0, op: 100, st: 0, shapes: [{ ty: 'rc', s: fixed([200, 50]) }, { ty: 'fl', c: fixed([1, 1, 1, 1]) }] },
      { ty: 4, nm: 'Box', ks: ks(), ip: 0, op: 100, st: 0, shapes: [{ ty: 'rc', s: { a: 1, k: [{ t: 0, s: [0, 50] }, { t: 10, s: [200, 50] }] } }, { ty: 'fl', c: fixed([1, 0.352941, 0, 1]) }] },
      { ty: 3, nm: 'Anchor', ks: ks([300, 900, 0]), ip: 0, op: 100, st: 0 }
    ],
    markers: [{ cm: 'in', tm: 5, dr: 20 }, { cm: 'hold', tm: 40, dr: 0 }, { cm: 'out', tm: 80, dr: 15 }],
    proverlay: { grow: { width: 200, padding: 20, max: 500, anchor: 'Anchor', stretch: ['Box', 'Mask'], shift: ['Name'], texts: ['Name'] } }
  }
}
const layer = (json, name) => json.layers.find((l) => l.nm === name)

test('motion: recognises Lottie files', () => {
  assert.equal(motionProblem(template()), '')
  for (const bad of [null, [], {}, { layers: [] }, { ...template(), fr: 0 }, { ...template(), layers: [1] }]) {
    assert.notEqual(motionProblem(bad), '')
  }
})

test('motion: lists texts and shapes, not mattes and nulls', () => {
  const rows = editableLayers(template())
  assert.deepEqual(rows.map((r) => [r.name, r.kind]), [['Name', 'text'], ['Box', 'shape'], ['Gradient', 'shape']])
  assert.equal(rows[0].text, 'Design')
  assert.deepEqual(rows[1].colors, ['#ff5a00'])
  assert.deepEqual(rows[2].colors, ['#ff0000', '#0000ff'])
})

test('motion: playback parts come from the markers', () => {
  assert.deepEqual(motionSegments(template()), { fps: 25, start: 5, hold: 40, out: { from: 80, to: 95 } })
  assert.deepEqual(motionSegments({ ...template(), markers: [] }), { fps: 25, start: 0, hold: 99, out: null })
})

test('motion: overrides change a copy, never the template', () => {
  const design = template()
  const before = JSON.stringify(design)
  const out = applyMotion(design, {
    Name: { text: 'Live', fontSize: 20, fontFamily: 'Other', color: '#112233', x: 5, y: -3 },
    Box: { color: '#00ff00', hidden: true },
    Gradient: { color2: '#ffffff' },
    Mask: { color: '#000000' }
  })
  assert.equal(JSON.stringify(design), before)
  const s = layer(out, 'Name').t.d.k[0].s
  assert.equal(s.t, 'Live')
  assert.equal(s.s, 20)
  assert.equal(s.lh, 24)
  assert.equal(out.fonts.list.find((f) => f.fName === s.f).fFamily, 'Other')
  assert.deepEqual(layer(out, 'Name').ks.p.k, [-85, -3, 0])
  assert.deepEqual(layer(out, 'Box').shapes[1].c.k, [0, 1, 0, 1])
  assert.equal(layer(out, 'Box').ks.o.k, 0)
  assert.deepEqual(layer(out, 'Mask').shapes[1].c.k, [1, 1, 1, 1])
  assert.deepEqual(out.assets[0].layers[0].shapes[0].it[0].g.k.k, [0, 1, 0, 0, 0.5, 1, 1, 1, 1, 1, 0, 0])
})

test('motion: an override of null follows the design again', () => {
  const plain = applyMotion(template(), {})
  assert.deepEqual(applyMotion(template(), { Name: { text: null, fontSize: null, color: null, x: null, hidden: null } }), plain)
})

test('motion: nothing loads from another host', () => {
  assert.doesNotMatch(JSON.stringify(applyMotion(template(), {})), /example\.com/)
})

test('motion: boxes grow with the text from the left edge, then the text shrinks', () => {
  const run = (size) => applyMotion(template(), {}, { measure: (s) => (size * s.s) / 40 })
  const short = run(100)
  assert.deepEqual(layer(short, 'Box').shapes[0].s.k[1].s, [200, 50])

  // 10 px in from the left + 300 px text + 20 px padding = 330 px
  const long = run(300)
  const width = layer(long, 'Box').shapes[0].s.k[1].s[0]
  assert.ok(Math.abs(width - 330) < 1e-6)
  assert.ok(Math.abs(layer(long, 'Mask').shapes[0].s.k[0] - 330) < 1e-6)
  assert.equal(layer(long, 'Anchor').ks.p.k[0] - width / 2, 200, 'left edge stays put')
  assert.equal(layer(long, 'Anchor').ks.p.k[0] + layer(long, 'Name').ks.p.k[0], 210, 'text stays put')

  const huge = run(1000)
  assert.equal(Math.round(layer(huge, 'Box').shapes[0].s.k[1].s[0]), 500)
  assert.ok(layer(huge, 'Name').t.d.k[0].s.s < 40)
})

test('motion: with side "right" the right edge and the text stay put', () => {
  const design = template()
  design.proverlay.grow.side = 'right'
  const name = layer(design, 'Name')
  name.ks.p.k[0] *= -1 // 10 px in from the right
  const at = layer(design, 'Anchor').ks.p.k[0]
  const long = applyMotion(design, {}, { measure: (s) => (300 * s.s) / 40 })
  const width = layer(long, 'Box').shapes[0].s.k[1].s[0]
  assert.ok(Math.abs(width - 330) < 1e-6)
  assert.equal(layer(long, 'Anchor').ks.p.k[0] + width / 2, at + 100, 'right edge')
  assert.equal(layer(long, 'Anchor').ks.p.k[0] + layer(long, 'Name').ks.p.k[0], at + name.ks.p.k[0], 'text')
})

test('motion: upload check, widget and validation in the API', async () => {
  const srv = await startTestServer()
  try {
    const { projectId } = (await srv.get('/api/state')).json
    const upload = (name, content) => {
      const body = new FormData()
      body.append('file', new Blob([content]), name)
      return srv.post(`/api/projects/${projectId}/assets`, body)
    }
    assert.equal((await upload('lt.json', JSON.stringify(template()))).status, 200)
    assert.equal((await upload('broken.json', '{')).status, 400)
    assert.equal((await upload('package.json', '{"name":"x"}')).status, 400)

    const created = (await srv.post('/api/graphics', { type: 'motion', name: 'LT' })).json
    const id = (created.graphic || created).id
    const patch = (data) => srv.patch(`/api/graphics/${id}`, { data })
    assert.equal((await patch({ src: 'lt.json', overrides: { Name: { text: 'A' } } })).status, 200)
    assert.equal((await patch({ overrides: { Name: { color: '#ffffff' } } })).status, 200)
    const stored = (await srv.get('/api/state')).json.graphics.find((g) => g.id === id)
    assert.deepEqual(stored.data.overrides.Name, { text: 'A', color: '#ffffff' })
    for (const bad of [{ src: '../x.json' }, { src: 'x.html' }, { overrides: { Name: 'x' } }, { speed: 'fast' }]) {
      assert.equal((await patch(bad)).status, 400, JSON.stringify(bad))
    }
  } finally {
    await srv.close()
  }
})
