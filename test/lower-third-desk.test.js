import assert from 'node:assert/strict'
import { test } from 'node:test'
import { delayMs, deskGraphics, parsePeople } from '../public/shared/lower-third-desk.js'
import { riseOf, titleLines } from '../public/shared/full-screen.js'
import { startTestServer } from './helpers.js'

test('lower thirds: names are read the way people paste them', () => {
  assert.deepEqual(parsePeople('Ann; Host\nBob\tCoach\n\nJan-Peter - Skater\nEve'), [
    { name: 'Ann', role: 'Host' },
    { name: 'Bob', role: 'Coach' },
    { name: 'Jan-Peter', role: 'Skater' },
    { name: 'Eve', role: '' }
  ])
  const side = { on: true, src: 'l.json', layers: ['N', 'R'], name: 'Ann', role: 'Host' }
  const g = { id: 'g', type: 'lowerThirds', visible: true, data: { font: 'X', left: side, right: { ...side, on: false } } }
  const [left, ...rest] = deskGraphics(g)
  assert.deepEqual([left.id, left.owner, left.type, rest.length], ['g:left', 'g', 'motion', 0])
  assert.equal(left.position, 'center', 'the animation fills the picture, never moved')
  assert.deepEqual(left.data.overrides, { N: { text: 'Ann', fontFamily: 'X' }, R: { text: 'Host', fontFamily: 'X' } })
  assert.deepEqual([delayMs({}), delayMs({ delay: 0 }), delayMs({ delay: 3 })], [160, 0, 120])
})

test('title card: one line per typed line', () => {
  assert.deepEqual(titleLines({ title: ' One \n\nTwo' }), ['One', 'Two'])
  assert.deepEqual(titleLines(null), [])
  assert.deepEqual([1, 2, 3].map((n) => riseOf(n).stagger), [4, 4, 3])
  for (const n of [2, 3]) assert.equal(riseOf(n).frames.at(-1), 0, 'ends in its place')
})

test('API: two sides, one list of people', async () => {
  const srv = await startTestServer()
  try {
    const id = (await srv.post('/api/graphics', { type: 'lowerThirds', name: 'L' })).json.id
    const base = `/api/graphics/${id}`
    const get = async () => (await srv.get('/api/state')).json.graphics.find((g) => g.id === id)
    const post = (path, body) => srv.post(`${base}/lower-thirds/${path}`, body)
    // What is in the picture: the name per side, or '-' when that side is off air
    const air = async () => { const g = await get(); return ['left', 'right'].map((s) => (g.visible && g.data[s].on ? g.data[s].name : '-')) }
    assert.equal((await srv.patch(base, { data: { left: { src: 'x.txt' } } })).status, 400)
    assert.equal((await srv.patch(base, { data: { delay: 99 } })).status, 400)
    await post('people', { people: [{ name: 'Ann', role: 'Host' }, { name: 'Bob' }, { name: 'Eve' }] })
    const [ann, bob, eve] = (await get()).data.people.map((p) => p.id)
    await post('ready', { left: ann })
    assert.equal((await post('take', { on: ['left'] })).status, 400, 'no animation yet')
    await srv.patch(base, { data: { left: { src: 'l.json', layers: ['N'] }, right: { src: 'r.json', layers: ['N'] } } })
    assert.equal((await post('take', { on: ['right'] })).status, 400, 'nobody is ready')
    await post('ready', { right: bob })
    assert.deepEqual(await air(), ['-', '-'])

    await post('take', { on: ['left'] })
    assert.deepEqual(await air(), ['Ann', '-'], 'one side only')
    await post('take', { on: ['left', 'right'] })
    assert.deepEqual(await air(), ['Ann', 'Bob'])
    await post('ready', { left: eve })
    assert.deepEqual(await air(), ['Ann', 'Bob'], 'choosing somebody never changes what is on air')
    await post('take', { on: ['left'] })
    assert.deepEqual(await air(), ['Eve', 'Bob'])
    assert.ok((await get()).data.left.take)
    assert.equal((await get()).data.right.take, undefined, 'the other side did not change')
    await srv.patch(`${base}/lower-thirds/people/${eve}`, { name: 'Eva' })
    assert.deepEqual(await air(), ['Eva', 'Bob'], 'a correction shows at once')
    await srv.del(`${base}/lower-thirds/people/${eve}`)
    assert.deepEqual(await air(), ['Eva', 'Bob'], 'removed from the list, still in the picture')

    await post('ready', { right: ann })
    await post('ready', { left: ann })
    assert.deepEqual([(await get()).data.left.personId, (await get()).data.right.personId], [ann, ''], 'never ready on both sides')
    await post('take', { off: ['right'] })
    assert.deepEqual(await air(), ['Eva', '-'])
    await srv.patch(base, { visible: false })
    for (let i = 0; i < 40 && (await get()).data.left.name !== 'Ann'; i++) await new Promise((r) => setTimeout(r, 25))
    const off = await get()
    assert.deepEqual([off.data.left.name, off.data.left.on, off.data.right.on], ['Ann', true, true], 'taken off air elsewhere')
    const other = (await srv.post('/api/graphics', { type: 'message', name: 'M' })).json.id
    assert.equal((await srv.post(`/api/graphics/${other}/lower-thirds/ready`, { left: ann })).status, 400)

    const title = (await srv.post('/api/graphics', { type: 'titleCard', name: 'T' })).json.id
    const set = async (data) => (await srv.patch(`/api/graphics/${title}`, { data })).status
    assert.deepEqual([await set({ background: 'loop.webm' }), await set({ background: '../x.webm' }), await set({ background: 'x.mp4' }), await set({ background: '' })], [200, 400, 400, 200])
  } finally {
    await srv.close?.()
  }
})

test('the role in capitals: only in the picture, not in the list', () => {
  const g = { id: 'g', name: 'G', type: 'lowerThirds', data: { roleCaps: true, left: { on: true, src: 'a.json', layers: ['n', 'r'], name: 'Ann de Wit', role: 'Coach één' }, right: {} } }
  const { overrides } = deskGraphics(g)[0].data
  assert.deepEqual([overrides.n.text, overrides.r.text, g.data.left.role], ['Ann de Wit', 'COACH ÉÉN', 'Coach één'])
  assert.equal(deskGraphics({ ...g, data: { ...g.data, roleCaps: false } })[0].data.overrides.r.text, 'Coach één')
})
