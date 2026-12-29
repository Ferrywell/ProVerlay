import assert from 'node:assert/strict'
import { test } from 'node:test'
import { infoBarTicker, shownPanel } from '../public/shared/info-bar.js'
import { resolveGraphicVariables } from '../public/shared/variables.js'
import { startTestServer } from './helpers.js'

test('an empty or unknown panel leaves only the bar', () => {
  assert.equal(shownPanel({ panel: 'message', message: '  ' }), 'none')
  assert.equal(shownPanel({ panel: 'message', message: 'Hi' }), 'message')
  assert.equal(shownPanel({ panel: 'next' }), 'next')
  assert.equal(shownPanel({ panel: 'toString' }), 'none')
  assert.equal(shownPanel(undefined), 'none')
})

test('running text: messages with their on/off state', () => {
  const messages = [{ id: 'a', text: 'one', enabled: true }, { id: 'b', text: 'two', enabled: false }, { id: 'c', text: ' ', enabled: true }]
  assert.deepEqual(infoBarTicker({ messages }).map((m) => [m.text, m.enabled]), [['one', true], ['two', false]])
  assert.deepEqual(infoBarTicker({ messages: 'broken' }), [])
})

test('variables work in every text of the bar', () => {
  const g = { type: 'infoBar', data: { time: '{{time}}', topic: 'at {{time}}', messages: [{ id: 'a', text: 'It is {{time}}', enabled: true }] } }
  const { data } = resolveGraphicVariables(g, { time: '14:45' })
  assert.deepEqual([data.time, data.topic, data.messages[0].text], ['14:45', 'at 14:45', 'It is 14:45'])
})

test('API: create an info bar, switch panels and refuse bad data', async () => {
  const srv = await startTestServer()
  try {
    const created = (await srv.post('/api/graphics', { type: 'infoBar', name: 'Bar' })).json
    assert.equal(created.data.panel, 'none')
    assert.equal(created.transition.in, 'fade')
    const url = `/api/graphics/${created.id}`
    const ok = await srv.patch(url, { data: { panel: 'message', message: 'Hi', colors: { bar: '#1F6FEB' } } })
    assert.equal(ok.json.data.panel, 'message')
    assert.equal(ok.json.data.topic, 'Topic')
    // A new message starts off; the others keep their text and state
    const [seed] = created.data.messages
    const added = (await srv.patch(url, { data: { messages: [{ id: seed.id }, { text: ' New ' }] } })).json.data.messages
    assert.deepEqual(added.map((m) => [m.text, m.enabled]), [['Welcome to the stream', true], ['New', false]])
    for (const data of [{ panel: 'other' }, { messages: 'text' }, { messages: [{ text: 'x'.repeat(1001) }] }, { speed: -1 }, { colors: { nope: '#fff' } }, { topic: 5 }]) {
      assert.equal((await srv.patch(url, { data })).status, 400, JSON.stringify(data))
    }
  } finally {
    await srv.close()
  }
})
