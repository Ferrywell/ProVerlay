import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cleanTime, countdownText, formatRemaining, lateItem, nextFace, nextItem, plannedItems, programmeOf, shiftTime, startItems, startMs } from '../public/shared/programme.js'
import { boardItems } from '../public/shared/programme-board.js'
import { countdownProgress } from '../public/shared/countdown-card.js'
import { startTestServer } from './helpers.js'

const at = (h, m, s = 0) => new Date(2027, 0, 9, h, m, s).getTime()
const items = [
  { id: 'c', time: '16:07', title: 'C' },
  { id: 'a', time: '15:01', title: 'A' },
  { id: 'b', time: '15:29:30', title: 'B' },
  { id: 'off', time: '15:10', title: 'Off', enabled: false },
  { id: 'bad', time: 'soon', title: 'Bad' }
]

test('times are read the way people type them', () => {
  assert.deepEqual(['1520', '15.20', '9:05', '15:20:30', '15:20:00'].map(cleanTime), ['15:20', '15:20', '09:05', '15:20:30', '15:20'])
  assert.deepEqual(['', '24:00', '15:60', '15', 'x', null].map(cleanTime), [null, null, null, null, null, null])
  assert.equal(shiftTime('15:58:30', 5), '16:03:30')
  assert.equal(shiftTime('00:03', -5), null)
  assert.equal(shiftTime('23:58', 5), null)
})

test('the next item follows the clock and skips what is switched off', () => {
  const p = programmeOf({ programme: { items } })
  assert.deepEqual(p.items.map((it) => it.id), ['a', 'off', 'b', 'c'])
  assert.equal(nextItem(p, at(14, 45)).id, 'a')
  assert.equal(nextItem(p, at(15, 1, 1)).id, 'a') // 00:00 stays up for a moment
  assert.equal(nextItem(p, at(15, 1, 59)).id, 'a') // "Now" for nowSeconds
  assert.equal(nextItem(p, at(15, 2)).id, 'b')
  assert.equal(countdownText(p, 1000), '00:01')
  assert.equal(countdownText(p, 0), 'Now')
  assert.equal(countdownText({ ...p, nowLabel: '' }, -5000), '00:00')
  assert.equal(lateItem(p, at(15, 0)), null)
  assert.equal(lateItem(p, at(15, 8)).minutes, 10)
  assert.equal(lateItem(p, at(17, 0)), null)
  assert.equal(startMs(nextItem(p, at(15, 5)), at(15, 5)), at(15, 29, 30))
  assert.equal(nextItem(p, at(17, 0)), null)
  assert.equal(nextItem(programmeOf(null), at(12, 0)), null)
})

test('the countdown reads MM:SS', () => {
  assert.deepEqual([0, 1, 59000, 61500, 99 * 60000, 125 * 60000].map(formatRemaining), ['00:00', '00:01', '00:59', '01:02', '99:00', '2:05:00'])
})

test('10 s the time, 20 s the countdown, only the countdown in the last 3 minutes', () => {
  const p = programmeOf(null)
  const start = at(15, 20)
  const since = at(15, 0)
  const face = (now) => nextFace(p, start - now, since, now)
  assert.deepEqual([0, 9, 10, 29, 30, 40].map((s) => face(since + s * 1000)), ['time', 'time', 'countdown', 'countdown', 'time', 'countdown'])
  for (let s = 0; s <= 180; s++) assert.equal(face(start - s * 1000), 'countdown', `${s} s to go`)
  // Every turn of the time is a whole one
  let run = 0
  for (let now = since; now <= start; now += 1000) {
    if (face(now) === 'time') run += 1
    else if (run) {
      assert.equal(run, 10)
      run = 0
    }
  }
  // Coming on screen just before the last minutes: straight to the countdown
  assert.equal(nextFace(p, 185000, 0, 0), 'countdown')
  assert.equal(nextFace(p, 190000, 0, 0), 'time')
})

test('API: programme items, moving them and settings', async () => {
  const srv = await startTestServer()
  try {
    const add = async (body) => srv.post('/api/programme/items', body)
    await add({ time: '1607', title: '1000M', sub: 'Vrouwen' })
    let p = (await add({ time: '15:01', title: ' 500M ' })).json
    assert.deepEqual(p.items.map((it) => [it.time, it.title, it.sub, it.enabled]), [['15:01', '500M', '', true], ['16:07', '1000M', 'Vrouwen', true]])
    const [first, second] = p.items
    p = (await srv.patch(`/api/programme/items/${first.id}`, { time: '16:30', enabled: false })).json
    assert.deepEqual(p.items.map((it) => it.id), [second.id, first.id])
    p = (await srv.patch('/api/programme', { label: 'Hierna', finalMinutes: 5 })).json
    assert.deepEqual([p.label, p.finalMinutes, p.timeSeconds, p.items.length], ['Hierna', 5, 10, 2])

    // Moving leaves alone what has already started
    const now = new Date()
    if (now.getHours() > 0 && now.getHours() < 22) {
      await srv.patch(`/api/programme/items/${first.id}`, { time: '00:05' })
      const later = `${String(now.getHours() + 1).padStart(2, '0')}:00`
      await srv.patch(`/api/programme/items/${second.id}`, { time: later })
      p = (await srv.post('/api/programme/shift', { minutes: 5 })).json
      assert.deepEqual(p.items.map((it) => it.time), ['00:05', later.replace(':00', ':05')])
    }

    const state = (await srv.get('/api/state')).json
    await srv.patch('/api/state', { ...state, programme: { items: [] } })
    assert.equal((await srv.get('/api/programme')).json.items.length, 2)

    for (const [method, url, body, status] of [
      ['POST', '/api/programme/items', { time: '25:00', title: 'x' }, 400],
      ['POST', '/api/programme/items', { time: '15:00', title: ' ' }, 400],
      ['PATCH', `/api/programme/items/${first.id}`, { enabled: 'yes' }, 400],
      ['PATCH', '/api/programme/items/nope', { title: 'x' }, 404],
      ['DELETE', '/api/programme/items/nope', undefined, 404],
      ['POST', '/api/programme/shift', { minutes: 1.5 }, 400],
      ['PATCH', '/api/programme', { timeSeconds: 0 }, 400]
    ]) assert.equal((await srv.request(method, url, body)).status, status, `${method} ${url}`)
    assert.equal((await srv.del(`/api/programme/items/${first.id}`)).json.items.length, 1)
  } finally {
    await srv.close()
  }
})

test('programme board: what is on the cards', () => {
  const at = (h, m) => new Date(2027, 0, 9, h, m).getTime()
  const programme = programmeOf({
    programme: { items: ['15:01', '15:20', '15:29', '16:07', '16:40', '16:55'].map((time, i) => ({ id: `i${i}`, time, title: `T${i}`, enabled: i !== 1 })) }
  })
  const ids = (data, now) => boardItems(programme, data, now).map((it) => it.id).join()
  assert.equal(ids({}, at(14, 0)), 'i0,i2,i3,i4', 'four at most, without what is switched off')
  assert.equal(ids({}, at(15, 10)), 'i2,i3,i4,i5')
  assert.equal(ids({ count: 2 }, at(16, 10)), 'i4,i5')
  assert.equal(ids({ show: 'first', count: 6 }, at(23, 0)), 'i0,i2,i3,i4,i5')
  assert.equal(ids({}, at(23, 0)), '')
})

test('countdown card: the line fills during the last minutes', () => {
  assert.equal(countdownProgress(20 * 60000, 5), 0)
  assert.equal(countdownProgress(2.5 * 60000, 5), 0.5)
  assert.equal(countdownProgress(150000), 0.5, '5 minutes unless set')
  assert.equal(countdownProgress(0, 5), 1)
  assert.equal(countdownProgress(1000, 0), 0)
})

test('API: programme board and countdown card check their settings', async () => {
  const srv = await startTestServer()
  try {
    for (const [type, checks] of [
      ['programmeBoard', [[{ title: 'Programma', count: 3, show: 'first', scale: 80, logo: 'logo.png', colors: { title: '#fff' } }, 200], [{ logo: '' }, 200], [{ count: 7 }, 400], [{ show: 'x' }, 400], [{ logo: '../a.png' }, 400], [{ title: 1 }, 400], [{ colors: { dot: '#fff' } }, 400]]],
      ['streamCountdown', [[{ design: 'card', text: 'Zo', label: 'Over', lineMinutes: 2.5, logo: 'logo.png', colors: { line: '#1d1d1f' } }, 200], [{ design: 'x' }, 400], [{ lineMinutes: -1 }, 400], [{ scale: 5 }, 400], [{ logo: 'a.txt' }, 400]]]
    ]) {
      const made = (await srv.post('/api/graphics', { type, name: 'X' })).json
      const { id } = made.graphic || made
      for (const [data, status] of checks) assert.equal((await srv.patch(`/api/graphics/${id}`, { data })).status, status, `${type} ${JSON.stringify(data)}`)
    }
  } finally {
    await srv.close()
  }
})

test('API: the Up next widget has a place, a size and colors', async () => {
  const srv = await startTestServer()
  try {
    const g = (await srv.post('/api/graphics', { type: 'upNext', name: 'Next' })).json
    const { id, position, data } = g.graphic || g
    assert.equal(position, 'custom')
    assert.equal(data.scale, 100)
    for (const [body, status] of [[{ scale: 150, colors: { box: '#123456' } }, 200], [{ scale: 5 }, 400], [{ colors: { bar: '#fff' } }, 400], [{ crossfadeMs: 'x' }, 400]]) {
      assert.equal((await srv.patch(`/api/graphics/${id}`, { data: body })).status, status, JSON.stringify(body))
    }
  } finally {
    await srv.close()
  }
})

test('starting an item by hand: the rest keeps its time, or moves along when it has passed', () => {
  const plan = programmeOf({ programme: { items } }).items
  const times = (list) => Object.fromEntries(list.map((it) => [it.id, it.time]))
  const early = startItems(plan, 'a', at(14, 50, 5))
  assert.deepEqual(times(early), { a: '14:50:05', off: '15:10', b: '15:29:30', c: '16:07' })
  const p = programmeOf({ programme: { run: '2027-01-09', items: early } })
  assert.equal(nextItem(p, at(14, 50, 30)).id, 'a')
  assert.equal(nextItem(p, at(14, 52)).id, 'b')
  assert.equal(lateItem(p, at(14, 55)), null) // somebody started it, so it is not late
  const late = startItems(early, 'a', at(15, 40))
  assert.deepEqual(times(late), { a: '15:40', off: '15:49', b: '16:08:30', c: '16:46' })
  assert.equal(startItems(plan, 'off', at(15, 0)).find((it) => it.id === 'off').enabled, true)
  assert.deepEqual(plannedItems(startItems(late, 'off', at(15, 50))), plan)
})

test('start, undo and reset over the API; the next day the plan is back', async () => {
  const s = await startTestServer()
  try {
    for (const time of ['00:01', '23:58']) await s.request('POST', '/api/programme/items', { time, title: time })
    const plan = (await s.request('GET', '/api/programme')).json
    const id = plan.items[1].id
    const started = (await s.request('POST', `/api/programme/items/${id}/start`)).json
    assert.ok(started.run)
    assert.equal(started.items.find((it) => it.id === id).started, true)
    assert.deepEqual((await s.request('POST', '/api/programme/undo')).json, plan)
    assert.equal((await s.request('POST', '/api/programme/undo')).status, 409)
    await s.request('POST', `/api/programme/items/${id}/start`)
    assert.deepEqual((await s.request('POST', '/api/programme/reset')).json, plan)
    assert.equal((await s.request('POST', '/api/programme/items/nope/start')).status, 404)
    await s.request('POST', `/api/programme/items/${id}/start`)
    const { updateState } = await import('../server/state.js')
    await updateState((state) => ({ ...state, programme: { ...state.programme, run: '2020-01-01' } }))
    await (await import('../server/programme.js')).endOldRun()
    assert.deepEqual((await s.request('GET', '/api/programme')).json, plan)
  } finally {
    await s.close()
  }
})
