import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { clearable, groupedGraphics, groupsOf } from '../public/shared/groups.js'
import { findOnAirOverlaps } from '../public/shared/on-air.js'
import { startTestServer } from './helpers.js'

let srv
before(async () => { srv = await startTestServer() })
after(async () => { await srv.close() })

const add = async (type, name) => (await srv.post('/api/graphics', { type, name })).json
const get = async (id) => (await srv.get(`/api/graphics/${id}`)).json
const live = (id, visible = true) => srv.post(`/api/graphics/${id}/toggle`, { visible })

test('groups: DSK is there by default; lists keep every widget', () => {
  assert.deepEqual(groupsOf({}).map((g) => [g.id, g.keep]), [['dsk', true]])
  const state = { graphics: [{ id: 'a', group: 'dsk', visible: true }, { id: 'b', group: 'gone', soloVisible: true }] }
  assert.deepEqual(groupedGraphics(state).map((s) => s.graphics.map((g) => g.id)), [['b'], ['a']])
  assert.deepEqual(clearable(state).map((g) => g.id), ['b'])
})

test('overlap warning: not for full screens (they take turns) or lower thirds over a logo', () => {
  const g = (id, type) => ({ id, type, visible: true, position: 'center' })
  assert.equal(findOnAirOverlaps(g('a', 'titleCard'), [g('b', 'results')]).length, 0)
  assert.equal(findOnAirOverlaps(g('a', 'lowerThirds'), [g('b', 'image')]).length, 0)
  assert.equal(findOnAirOverlaps(g('a', 'image'), [g('b', 'image')]).length, 1)
})

test('api: move, Clear keeps DSK, put back, hide the group', async () => {
  const [logo, title, names] = [await add('image', 'Logo'), await add('titleCard', 'Title'), await add('lowerThirds', 'Names')]
  const moved = await srv.post(`/api/graphics/${logo.id}/move`, { group: 'dsk' })
  assert.deepEqual(moved.json.map((g) => g.id), [title.id, names.id, logo.id])
  assert.deepEqual((await srv.post(`/api/graphics/${names.id}/move`, { before: title.id })).json.map((g) => g.id), [names.id, title.id, logo.id])
  assert.equal((await srv.post(`/api/graphics/${logo.id}/move`, { group: 'nope' })).status, 404)

  await srv.patch(`/api/graphics/${names.id}`, { data: { left: { src: 'a.json' }, right: { src: 'b.json' } } })
  const [ann, bob] = (await srv.post(`/api/graphics/${names.id}/lower-thirds/people`, { people: [{ name: 'Ann' }, { name: 'Bob' }] })).json.data.people
  await srv.post(`/api/graphics/${names.id}/lower-thirds/ready`, { left: ann.id, right: bob.id })
  await srv.post(`/api/graphics/${names.id}/lower-thirds/take`, { on: ['left'] })
  await live(logo.id)
  await live(title.id)
  assert.equal((await srv.request('DELETE', `/api/graphics/${names.id}/lower-thirds/people/${ann.id}`)).status, 409, 'on air')

  const cleared = (await srv.post('/api/clear', {})).json.cleared.map((c) => c.id)
  assert.deepEqual(cleared.sort(), [title.id, names.id].sort())
  assert.equal((await get(logo.id)).visible, true)
  assert.equal((await get(title.id)).visible, false)
  await new Promise((r) => setTimeout(r, 100))
  assert.equal((await srv.post('/api/clear/undo', {})).status, 200)
  await new Promise((r) => setTimeout(r, 100))
  const back = await get(names.id)
  assert.deepEqual([back.visible, back.data.left.on, back.data.left.name, back.data.right.on], [true, true, 'Ann', false])
  assert.equal((await srv.post('/api/clear/undo', {})).status, 409, 'only once')

  await srv.patch('/api/groups/dsk', { hidden: 'toggle' })
  assert.equal((await srv.get('/api/groups')).json[0].hidden, true)
  assert.equal((await get(logo.id)).visible, true, 'the widget itself stays on')
  assert.equal((await srv.post(`/api/graphics/${logo.id}/move`, { group: '' })).status, 409, 'would appear')
  assert.equal((await srv.request('DELETE', '/api/groups/dsk')).status, 409, 'would appear')
  await srv.patch('/api/groups/dsk', { hidden: false })
  assert.equal((await srv.post('/api/groups', { name: '' })).status, 400)
  assert.equal((await srv.post('/api/groups', { name: 'Titles' })).json.length, 2)
  assert.deepEqual((await srv.request('DELETE', '/api/groups/dsk')).json.map((g) => g.name), ['Titles'])
  assert.equal((await get(logo.id)).group, '')
})

test('full screen graphics take turns, whichever way they go on air', async () => {
  const [one, two, logo] = [await add('titleCard', 'One'), await add('results', 'Two'), await add('image', 'Corner')]
  const on = async () => (await srv.get('/api/state')).json.graphics.filter((g) => [one.id, two.id, logo.id].includes(g.id) && g.visible).map((g) => g.name)
  await live(logo.id)
  await live(one.id)
  await live(two.id)
  assert.deepEqual(await on(), ['Two', 'Corner'])
  await srv.patch(`/api/graphics/${one.id}`, { visible: true })
  assert.deepEqual(await on(), ['One', 'Corner'])
  await srv.patch(`/api/graphics/${one.id}`, { data: { title: 'New text' } })
  await srv.post('/api/clear', {})
  await live(two.id)
  await srv.post('/api/clear/undo', {})
  assert.deepEqual(await on(), ['Two', 'Corner'], 'put back never covers what went on air since')
})
