import { combineRgb } from '@companion-module/base'
import {
  DESK_SIDES,
  INFO_BAR_PANELS,
  SCORE_TYPES,
  deskSide,
  findGraphic,
  findGroup,
  graphicChoices,
  groupsOf,
  imageChoices,
  inPicture,
  infoBarPanel,
  isClockRunning,
  personChoices,
  programmeLate,
  questionChoices,
  speakerChoices,
  splitRef,
  tickerMessageChoices,
  tickerMessages,
} from './model.js'

export const COLORS = {
  white: combineRgb(255, 255, 255),
  black: combineRgb(0, 0, 0),
  onAir: combineRgb(220, 38, 38),
  solo: combineRgb(37, 99, 235),
  running: combineRgb(22, 163, 74),
  revealed: combineRgb(234, 179, 8),
  idle: combineRgb(30, 41, 59),
}

/** Ready, not on air. */
export const READY_STYLE = { color: COLORS.white, bgcolor: COLORS.solo }
/** Something needs a look: a hidden group, somebody else ready, running late. */
export const NOTICE_STYLE = { color: COLORS.black, bgcolor: COLORS.revealed }

/** Red "ON AIR" style used by every on-air feedback. */
export const ON_AIR_STYLE = { color: COLORS.white, bgcolor: COLORS.onAir }

function first(choices) {
  return choices[0]?.id ?? ''
}

function graphicOption(choices, label = 'Graphic') {
  return { type: 'dropdown', id: 'graphic', label, default: first(choices), choices }
}

export function getFeedbackDefinitions(self) {
  const state = self.state
  const allGraphics = graphicChoices(state)
  const scoreGraphics = graphicChoices(state, SCORE_TYPES, 'No match or hockey scoreboards in the active project')
  const quizzes = graphicChoices(state, ['quizShow'], 'No quizzes in the active project')
  const speakers = speakerChoices(state)
  const images = imageChoices(state)
  const desks = graphicChoices(state, ['lowerThirds'], 'No lower thirds (left and right) in the active project')
  const bars = graphicChoices(state, ['infoBar'], 'No info bars in the active project')
  const people = personChoices(state)
  const groups = groupsOf(state).map((g) => ({ id: g.id, label: g.name || g.id }))
  const personOptions = [
    { type: 'dropdown', id: 'person', label: 'Person', default: first(people), choices: people },
    { type: 'dropdown', id: 'side', label: 'Side', default: 'left', choices: DESK_SIDES },
  ]
  const questions = questionChoices(state)
  const tickerItems = tickerMessageChoices(state)
  const graphic = (id) => findGraphic(self.state, id)

  return {
    graphic_on_air: {
      type: 'boolean',
      name: 'Graphic on air (combined output)',
      description: 'True while the graphic is visible on the combined /render output (not while its group is hidden).',
      options: [graphicOption(allGraphics)],
      defaultStyle: ON_AIR_STYLE,
      callback: (fb) => inPicture(self.state, graphic(fb.options.graphic)),
    },

    graphic_solo_on_air: {
      type: 'boolean',
      name: 'Graphic on air (solo output)',
      description: 'True while the graphic is visible on its own /render?graphic=<id> output.',
      options: [graphicOption(allGraphics)],
      defaultStyle: ON_AIR_STYLE,
      callback: (fb) => Boolean(graphic(fb.options.graphic)?.soloVisible),
    },

    desk_side_on_air: {
      type: 'boolean',
      name: 'Lower thirds: side on air',
      options: [
        graphicOption(desks, 'Lower thirds'),
        {
          type: 'dropdown',
          id: 'side',
          label: 'Side',
          default: 'left',
          choices: [...DESK_SIDES, { id: 'both', label: 'Left + right' }],
        },
      ],
      defaultStyle: ON_AIR_STYLE,
      callback: (fb) => {
        const g = graphic(fb.options.graphic)
        const sides = fb.options.side === 'both' ? DESK_SIDES.map((s) => s.id) : [fb.options.side]
        return inPicture(self.state, g) && sides.every((side) => deskSide(g, side).onAir)
      },
    },

    desk_swap: {
      type: 'boolean',
      name: 'Lower thirds: somebody else is ready',
      description: 'True while a side is on air and another person is ready for it.',
      options: [
        graphicOption(desks, 'Lower thirds'),
        { type: 'dropdown', id: 'side', label: 'Side', default: 'left', choices: DESK_SIDES },
      ],
      defaultStyle: NOTICE_STYLE,
      callback: (fb) => deskSide(graphic(fb.options.graphic), fb.options.side).swap,
    },

    desk_person_ready: {
      type: 'boolean',
      name: 'Lower thirds: person ready',
      options: personOptions,
      defaultStyle: READY_STYLE,
      callback: (fb) => {
        const ref = splitRef(fb.options.person)
        return Boolean(ref) && deskSide(graphic(ref.graphicId), fb.options.side).ready?.id === ref.itemId
      },
    },

    desk_person_on_air: {
      type: 'boolean',
      name: 'Lower thirds: person on air',
      options: personOptions,
      defaultStyle: ON_AIR_STYLE,
      callback: (fb) => {
        const ref = splitRef(fb.options.person)
        const g = ref && graphic(ref.graphicId)
        return Boolean(g) && inPicture(self.state, g) && deskSide(g, fb.options.side).liveId === ref.itemId
      },
    },

    info_bar_panel: {
      type: 'boolean',
      name: 'Info bar: variant chosen',
      options: [
        graphicOption(bars, 'Info bar'),
        { type: 'dropdown', id: 'panel', label: 'Variant', default: 'none', choices: INFO_BAR_PANELS },
      ],
      defaultStyle: READY_STYLE,
      callback: (fb) => {
        const g = graphic(fb.options.graphic)
        return Boolean(g) && infoBarPanel(g) === fb.options.panel
      },
    },

    group_hidden: {
      type: 'boolean',
      name: 'Group hidden',
      options: [{ type: 'dropdown', id: 'group', label: 'Group', default: first(groups), choices: groups }],
      defaultStyle: NOTICE_STYLE,
      callback: (fb) => Boolean(findGroup(self.state, fb.options.group)?.hidden),
    },

    programme_late: {
      type: 'boolean',
      name: 'Programme: an item should have started',
      description: 'True up to half an hour after the start time, until the next item starts.',
      options: [],
      defaultStyle: NOTICE_STYLE,
      callback: () => Boolean(programmeLate(self.state, self.serverNow())),
    },

    clock_running: {
      type: 'boolean',
      name: 'Clock running (match + hockey)',
      options: [graphicOption(scoreGraphics, 'Scoreboard')],
      defaultStyle: { color: COLORS.white, bgcolor: COLORS.running },
      callback: (fb) => isClockRunning(graphic(fb.options.graphic)?.data?.clock),
    },

    lower_third_entry_active: {
      type: 'boolean',
      name: 'Lower thirds: speaker on air',
      description: 'True while this speaker is the active entry and the roster is on air.',
      options: [{ type: 'dropdown', id: 'speaker', label: 'Speaker', default: first(speakers), choices: speakers }],
      defaultStyle: ON_AIR_STYLE,
      callback: (fb) => {
        const ref = splitRef(fb.options.speaker)
        const g = ref && graphic(ref.graphicId)
        return Boolean(g?.visible && g.data?.activeEntryId === ref.itemId)
      },
    },

    image_active: {
      type: 'boolean',
      name: 'Image: image on air',
      description: 'True while this image is the active one and its widget is on air.',
      options: [{ type: 'dropdown', id: 'image', label: 'Image', default: first(images), choices: images }],
      defaultStyle: ON_AIR_STYLE,
      callback: (fb) => {
        const ref = splitRef(fb.options.image)
        const g = ref && graphic(ref.graphicId)
        return Boolean(g?.visible && g.data?.activeImageId === ref.itemId)
      },
    },

    quiz_question_active: {
      type: 'boolean',
      name: 'Quiz: question on air',
      options: [{ type: 'dropdown', id: 'question', label: 'Question', default: first(questions), choices: questions }],
      defaultStyle: ON_AIR_STYLE,
      callback: (fb) => {
        const ref = splitRef(fb.options.question)
        const g = ref && graphic(ref.graphicId)
        return Boolean(g?.visible && g.data?.activeQuestionId === ref.itemId)
      },
    },

    quiz_revealed: {
      type: 'boolean',
      name: 'Quiz: answer revealed',
      options: [graphicOption(quizzes, 'Quiz')],
      defaultStyle: { color: COLORS.black, bgcolor: COLORS.revealed },
      callback: (fb) => Boolean(graphic(fb.options.graphic)?.data?.revealed),
    },

    ticker_message_enabled: {
      type: 'boolean',
      name: 'Ticker: message enabled',
      options: [
        { type: 'dropdown', id: 'message', label: 'Message', default: first(tickerItems), choices: tickerItems },
      ],
      defaultStyle: { color: COLORS.white, bgcolor: COLORS.running },
      callback: (fb) => {
        const ref = splitRef(fb.options.message)
        const g = ref && graphic(ref.graphicId)
        return Boolean(g && tickerMessages(g.data).find((m) => m.id === ref.itemId)?.enabled)
      },
    },
  }
}
