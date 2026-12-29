import { test } from 'node:test'
import assert from 'node:assert/strict'
import { getActionDefinitions } from '../src/actions.js'
import { getFeedbackDefinitions } from '../src/feedbacks.js'
import { graphicsSignature, buildVarKeys, programmeLate, programmeNext } from '../src/model.js'
import { getPresetDefinitions } from '../src/presets.js'
import { getVariableDefinitions, getVariableValues } from '../src/variables.js'

const at = (h, m, s = 0) => new Date(2027, 0, 9, h, m, s).getTime()

function showState() {
  const side = (personId, on, liveId) => ({ src: 'a.json', personId, on, liveId, name: liveId ? `Live ${liveId}` : '' })
  return {
    programme: {
      nowSeconds: 60,
      items: [
        { id: 'a', time: '15:01', title: '500M', sub: 'Vrouwen' },
        { id: 'x', time: '15:05', title: 'Off', enabled: false },
        { id: 'b', time: '15:29', title: '500M', sub: 'Mannen' },
      ],
    },
    graphics: [
      {
        id: 'lt',
        type: 'lowerThirds',
        name: 'Names',
        visible: true,
        data: {
          people: ['p1', 'p2', 'p3'].map((id) => ({ id, name: id.toUpperCase() })),
          left: side('p2', true, 'p1'),
          right: side('p3', false, ''),
        },
      },
      { id: 'bar', type: 'infoBar', name: 'Bar', visible: true, group: 'dsk', data: { panel: 'next' } },
    ],
  }
}

function fake(state) {
  const calls = []
  const api = new Proxy({}, { get: (_t, name) => async (...args) => void calls.push([name, ...args]) })
  const errors = []
  return { state, api, calls, errors, log: (_l, m) => errors.push(m), serverNow: () => at(15, 8) }
}
const run = async (self, id, options) => {
  await getActionDefinitions(self)[id].callback({ options })
  return self.calls.splice(0)
}
const fb = (self, id, options = {}) => getFeedbackDefinitions(self)[id].callback({ options })

test('left and right: toggle, both, switch and ready', async () => {
  const self = fake(showState())
  const take = (side, mode) => run(self, 'desk_take', { graphic: 'lt', side, mode })
  assert.deepEqual(await take('left', 'toggle'), [['takeSides', 'lt', { off: ['left'] }]])
  assert.deepEqual(await take('right', 'toggle'), [['takeSides', 'lt', { on: ['right'] }]])
  assert.deepEqual(await take('both', 'toggle'), [['takeSides', 'lt', { on: ['left', 'right'] }]])
  assert.deepEqual(await take('both', 'switch'), [['takeSides', 'lt', { on: ['left'] }]])
  assert.deepEqual(await take('right', 'switch'), [], 'switch never brings in a side that is off')
  assert.deepEqual(await run(self, 'desk_ready', { person: 'lt|p1', side: 'right' }), [['makeReady', 'lt', { right: 'p1' }]])
  assert.deepEqual(await run(self, 'desk_ready_step', { graphic: 'lt', side: 'left', direction: 'next' }), [['makeReady', 'lt', { left: 'p1' }]], 'skips who is ready on the right')
  assert.equal(fb(self, 'desk_side_on_air', { graphic: 'lt', side: 'left' }), true)
  assert.equal(fb(self, 'desk_side_on_air', { graphic: 'lt', side: 'both' }), false)
  assert.equal(fb(self, 'desk_swap', { graphic: 'lt', side: 'left' }), true)
  assert.equal(fb(self, 'desk_person_on_air', { person: 'lt|p1', side: 'left' }), true)
  assert.equal(fb(self, 'desk_person_ready', { person: 'lt|p2', side: 'left' }), true)
  assert.deepEqual(self.errors, [])
})

test('clear, groups, info bar and programme', async () => {
  const self = fake(showState())
  assert.deepEqual(await run(self, 'clear', {}), [['clear']])
  assert.deepEqual(await run(self, 'group_visibility', { group: 'dsk', mode: 'toggle' }), [['setGroupHidden', 'dsk', 'toggle']])
  assert.deepEqual(await run(self, 'info_bar_panel', { graphic: 'bar', panel: 'none' }), [['patchGraphic', 'bar', { data: { panel: 'none' } }]])
  assert.deepEqual(await run(self, 'programme_shift', { minutes: -5 }), [['shiftProgramme', { minutes: -5 }]])
  assert.deepEqual(await run(self, 'programme_late', {}), [['shiftProgramme', { minutes: 10, from: 'a' }]])
  assert.equal(fb(self, 'graphic_on_air', { graphic: 'bar' }), true)
  self.state.groups = [{ id: 'dsk', name: 'DSK', hidden: true, keep: true }]
  assert.equal(fb(self, 'graphic_on_air', { graphic: 'bar' }), false, 'a hidden group is not in the picture')
  assert.equal(fb(self, 'group_hidden', { group: 'dsk' }), true)
})

test('programme: next and late follow the clock like the render', () => {
  const s = showState()
  assert.equal(programmeNext(s, at(15, 1, 30)).id, 'a')
  assert.equal(programmeNext(s, at(15, 2)).id, 'b')
  assert.equal(programmeNext(s, at(15, 31)), null)
  assert.equal(programmeLate(s, at(15, 0)), null)
  assert.equal(programmeLate(s, at(15, 8)).minutes, 10)
  const { items } = s.programme
  const started = { ...s, programme: { ...s.programme, items: items.map((it) => ({ ...it, started: true })) } }
  assert.equal(programmeLate(started, at(15, 8)), null)
})

test('presets and variables of a show are complete', () => {
  const state = showState()
  const self = fake(state)
  const keys = buildVarKeys(state)
  const { structure, presets } = getPresetDefinitions(state, keys, 'pv')
  assert.equal(structure[0].name, 'Show')
  const [actions, feedbacks, variables] = [getActionDefinitions(self), getFeedbackDefinitions(self), getVariableDefinitions(state, keys)]
  for (const [id, preset] of Object.entries(presets)) {
    for (const a of preset.steps[0].down) {
      assert.ok(actions[a.actionId], `${id}: ${a.actionId}`)
      for (const o of actions[a.actionId].options.filter((o) => o.choices)) assert.ok(o.choices.some((c) => c.id === a.options[o.id]), `${id}: ${o.id}`)
    }
    for (const f of preset.feedbacks) assert.ok(feedbacks[f.feedbackId], `${id}: ${f.feedbackId}`)
    for (const [, name] of preset.style.text.matchAll(/\$\(pv:([^)]+)\)/g)) assert.ok(variables[name], `${id}: ${name}`)
  }
  const values = getVariableValues(state, keys, at(14, 59))
  assert.equal(values.ready_lt_left, 'P2')
  assert.equal(values.live_lt_left, 'Live p1')
  assert.equal(values.next_in, '2:00')
  const before = graphicsSignature(state)
  state.graphics[0].data.people[0].name = 'New'
  assert.notEqual(graphicsSignature(state), before)
})
