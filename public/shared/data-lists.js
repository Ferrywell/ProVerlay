/**
 * What a widget has to offer on the Data page: its list (people, lines,
 * questions …) and its single texts. One registry for the page and for filling
 * lists from a data source (server/dataBindings.js). A new widget type is added
 * here, or in WITHOUT_DATA; test/data-lists.test.js fails when it is in neither.
 *
 * columns: [field, label, required?, header names that probably mean this field]
 * toRow(item) → { field: text }, fromRow(row, item) → the fields to store.
 * No DOM access.
 */
const LETTERS = ['A', 'B', 'C', 'D']
const NAME = ['name', 'naam', 'person', 'speaker']
const ROLE = ['title', 'titel', 'role', 'rol', 'function', 'functie']
const LINE = ['message', 'text', 'tekst', 'line', 'regel', 'bericht']

export const DATA_LISTS = Object.freeze({
  lowerThirds: {
    label: 'Lower thirds',
    list: 'people',
    what: 'person',
    prefix: 'person',
    columns: [
      ['name', 'Name', true, NAME],
      ['role', 'Role', false, ROLE]
    ],
    onAir: (g, item) => Boolean(g.visible && ['left', 'right'].some((side) => g.data[side]?.on && g.data[side].liveId === item.id))
  },
  lowerThirdShow: {
    label: 'Lower thirds',
    list: 'entries',
    what: 'person',
    prefix: 'sp',
    columns: [
      ['name', 'Name', true, NAME],
      ['title', 'Title', false, ROLE],
      ['company', 'Organization', false, ['organization', 'organisation', 'organisatie', 'company', 'club', 'bedrijf']]
    ],
    onAir: (g, item) => Boolean(g.visible && g.data.activeEntryId === item.id)
  },
  infoBar: { label: 'Info bar', list: 'messages', what: 'line', prefix: 'msg', toggle: true, columns: [['text', 'Line of the running text', true, LINE]] },
  customTicker: { label: 'Ticker', list: 'messages', what: 'line', prefix: 'msg', toggle: true, columns: [['text', 'Message', true, LINE]] },
  quizShow: {
    label: 'Quiz',
    list: 'questions',
    what: 'question',
    prefix: 'q',
    columns: [
      ['question', 'Question', true, ['question', 'vraag']],
      ...LETTERS.map((letter, i) => [`option${letter}`, `Answer ${letter}`, false, [letter.toLowerCase(), `answer ${letter.toLowerCase()}`, `option ${letter.toLowerCase()}`, `answer ${i + 1}`]]),
      ['correct', 'Correct answer (1–4, A–D or its text)', false, ['correct', 'answer', 'juist', 'goed']]
    ],
    onAir: (g, item) => Boolean(g.visible && g.data.activeQuestionId === item.id),
    toRow: (q) => ({
      question: q.question || '',
      ...Object.fromEntries(LETTERS.map((letter, i) => [`option${letter}`, q.options?.[i] || ''])),
      correct: LETTERS[q.correct ?? 0] || 'A'
    }),
    fromRow: (row) => {
      const options = LETTERS.map((letter) => String(row[`option${letter}`] ?? '').trim()).filter(Boolean)
      return { question: row.question, options, correct: correctIndex(row.correct, options) }
    }
  },
  image: {
    label: 'Image',
    list: 'images',
    // Pictures are added on the widget itself; only their names are typed here
    fixed: true,
    what: 'image',
    prefix: 'img',
    columns: [
      ['src', 'File name (in the project assets)', true, ['file', 'filename', 'image', 'src', 'bestand']],
      ['name', 'Display name', false, NAME]
    ],
    onAir: (g, item) => Boolean(g.visible && g.data.activeImageId === item.id)
  }
})

/** Single texts per widget type: [field, label, several lines?]. */
export const DATA_TEXTS = Object.freeze({
  titleCard: [['title', 'Title', true]],
  programmeBoard: [['title', 'Title']],
  infoBar: [
    ['topic', 'Topic'],
    ['message', 'Viewer message']
  ],
  message: [['text', 'Text', true]],
  streamCountdown: [
    ['label', 'Label'],
    ['text', 'Text']
  ],
  lowerThird: [
    ['name', 'Name'],
    ['title', 'Title'],
    ['company', 'Organization']
  ]
})

/** Widget types without names, lines or texts to fill in beforehand. */
export const WITHOUT_DATA = Object.freeze(['matchScoreboard', 'hockeyScorebug', 'f1Timing', 'results', 'motion', 'upNext'])

/** The programme is not a widget, but is filled in the same way. */
export const PROGRAMME_COLUMNS = Object.freeze([
  ['time', 'Time', true, ['time', 'tijd', 'start', 'aanvang']],
  ['title', 'Title', true, ['title', 'titel', 'item', 'onderdeel', 'what']],
  ['sub', 'Name', false, ['name', 'naam', 'sub', 'with', 'met', 'subtitle']]
])

/** Index of the correct answer: 1–4, A–D, or the text of one of the options. Default 0. */
export function correctIndex(value, options) {
  const v = String(value ?? '').trim()
  if (!v) return 0
  if (/^[1-9]$/.test(v) && Number(v) <= options.length) return Number(v) - 1
  if (/^[a-z]$/i.test(v)) {
    const i = v.toUpperCase().charCodeAt(0) - 65
    if (i < options.length) return i
  }
  const byText = options.findIndex((o) => o.toLowerCase() === v.toLowerCase())
  return byText === -1 ? 0 : byText
}

export const listOf = (graphic) => {
  const spec = DATA_LISTS[graphic?.type]
  const items = spec && graphic.data?.[spec.list]
  return Array.isArray(items) ? items.filter((it) => it && typeof it === 'object') : []
}

export function itemToRow(spec, item) {
  return spec.toRow ? spec.toRow(item) : Object.fromEntries(spec.columns.map(([key]) => [key, String(item[key] ?? '')]))
}

/** The item with the texts of `row`; everything else it holds stays. */
export const rowToItem = (spec, row, item) => ({ ...item, ...(spec.fromRow ? spec.fromRow(row) : row) })

/** The header that probably belongs to a column, or ''. */
export function guessHeader([field, , , names = [field]], headers) {
  const lower = headers.map((h) => h.toLowerCase().trim())
  for (const name of names) if (lower.includes(name)) return headers[lower.indexOf(name)]
  for (const name of names.filter((n) => n.length > 2)) {
    const i = lower.findIndex((h) => h.includes(name))
    if (i !== -1) return headers[i]
  }
  return ''
}

/** Cells copied from a spreadsheet → rows, starting at column `from`. A first line with the column names is skipped. */
export function pastedRows(text, columns, from = 0) {
  const lines = String(text ?? '').replace(/\r\n?/g, '\n').replace(/\n+$/, '').split('\n').map((line) => line.split('\t').map((c) => c.trim()))
  const fields = columns.slice(from)
  const isHeader = lines.length > 1 && fields.filter(([, label, , names = []], i) => lines[0][i] && [label.toLowerCase(), ...names].includes(lines[0][i].toLowerCase())).length === lines[0].filter(Boolean).length
  return (isHeader ? lines.slice(1) : lines)
    .filter((cells) => cells.some(Boolean))
    .map((cells) => Object.fromEntries(columns.map(([key], i) => [key, cells[i - from] ?? ''])))
}
