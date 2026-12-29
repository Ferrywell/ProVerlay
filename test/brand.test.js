import test from 'node:test'
import assert from 'node:assert/strict'
import { BRAND, exceptionsOf, followPatch, suggestBrand, withBrand } from '../public/shared/brand.js'
import { countNotes, fileUsage, missingAssets, rowNotes, showCheck } from '../public/shared/project-check.js'
import { itemToRow } from '../public/shared/data-lists.js'
import fs from 'node:fs/promises'
import path from 'node:path'
import { qrMatrix } from '../public/shared/qr.js'
import { startTestServer } from './helpers.js'

const brand = { name: 'X', fontFamily: "'Demo Sans', sans-serif", colors: { primary: '#1f6feb', secondary: '#0b2a5b', text: '#1d1d1f' }, files: { background: 'loop.webm', logo: 'logo.png' } }
const board = { id: 'b', name: 'Programme', type: 'programmeBoard', data: { background: 'own.webm', backgroundIn: BRAND, logo: '', colors: { clock: '#123456' } } }

test('a widget only follows the brand where it says so', () => {
  const drawn = withBrand(brand, board).data
  assert.deepEqual([drawn.background, drawn.backgroundIn, drawn.logo], ['own.webm', '', ''])
  const plain = { id: 't', type: 'text', data: { text: BRAND } }
  assert.equal(withBrand(brand, plain), plain)
})

test('follow the brand changes only what the brand has, and can be put back', () => {
  const { patch, undo } = followPatch(brand, board)
  assert.equal(patch.background, BRAND)
  assert.equal(undo.background, 'own.webm')
  assert.equal('logo' in patch, false, 'the brand has no logo for the background')
  const after = { ...board, data: { ...board.data, ...patch, colors: { ...board.data.colors, ...patch.colors } } }
  assert.deepEqual(exceptionsOf(brand, after), [])
  assert.equal(followPatch(brand, after), null)
})

test('the brand is suggested from the widgets first, then from the file names', () => {
  const files = ['x-achtergrond.webm', 'x-achtergrond-in.webm', 'x-achtergrond-uit.webm', 'x-logo-wit.png', 'x-logo-blauw.png', 'own.webm']
  const found = suggestBrand([board], files)
  assert.deepEqual(found.files, { background: 'own.webm', backgroundIn: 'x-achtergrond-in.webm', backgroundOut: 'x-achtergrond-uit.webm', logoOnBrand: 'x-logo-wit.png', logo: 'x-logo-blauw.png' })
  assert.equal(found.colors.secondary, '#123456')
})

test('missing files and fonts, with where they are used', () => {
  const state = { brand, graphics: [board, { id: 'l', name: 'Names', type: 'lowerThirds', data: { font: '', left: { src: 'left.json', layers: [] }, right: {} } }] }
  const assets = [{ filename: 'loop.webm' }, { filename: 'left.json' }, { filename: 'DemoSans-Bold.otf' }]
  const missing = missingAssets(state, assets, { 'left.json': [{ layer: 'Name', family: 'GT Flaire' }] })
  assert.deepEqual(missing.files.map((f) => f.name).sort(), ['logo.png', 'own.webm'])
  assert.deepEqual(missing.fonts, [{ name: 'GT Flaire', where: ['Names'] }])
  assert.deepEqual(fileUsage(state, 'a{background:url(/projects/x/assets/tex%20ture.png)}').get('tex ture.png'), ['Custom CSS'])
})

test('notes at rows, and the show check never fails on an empty project', () => {
  const rows = [
    { id: '1', enabled: true, row: { name: 'Ann', role: '' } },
    { id: '2', enabled: true, row: { name: 'ann', role: 'Host' } },
    { id: '3', enabled: true, row: { name: 'Bob', role: 'Host' } }
  ]
  assert.deepEqual([...rowNotes('lowerThirds', rows).keys()], ['2', '1'])
  const state = { graphics: [], brand: {} }
  assert.equal(countNotes(state, itemToRow), 0)
  const checks = showCheck({ state, assets: [], motionFonts: {}, outputs: [{ label: 'Preview', preview: true }], notes: 0, now: Date.now() })
  assert.equal(checks.find((c) => c.id === 'output').ok, false, 'a preview is not an output')
  assert.equal(checks.find((c) => c.id === 'files').ok, true)
})

test('api: replace and delete go to the trash, a file in use is not deleted by accident', async () => {
  const srv = await startTestServer()
  try {
    const { projectId } = (await srv.get('/api/state')).json
    const upload = (text) => {
      const form = new FormData()
      form.append('file', new Blob([text]), 'logo.svg')
      return srv.request('POST', `/api/projects/${projectId}/assets`, form)
    }
    const trashed = async () => {
      const dir = path.join(srv.dir, 'trash', `assets-${projectId}`)
      return Promise.all((await fs.readdir(dir).catch(() => [])).sort().map((f) => fs.readFile(path.join(dir, f), 'utf8')))
    }
    const one = '<svg xmlns="http://www.w3.org/2000/svg"/>'
    await upload(one)
    await upload(one)
    assert.deepEqual(await trashed(), [], 'the same file again changes nothing')
    await upload(one.replace('/>', ' id="b"/>'))
    assert.deepEqual(await trashed(), [one])

    assert.equal((await srv.patch('/api/state', { brand: { files: { logo: 'logo.svg' } } })).status, 200)
    const file = `/api/projects/${projectId}/assets/logo.svg`
    const refused = await srv.del(file)
    assert.deepEqual([refused.status, refused.json.usedIn], [409, ['Brand']])
    assert.equal((await srv.del(`${file}?force=1`)).status, 200)
    assert.equal((await trashed()).length, 2)
    assert.equal((await srv.del(file)).status, 404)
    assert.equal((await srv.del(`/api/projects/${projectId}/assets/${encodeURIComponent('../project.json')}?force=1`)).status, 404)
  } finally {
    await srv.close()
  }
})

test('api: brand files are checked, all widgets can follow and be put back', async () => {
  const srv = await startTestServer()
  try {
    assert.equal((await srv.patch('/api/state', { brand: { files: { background: 'a.png' } } })).status, 400)
    assert.equal((await srv.patch('/api/state', { brand: { files: { logo: '../a.png' } } })).status, 400)
    assert.equal((await srv.patch('/api/state', { brand: { files: { other: 'a.png' } } })).status, 400)
    await srv.patch('/api/state', { brand: { files: { background: 'a.webm' } } })
    const made = await srv.post('/api/graphics', { type: 'titleCard', name: 'Title' })
    const id = (made.json.graphic || made.json).id
    const data = async () => (await srv.get('/api/state')).json.graphics.find((g) => g.id === id).data
    assert.equal((await data()).background, BRAND, 'a new widget follows')
    await srv.patch(`/api/graphics/${id}`, { data: { background: 'own.webm' } })
    const { changed, undo } = (await srv.post('/api/brand/follow', { id })).json
    assert.equal(changed, 1)
    assert.equal((await data()).background, BRAND)
    await srv.patch(`/api/graphics/${id}`, { data: undo[0].data })
    assert.equal((await data()).background, 'own.webm')
    assert.ok(Array.isArray((await srv.get('/api/outputs')).json))
  } finally {
    await srv.close()
  }
})

test('the QR code has the right size and refuses what does not fit', () => {
  assert.equal(qrMatrix('http://192.168.1.20:2014/show').length, 29)
  assert.throws(() => qrMatrix('x'.repeat(200)), /Too long/)
})
