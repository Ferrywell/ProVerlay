import assert from 'node:assert/strict'
import http from 'node:http'
import test from 'node:test'
import { competitionSnapshot, resultsContent, resultsKey, standingsSnapshot } from '../public/shared/results.js'
import { demoLists, demoSnapshot } from '../server/demoResults.js'
import { socketConnect, startTestServer } from './helpers.js'

const EVENT = '2030_NED_0001'
const url = (n) => `https://api.example/events/${EVENT}/competitions/${n}/`
const race = (n, meters, category, isOfficial) => ({ scheduleNumber: n, type: 'ID', title: `${meters}m ${category === 'F' ? 'Women' : 'Men'}`, distance: { distance: meters }, category, isOfficial, start: '2030-01-05T13:00:00Z' })
const row = (rank, lastName, time, status = 0) => ({ rank, status, time, competitor: { skater: { firstName: 'A.', lastName, country: 'NED' } } })

const competitions = [race(1, 500, 'F', true), race(2, 1000, 'F', true), race(3, 500, 'F', false), race(4, 1000, 'F', false), race(5, 3000, 'F', false)]
const championships = [{ identifier: 'sprint_women', type: 'sprint', category: 'F', stages: [1, 2, 3, 4].map((n) => ({ number: n, competition: url(n) })) }]
const rows = [row(2, 'Second', '37.300'), row(null, 'Stopped', null, 2), row(1, 'First', '36.670'), row(null, 'Waiting', null), row(4, 'Fourth', '1:01.110'), row(3, 'Third', '38.000')]

test('results: a race becomes the texts of the card', () => {
  const first = competitionSnapshot(1, { rows, competitions, championships })
  assert.deepEqual(resultsContent({ language: 'nl' }, first), {
    title: '1e 500M',
    sub: 'Sprint vrouwen',
    label: 'Uitslag',
    rows: [
      { rank: 1, name: 'A. First', country: 'NED', value: '36,67' },
      { rank: 2, name: 'A. Second', country: 'NED', value: '37,30' },
      { rank: 3, name: 'A. Third', country: 'NED', value: '38,00' }
    ]
  })
  assert.equal(resultsContent({ language: 'nl', count: 4 }, first).rows[3].value, '1.01,11')
  assert.equal(resultsContent({ count: 4 }, first).rows[3].value, '1:01.11')
  const second = competitionSnapshot(3, { rows, competitions, championships })
  assert.equal(resultsContent({}, second).title, '2nd 500M')
  assert.equal(resultsContent({}, second).label, 'Provisional', 'not official yet')
  assert.equal(resultsContent({ status: 'final' }, second).label, 'Result', 'the operator decides')
  assert.equal(resultsContent({ status: 'provisional' }, first).label, 'Provisional')
  const alone = competitionSnapshot(5, { rows, competitions, championships })
  assert.deepEqual([resultsContent({}, alone).title, resultsContent({}, alone).sub], ['3000M', 'Women'])
  assert.equal(resultsContent({}, competitionSnapshot(5, { rows: [], competitions, championships })), null)
  assert.equal(resultsContent({}, undefined), null)
})

test('results: Dutch prefixes are written in lower case after a first name', () => {
  const name = (lastName, country) => {
    const rows = [{ rank: 1, status: 0, time: '1.000', competitor: { skater: { firstName: 'A.', lastName, country } } }]
    return competitionSnapshot(1, { rows, competitions }).rows[0].name
  }
  assert.equal(name('Van De Bunt', 'NED'), 'A. van de Bunt')
  assert.equal(name('De Boo', 'NED'), 'A. de Boo')
  assert.equal(name('Vander Berg', 'NED'), 'A. Vander Berg')
  assert.equal(name('De Smet', 'BEL'), 'A. De Smet', 'a capital in Belgium')
})

test('results: standings say after how many distances they are', () => {
  const standing = (lastStage, official = 2) =>
    standingsSnapshot('sprint_women', {
      rows: [{ ...row(1, 'First'), totalPoints: '146.670', lastStage }],
      competitions: competitions.map((c) => ({ ...c, isOfficial: c.scheduleNumber <= official })),
      championships
    })
  const label = (snapshot, data = {}) => resultsContent({ language: 'nl', ...data }, snapshot).label
  assert.equal(label(standing(2)), 'Na 2 afstanden')
  assert.equal(label(standing(1)), 'Na 1 afstand')
  assert.equal(label(standing(3)), 'Tussenstand', 'the third distance is still going on')
  assert.equal(label(standing(4, 4)), 'Eindstand')
  assert.deepEqual(resultsContent({ language: 'nl' }, standing(2)).rows[0].value, '146,670')
  assert.equal(resultsContent({ language: 'nl' }, standing(2)).title, 'Klassement')
})

test('results: typed in', () => {
  const data = { source: 'manual', event: EVENT, list: 'competition:1', manual: { title: '1500M', rows: { 1: { name: 'One', value: '1.53,19' }, 2: { name: ' ' }, 3: { name: 'Three' }, 4: { name: 'Four' } } } }
  assert.equal(resultsKey(data), '', 'nothing is fetched')
  assert.deepEqual(resultsContent(data).rows.map((r) => [r.rank, r.name]), [[1, 'One'], [3, 'Three']])
  assert.equal(resultsContent({ source: 'manual' }), null)
})

async function fakeIsu() {
  const isu = { down: false, rows, asked: [] }
  const server = http.createServer((req, res) => {
    isu.asked.push(req.url)
    const path = req.url.replace(`/events/${EVENT}/`, '')
    const body = {
      'competitions/': competitions,
      'championships/': championships,
      'competitions/3/results/': isu.rows,
      '/events/?limit=100': { results: [{ isuId: EVENT, name: 'Test', start: '2030-01-05', end: '2030-01-06', track: { city: 'X' } }] }
    }[path]
    res.statusCode = isu.down ? 500 : body ? 200 : 404
    res.end(JSON.stringify(body ?? {}))
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  process.env.PROVERLAY_ISU_URL = `http://127.0.0.1:${server.address().port}`
  isu.close = () => {
    delete process.env.PROVERLAY_ISU_URL
    server.closeAllConnections()
    return new Promise((r) => server.close(r))
  }
  return isu
}

async function until(check) {
  for (let i = 0; i < 100; i++) {
    const value = await check()
    if (value) return value
    await new Promise((r) => setTimeout(r, 30))
  }
  assert.fail('timed out')
}

test('API: live results reach the pages, stay when the ISU is away, and are never stored', async () => {
  const isu = await fakeIsu()
  const srv = await startTestServer()
  let socket
  try {
    const made = (await srv.post('/api/graphics', { type: 'results', name: 'R' })).json
    const { id, visible } = made.graphic || made
    assert.equal(visible, false)
    const patch = (body) => srv.patch(`/api/graphics/${id}`, body)
    for (const data of [{ event: 'x' }, { event: '../../etc' }, { list: 'competition:1/../2' }, { source: 'x' }, { count: 0 }, { language: 'de' }, { manual: { rows: { 11: {} } } }, { manual: { rows: { 1: { name: 3 } } } }, { colors: { dot: '#fff' } }]) {
      assert.equal((await patch({ data })).status, 400, JSON.stringify(data))
    }
    assert.equal(isu.asked.length, 0, 'nothing is fetched before a list is chosen')

    assert.equal((await srv.get('/api/results/events')).json[0].id, EVENT)
    assert.equal((await srv.get('/api/results/events/nope')).status, 400)
    const lists = (await srv.get(`/api/results/events/${EVENT}`)).json
    assert.deepEqual([lists.competitions[2].id, lists.standings[0].id], ['competition:3', 'standings:sprint_women'])

    socket = await socketConnect(srv.base)
    await patch({ data: { event: EVENT, list: 'competition:3' } })
    const [, update] = await until(() => socket.events.find(([name]) => name === 'resultsUpdate'))
    assert.equal(update.key, `${EVENT}|competition:3`)
    assert.deepEqual(update.snapshot.rows.map((r) => r.name), ['A. First', 'A. Second', 'A. Third', 'A. Fourth'])

    // The ISU goes away: another widget asks again, the rows stay
    isu.down = true
    const other = (await srv.post('/api/graphics', { type: 'results', name: 'Broken' })).json
    await srv.patch(`/api/graphics/${(other.graphic || other).id}`, { data: { event: EVENT, list: 'competition:5' } })
    const live = await until(async () => {
      const all = (await srv.get('/api/results')).json
      return all.find((r) => r.key.endsWith(':5'))?.status.error && all
    })
    assert.match(live.find((r) => r.key.endsWith(':5')).status.error, /500/)
    assert.equal(live.find((r) => r.key.endsWith(':3')).snapshot.rows.length, 4)

    // Away from the list and back, still without the ISU
    await patch({ data: { list: 'competition:5' } })
    await patch({ data: { list: 'competition:3' } })
    const back = await until(async () => (await srv.get('/api/results')).json.find((r) => r.key.endsWith(':3') && r.status.error))
    assert.equal(back.snapshot.rows.length, 4, 'the last result is still there')

    const state = JSON.stringify((await srv.get('/api/state')).json)
    assert.ok(!state.includes('A. First'), 'live rows are not in the project')
    assert.equal((await srv.get('/api/state')).json.graphics.find((g) => g.id === id).visible, false, 'never on air by itself')

    await patch({ data: { source: 'manual' } })
    assert.equal((await srv.get('/api/results')).json.some((r) => r.key.endsWith(':3')), false, 'typed in: no longer fetched')
  } finally {
    socket?.close()
    await srv.close()
    await isu.close()
  }
})

test('test results: a race that fills up while it is on air', () => {
  const { competitions, standings } = demoLists()
  for (const { id } of [...competitions, ...standings]) assert.equal(resultsContent({ count: 3 }, demoSnapshot(id, 0)).rows.length, 3)
  const [{ id }] = competitions
  const [start, end] = [demoSnapshot(id, 0), demoSnapshot(id, 60_000)]
  assert.equal(start.rows.length, 4)
  assert.equal(start.official, false)
  assert.equal(end.official, true)
  assert.notEqual(end.rows[0].name, start.rows[0].name)
  assert.deepEqual(end.rows.map((r) => r.value), end.rows.map((r) => r.value).toSorted())
  assert.equal(resultsKey({ event: 'TEST', list: id }), `TEST|${id}`)
})
