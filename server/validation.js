/**
 * Small hand-written validators for everything clients can write into the
 * project state. The goal is not a full schema, but to guarantee that no
 * request can store a shape the server (or the next start) cannot load:
 * graphics stays an array of objects with a stable id/type, containers never
 * flip between object and array, and prototype keys are never merged.
 */
import nodePath from 'path'
import { isTrustedHostname } from './netSecurity.js'
import { IMAGE_FILE_RE, MAX_IMAGES } from '../public/shared/image-list.js'
import { UP_NEXT_COLORS, UP_NEXT_SCALE } from '../public/shared/up-next.js'
import {
  RESULTS_COLORS,
  RESULTS_COUNT,
  RESULTS_EVENT_RE,
  RESULTS_LANGUAGES,
  RESULTS_LIST_RE,
  RESULTS_SCALE,
  RESULTS_SOURCES,
  RESULTS_STATUS
} from '../public/shared/results.js'
import { BRAND_COLORS, BRAND_FILES } from '../public/shared/brand.js'
import { BACKGROUND_FIELDS, BRAND, FULL_SCREEN_TYPES, TITLE_COLORS, TITLE_SCALE, VIDEO_FILE_RE } from '../public/shared/full-screen.js'
import { DESK_DELAY, SIDE_IDS } from '../public/shared/lower-third-desk.js'
import { BOARD_COLORS, BOARD_COUNT, BOARD_SCALE, BOARD_SHOW } from '../public/shared/programme-board.js'
import { COUNTDOWN_CARD_COLORS, COUNTDOWN_CARD_SCALE, COUNTDOWN_DESIGNS, COUNTDOWN_LINE_MINUTES } from '../public/shared/countdown-card.js'
import { INFO_BAR_COLORS, INFO_BAR_PANELS } from '../public/shared/info-bar.js'
import { MOTION_FILE_RE } from '../public/shared/motion.js'

export class HttpError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
    this.expose = true
  }
}

export const badRequest = (message) => new HttpError(400, message)
export const notFound = (message) => new HttpError(404, message)

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype'])
const MAX_DEPTH = 32

/** Project ids are slugs; anything else never touches the filesystem. */
export const PROJECT_ID_RE = /^[a-z0-9][a-z0-9-]*$/

export function isValidProjectId(id) {
  return typeof id === 'string' && id.length <= 80 && PROJECT_ID_RE.test(id)
}

export function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const proto = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

function kindOf(value) {
  if (value === null) return 'null'
  if (Array.isArray(value)) return 'array'
  return typeof value
}

function label(path) {
  return path || 'body'
}

/** Reject __proto__/constructor/prototype keys and absurdly deep payloads. */
export function assertSafeKeys(value, path = '', depth = 0) {
  if (depth > MAX_DEPTH) throw badRequest(`${label(path)}: nesting too deep`)
  if (Array.isArray(value)) {
    value.forEach((item, i) => assertSafeKeys(item, `${path}[${i}]`, depth + 1))
    return
  }
  if (value && typeof value === 'object') {
    for (const key of Object.keys(value)) {
      if (FORBIDDEN_KEYS.has(key)) throw badRequest(`${label(path)}: key "${key}" is not allowed`)
      assertSafeKeys(value[key], path ? `${path}.${key}` : key, depth + 1)
    }
  }
}

/**
 * Merge `source` into `target` (both plain objects) without mutating either.
 * Arrays replace arrays; objects merge into objects. A value that would turn
 * an existing object/array into something of another kind is rejected with
 * a 400, because that is how a single bad PATCH used to brick a project.
 */
export function deepMerge(target, source, path = '') {
  const base = isPlainObject(target) ? target : {}
  const out = { ...base }
  for (const [key, value] of Object.entries(source)) {
    if (FORBIDDEN_KEYS.has(key)) throw badRequest(`${label(path)}: key "${key}" is not allowed`)
    if (value === undefined) continue
    const here = path ? `${path}.${key}` : key
    const prev = Object.hasOwn(base, key) ? base[key] : undefined
    if (Array.isArray(value)) {
      if (isPlainObject(prev)) throw badRequest(`${here}: expected an object, got an array`)
      out[key] = value
    } else if (value !== null && typeof value === 'object') {
      if (!isPlainObject(value)) throw badRequest(`${here}: unsupported value`)
      if (Array.isArray(prev)) throw badRequest(`${here}: expected an array, got an object`)
      out[key] = deepMerge(isPlainObject(prev) ? prev : {}, value, here)
    } else {
      if (isPlainObject(prev) || Array.isArray(prev)) {
        throw badRequest(`${here}: expected ${kindOf(prev) === 'array' ? 'an array' : 'an object'}, got ${kindOf(value)}`)
      }
      out[key] = value
    }
  }
  return out
}

function expectType(value, kind, path, { nullable = false } = {}) {
  if (value === undefined) return
  if (nullable && value === null) return
  const ok =
    kind === 'object'
      ? isPlainObject(value)
      : kind === 'array'
        ? Array.isArray(value)
        : kind === 'number'
          ? typeof value === 'number' && Number.isFinite(value)
          : typeof value === kind
  if (!ok) throw badRequest(`${path}: expected ${kind}${nullable ? ' or null' : ''}, got ${kindOf(value)}`)
}

const GRAPHIC_FIELD_TYPES = {
  name: 'string',
  position: 'string',
  visible: 'boolean',
  soloVisible: 'boolean',
  operator: 'boolean',
  group: 'string',
  transition: 'object',
  data: 'object'
}

const SCORE_TYPES = new Set(['matchScoreboard', 'hockeyScorebug'])

/** A file name in the project's assets folder (no paths, image types only). */
export function cleanImageSrc(value, where = 'src') {
  const src = typeof value === 'string' ? value.trim() : ''
  if (!src || nodePath.basename(src) !== src || src.startsWith('.') || !IMAGE_FILE_RE.test(src)) {
    throw badRequest(`${where}: expected an image file name from the project assets (png, jpg, webp, gif, svg)`)
  }
  return src
}

/** Checks on a (partial) image widget data payload (PATCH /api/graphics/:id). */
function validateImageData(data, where = 'data') {
  if (data.images !== undefined) {
    if (!Array.isArray(data.images)) throw badRequest(`${where}.images: expected an array`)
    if (data.images.length > MAX_IMAGES) throw badRequest(`${where}.images: at most ${MAX_IMAGES} images`)
    const ids = new Set()
    data.images.forEach((img, i) => {
      if (!img || typeof img !== 'object' || Array.isArray(img)) throw badRequest(`${where}.images[${i}]: expected an object`)
      if (typeof img.id !== 'string' || !img.id) throw badRequest(`${where}.images[${i}].id: expected a non-empty string`)
      if (ids.has(img.id)) throw badRequest(`${where}.images[${i}].id: duplicate id`)
      ids.add(img.id)
      cleanImageSrc(img.src, `${where}.images[${i}].src`)
    })
  }
  if (data.activeImageId !== undefined && data.activeImageId !== null && typeof data.activeImageId !== 'string') {
    throw badRequest(`${where}.activeImageId: expected a string or null`)
  }
  for (const key of ['autoHideMs']) {
    const v = data[key]
    if (v !== undefined && (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 3_600_000)) {
      throw badRequest(`${where}.${key}: expected milliseconds between 0 and 3600000`)
    }
  }
}

/** Checks on a (partial) motion widget data payload. */
function validateMotionData(data, where = 'data') {
  if (data.src !== undefined && data.src !== '') {
    const src = data.src
    if (typeof src !== 'string' || nodePath.basename(src) !== src || src.startsWith('.') || !MOTION_FILE_RE.test(src)) {
      throw badRequest(`${where}.src: expected a .json file name from the project assets`)
    }
  }
  expectType(data.fields, 'array', `${where}.fields`)
  expectType(data.speed, 'number', `${where}.speed`)
  expectType(data.placement, 'object', `${where}.placement`)
  expectType(data.overrides, 'object', `${where}.overrides`)
  for (const [layer, override] of Object.entries(data.overrides || {})) {
    expectType(override, 'object', `${where}.overrides["${layer}"]`)
  }
}

/** Checks on a (partial) lower thirds data payload. */
function validateLowerThirdsData(data, where) {
  expectType(data.people, 'array', `${where}.people`)
  if (data.people?.some((p) => !isPlainObject(p) || typeof p.id !== 'string' || typeof p.name !== 'string')) {
    throw badRequest(`${where}.people: expected { id, name, role }`)
  }
  validateTexts(data, ['font'], where)
  expectType(data.roleCaps, 'boolean', `${where}.roleCaps`)
  validateRanges(data, { delay: DESK_DELAY }, where)
  for (const side of SIDE_IDS) {
    if (data[side] === undefined) continue
    expectType(data[side], 'object', `${where}.${side}`)
    validateMotionData({ src: data[side].src }, `${where}.${side}`)
    expectType(data[side].layers, 'array', `${where}.${side}.layers`)
  }
}

const INFO_BAR_TEXTS = ['time', 'date', 'topic', 'separator', 'message']

/** Checks on a (partial) info bar data payload. */
function validateInfoBarData(data, where = 'data') {
  if (data.panel !== undefined && !Object.hasOwn(INFO_BAR_PANELS, data.panel)) {
    throw badRequest(`${where}.panel: expected one of ${Object.keys(INFO_BAR_PANELS).join(', ')}`)
  }
  for (const key of INFO_BAR_TEXTS) {
    expectType(data[key], 'string', `${where}.${key}`)
    if (data[key]?.length > 1000) throw badRequest(`${where}.${key}: at most 1000 characters`)
  }
  expectType(data.messages, 'array', `${where}.messages`)
  if (data.messages?.length > 200 || data.messages?.some((m) => String(m?.text ?? m ?? '').length > 1000)) {
    throw badRequest(`${where}.messages: expected at most 200 texts of 1000 characters`)
  }
  for (const [key, max] of [['speed', 1000], ['crossfadeMs', 5000]]) {
    expectType(data[key], 'number', `${where}.${key}`)
    if (data[key] < 0 || data[key] > max) throw badRequest(`${where}.${key}: expected 0 to ${max}`)
  }
  expectType(data.yieldTo, 'array', `${where}.yieldTo`)
  if (data.yieldTo?.length > 200 || data.yieldTo?.some((id) => typeof id !== 'string')) {
    throw badRequest(`${where}.yieldTo: expected a list of widget ids`)
  }
  expectType(data.uppercase, 'boolean', `${where}.uppercase`)
  validateColors(data.colors, INFO_BAR_COLORS, `${where}.colors`)
}

function validateColors(colors, known, where) {
  expectType(colors, 'object', where)
  for (const [key, value] of Object.entries(colors || {})) {
    if (!Object.hasOwn(known, key)) throw badRequest(`${where}: unknown color "${key}"`)
    expectType(value, 'string', `${where}.${key}`)
  }
}

/** Checks on a (partial) Up next data payload. */
function validateUpNextData(data, where = 'data') {
  validateRanges(data, { scale: UP_NEXT_SCALE, crossfadeMs: { min: 0, max: 5000 } }, where)
  validateColors(data.colors, UP_NEXT_COLORS, `${where}.colors`)
}

function validateRanges(data, ranges, where) {
  for (const [key, { min, max }] of Object.entries(ranges)) {
    expectType(data[key], 'number', `${where}.${key}`)
    if (data[key] < min || data[key] > max) throw badRequest(`${where}.${key}: expected ${min} to ${max}`)
  }
}

function validateChoice(value, choices, where) {
  if (value !== undefined && !Object.hasOwn(choices, value)) throw badRequest(`${where}: expected one of ${Object.keys(choices).join(', ')}`)
}

function validateTexts(data, keys, where) {
  for (const key of keys) {
    expectType(data[key], 'string', `${where}.${key}`)
    if (data[key]?.length > 200) throw badRequest(`${where}.${key}: at most 200 characters`)
  }
}

/** Checks on a (partial) programme board data payload. */
function validateProgrammeBoardData(data, where = 'data') {
  validateChoice(data.show, BOARD_SHOW, `${where}.show`)
  validateTexts(data, ['title'], where)
  validateRanges(data, { scale: BOARD_SCALE, count: BOARD_COUNT }, where)
  if (data.logo && data.logo !== BRAND) cleanImageSrc(data.logo, `${where}.logo`)
  validateColors(data.colors, BOARD_COLORS, `${where}.colors`)
}

/** Checks on a (partial) results data payload. */
function validateResultsData(data, where = 'data') {
  validateChoice(data.source, RESULTS_SOURCES, `${where}.source`)
  validateChoice(data.status, RESULTS_STATUS, `${where}.status`)
  validateChoice(data.language, RESULTS_LANGUAGES, `${where}.language`)
  validateTexts(data, ['event', 'list'], where)
  if (data.event && !RESULTS_EVENT_RE.test(data.event)) throw badRequest(`${where}.event: expected an ISU event id such as 2027_NED_0002`)
  if (data.list && !RESULTS_LIST_RE.test(data.list)) throw badRequest(`${where}.list: expected competition:<number> or standings:<name>`)
  validateRanges(data, { scale: RESULTS_SCALE, count: RESULTS_COUNT }, where)
  validateColors(data.colors, RESULTS_COLORS, `${where}.colors`)
  expectType(data.manual, 'object', `${where}.manual`)
  if (!data.manual) return
  validateTexts(data.manual, ['title', 'sub', 'label'], `${where}.manual`)
  expectType(data.manual.rows, 'object', `${where}.manual.rows`)
  for (const [n, row] of Object.entries(data.manual.rows || {})) {
    if (!/^([1-9]|10)$/.test(n)) throw badRequest(`${where}.manual.rows: expected rows 1 to ${RESULTS_COUNT.max}`)
    if (!isPlainObject(row)) throw badRequest(`${where}.manual.rows.${n}: expected an object`)
    validateTexts(row, ['name', 'country', 'value'], `${where}.manual.rows.${n}`)
  }
}

/** Background clips of a full screen graphic: WebM files in the project assets. */
function validateBackground(data, where) {
  for (const key of Object.keys(BACKGROUND_FIELDS)) {
    const src = data[key]
    if (src === undefined || src === '' || src === BRAND) continue
    if (typeof src !== 'string' || nodePath.basename(src) !== src || src.startsWith('.') || !VIDEO_FILE_RE.test(src)) {
      throw badRequest(`${where}.${key}: expected a .webm file name from the project assets`)
    }
  }
}

/** Checks on a (partial) title card data payload. */
function validateTitleCardData(data, where = 'data') {
  validateTexts(data, ['title', 'font'], where)
  expectType(data.uppercase, 'boolean', `${where}.uppercase`)
  validateRanges(data, { scale: TITLE_SCALE }, where)
  validateColors(data.colors, TITLE_COLORS, `${where}.colors`)
}

/** Checks on the card design in a (partial) stream countdown data payload. */
function validateCountdownData(data, where = 'data') {
  validateChoice(data.design, COUNTDOWN_DESIGNS, `${where}.design`)
  validateTexts(data, ['text', 'label'], where)
  validateRanges(data, { scale: COUNTDOWN_CARD_SCALE, lineMinutes: COUNTDOWN_LINE_MINUTES }, where)
  if (data.logo && data.logo !== BRAND) cleanImageSrc(data.logo, `${where}.logo`)
  validateColors(data.colors, COUNTDOWN_CARD_COLORS, `${where}.colors`)
}

/** Type-specific checks on a (partial) graphic.data payload. */
function validateGraphicData(type, data, path = 'data') {
  if (!isPlainObject(data)) return
  if (SCORE_TYPES.has(type)) {
    for (const key of ['homeScore', 'awayScore']) {
      const v = data[key]
      if (v === undefined) continue
      if (typeof v !== 'number' || !Number.isInteger(v) || v < 0 || v > 9999) {
        throw badRequest(`${path}.${key}: expected a non-negative integer`)
      }
    }
    expectType(data.clock, 'object', `${path}.clock`)
  }
  if (type === 'customTicker') expectType(data.messages, 'array', `${path}.messages`)
  if (type === 'lowerThirdShow') expectType(data.entries, 'array', `${path}.entries`)
  if (type === 'quizShow') expectType(data.questions, 'array', `${path}.questions`)
  if (type === 'image') validateImageData(data, path)
  if (type === 'motion') validateMotionData(data, path)
  if (type === 'lowerThirds') validateLowerThirdsData(data, path)
  if (type === 'infoBar') validateInfoBarData(data, path)
  if (type === 'upNext') validateUpNextData(data, path)
  if (type === 'programmeBoard') validateProgrammeBoardData(data, path)
  if (type === 'results') validateResultsData(data, path)
  if (type === 'titleCard') validateTitleCardData(data, path)
  if (FULL_SCREEN_TYPES.includes(type)) validateBackground(data, path)
  if (type === 'streamCountdown') validateCountdownData(data, path)
  if (type === 'f1Timing') {
    expectType(data.drivers, 'array', `${path}.drivers`)
    expectType(data.multiviewer, 'object', `${path}.multiviewer`)
    const host = data.multiviewer?.host
    if (host !== undefined) {
      if (typeof host !== 'string' || !isTrustedHostname(host.trim() || '127.0.0.1')) {
        throw badRequest(
          `${path}.multiviewer.host: must be localhost or a private-network address`
        )
      }
    }
  }
}

/**
 * Validate a PATCH body for one graphic. `id` and `type` are immutable
 * (sending the current value is fine, clients sometimes echo whole objects).
 */
export function validateGraphicPatch(existing, patch) {
  if (!isPlainObject(patch)) throw badRequest('Body must be a JSON object')
  assertSafeKeys(patch)
  if (patch.id !== undefined && patch.id !== existing.id) throw badRequest('id is immutable')
  if (patch.type !== undefined && patch.type !== existing.type) throw badRequest('type is immutable')
  for (const [key, kind] of Object.entries(GRAPHIC_FIELD_TYPES)) {
    expectType(patch[key], kind, key)
  }
  if (patch.data !== undefined) validateGraphicData(existing.type, patch.data)
}

/** Structural check of a complete graphic (stored or about to be stored). */
export function validateGraphic(graphic, path = 'graphic', { knownTypes = null, strictFields = true } = {}) {
  if (!isPlainObject(graphic)) throw badRequest(`${path}: expected an object`)
  if (typeof graphic.id !== 'string' || !graphic.id) throw badRequest(`${path}.id: expected a non-empty string`)
  if (typeof graphic.type !== 'string' || !graphic.type) {
    throw badRequest(`${path}.type: expected a non-empty string`)
  }
  if (knownTypes && !knownTypes.has(graphic.type)) {
    throw badRequest(`${path}.type: unknown widget type "${graphic.type}"`)
  }
  if (!strictFields) {
    expectType(graphic.data, 'object', `${path}.data`, { nullable: true })
    return
  }
  for (const [key, kind] of Object.entries(GRAPHIC_FIELD_TYPES)) {
    expectType(graphic[key], kind, `${path}.${key}`)
  }
}

const STATE_KEY_TYPES = {
  version: 'number',
  client: 'object',
  brandId: 'string',
  brand: 'object',
  settings: 'object',
  graphics: 'array',
  variables: 'object'
}
/** Runtime-only fields that clients may echo back; they are never stored. */
const META_KEYS = new Set(['projectId', 'projectName', 'customCssVersion', 'experimental', 'serverNow'])
/**
 * Managed through /api/data-sources (a linked file path or an allowed host
 * must not be settable by any client on the network), /api/programme and /api/groups only.
 * Ignored in a
 * PATCH /api/state body, so clients that echo the whole state keep working.
 */
const SERVER_MANAGED_KEYS = new Set(['dataSources', 'dataSettings', 'variableSource', 'sourceVariables', 'programme', 'groups'])

/**
 * Validate and normalise a PATCH /api/state body. Returns the patch that
 * should be merged. Unknown top-level keys are rejected.
 *
 * Compatibility: a top-level `colors` object (sent by the Companion
 * "Set primary color" action) is treated as `brand.colors`.
 */
export function normalizeStatePatch(body, { knownTypes } = {}) {
  if (!isPlainObject(body)) throw badRequest('Body must be a JSON object')
  assertSafeKeys(body)
  const patch = {}
  for (const [key, value] of Object.entries(body)) {
    if (META_KEYS.has(key) || SERVER_MANAGED_KEYS.has(key)) continue
    if (key === 'colors') {
      if (!isPlainObject(value)) throw badRequest('colors: expected object')
      patch.brand = { ...(patch.brand || {}), colors: { ...(patch.brand?.colors || {}), ...value } }
      continue
    }
    if (!Object.hasOwn(STATE_KEY_TYPES, key)) {
      throw badRequest(
        `Unknown state key "${key}". Allowed: ${Object.keys(STATE_KEY_TYPES).join(', ')}`
      )
    }
    expectType(value, STATE_KEY_TYPES[key], key, { nullable: key === 'brandId' })
    if (key === 'brand' && patch.brand) {
      patch.brand = deepMerge(patch.brand, value, 'brand')
    } else {
      patch[key] = value
    }
  }
  if (patch.variables) {
    const entries = Object.entries(patch.variables)
    if (entries.length > 500) throw badRequest('variables: at most 500')
    for (const [k, v] of entries) {
      if (!/^[A-Za-z0-9_.-]{1,80}$/.test(k)) throw badRequest(`variables: "${k.slice(0, 40)}" is not a valid name`)
      if (v !== null && typeof v === 'object') throw badRequest(`variables.${k}: expected text`)
      patch.variables[k] = String(v ?? '').slice(0, 2000)
    }
  }
  if (patch.brand?.files !== undefined) {
    expectType(patch.brand.files, 'object', 'brand.files')
    for (const [key, file] of Object.entries(patch.brand.files)) {
      if (!Object.hasOwn(BRAND_FILES, key)) throw badRequest(`brand.files: unknown file "${key}"`)
      if (file === '') continue
      const right = key.startsWith('background') ? VIDEO_FILE_RE : IMAGE_FILE_RE
      if (typeof file !== 'string' || nodePath.basename(file) !== file || file.startsWith('.') || !right.test(file)) {
        throw badRequest(`brand.files.${key}: expected a ${key.startsWith('background') ? '.webm' : 'picture'} file name from the project assets`)
      }
    }
  }
  for (const key of Object.keys(BRAND_COLORS)) expectType(patch.brand?.colors?.[key], 'string', `brand.colors.${key}`)
  if (patch.settings) {
    for (const k of ['canvasWidth', 'canvasHeight']) {
      const v = patch.settings[k]
      if (v !== undefined && !(typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= 16384)) {
        throw badRequest(`settings.${k}: expected a positive number`)
      }
    }
    for (const k of ['fontSize', 'padding']) {
      expectType(patch.settings[k], 'number', `settings.${k}`)
    }
  }
  if (patch.graphics) {
    const seen = new Set()
    patch.graphics.forEach((g, i) => {
      validateGraphic(g, `graphics[${i}]`, { knownTypes })
      if (seen.has(g.id)) throw badRequest(`graphics[${i}].id: duplicate id "${g.id}"`)
      seen.add(g.id)
      validateGraphicData(g.type, g.data, `graphics[${i}].data`)
    })
  }
  return patch
}

/**
 * Validate a full project.json document (on load, activate and import).
 * Lenient about content written by older/newer versions (unknown widget
 * types and extra keys pass through), strict about the shapes the server
 * itself depends on. Returns the (shallow-normalised) state or throws.
 */
export function validateProjectState(data) {
  if (!isPlainObject(data)) throw badRequest('project.json: expected a JSON object')
  const out = { ...data }
  if (out.graphics === undefined) out.graphics = []
  if (!Array.isArray(out.graphics)) throw badRequest('project.json: graphics must be an array')
  out.graphics.forEach((g, i) => validateGraphic(g, `graphics[${i}]`, { strictFields: false }))
  for (const key of ['client', 'brand', 'settings', 'variables', 'sourceVariables', 'dataSettings', 'programme']) {
    if (out[key] !== undefined && out[key] !== null && !isPlainObject(out[key])) {
      throw badRequest(`project.json: ${key} must be an object`)
    }
  }
  if (out.groups !== undefined && !Array.isArray(out.groups)) throw badRequest('project.json: groups must be an array')
  if (out.dataSources !== undefined && !Array.isArray(out.dataSources)) {
    throw badRequest('project.json: dataSources must be an array')
  }
  if (out.variableSource !== undefined && out.variableSource !== null && !isPlainObject(out.variableSource)) {
    throw badRequest('project.json: variableSource must be an object or null')
  }
  return out
}
