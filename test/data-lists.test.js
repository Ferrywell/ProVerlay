import test from 'node:test'
import assert from 'node:assert/strict'
import { DATA_LISTS, DATA_TEXTS, WITHOUT_DATA, guessHeader, itemToRow, pastedRows, rowToItem } from '../public/shared/data-lists.js'
import { applyTableToGraphic, buildItems } from '../server/dataBindings.js'
import { startTestServer } from './helpers.js'

const cols = DATA_LISTS.lowerThirds.columns

test('pasted cells become rows, without the line with the column names', () => {
  assert.deepEqual(pastedRows('Naam\tFunctie\r\nAnn\tHost\r\nBob\r\n\r\n', cols), [{ name: 'Ann', role: 'Host' }, { name: 'Bob', role: '' }])
  assert.deepEqual(pastedRows('Host\nCoach', cols, 1), [{ name: '', role: 'Host' }, { name: '', role: 'Coach' }])
  assert.equal(guessHeader(cols[1], ['Naam', 'Functie']), 'Functie')
})

test('a quiz question goes to a table row and back', () => {
  const q = { id: 'q1', question: 'Who?', options: ['Ann', 'Bob'], correct: 1, extra: 1 }
  const row = itemToRow(DATA_LISTS.quizShow, q)
  assert.equal(row.correct, 'B')
  assert.deepEqual(rowToItem(DATA_LISTS.quizShow, row, q), q)
})

test('a data source fills the people and the info bar lines', () => {
  const columns = { name: 'N', role: 'R' }
  const people = buildItems('lowerThirds', [{ N: 'Ann', R: 'Host' }, { N: 'Bob', R: '' }], columns)
  const side = { on: true, personId: people[0].id, liveId: people[0].id, name: 'Ann', role: 'Host' }
  const g = { type: 'lowerThirds', visible: true, data: { people, left: side, right: { ...side, personId: people[1].id, liveId: people[1].id, name: 'Bob', role: '' }, dataBinding: { sourceId: 's', columns } } }
  const renamed = applyTableToGraphic(g, { rows: [{ N: 'Anna', R: 'Host' }, { N: 'Bob', R: '' }] })
  assert.equal(renamed.data.left.name, 'Anna', 'a corrected name shows on air')
  const gone = applyTableToGraphic(g, { rows: [{ N: 'Bob', R: '' }] })
  assert.deepEqual([gone.data.left.name, gone.data.left.personId, gone.data.right.name], ['Ann', '', 'Bob'], 'nobody else takes the place of who is on air')
  assert.equal(applyTableToGraphic(g, { rows: [{ N: 'Ann', R: 'Host' }, { N: 'Bob', R: '' }] }), null)
  const lines = buildItems('infoBar', [{ T: 'One' }], { text: 'T' })
  assert.equal(lines[0].enabled, false, 'new lines start off')
  assert.equal(buildItems('infoBar', [{ T: 'One' }], { text: 'T' }, [{ ...lines[0], enabled: true }])[0].enabled, true)
})

test('every widget type is on the Data page or left out on purpose; the programme can be filled from a source', async () => {
  const srv = await startTestServer()
  try {
    const { WIDGET_TYPES } = await import('../server/graphicDefaults.js')
    for (const type of WIDGET_TYPES) {
      assert.ok(DATA_LISTS[type] || DATA_TEXTS[type] || WITHOUT_DATA.includes(type), `${type}: add it to public/shared/data-lists.js`)
    }
    const form = new FormData()
    form.append('file', new Blob(['Tijd;Titel;Naam;Functie\n15.01;500M;Ann;Host\n;x;;\n14:00;Start;Bob;Coach\n']), 'p.csv')
    const added = await (await fetch(`${srv.base}/api/data-sources/upload`, { method: 'POST', body: form })).json()
    const sourceId = added.source.id
    for (let i = 0; i < 60 && (await srv.get('/api/data-sources')).json.sources[0]?.status?.state !== 'ok'; i++) await new Promise((r) => setTimeout(r, 50))
    const done = await srv.post('/api/programme/import', { sourceId, columns: { time: 'Tijd', title: 'Titel', sub: 'Naam' } })
    assert.equal(done.status, 200)
    assert.deepEqual([done.json.added, done.json.skipped, done.json.programme.items[0].time], [2, 1, '14:00'])
    assert.equal((await srv.post('/api/programme/import', { sourceId, columns: { title: 'Titel' } })).status, 400)
    assert.equal((await srv.post('/api/programme/import', { sourceId: 'none', columns: {} })).status, 404)

    const { id } = (await srv.post('/api/graphics', { type: 'lowerThirds', name: 'L' })).json
    const bound = await srv.request('PUT', `/api/graphics/${id}/data-binding`, { sourceId, columns: { name: 'Naam', role: 'Functie' } })
    assert.deepEqual(bound.json.data.people.map((p) => p.name), ['Ann', 'Bob'])
    assert.equal((await srv.post(`/api/graphics/${id}/lower-thirds/people`, { people: [{ name: 'Eve' }] })).status, 409)
  } finally {
    await srv.close()
  }
})
