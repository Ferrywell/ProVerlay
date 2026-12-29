import { groupedGraphics, groupsOf } from '/public/shared/groups.js'
import { clearButtonHtml, groupEyeHtml, groupRequest, hiddenByGroup, noteGroups, syncClearButton, takesOver, wireGroups } from '/public/shared/groups-client.js'
import { toggleGraphic, toggleGraphicSolo, patchGraphic } from '/public/shared/client.js'
import { detectClientDevice } from '/public/shared/device.js'
import { createTickerMessage, migrateTickerMessages, enabledTickerTexts } from '/public/shared/ticker-messages.js'
import { buildTickerBoardHtml } from '/public/shared/ticker-board.js'
import { mountCustomTicker, stopCustomTicker } from '/public/shared/ticker-engine.js'
import {
  renderUrl,
  isFullFrameBackground,
  layoutFromTickerImage,
  readImageDimensions
} from '/public/shared/canvas-layout.js'
import {
  fetchProjectFontAssets,
  injectBrandFontFace,
  injectProjectFontFaces,
  projectFontOptions,
  fillFontSelect
} from '/public/shared/project-fonts.js'
import { resolveLiveClock, penaltiesFeatureEnabled } from '/public/shared/match-utils.js'
import { applyServerTimeFromState } from '/public/shared/server-time.js'
import { clockOp, enqueue } from '/public/shared/operate-ui.js'
import { diffPatch, isEmptyPatch } from '/public/shared/patch-diff.js'
import { createFormSession, saveFormSession } from '/public/control/settings-form.js'
import { createImagePanel } from '/public/control/image-panel.js'
import { infoBarCard, infoBarVariantsHtml } from '/public/shared/operate-info-bar.js'
import { fillLogoSelect } from '/public/control/logo-select.js'
import { COUNTDOWN_CARD_COLORS, COUNTDOWN_CARD_SCALE, COUNTDOWN_LINE_MINUTES } from '/public/shared/countdown-card.js'
import { BOARD_COLORS } from '/public/shared/programme-board.js'
import { followResults } from '/public/shared/results-client.js'
import { TITLE_COLORS } from '/public/shared/full-screen.js'
import { RESULTS_COLORS } from '/public/shared/results.js'
import { UP_NEXT_COLORS } from '/public/shared/up-next.js'
import { createInfoBarPanel } from '/public/control/info-bar-panel.js'
import { createLowerThirdsPanel } from '/public/control/lower-thirds-panel.js'
import { DATA_LISTS } from '/public/shared/data-lists.js'
import { currentProgramme } from '/public/shared/programme-client.js'
import { createProgrammePanel, programmeStatus } from '/public/shared/programme-panel.js'
import { createMotionPanel } from '/public/control/motion-panel.js'
import { noteActiveProject } from '/public/shared/active-project.js'
import { resolveGraphicVariables, variableContext } from '/public/shared/variables.js'
import { wireRenderPreviewLinks } from '/public/shared/render-preview.js'
import {
  formatCountdown,
  msUntilTarget,
  countdownDigitHtml,
  countdownTargetFromDuration,
  countdownShouldTick
} from '/public/shared/countdown-utils.js'
import { operateCardHtml, refreshOperateCard, wireOperateRoot } from '/public/shared/operate-card.js'
import { resolveHockeyTypography } from '/public/shared/hockey-utils.js'
import { showToast, showErrorToast, withPending, copyTextWithFallback } from '/public/shared/toast.js'
import { sharedSocket, wireConnectionState } from '/public/shared/connection.js'
import { experimentalEnabled } from '/public/shared/experimental.js'
import {
  findOnAirOverlaps,
  onAirBadgeHtml,
  overlapWarningText,
  liveButtonClass,
  liveButtonLabel,
  syncLiveButton
} from '/public/shared/on-air.js'

const TYPE_LABELS = {
  matchScoreboard: 'Match score',
  customTicker: 'Ticker',
  streamCountdown: 'Stream countdown',
  lowerThird: 'Lower third',
  lowerThirdShow: 'Lower thirds',
  quizShow: 'Quiz',
  message: 'Message',
  f1Timing: 'F1 timing',
  hockeyScorebug: 'Hockey scorebug',
  image: 'Image',
  motion: 'Motion',
  infoBar: 'Info bar',
  upNext: 'Up next',
  programmeBoard: 'Programme board',
  results: 'Results',
  titleCard: 'Title card',
  lowerThirds: 'Lower thirds',
}

const COPY_ALL_RENDER_LABEL = 'Combined render URL'

const STANDALONE_LINK_ICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>`

const SOLO_TOGGLE_ICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="7"/></svg>`

// Decision A: iPadOS often reports as desktop UA — also gate by touch + width.
if (detectClientDevice() !== 'desktop') {
  window.location.replace('/show')
}

function wireGraphicsListActions() {
  if (!graphicsList || graphicsList.dataset.urlActionsWired === '1') return
  graphicsList.dataset.urlActionsWired = '1'

  graphicsList.addEventListener('click', async (event) => {
    const standaloneLink = event.target.closest('.overlay-standalone-link')
    if (standaloneLink) {
      event.stopPropagation()
      event.preventDefault()
      const graphicId = standaloneLink.closest('[data-graphic-id]')?.dataset.graphicId
      if (!graphicId) return
      const url = renderUrl(graphicId)
      // Over LAN http the clipboard API is often blocked: fall back to a
      // selectable URL field in a toast instead of window.prompt.
      const copied = await copyTextWithFallback(url, {
        successMessage: 'Solo Browser Source URL copied',
        fallbackMessage: 'Clipboard unavailable — copy the solo Browser Source URL:'
      })
      if (copied) {
        standaloneLink.classList.add('is-copied')
        setTimeout(() => standaloneLink.classList.remove('is-copied'), 1500)
      }
      return
    }

    const soloToggle = event.target.closest('.overlay-solo-toggle')
    if (!soloToggle) return
    event.stopPropagation()
    event.preventDefault()
    if (soloToggle.disabled) return
    const graphicId = soloToggle.closest('[data-graphic-id]')?.dataset.graphicId
    if (!graphicId) return
    const live = currentState?.graphics.find((g) => g.id === graphicId)
    const next = !Boolean(live?.soloVisible)
    soloToggle.disabled = true
    try {
      const updated = await toggleGraphicSolo(graphicId, next)
      applyState({
        ...currentState,
        graphics: currentState.graphics.map((g) =>
          g.id === graphicId ? { ...g, soloVisible: updated.soloVisible } : g
        )
      })
    } catch (err) {
      showErrorToast(`Could not change the solo source: ${err.message || 'request failed'}`)
      soloToggle.disabled = false
    }
  })
}

const graphicsList = document.getElementById('graphics-list')
const copyBtn = document.getElementById('copy-render-url')
const connectionStatus = document.getElementById('connection-status')
const projectSwitcher = document.getElementById('project-switcher')
const projectActivate = document.getElementById('project-activate')
const projectActiveName = document.getElementById('project-active-name')
const projectNew = document.getElementById('project-new')
const projectExport = document.getElementById('project-export')
const projectImport = document.getElementById('project-import')
const projectStatus = document.getElementById('project-status')
const networkUrls = document.getElementById('network-urls')
const widgetPanel = document.getElementById('widget-panel')
const widgetForm = document.getElementById('widget-form')
const clockStart = document.getElementById('clock-start')
const clockPause = document.getElementById('clock-pause')
const clockSync = document.getElementById('clock-sync')
const clockSecMinus = document.getElementById('clock-sec-minus')
const clockSecPlus = document.getElementById('clock-sec-plus')
const clockMinMinus = document.getElementById('clock-min-minus')
const clockMinPlus = document.getElementById('clock-min-plus')
const tickerPanel = document.getElementById('ticker-panel')
const tickerForm = document.getElementById('ticker-form')
const countdownPanel = document.getElementById('countdown-panel')
const countdownForm = document.getElementById('countdown-form')
const hockeyPanel = document.getElementById('hockey-panel')
const hockeyTypeForm = document.getElementById('hockey-type-form')
const countdownPreview = document.getElementById('countdown-preview')
const countdownPreviewTime = document.getElementById('countdown-preview-time')
const inspectorEmpty = document.getElementById('inspector-empty')
const inspectorEmptyText = document.getElementById('inspector-empty-text')
const widgetTypeAdd = document.getElementById('widget-type-add')
const widgetAdd = document.getElementById('widget-add')
const widgetRemove = document.getElementById('widget-remove')
const rosterPanel = document.getElementById('roster-panel')
const rosterList = document.getElementById('roster-list')
const rosterSearch = document.getElementById('roster-search')
const rosterAdd = document.getElementById('roster-add')
const rosterEntryForm = document.getElementById('roster-entry-form')
const rosterFormTitle = document.getElementById('roster-form-title')
const rosterEntryId = document.getElementById('roster-entry-id')
const rosterName = document.getElementById('roster-name')
const rosterTitle = document.getElementById('roster-title')
const rosterCompany = document.getElementById('roster-company')
const rosterCancel = document.getElementById('roster-cancel')
const rosterBackground = document.getElementById('roster-background')
const rosterSaveTemplate = document.getElementById('roster-save-template')
const quizPanel = document.getElementById('quiz-panel')
const quizList = document.getElementById('quiz-list')
const quizAdd = document.getElementById('quiz-add')
const quizReveal = document.getElementById('quiz-reveal')
const quizEntryForm = document.getElementById('quiz-entry-form')
const quizFormTitle = document.getElementById('quiz-form-title')
const quizEntryId = document.getElementById('quiz-entry-id')
const quizQuestionInput = document.getElementById('quiz-question')
const quizOptInputs = [0, 1, 2, 3].map((i) => document.getElementById(`quiz-opt-${i}`))
const quizCorrect = document.getElementById('quiz-correct')
const quizCancel = document.getElementById('quiz-cancel')
const transitionPanel = document.getElementById('transition-panel')
const imagePanelEl = document.getElementById('image-panel')
const infoBarPanelEl = document.getElementById('info-bar-panel')
const upNextPanelEl = document.getElementById('up-next-panel')
const programmeBoardPanelEl = document.getElementById('programme-board-panel')
const resultsPanelEl = document.getElementById('results-panel')
const titleCardPanelEl = document.getElementById('title-card-panel')
const lowerThirdsPanelEl = document.getElementById('lower-thirds-panel')
const motionPanelEl = document.getElementById('motion-panel')
const dataBindingNotice = document.getElementById('data-binding-notice')
const transitionIn = document.getElementById('transition-in')
const transitionOut = document.getElementById('transition-out')
const transitionDuration = document.getElementById('transition-duration')
const dashboardOperatePanel = document.getElementById('dashboard-operate-panel')
const dashboardOperateRoot = document.getElementById('dashboard-operate-root')
const operatePanelTitle = document.getElementById('operate-panel-title')
const sideStack = document.getElementById('side-stack')
const projectSetupDetails = document.getElementById('project-setup-details')
const configureGraphicId = () => new URLSearchParams(window.location.search).get('configure')

let currentState = null
let projects = []
let projectBusy = false
let selectedGraphicId = null
/** Selected instead of a widget: the programme, a list of its own in the right-hand panel. */
const PROGRAMME = 'programme:list'
/** Widgets that show the programme: it is right below their own controls. */
const PROGRAMME_TYPES = new Set(['upNext', 'programmeBoard'])
const programmeInspector = document.getElementById('programme-inspector')
const programmeOpen = document.getElementById('programme-open')
const operateDataLink = document.getElementById('operate-data-link')

function setProjectStatus(message, type = '') {
  if (!projectStatus) return
  projectStatus.textContent = message
  projectStatus.classList.remove('is-error', 'is-success')
  if (type) projectStatus.classList.add(type === 'error' ? 'is-error' : 'is-success')
}

function setProjectBusy(busy) {
  projectBusy = busy
  if (projectSwitcher) projectSwitcher.disabled = busy
  if (projectActivate) projectActivate.disabled = busy
  if (projectNew) projectNew.disabled = busy
  if (projectExport) projectExport.disabled = busy
}

function activeProjectId() {
  return currentState?.projectId || projects.find((p) => p.active)?.id || ''
}

// Selecteren in de dropdown wisselt NIET van project; dat gebeurt pas via de
// expliciete "Activate this project"-knop (veilig tijdens een live stream).
function syncProjectUI({ preserveSelection = true, activeId = activeProjectId() } = {}) {
  if (!projectSwitcher) return
  const active = projects.find((p) => p.id === activeId)
  if (projectActiveName) projectActiveName.textContent = active?.name || '—'
  const selectionPending =
    preserveSelection && projectSwitcher.value && projectSwitcher.value !== activeId
  if (!selectionPending && activeId) projectSwitcher.value = activeId
  if (projectActivate) {
    projectActivate.hidden = !projectSwitcher.value || projectSwitcher.value === activeId
  }
}

// Fill the project dropdown from `projects`. Keeps a pending (not yet
// activated) selection unless `select` asks for a specific project.
function renderProjectOptions({ select } = {}) {
  if (!projectSwitcher) return
  // The list's own flag wins: a projectsChanged can arrive before the
  // stateChanged that carries the new projectId.
  const activeId = projects.find((p) => p.active)?.id || activeProjectId()
  // A real pending choice differs from the project that was active when the
  // list was last drawn (not just from the new active one).
  const previousActive = projectSwitcher.dataset.activeId || ''
  const pending = projectSwitcher.value !== previousActive ? projectSwitcher.value : ''
  projectSwitcher.dataset.activeId = activeId
  projectSwitcher.innerHTML = projects
    .map((p) => {
      const isActive = p.id === activeId
      return `<option value="${escapeHtml(p.id)}">${escapeHtml(p.name)}${isActive ? ' — active' : ''}</option>`
    })
    .join('')
  if (!projects.length) {
    projectSwitcher.innerHTML = '<option value="">No projects</option>'
  }
  if (select && projects.some((p) => p.id === select)) {
    projectSwitcher.value = select
  } else if (pending && pending !== activeId && projects.some((p) => p.id === pending)) {
    projectSwitcher.value = pending
  } else if (activeId) {
    projectSwitcher.value = activeId
  }
  syncProjectUI({ activeId })
}

async function loadProjects({ select } = {}) {
  if (!projectSwitcher) return
  setProjectBusy(true)
  setProjectStatus('Loading projects…')
  try {
    const res = await fetch('/api/projects')
    if (!res.ok) throw new Error('Could not load projects')
    projects = await res.json()
    renderProjectOptions({ select })
    setProjectStatus('')
  } catch (err) {
    setProjectStatus(err.message || 'Failed to load projects', 'error')
  } finally {
    setProjectBusy(false)
  }
}

projectSwitcher?.addEventListener('change', () => {
  syncProjectUI()
  const activeId = activeProjectId()
  if (projectSwitcher.value && projectSwitcher.value !== activeId) {
    const name = projects.find((p) => p.id === projectSwitcher.value)?.name || projectSwitcher.value
    setProjectStatus(`"${name}" selected — click Activate to switch`)
  } else {
    setProjectStatus('')
  }
})

projectActivate?.addEventListener('click', async () => {
  const id = projectSwitcher?.value
  if (!id || projectBusy || id === activeProjectId()) return
  setProjectBusy(true)
  setProjectStatus('Switching project…')
  try {
    const res = await fetch(`/api/projects/${id}/activate`, { method: 'POST' })
    if (!res.ok) throw new Error('Failed to switch project')
    await loadProjects()
    setProjectStatus('Project activated', 'success')
    setTimeout(() => setProjectStatus(''), 2000)
  } catch (err) {
    setProjectStatus(err.message || 'Failed to switch project', 'error')
    await loadProjects()
  } finally {
    setProjectBusy(false)
  }
})

projectNew?.addEventListener('click', async () => {
  const clientName = await promptName({
    title: 'New project',
    label: 'Client name',
    defaultValue: 'New client'
  })
  if (!clientName) return
  setProjectBusy(true)
  setProjectStatus('Creating project…')
  try {
    const res = await fetch('/api/projects', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: clientName.trim(), clientName: clientName.trim() })
    })
    if (!res.ok) throw new Error('Failed to create project')
    const created = await res.json()
    await loadProjects({ select: created.id })
    setProjectStatus('Project created — click Activate to start working in it', 'success')
  } catch (err) {
    setProjectStatus(err.message || 'Failed to create project', 'error')
  } finally {
    setProjectBusy(false)
  }
})

projectExport?.addEventListener('click', async () => {
  setProjectBusy(true)
  setProjectStatus('Starting export…')
  try {
    const res = await fetch('/api/projects/active/export')
    if (!res.ok) throw new Error('Export failed')
    const blob = await res.blob()
    const disposition = res.headers.get('Content-Disposition') || ''
    const match = disposition.match(/filename="?([^";]+)"?/)
    const active = projects.find((p) => p.active) || projects.find((p) => p.id === currentState?.projectId)
    const fallback = `${(active?.name || 'project').replace(/\s+/g, '-').toLowerCase()}.proverlay`
    const filename = match?.[1] || fallback
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = filename
    link.click()
    URL.revokeObjectURL(url)
    // The browser/app now asks where to save; the user may still cancel.
    setProjectStatus('Export ready — choose where to save it', 'success')
    setTimeout(() => setProjectStatus(''), 4000)
  } catch (err) {
    setProjectStatus(err.message || 'Export failed', 'error')
  } finally {
    setProjectBusy(false)
  }
})

projectImport?.addEventListener('change', async () => {
  const file = projectImport.files?.[0]
  if (!file) return
  setProjectBusy(true)
  setProjectStatus('Importing…')
  try {
    const body = new FormData()
    body.append('file', file)
    const res = await fetch('/api/projects/import', { method: 'POST', body })
    if (!res.ok) {
      const err = await res.json().catch(() => ({}))
      throw new Error(err.error || 'Import failed')
    }
    const imported = await res.json()
    await loadProjects({ select: imported.id })
    setProjectStatus('Import complete — click Activate to start working in it', 'success')
  } catch (err) {
    setProjectStatus(err.message || 'Import failed', 'error')
  } finally {
    projectImport.value = ''
    setProjectBusy(false)
  }
})

function getSelectedGraphic() {
  return (currentState?.graphics || []).find((g) => g.id === selectedGraphicId) || null
}

/** `operate`: also leave the settings of this widget. */
function selectGraphic(id, { operate = false } = {}) {
  selectedGraphicId = id
  if (sideStack) sideStack.scrollTop = 0
  const params = new URLSearchParams(window.location.search)
  if (params.get('configure') && (operate || params.get('configure') !== id)) {
    params.delete('configure')
    const qs = params.toString()
    window.history.replaceState(null, '', qs ? `${window.location.pathname}?${qs}` : window.location.pathname)
  }
  renderGraphics()
  refreshInspector()
  // One column (narrow window): the controls are below the list
  if (sideStack && sideStack.getBoundingClientRect().top > window.innerHeight * 0.7) sideStack.scrollIntoView({ block: 'start', behavior: 'smooth' })
}

function hideAllInspectorPanels() {
  stopCustomTicker(TICKER_PREVIEW_ID)
  if (widgetPanel) widgetPanel.hidden = true
  if (tickerPanel) tickerPanel.hidden = true
  if (countdownPanel) countdownPanel.hidden = true
  if (hockeyPanel) hockeyPanel.hidden = true
  if (rosterPanel) rosterPanel.hidden = true
  if (quizPanel) quizPanel.hidden = true
  if (transitionPanel) transitionPanel.hidden = true
  if (imagePanelEl) imagePanelEl.hidden = true
  if (motionPanelEl) motionPanelEl.hidden = true
  if (infoBarPanelEl) infoBarPanelEl.hidden = true
  if (upNextPanelEl) upNextPanelEl.hidden = true
  if (programmeBoardPanelEl) programmeBoardPanelEl.hidden = true
  if (resultsPanelEl) resultsPanelEl.hidden = true
  if (titleCardPanelEl) titleCardPanelEl.hidden = true
  lowerThirdsPanelEl.hidden = true
  programmeInspector.hidden = true
  if (dataBindingNotice) dataBindingNotice.hidden = true
  if (dashboardOperatePanel) dashboardOperatePanel.hidden = true
}

function editSettingsUrl(graphic) {
  return `/control?configure=${encodeURIComponent(graphic.id)}`
}

/** PNG design editor for a widget; linked from its Edit settings panel. */
function designEditorUrl(graphic) {
  return `/editor?graphic=${encodeURIComponent(graphic.id)}`
}

function pointDesignEditorLinks(panel, graphic) {
  for (const link of panel.querySelectorAll('[data-design-editor]')) link.href = designEditorUrl(graphic)
}

function isConfigureMode(graphic) {
  return Boolean(graphic && configureGraphicId() === graphic.id)
}

function getGraphicById(id) {
  return (currentState?.graphics || []).find((g) => g.id === id) || null
}

/** Graphic whose Edit settings panel is open (null when none). */
let settingsGraphicId = null

/** Forget every open Edit settings form (another widget selected / operate mode). */
function closeSettingsSessions() {
  settingsGraphicId = null
  for (const session of settingsSessions()) session.close()
}

function showSettingsInspector(graphic) {
  if (inspectorEmpty) inspectorEmpty.hidden = true
  // This runs on every state broadcast: only reset sub-forms when the panel
  // opens for another widget, so a person/question being edited stays open.
  const opening = settingsGraphicId !== graphic.id
  if (opening) closeSettingsSessions()
  settingsGraphicId = graphic.id
  showDataBindingNotice(graphic)
  if (graphic.type === 'matchScoreboard') {
    if (widgetPanel) {
      widgetPanel.hidden = false
      pointDesignEditorLinks(widgetPanel, graphic)
      matchSession.sync(graphic)
    }
  } else if (graphic.type === 'customTicker') {
    if (tickerPanel) {
      tickerPanel.hidden = false
      tickerSession.sync(graphic)
    }
  } else if (graphic.type === 'streamCountdown') {
    if (countdownPanel) {
      countdownPanel.hidden = false
      if (opening) fillLogoSelect(countdownForm.logo, currentState?.projectId || 'blank', graphic.data?.logo, { brand: true })
      countdownSession.sync(graphic)
    }
  } else if (graphic.type === 'lowerThirdShow') {
    if (opening) closeRosterForm()
    if (rosterPanel) {
      rosterPanel.hidden = false
      pointDesignEditorLinks(rosterPanel, graphic)
      fillRosterPanel(graphic)
      rosterTemplateSession.sync(graphic)
    }
  } else if (graphic.type === 'quizShow') {
    if (opening) closeQuizForm()
    if (quizPanel) {
      quizPanel.hidden = false
      fillQuizPanel(graphic)
    }
  } else if (graphic.type === 'hockeyScorebug') {
    if (hockeyPanel) {
      hockeyPanel.hidden = false
      hockeySession.sync(graphic)
    }
  } else if (graphic.type === 'image') {
    if (imagePanelEl) {
      imagePanelEl.hidden = false
      imagePanel.sync(graphic)
    }
  } else if (graphic.type === 'infoBar') {
    if (infoBarPanelEl) {
      infoBarPanelEl.hidden = false
      infoBarPanel.sync(graphic)
    }
  } else if (graphic.type === 'upNext') {
    if (upNextPanelEl) {
      upNextPanelEl.hidden = false
      upNextPanel.sync(graphic)
    }
  } else if (graphic.type === 'lowerThirds') {
    lowerThirdsPanelEl.hidden = false
    lowerThirdsPanel.sync(graphic)
  } else if (graphic.type === 'titleCard') {
    if (titleCardPanelEl) {
      titleCardPanelEl.hidden = false
      titleCardPanel.sync(graphic)
    }
  } else if (graphic.type === 'results') {
    if (resultsPanelEl) {
      resultsPanelEl.hidden = false
      resultsPanel.sync(graphic)
    }
  } else if (graphic.type === 'programmeBoard') {
    if (programmeBoardPanelEl) {
      programmeBoardPanelEl.hidden = false
      programmeBoardPanel.sync(graphic)
    }
  } else if (graphic.type === 'motion') {
    if (motionPanelEl) {
      motionPanelEl.hidden = false
      motionPanel.sync(graphic)
    }
  }
  if (transitionPanel) {
    transitionPanel.hidden = false
    transitionSession.sync(graphic)
  }
}

/** A list filled from a data source is edited in the source, not here: say so above the panel. */
function showDataBindingNotice(graphic) {
  if (!dataBindingNotice) return
  const binding = graphic.data?.dataBinding
  if (!binding) {
    dataBindingNotice.hidden = true
    return
  }
  const source = (currentState?.dataSources || []).find((s) => s.id === binding.sourceId)
  dataBindingNotice.innerHTML = `This list is filled from the data source <strong>${escapeHtml(source?.name || binding.sourceId)}</strong>. Edit the rows there; changes here are replaced on the next update. <a href="/data#source-${encodeURIComponent(binding.sourceId)}">Open Data</a>`
  dataBindingNotice.hidden = false
}

function showOperateInspector(graphic) {
  if (inspectorEmpty) inspectorEmpty.hidden = true
  if (dashboardOperatePanel) dashboardOperatePanel.hidden = false
  if (operatePanelTitle) operatePanelTitle.textContent = graphic.name || 'Live controls'

  if (!dashboardOperateRoot) return

  wireOperateRoot(dashboardOperateRoot, getGraphicById, { onWentLive: warnIfOverlapping })
  let card = dashboardOperateRoot.firstElementChild
  if (card?.dataset.graphicId !== graphic.id || card.dataset.type !== graphic.type) {
    // The panel heading already shows the widget name.
    dashboardOperateRoot.innerHTML = operateCardHtml(graphic, { showTitle: false })
    card = dashboardOperateRoot.firstElementChild
  }
  refreshOperateCard(card, graphic)
  document.getElementById('operate-own-window').href = `/operate/${encodeURIComponent(graphic.id)}`
  operateDataLink.hidden = !Object.hasOwn(DATA_LISTS, graphic.type)
  operateDataLink.href = `/data#list-${encodeURIComponent(graphic.id)}`
}

function fillTransitionPanel(graphic) {
  if (!transitionPanel || !graphic) return
  const t = graphic.transition || {}
  if (transitionIn) transitionIn.value = t.in || 'auto'
  if (transitionOut) transitionOut.value = t.out || 'auto'
  if (transitionDuration) transitionDuration.value = t.duration ?? 450
}

function transitionPayload(v) {
  return {
    transition: {
      in: v['transition-in'] || 'auto',
      out: v['transition-out'] || 'auto',
      duration: Math.min(3000, Math.max(100, Number(v['transition-duration']) || 450))
    }
  }
}

async function saveTransition() {
  await saveFormSession(transitionSession, transitionSession.graphicId, {
    successMessage: 'Transition saved',
    emptyMessage: ''
  })
}

function quizGraphic() {
  const selected = getSelectedGraphic()
  if (selected?.type === 'quizShow') return selected
  return (currentState?.graphics || []).find((g) => g.type === 'quizShow')
}

function openQuizForm(question = null) {
  if (!quizEntryForm) return
  quizEntryForm.hidden = false
  if (quizFormTitle) quizFormTitle.textContent = question ? 'Edit question' : 'Add question'
  if (quizEntryId) quizEntryId.value = question?.id || ''
  if (quizQuestionInput) quizQuestionInput.value = question?.question || ''
  quizOptInputs.forEach((input, i) => {
    if (input) input.value = question?.options?.[i] || ''
  })
  if (quizCorrect) quizCorrect.value = String(question?.correct ?? 0)
  quizQuestionInput?.focus()
}

function closeQuizForm() {
  if (quizEntryForm) quizEntryForm.hidden = true
  if (quizEntryId) quizEntryId.value = ''
}

function fillQuizPanel(graphic = quizGraphic()) {
  if (!quizList || !graphic) return
  const questions = graphic.data?.questions || []
  const activeId = graphic.data?.activeQuestionId

  if (quizReveal) {
    quizReveal.disabled = !graphic.visible || !activeId
    quizReveal.textContent = graphic.data?.revealed ? 'Hide answer' : 'Reveal answer'
  }

  if (!questions.length) {
    quizList.innerHTML = '<li class="inspector-empty-state">No questions yet. Click “Add question”.</li>'
    return
  }

  quizList.innerHTML = questions
    .map((q) => {
      const isActive = graphic.visible && activeId === q.id
      const letters = ['A', 'B', 'C', 'D']
      const meta = `Correct: ${letters[q.correct] || 'A'} · ${(q.options || []).filter((o) => String(o).trim()).length} answers`
      return `
        <li class="roster-item${isActive ? ' is-active' : ''}" data-entry-id="${q.id}">
          <button type="button" class="roster-item__body" data-quiz-show="${q.id}">
            <span class="roster-item__name">${escapeHtml(q.question)}</span>
            <span class="roster-item__meta">${escapeHtml(meta)}</span>
          </button>
          <div class="roster-item__actions">
            <button type="button" class="button button--secondary" data-quiz-edit="${q.id}" title="Edit">✎</button>
            <button type="button" class="button button--secondary" data-quiz-delete="${q.id}" title="Delete">×</button>
          </div>
        </li>
      `
    })
    .join('')
}

function rosterGraphic() {
  const selected = getSelectedGraphic()
  if (selected?.type === 'lowerThirdShow') return selected
  return (currentState?.graphics || []).find((g) => g.type === 'lowerThirdShow')
}

function rosterFilter(entries = []) {
  const q = rosterSearch?.value?.trim().toLowerCase() || ''
  if (!q) return entries
  return entries.filter((entry) => {
    const hay = `${entry.name} ${entry.title || ''} ${entry.company || ''} ${(entry.keywords || []).join(' ')}`.toLowerCase()
    return hay.includes(q)
  })
}

/** Fields of the person being edited, as opened (to PATCH only what changed). */
let rosterFormBase = null

function openRosterForm(entry = null) {
  if (!rosterEntryForm) return
  rosterFormBase = entry
    ? { name: entry.name || '', title: entry.title || '', company: entry.company || '' }
    : null
  rosterEntryForm.hidden = false
  if (rosterFormTitle) rosterFormTitle.textContent = entry ? 'Edit person' : 'Add person'
  if (rosterEntryId) rosterEntryId.value = entry?.id || ''
  if (rosterName) rosterName.value = entry?.name || ''
  if (rosterTitle) rosterTitle.value = entry?.title || ''
  if (rosterCompany) rosterCompany.value = entry?.company || ''
  rosterName?.focus()
}

function closeRosterForm() {
  if (rosterEntryForm) rosterEntryForm.hidden = true
  if (rosterEntryId) rosterEntryId.value = ''
}

function fillRosterPanel(graphic = rosterGraphic()) {
  if (!rosterList || !graphic) return
  const entries = rosterFilter(graphic.data?.entries || [])
  const activeId = graphic.data?.activeEntryId

  if (!entries.length) {
    rosterList.innerHTML = '<li class="inspector-empty-state">No people yet. Click Add.</li>'
    return
  }

  rosterList.innerHTML = entries
    .map((entry) => {
      const isActive = graphic.visible && activeId === entry.id
      const meta = [entry.title, entry.company].filter(Boolean).join(' · ')
      return `
        <li class="roster-item${isActive ? ' is-active' : ''}" data-entry-id="${entry.id}">
          <button type="button" class="roster-item__body" data-roster-show="${entry.id}">
            <span class="roster-item__name">${escapeHtml(entry.name)}</span>
            ${meta ? `<span class="roster-item__meta">${escapeHtml(meta)}</span>` : ''}
          </button>
          <div class="roster-item__actions">
            <button type="button" class="button button--secondary" data-roster-edit="${entry.id}" title="Edit">✎</button>
            <button type="button" class="button button--secondary" data-roster-delete="${entry.id}" title="Delete">×</button>
          </div>
        </li>
      `
    })
    .join('')
}

function escapeHtml(value = '') {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

function updateSidePanelFocus(mode) {
  sideStack?.classList.toggle('is-operate-focus', mode === 'operate')
  if (projectSetupDetails && mode === 'operate') projectSetupDetails.open = false
}

function refreshInspector() {
  hideAllInspectorPanels()
  const graphic = getSelectedGraphic()
  if (widgetRemove) widgetRemove.disabled = !graphic
  programmeOpen.setAttribute('aria-pressed', String(selectedGraphicId === PROGRAMME))

  if (selectedGraphicId === PROGRAMME) {
    closeSettingsSessions()
    updateSidePanelFocus('operate')
    if (inspectorEmpty) inspectorEmpty.hidden = true
    if (dashboardOperatePanel) dashboardOperatePanel.hidden = true
    programmeInspector.hidden = false
    return
  }

  if (!graphic) {
    closeSettingsSessions()
    updateSidePanelFocus('empty')
    if (inspectorEmpty) inspectorEmpty.hidden = false
    if (inspectorEmptyText) {
      inspectorEmptyText.textContent = currentState?.graphics?.length
        ? 'Select an overlay to operate it during the show.'
        : 'Live controls appear here once you add a widget.'
    }
    return
  }

  if (isConfigureMode(graphic)) {
    updateSidePanelFocus('configure')
    showSettingsInspector(graphic)
    return
  }

  closeSettingsSessions()
  updateSidePanelFocus('operate')
  showOperateInspector(graphic)
  programmeInspector.hidden = !PROGRAMME_TYPES.has(graphic.type)
}

function renderEmptyGraphics() {
  graphicsList.innerHTML = `
    <section class="empty-state overlay-empty">
      <p class="empty-state__title">No widgets yet — add your first graphic</p>
      <p>Pick a widget type above and choose <strong>Add widget</strong>, or turn a PNG design into a widget with <strong>Create from design</strong>.</p>
      <div class="action-group">
        <button type="button" class="button button--primary" data-empty-add>Add widget</button>
        <a class="button button--secondary" href="/compose">Create from design</a>
      </div>
    </section>`
  graphicsList.querySelector('[data-empty-add]')?.addEventListener('click', () => widgetAdd?.click())
}

/** Non-blocking warning when a graphic goes on air on top of another on-air graphic. */
function warnIfOverlapping(graphic) {
  if (!graphic) return
  const others = (currentState?.graphics || []).filter((g) => g.id !== graphic.id)
  const overlaps = findOnAirOverlaps(graphic, others)
  if (overlaps.length) {
    showToast(overlapWarningText(graphic, overlaps), { type: 'warning', duration: 8000 })
  }
}

async function setGraphicOnAir(graphic, button) {
  const next = !graphic.visible
  const updated = await withPending(button, () => toggleGraphic(graphic.id, next))
  if (!updated) return
  if (button?.isConnected) syncLiveButton(button, updated.visible)
  if (updated.visible) warnIfOverlapping({ ...graphic, ...updated })
}

/* ------------------------------------------------- groups and order */

const GRIP = '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><circle cx="9" cy="6" r="1.6"/><circle cx="15" cy="6" r="1.6"/><circle cx="9" cy="12" r="1.6"/><circle cx="15" cy="12" r="1.6"/><circle cx="9" cy="18" r="1.6"/><circle cx="15" cy="18" r="1.6"/></svg>'
let draggedId = null
let openGroupMenu = null

const moveWidget = (id, group, before) => groupRequest('POST', `/graphics/${encodeURIComponent(id)}/move`, { group, before })

function groupHeadHtml(group, graphics) {
  if (!group) return `<h3>Widgets</h3>${graphics.length ? '' : '<p class="hint">Drag a widget here to take it out of its group.</p>'}`
  return `<h3>${escapeHtml(group.name)}</h3>
    ${group.keep ? '<span class="group-head__note">stays on after Clear</span>' : ''}
    ${graphics.length ? groupEyeHtml(group) : ''}
    <details class="group-menu"${openGroupMenu === group.id ? ' open' : ''}>
      <summary class="button button--ghost" aria-label="Options for ${escapeHtml(group.name)}">Options</summary>
      <div class="group-menu__items">
        <button type="button" class="button button--ghost" data-group-do="keep">${group.keep ? 'Clear takes this group off too' : 'Stays on after Clear'}</button>
        <button type="button" class="button button--ghost" data-group-do="rename">Rename</button>
        <button type="button" class="button button--ghost" data-group-do="remove">Remove group (keeps the widgets)</button>
      </div>
    </details>
    ${graphics.length ? '' : '<p class="hint">Drag widgets here.</p>'}`
}

/** One step up or down with the arrow keys, also into the next group. */
function stepWidget(id, down) {
  const sections = groupedGraphics(currentState)
  const s = sections.findIndex((section) => section.graphics.some((g) => g.id === id))
  const { group, graphics } = sections[s]
  const i = graphics.findIndex((g) => g.id === id)
  if (down && i < graphics.length - 1) return moveWidget(id, group?.id || '', graphics[i + 2]?.id ?? null)
  if (!down && i > 0) return moveWidget(id, group?.id || '', graphics[i - 1].id)
  const next = sections[s + (down ? 1 : -1)]
  if (next) return moveWidget(id, next.group?.id || '', down ? (next.graphics[0]?.id ?? null) : null)
}

function wireGroupList() {
  const section = (event) => event.target.closest('[data-group]')
  const cardAt = (event) => event.target.closest('.overlay-card[data-graphic-id]')
  const unmark = () => graphicsList.querySelectorAll('.is-drop').forEach((el) => el.classList.remove('is-drop'))
  graphicsList.addEventListener('dragstart', (event) => {
    const grip = event.target.closest('[data-grip]')
    if (!grip) return
    draggedId = grip.dataset.grip
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData('text/plain', draggedId)
    event.dataTransfer.setDragImage(grip.closest('.overlay-card'), 20, 20)
  })
  graphicsList.addEventListener('dragover', (event) => {
    if (!draggedId || !section(event)) return
    event.preventDefault()
    unmark()
    ;(cardAt(event) || section(event).querySelector('.group-head')).classList.add('is-drop')
  })
  graphicsList.addEventListener('drop', async (event) => {
    if (!draggedId || !section(event)) return
    event.preventDefault()
    const [id, before] = [draggedId, cardAt(event)?.dataset.graphicId]
    // On a card: in front of it. On a heading: at the start; elsewhere in the group: at the end.
    const first = event.target.closest('.group-head') && [...section(event).querySelectorAll('.overlay-card')].find((c) => c.dataset.graphicId !== id)?.dataset.graphicId
    if (before !== id) await moveWidget(id, section(event).dataset.group, before ?? (first || null))
  })
  graphicsList.addEventListener('dragend', () => {
    draggedId = null
    renderGraphics()
  })
  graphicsList.addEventListener('keydown', async (event) => {
    const grip = event.target.closest('[data-grip]')
    if (!grip || !['ArrowUp', 'ArrowDown'].includes(event.key)) return
    event.preventDefault()
    const id = grip.dataset.grip
    await stepWidget(id, event.key === 'ArrowDown')
    graphicsList.querySelector(`[data-grip="${CSS.escape(id)}"]`)?.focus()
  })
  graphicsList.addEventListener('click', async (event) => {
    if (event.target.closest('[data-group-add]')) {
      const name = await promptName({ title: 'New group', label: 'Name' })
      if (name) await groupRequest('POST', '/groups', { name })
      return
    }
    const action = event.target.closest('[data-group-do]')?.dataset.groupDo
    const group = action && groupsOf(currentState).find((item) => item.id === section(event).dataset.group)
    if (!group) return
    openGroupMenu = null
    const url = `/groups/${encodeURIComponent(group.id)}`
    if (action === 'keep') await groupRequest('PATCH', url, { keep: !group.keep })
    if (action === 'remove') await groupRequest('DELETE', url)
    if (action === 'rename') {
      const name = await promptName({ title: 'Rename group', label: 'Name', defaultValue: group.name })
      if (name) await groupRequest('PATCH', url, { name })
    }
  })
  graphicsList.addEventListener('toggle', (event) => {
    if (!event.target.matches('.group-menu') || !event.target.isConnected) return
    const id = section(event).dataset.group
    if (event.target.open) openGroupMenu = id
    else if (openGroupMenu === id) openGroupMenu = null
  }, true)
  wireGroups(graphicsList)
}
wireGroupList()

const clearSlot = document.getElementById('clear-slot')
clearSlot.innerHTML = clearButtonHtml()
wireGroups(clearSlot)

function renderGraphics() {
  if (draggedId) return // the list stays put while a widget is being dragged
  syncClearButton(clearSlot)
  const focused = document.activeElement?.dataset?.grip
  graphicsList.innerHTML = ''
  if (!currentState.graphics.length) {
    renderEmptyGraphics()
    return
  }
  for (const { group, graphics } of groupedGraphics(currentState)) {
    const box = document.createElement('section')
    box.className = `group-box${group?.hidden ? ' is-hidden' : ''}`
    box.dataset.group = group?.id || ''
    box.innerHTML = `<header class="group-head">${groupHeadHtml(group, graphics)}</header>`
    for (const graphic of graphics) box.append(overlayCard(graphic))
    graphicsList.append(box)
  }
  graphicsList.insertAdjacentHTML('beforeend', '<button type="button" class="button button--ghost group-add" data-group-add>New group</button>')
  if (focused) graphicsList.querySelector(`[data-grip="${CSS.escape(focused)}"]`)?.focus()
}

function overlayCard(graphic) {
  const card = document.createElement('article')
  const isSelected = selectedGraphicId === graphic.id
  card.className = `overlay-card${graphic.visible ? ' is-live' : ''}${graphic.soloVisible ? ' is-solo-live' : ''}${isSelected ? ' is-selected' : ''}`
  card.dataset.graphicId = graphic.id

  const name = escapeHtml(graphic.name || graphic.id)
  const typeLabel = escapeHtml(TYPE_LABELS[graphic.type] || graphic.type)

  // The card body is a plain container: selection happens through a real
  // <button>, and the URL / solo controls are sibling buttons (no nesting).
  const body = document.createElement('div')
  body.className = 'overlay-card-body'
  body.innerHTML = `
    <div class="overlay-card__meta">
      <button type="button" class="overlay-card__grip" draggable="true" data-grip="${escapeHtml(graphic.id)}" title="Drag to move, or use the arrow keys" aria-label="Move ${name}: use the arrow keys">${GRIP}</button>
      <button type="button" class="overlay-card__select" aria-pressed="${isSelected}" title="Show live controls for ${name}">
        <span class="pill pill--type pill--type-${graphic.type}">${typeLabel}</span>
        <span class="overlay-name">${name}</span>
      </button>
      <div class="overlay-card__url-actions">
        <button type="button" class="overlay-standalone-link" title="Copy solo Browser Source URL (separate OBS/vMix layer)" aria-label="Copy solo Browser Source URL for ${name}">
          ${STANDALONE_LINK_ICON}
        </button>
        <button type="button" class="overlay-solo-toggle${graphic.soloVisible ? ' is-live' : ''}" title="${graphic.soloVisible ? 'Hide from its solo Browser Source' : 'Show on its solo Browser Source'}" aria-label="Solo Browser Source for ${name}" aria-pressed="${Boolean(graphic.soloVisible)}">
          ${SOLO_TOGGLE_ICON}
        </button>
      </div>
      <div class="overlay-card__badges">
        ${graphic.visible ? onAirBadgeHtml(true, { hidden: hiddenByGroup(graphic) }) : ''}
        ${graphic.soloVisible ? '<span class="pill pill--solo" title="Visible on its solo ?graphic= Browser Source">Solo source</span>' : ''}
      </div>
    </div>
  `
  body.addEventListener('click', (event) => {
    if (event.target.closest('.overlay-standalone-link, .overlay-solo-toggle, .overlay-card__grip')) return
    selectGraphic(graphic.id)
  })

  const footer = document.createElement('div')
  footer.className = 'overlay-card__footer'

  const actions = document.createElement('div')
  actions.className = 'overlay-actions action-group'

  const opLink = document.createElement('button')
  opLink.type = 'button'
  opLink.className = 'button button--ghost'
  opLink.addEventListener('click', () => selectGraphic(graphic.id, { operate: true }))
  opLink.textContent = 'Operate'
  actions.appendChild(opLink)

  const editLink = document.createElement('a')
  editLink.className = 'button button--ghost'
  editLink.href = editSettingsUrl(graphic)
  editLink.textContent = 'Edit settings'
  actions.appendChild(editLink)

  const liveWrap = document.createElement('div')
  liveWrap.className = 'overlay-card__live'

  const button = document.createElement('button')
  button.className = `button ${liveButtonClass(graphic.visible)}`
  button.type = 'button'
  button.textContent = liveButtonLabel(graphic.visible, takesOver(graphic))
  button.setAttribute('aria-pressed', String(Boolean(graphic.visible)))
  button.setAttribute('aria-label', `${liveButtonLabel(graphic.visible)}: ${graphic.name || graphic.id}`)
  button.title = graphic.visible
    ? 'Remove from the combined /render output'
    : 'Show on the combined /render output'
  button.addEventListener('click', (event) => {
    event.stopPropagation()
    setGraphicOnAir(graphic, button)
  })
  liveWrap.appendChild(button)

  footer.append(actions, liveWrap)
  card.append(body)
  if (isSelected && graphic.type === 'infoBar') {
    const variants = document.createElement('div')
    variants.className = 'overlay-card__variants'
    variants.innerHTML = infoBarVariantsHtml(graphic)
    variants.addEventListener('click', (event) => {
      const btn = event.target.closest('[data-action]')
      if (btn) infoBarCard.action(graphic, btn.dataset.action)
    })
    card.append(variants)
  }
  card.append(footer)
  return card
}

function matchGraphic() {
  const selected = getSelectedGraphic()
  if (selected?.type === 'matchScoreboard') return selected
  return (currentState?.graphics || []).find((g) => g.type === 'matchScoreboard')
}

function tickerGraphic() {
  const selected = getSelectedGraphic()
  if (selected?.type === 'customTicker') return selected
  return (currentState?.graphics || []).find((g) => g.type === 'customTicker')
}

function countdownGraphic() {
  const selected = getSelectedGraphic()
  if (selected?.type === 'streamCountdown') return selected
  return (currentState?.graphics || []).find((g) => g.type === 'streamCountdown')
}

function toDatetimeLocalValue(iso) {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function fromDatetimeLocalValue(value) {
  if (!value) return new Date().toISOString()
  return new Date(value).toISOString()
}

function formNumber(value, fallback) {
  const n = Number(value)
  return Number.isFinite(n) ? n : fallback
}

const namePromptDialog = document.getElementById('name-prompt-dialog')
const namePromptForm = document.getElementById('name-prompt-form')
const namePromptTitle = document.getElementById('name-prompt-title')
const namePromptLabel = document.getElementById('name-prompt-label')
const namePromptInput = document.getElementById('name-prompt-input')
const namePromptCancel = document.getElementById('name-prompt-cancel')

function promptName({ title, label, defaultValue = '' }) {
  if (!namePromptDialog || !namePromptInput) {
    return Promise.resolve(defaultValue?.trim() || null)
  }
  return new Promise((resolve) => {
    if (namePromptTitle) namePromptTitle.textContent = title
    if (namePromptLabel) namePromptLabel.textContent = label
    namePromptInput.value = defaultValue
    const finish = (value) => {
      namePromptForm?.removeEventListener('submit', onSubmit)
      namePromptCancel?.removeEventListener('click', onCancel)
      namePromptDialog.removeEventListener('cancel', onCancel)
      resolve(value)
    }
    const onSubmit = (event) => {
      event.preventDefault()
      const value = namePromptInput.value.trim()
      if (!value) return
      namePromptDialog.close()
      finish(value)
    }
    const onCancel = () => {
      namePromptDialog.close()
      finish(null)
    }
    namePromptForm?.addEventListener('submit', onSubmit)
    namePromptCancel?.addEventListener('click', onCancel)
    namePromptDialog.addEventListener('cancel', onCancel)
    namePromptDialog.showModal()
    namePromptInput.focus()
    namePromptInput.select()
  })
}

function clampInsetPercent(value, fallback = 0) {
  const n = formNumber(value, fallback)
  return Math.min(45, Math.max(0, Math.round(n * 100) / 100))
}

function syncTickerInsetPair(rangeId, numId) {
  const range = document.getElementById(rangeId)
  const num = document.getElementById(numId)
  if (!range || !num) return
  const v = clampInsetPercent(range.value, 0)
  range.value = String(v)
  num.value = String(v)
}

function wireTickerInsetPair(rangeId, numId) {
  const range = document.getElementById(rangeId)
  const num = document.getElementById(numId)
  if (!range || !num) return
  range.addEventListener('input', () => {
    num.value = String(clampInsetPercent(range.value, 0))
    scheduleTickerPreview()
  })
  num.addEventListener('input', () => {
    const v = clampInsetPercent(num.value, clampInsetPercent(range.value, 0))
    range.value = String(v)
    num.value = String(v)
    scheduleTickerPreview()
  })
}

async function syncProjectBrandFonts(state) {
  const brand = state?.brand || {}
  document.documentElement.style.setProperty(
    '--brand-font',
    brand.fontFamily || "-apple-system, BlinkMacSystemFont, 'SF Pro Display', sans-serif"
  )
  injectBrandFontFace(brand)
  if (brand.fontUrl && !brand.fontUrl.match(/\.(ttf|otf|woff2?)$/i)) {
    let link = document.getElementById('brand-font')
    if (!link) {
      link = document.createElement('link')
      link.id = 'brand-font'
      link.rel = 'stylesheet'
      document.head.appendChild(link)
    }
    link.href = brand.fontUrl
  }
  const projectId = state?.projectId
  if (projectId) {
    const fonts = await fetchProjectFontAssets(projectId)
    injectProjectFontFaces(fonts, brand)
    await refreshCountdownFontSelect(countdownGraphic()?.data?.fontFamily || '')
  }
}

async function refreshCountdownFontSelect(selected = '') {
  const select = countdownForm?.fontFamily
  if (!select) return
  const fonts = await fetchProjectFontAssets(currentState?.projectId)
  const options = [
    { value: '', label: 'Client branding (default)' },
    ...projectFontOptions(fonts, { includeBrand: false })
  ]
  // Rebuilding the options must not undo a font the user picked but did not save yet.
  const edited = countdownSession.graphicId && countdownSession.isDirty('fontFamily')
  fillFontSelect(select, options, edited ? select.value : selected || '')
  if (!edited && countdownSession.graphicId) countdownSession.acceptCurrent('fontFamily')
}

const TICKER_PREVIEW_ID = '__dashboard-ticker-preview__'
let tickerPreviewRaf = null

function tickerPreviewMessages(storedMessages) {
  const lines = String(tickerForm?.messages?.value || '')
    .split('\n')
    .map((m) => m.trim())
    .filter(Boolean)
  if (lines.length) {
    return lines.map((text) => createTickerMessage(text, { enabled: true }))
  }
  return migrateTickerMessages(storedMessages || []).filter((m) => m.enabled)
}

function tickerDataFromForm(graphic) {
  const d = graphic?.data || {}
  const layout = { ...(d.layout || {}) }
  const bgName = String(tickerForm?.background?.value || '').trim()
  if (bgName) layout.background = bgName
  if (tickerForm?.barHeight && isFullFrameBackground(layout)) {
    layout.barHeight = formNumber(tickerForm.barHeight.value, layout.barHeight ?? 230)
  }
  return {
    ...d,
    messages: tickerPreviewMessages(d.messages),
    speed: formNumber(tickerForm?.speed?.value, d.speed ?? 90),
    textInsetLeft: clampInsetPercent(
      document.getElementById('tickerInsetLeftNum')?.value ?? tickerForm?.textInsetLeft?.value,
      d.textInsetLeft ?? 16
    ),
    textInsetRight: clampInsetPercent(
      document.getElementById('tickerInsetRightNum')?.value ?? tickerForm?.textInsetRight?.value,
      d.textInsetRight ?? 1
    ),
    fadeWidth: formNumber(tickerForm?.fadeWidth?.value, d.fadeWidth ?? 4),
    fontSize: formNumber(tickerForm.fontSize?.value, d.fontSize ?? 30),
    color: tickerForm?.color?.value || d.color || '#ffffff',
    layout
  }
}

function scheduleTickerPreview() {
  if (tickerPreviewRaf) cancelAnimationFrame(tickerPreviewRaf)
  tickerPreviewRaf = requestAnimationFrame(() => {
    tickerPreviewRaf = null
    updateTickerPreview()
  })
}

function updateTickerPreview() {
  const root = document.getElementById('ticker-preview-root')
  if (!root || !tickerForm || tickerPanel?.hidden) return
  const graphic = tickerGraphic()
  if (!graphic) {
    root.innerHTML = ''
    stopCustomTicker(TICKER_PREVIEW_ID)
    return
  }
  stopCustomTicker(TICKER_PREVIEW_ID)
  // Same {{variable}} resolution as the render, so the preview matches the output.
  const data = resolveGraphicVariables({ ...graphic, data: tickerDataFromForm(graphic) }, variableContext(currentState)).data
  root.innerHTML = buildTickerBoardHtml(data, {
    graphicId: TICKER_PREVIEW_ID,
    projectId: currentState?.projectId || activeProjectId()
  })
  if (enabledTickerTexts(data.messages).length) {
    mountCustomTicker(root, { id: TICKER_PREVIEW_ID, data })
  }
}

function fillTickerForm(graphic = tickerGraphic()) {
  if (!tickerForm || !graphic || graphic.type !== 'customTicker') return
  const d = graphic.data || {}
  tickerForm.background.value = d.layout?.background || ''
  tickerForm.speed.value = d.speed ?? 90
  const insetL = d.textInsetLeft ?? 16
  const insetR = d.textInsetRight ?? 1
  tickerForm.textInsetLeft.value = insetL
  if (tickerForm.textInsetRight) tickerForm.textInsetRight.value = insetR
  syncTickerInsetPair('tickerInsetLeft', 'tickerInsetLeftNum')
  syncTickerInsetPair('tickerInsetRight', 'tickerInsetRightNum')
  tickerForm.fadeWidth.value = d.fadeWidth ?? 4
  tickerForm.fontSize.value = d.fontSize ?? 30
  tickerForm.color.value = d.color || '#ffffff'
  tickerForm.messages.value = (d.messages || [])
    .map((m) => (typeof m === 'string' ? m : m?.text ?? ''))
    .filter(Boolean)
    .join('\n')
  document.getElementById('ticker-speed-out').textContent = tickerForm.speed.value
  document.getElementById('ticker-fade-out').textContent = tickerForm.fadeWidth.value
  const barHeightField = document.getElementById('ticker-bar-height-field')
  const layout = d.layout || {}
  if (barHeightField) {
    barHeightField.hidden = !isFullFrameBackground(layout)
    if (tickerForm.barHeight) {
      tickerForm.barHeight.value = layout.barHeight ?? 230
    }
  }
  scheduleTickerPreview()
}

const countdownColors = countdownForm?.querySelector('[data-countdown-colors]')
if (countdownColors) {
  countdownColors.innerHTML = Object.entries(COUNTDOWN_CARD_COLORS)
    .map(([key, { label, fallback }]) => `<label class="field"><span>${label}</span><input name="color-${key}" type="text" placeholder="${!fallback ? 'None' : fallback.startsWith('var') ? 'Brand color' : 'White'}" spellcheck="false" /></label>`)
    .join('')
}

/** Only the fields of the chosen design. */
function showCountdownDesign() {
  const card = countdownForm.design.value === 'card'
  countdownForm.querySelector('[data-countdown-card]').hidden = !card
  for (const el of countdownForm.querySelectorAll('[data-countdown-plain]')) el.hidden = card
}
countdownForm?.design.addEventListener('change', showCountdownDesign)

/** Synchronous fill (the font list itself is refreshed by syncProjectBrandFonts). */
function fillCountdownForm(graphic = countdownGraphic()) {
  if (!countdownForm || !graphic || graphic.type !== 'streamCountdown') return
  const d = graphic.data || {}
  countdownForm.targetDateTime.value = toDatetimeLocalValue(d.targetDateTime)
  countdownForm.format.value = d.format || 'mm:ss'
  countdownForm.fontSize.value = d.fontSize ?? 96
  countdownForm.color.value = d.color || '#1d1d1f'
  countdownForm.hideWhenExpired.checked = Boolean(d.hideWhenExpired)
  countdownForm.design.value = d.design || 'plain'
  countdownForm.text.value = d.text ?? ''
  countdownForm.label.value = d.label ?? ''
  countdownForm.lineMinutes.value = d.lineMinutes ?? COUNTDOWN_LINE_MINUTES.fallback
  countdownForm.scale.value = d.scale ?? COUNTDOWN_CARD_SCALE.fallback
  for (const key of Object.keys(COUNTDOWN_CARD_COLORS)) countdownForm[`color-${key}`].value = d.colors?.[key] ?? ''
  const logo = countdownForm.logo
  if (d.logo && ![...logo.options].some((o) => o.value === d.logo)) logo.add(new Option(d.logo, d.logo))
  logo.value = d.logo || ''
  if (countdownForm.position) {
    countdownForm.position.value = graphic.position || 'top-center'
  }
  const fontSelect = countdownForm.fontFamily
  if (fontSelect && [...fontSelect.options].some((o) => o.value === (d.fontFamily || ''))) {
    fontSelect.value = d.fontFamily || ''
  }
}

function countdownPayload(v) {
  return {
    position: v.position || 'top-center',
    data: {
      // datetime-local has minute precision; an empty field leaves the target alone.
      targetDateTime: v.targetDateTime ? fromDatetimeLocalValue(v.targetDateTime) : undefined,
      format: v.format || 'mm:ss',
      fontSize: Number(v.fontSize) || 96,
      fontFamily: String(v.fontFamily || '').trim(),
      color: v.color,
      hideWhenExpired: Boolean(v.hideWhenExpired),
      design: v.design || 'plain',
      text: String(v.text || '').trim(),
      label: String(v.label || '').trim(),
      logo: v.logo || '',
      lineMinutes: v.lineMinutes === '' ? undefined : Number(v.lineMinutes),
      scale: Number(v.scale) || COUNTDOWN_CARD_SCALE.fallback,
      colors: Object.fromEntries(Object.keys(COUNTDOWN_CARD_COLORS).map((key) => [key, String(v[`color-${key}`] || '').trim()]))
    }
  }
}

function hockeyGraphic() {
  const selected = getSelectedGraphic()
  if (selected?.type === 'hockeyScorebug') return selected
  const configureId = configureGraphicId()
  if (configureId) {
    const g = getGraphicById(configureId)
    if (g?.type === 'hockeyScorebug') return g
  }
  return null
}

const HOCKEY_TYPE_FIELDS = [
  { key: 'code', sizeId: 'hockey-code-size', weightId: 'hockey-code-weight', outId: 'hockey-code-size-out' },
  { key: 'score', sizeId: 'hockey-score-size', weightId: 'hockey-score-weight', outId: 'hockey-score-size-out' },
  { key: 'time', sizeId: 'hockey-time-size', weightId: 'hockey-time-weight', outId: 'hockey-time-size-out' },
  { key: 'period', sizeId: 'hockey-period-size', weightId: 'hockey-period-weight', outId: 'hockey-period-size-out' }
]

function fillHockeyTypeForm(graphic = hockeyGraphic()) {
  if (!hockeyTypeForm || !graphic || graphic.type !== 'hockeyScorebug') return
  const typography = resolveHockeyTypography(graphic.data?.style)
  for (const { key, sizeId, weightId, outId } of HOCKEY_TYPE_FIELDS) {
    const cat = typography[key]
    const sizeEl = document.getElementById(sizeId)
    const weightEl = document.getElementById(weightId)
    const outEl = document.getElementById(outId)
    const pct = Math.round(cat.size * 100)
    if (sizeEl) {
      sizeEl.value = String(pct)
      if (outEl) outEl.textContent = String(pct)
    }
    if (weightEl) weightEl.value = String(cat.weight)
  }
}

/** Typography from a control-value map (keys are the form field names, e.g. codeSize). */
function hockeyPayload(v) {
  const typography = {}
  for (const { key } of HOCKEY_TYPE_FIELDS) {
    typography[key] = {
      size: Math.min(1.5, Math.max(0.5, (Number(v[`${key}Size`]) || 100) / 100)),
      weight: Number(v[`${key}Weight`]) === 700 ? 700 : 400
    }
  }
  return { data: { style: { typography } } }
}

let hockeyTypePatchTimer = null
function scheduleHockeyTypePatch() {
  clearTimeout(hockeyTypePatchTimer)
  hockeyTypePatchTimer = setTimeout(pushHockeyTypography, 250)
}

async function pushHockeyTypography() {
  if (!hockeySession.graphicId || hockeyPanel?.hidden) return
  await saveFormSession(hockeySession, hockeySession.graphicId, {
    successMessage: 'Typography saved',
    emptyMessage: ''
  })
}

function countdownPreviewFontFamily() {
  const selected = countdownForm?.fontFamily?.value?.trim()
  if (selected) return selected
  return (
    getComputedStyle(document.documentElement).getPropertyValue('--brand-font').trim() ||
    "-apple-system, BlinkMacSystemFont, 'SF Pro Display', sans-serif"
  )
}

function updateCountdownPreview() {
  if (!countdownPreviewTime || !countdownForm) return
  const target = fromDatetimeLocalValue(countdownForm.targetDateTime.value)
  const format = countdownForm.format.value || 'mm:ss'
  const savedSize = Number(countdownForm.fontSize?.value) || 96
  const text = formatCountdown(msUntilTarget(target), format)
  countdownPreviewTime.innerHTML = countdownDigitHtml(text)
  countdownPreviewTime.style.fontFamily = countdownPreviewFontFamily()
  countdownPreviewTime.style.color = countdownForm.color?.value || '#1d1d1f'
  countdownPreviewTime.style.fontSize = `${savedSize}px`
}

function fillWidgetForm(graphic = matchGraphic()) {
  if (!widgetForm || !graphic || graphic.type !== 'matchScoreboard') return
  const d = graphic.data || {}
  const w = d.widgets || {}
  const clk = resolveLiveClock(d.clock || {})

  widgetForm.position.value = graphic.position || 'top-center'
  widgetForm.wHomeCode.checked = w.homeCode !== false
  widgetForm.wAwayCode.checked = w.awayCode !== false
  widgetForm.wHomeScore.checked = w.homeScore !== false
  widgetForm.wAwayScore.checked = w.awayScore !== false
  widgetForm.wClock.checked = w.clock !== false
  widgetForm.wPenalties.checked = w.penalties !== false
  widgetForm.homeCode.value = d.homeCode || ''
  widgetForm.awayCode.value = d.awayCode || ''
  widgetForm.homeName.value = d.homeName || ''
  widgetForm.awayName.value = d.awayName || ''
  widgetForm.showNames.checked = Boolean(d.showNames)
  widgetForm.clockMinute.value = clk.minute ?? 0
  widgetForm.clockSecond.value = clk.second ?? 0
  widgetForm.clockPeriod.value = clk.period || 'first_half'
  widgetForm.clockStoppage.checked = Boolean(clk.stoppageTime)
  widgetForm.animEnabled.checked = d.animation?.enabled !== false
  widgetForm.animDuration.value = d.animation?.durationMs ?? 420
  if (widgetForm.clockPlateWidth) {
    widgetForm.clockPlateWidth.value = d.layout?.clockPlateWidth ?? 0
  }
  syncClockControlButtons(graphic)
}

function syncClockControlButtons(graphic = matchGraphic()) {
  if (!clockStart || !clockPause || !graphic) return
  const running = Boolean(graphic.data?.clock?.running)
  clockStart.className = running ? 'button button--live' : 'button button--primary'
  clockPause.className = running ? 'button button--primary' : 'button button--secondary'
  clockStart.setAttribute('aria-pressed', String(running))
  clockPause.setAttribute('aria-pressed', String(!running))
}

/** PATCH body for the match form (scores and the clock time are never part of it). */
function matchPayload(v) {
  let period = v.clockPeriod
  if (!penaltiesFeatureEnabled() && period === 'penalties') period = 'second_half'
  return {
    position: v.position,
    data: {
      layout: { clockPlateWidth: Math.min(50, Math.max(0, Number(v.clockPlateWidth) || 0)) },
      homeCode: String(v.homeCode || '').toUpperCase(),
      awayCode: String(v.awayCode || '').toUpperCase(),
      homeName: String(v.homeName || ''),
      awayName: String(v.awayName || ''),
      showCodes: Boolean(v.wHomeCode || v.wAwayCode),
      showNames: Boolean(v.showNames),
      widgets: {
        homeCode: Boolean(v.wHomeCode),
        awayCode: Boolean(v.wAwayCode),
        homeScore: Boolean(v.wHomeScore),
        awayScore: Boolean(v.wAwayScore),
        clock: Boolean(v.wClock),
        penalties: penaltiesFeatureEnabled() ? Boolean(v.wPenalties) : false
      },
      clock: { period, stoppageTime: Boolean(v.clockStoppage) },
      animation: {
        enabled: Boolean(v.animEnabled),
        durationMs: Number(v.animDuration) || 420
      }
    }
  }
}

/** Switching to the penalties period opens the shootout (same as the operate card). */
function withPenaltyStart(patch) {
  if (patch.data?.clock?.period === 'penalties' && penaltiesFeatureEnabled()) {
    return { ...patch, data: { ...patch.data, penalties: { active: true } } }
  }
  return patch
}

const MATCH_TIME_KEYS = ['clockMinute', 'clockSecond']

function matchFormClockMs() {
  const v = matchSession.values()
  const minute = Math.max(0, Math.trunc(Number(v.clockMinute) || 0))
  const second = Math.min(59, Math.max(0, Math.trunc(Number(v.clockSecond) || 0)))
  return (minute * 60 + second) * 1000
}

function matchTimeEdited() {
  return MATCH_TIME_KEYS.some((k) => matchSession.isDirty(k))
}

async function loadNetworkUrls() {
  if (!networkUrls) return
  try {
    const res = await fetch('/api/network')
    if (!res.ok) throw new Error('Network info unavailable')
    const net = await res.json()
    const rows = []
    const operatorLocal = `${window.location.origin}/show`
    rows.push({ label: 'Show (this device)', url: operatorLocal })
    for (const item of net.urls?.lan || []) {
      if (item.path === 'show') {
        rows.push({ label: `Show (${item.ip})`, url: item.url })
      }
    }
    networkUrls.innerHTML = rows
      .map(
        (r) => `
        <div class="network-url-row">
          <strong>${r.label}</strong>
          <a href="${r.url}">${r.url}</a>
        </div>`
      )
      .join('')
  } catch (err) {
    networkUrls.innerHTML = `<p class="project-status is-error">${err.message}</p>`
  }
}

/** Experimental widget types only appear in the Add widget menu while their flag is on. */
const EXPERIMENTAL_ADD_OPTIONS = [{ flag: 'f1', value: 'f1Timing', label: 'F1 timing (experimental)' }]

function syncExperimentalAddOptions(state) {
  if (!widgetTypeAdd) return
  for (const opt of EXPERIMENTAL_ADD_OPTIONS) {
    const existing = widgetTypeAdd.querySelector(`option[value="${opt.value}"]`)
    if (experimentalEnabled(state, opt.flag)) {
      if (!existing) widgetTypeAdd.append(new Option(opt.label, opt.value))
    } else if (existing) {
      existing.remove()
    }
  }
}

function applyState(state) {
  applyServerTimeFromState(state)
  noteActiveProject(state)
  noteGroups(state)
  currentState = state
  syncExperimentalAddOptions(state)
  syncProjectBrandFonts(state).then(() => {
    if (!tickerPanel?.hidden) scheduleTickerPreview()
  })
  const prevSelected = selectedGraphicId
  if (selectedGraphicId && selectedGraphicId !== PROGRAMME && !state.graphics.some((g) => g.id === selectedGraphicId)) {
    selectedGraphicId = null
  }
  const autoSelected = !selectedGraphicId && state.graphics?.length
  if (autoSelected) {
    selectedGraphicId = state.graphics[0].id
  }
  programmePanel.sync(state)
  renderGraphics()
  refreshInspector()
  ensureWidgetClockTimer()
  ensureCountdownPreviewTimer()
  if (projectSwitcher && projects.length) {
    const knownActive = projects.find((p) => p.active)?.id
    if (state.projectId && knownActive && state.projectId !== knownActive) {
      // Actief project is elders gewisseld (bv. via import of andere client)
      loadProjects()
    } else {
      syncProjectUI()
    }
  }
}

let widgetClockTimer = null

function tickWidgetClockFields() {
  const graphic = matchGraphic()
  if (!graphic?.data?.clock?.running || !widgetForm) return
  const live = resolveLiveClock(graphic.data.clock)
  // Follow the running clock unless the user is typing a new time.
  if (document.activeElement !== widgetForm.clockMinute) matchSession.setServerValue('clockMinute', String(live.minute))
  if (document.activeElement !== widgetForm.clockSecond) matchSession.setServerValue('clockSecond', String(live.second))
  syncClockControlButtons(graphic)
}

function ensureWidgetClockTimer() {
  const running = matchGraphic()?.data?.clock?.running
  if (running && !widgetClockTimer) {
    widgetClockTimer = setInterval(tickWidgetClockFields, 250)
  } else if (!running && widgetClockTimer) {
    clearInterval(widgetClockTimer)
    widgetClockTimer = null
  }
}

/* ------------------------------------------------- Edit settings sessions */

const matchSession = createFormSession({
  root: widgetForm,
  fill: fillWidgetForm,
  payload: matchPayload,
  volatile: MATCH_TIME_KEYS
})

const tickerSession = createFormSession({
  root: tickerForm,
  fill: fillTickerForm,
  payload: tickerPayload,
  afterSync: scheduleTickerPreview
})

const countdownSession = createFormSession({
  root: countdownForm,
  // Duration fields only feed the Start countdown button; they are not settings.
  controls: () => [...(countdownForm?.elements || [])].filter((el) => !['startMinutes', 'startSeconds'].includes(el.name)),
  fill: fillCountdownForm,
  payload: countdownPayload,
  afterSync() {
    showCountdownDesign()
    updateCountdownPreview()
  }
})

const hockeySession = createFormSession({
  root: hockeyTypeForm,
  fill: fillHockeyTypeForm,
  payload: hockeyPayload
})

const rosterTemplateSession = createFormSession({
  root: rosterPanel,
  controls: () => [rosterBackground],
  noticeBefore: rosterBackground?.closest('label') || undefined,
  fill: (graphic) => {
    if (rosterBackground) rosterBackground.value = graphic.data?.template?.layout?.background || ''
  },
  payload: (v) => ({ data: { template: { layout: { background: String(v['roster-background'] || '').trim() } } } })
})

const transitionSession = createFormSession({
  root: transitionPanel?.querySelector('.form-grid') || transitionPanel,
  fill: fillTransitionPanel,
  payload: transitionPayload
})

const imagePanel = createImagePanel(imagePanelEl, {
  getProjectId: () => currentState?.projectId || 'blank',
  promptName: (opts) => promptName(opts)
})

const programmePanel = createProgrammePanel(document.getElementById('programme-panel'), { open: true })
programmeOpen.addEventListener('click', () => selectGraphic(PROGRAMME))
setInterval(() => {
  const text = programmeStatus(currentProgramme())
  const status = document.getElementById('programme-status')
  if (status.textContent !== text) status.textContent = text
}, 250)
const infoBarPanel = createInfoBarPanel(infoBarPanelEl, { getGraphics: () => currentState?.graphics || [] })
const upNextPanel = createInfoBarPanel(upNextPanelEl, { colorFields: UP_NEXT_COLORS })
const programmeBoardPanel = createInfoBarPanel(programmeBoardPanelEl, {
  colorFields: BOARD_COLORS,
  getProjectId: () => currentState?.projectId || 'blank'
})
const resultsPanel = createInfoBarPanel(resultsPanelEl, { getProjectId: () => currentState?.projectId, colorFields: RESULTS_COLORS })
const lowerThirdsPanel = createLowerThirdsPanel(lowerThirdsPanelEl, { getProjectId: () => currentState?.projectId || 'blank' })
const titleCardPanel = createInfoBarPanel(titleCardPanelEl, { getProjectId: () => currentState?.projectId, colorFields: TITLE_COLORS })
const motionPanel = createMotionPanel(motionPanelEl, {
  getProjectId: () => currentState?.projectId || 'blank'
})

function settingsSessions() {
  return [matchSession, tickerSession, countdownSession, hockeySession, rosterTemplateSession, transitionSession, imagePanel, motionPanel, infoBarPanel, upNextPanel, programmeBoardPanel, resultsPanel, titleCardPanel, lowerThirdsPanel]
}

/* ------------------------------------------------------------ match form */

widgetForm?.addEventListener('submit', async (event) => {
  event.preventDefault()
  const id = matchSession.graphicId
  if (!id) return
  const submit = event.submitter || widgetForm.querySelector('[type="submit"]')
  const timeEdited = matchTimeEdited()
  await withPending(submit, () =>
    saveFormSession(matchSession, id, {
      prepare: withPenaltyStart,
      extra: timeEdited ? () => clockOp(id, 'set', matchFormClockMs()) : undefined
    })
  )
})

const WIDGET_TOGGLE_KEYS = ['wHomeCode', 'wAwayCode', 'wHomeScore', 'wAwayScore', 'wClock', 'wPenalties']

// Overlay part checkboxes apply instantly — only that checkbox, not other edits in progress.
WIDGET_TOGGLE_KEYS.forEach((name) => {
  if (name === 'wPenalties' && !penaltiesFeatureEnabled()) return
  widgetForm?.elements[name]?.addEventListener('change', () => {
    const id = matchSession.graphicId
    if (!id) return
    saveFormSession(matchSession, id, { keys: [name], successMessage: 'Saved', emptyMessage: '' })
  })
})

/**
 * Clock buttons use the atomic clock endpoint. Start and Sync time apply a
 * time typed in the form first; Pause just freezes the live clock.
 */
async function runMatchClock(button, action) {
  const id = matchSession.graphicId
  if (!id) return
  await withPending(button, async () => {
    if (action !== 'pause' && matchTimeEdited()) {
      const ok = await saveFormSession(matchSession, id, {
        keys: MATCH_TIME_KEYS,
        prepare: () => ({}),
        extra: () => clockOp(id, 'set', matchFormClockMs()),
        successMessage: action ? '' : 'Clock time set'
      })
      if (!ok) return
    } else if (!action) {
      // Sync with an untouched form: re-apply the time shown.
      if (await clockOp(id, 'set', matchFormClockMs())) showToast('Clock time set', { type: 'success', duration: 2500 })
      return
    }
    if (action) await clockOp(id, action)
  })
}

clockStart?.addEventListener('click', () => runMatchClock(clockStart, 'start'))
clockPause?.addEventListener('click', () => runMatchClock(clockPause, 'pause'))
clockSync?.addEventListener('click', () => runMatchClock(clockSync, null))

function nudgeClock(seconds) {
  const id = matchSession.graphicId
  if (!id) return
  return clockOp(id, 'adjust', seconds * 1000)
}

clockSecMinus?.addEventListener('click', () => nudgeClock(-1))
clockSecPlus?.addEventListener('click', () => nudgeClock(1))
clockMinMinus?.addEventListener('click', () => nudgeClock(-60))
clockMinPlus?.addEventListener('click', () => nudgeClock(60))

;[
  ['ticker-speed', 'ticker-speed-out'],
  ['tickerFade', 'ticker-fade-out']
].forEach(([inputId, outId]) => {
  document.getElementById(inputId)?.addEventListener('input', (e) => {
    const out = document.getElementById(outId)
    if (out) out.textContent = e.target.value
  })
})

wireTickerInsetPair('tickerInsetLeft', 'tickerInsetLeftNum')
wireTickerInsetPair('tickerInsetRight', 'tickerInsetRightNum')

const tickerBgUploadBtn = document.getElementById('ticker-bg-upload-btn')
const tickerBgUpload = document.getElementById('ticker-bg-upload')

tickerBgUploadBtn?.addEventListener('click', () => tickerBgUpload?.click())

tickerBgUpload?.addEventListener('change', async () => {
  const file = tickerBgUpload.files?.[0]
  if (!file) return
  const graphic = tickerGraphic()
  const projectId = currentState?.projectId
  if (!graphic || !projectId) return
  tickerBgUploadBtn.disabled = true
  tickerBgUploadBtn.textContent = 'Uploading…'
  try {
    const form = new FormData()
    form.append('file', file)
    const res = await fetch(`/api/projects/${projectId}/assets`, { method: 'POST', body: form })
    if (!res.ok) throw new Error('Upload failed')
    const { filename } = await res.json()
    const dims = await readImageDimensions(file)
    const layout = layoutFromTickerImage(dims, {
      ...(graphic.data?.layout || {}),
      background: filename
    })
    if (tickerForm?.background) tickerForm.background.value = filename
    if (tickerForm?.barHeight) tickerForm.barHeight.value = layout.barHeight ?? 230
    const barHeightField = document.getElementById('ticker-bar-height-field')
    if (barHeightField) barHeightField.hidden = !isFullFrameBackground(layout)
    // Only the layout keys the new image changed (background, size, bar height).
    const layoutPatch = diffPatch(graphic.data?.layout || {}, layout)
    const saved = isEmptyPatch(layoutPatch)
      ? true
      : await enqueue(graphic.id, () => patchGraphic(graphic.id, { data: { layout: layoutPatch } }))
    if (saved) {
      tickerSession.acceptCurrent('background')
      tickerSession.acceptCurrent('barHeight')
      showToast('Background replaced', { type: 'success', duration: 2500 })
    }
    scheduleTickerPreview()
  } catch (err) {
    showErrorToast(err.message || 'Upload failed')
  } finally {
    tickerBgUploadBtn.disabled = false
    tickerBgUploadBtn.textContent = 'Replace…'
    tickerBgUpload.value = ''
  }
})

tickerForm?.addEventListener('input', scheduleTickerPreview)
tickerForm?.addEventListener('change', scheduleTickerPreview)

/** Messages for the textarea lines, keeping id/enabled of lines that already existed. */
function tickerMessagesFromText(text, storedMessages) {
  const lines = String(text || '')
    .split('\n')
    .map((m) => m.trim())
    .filter(Boolean)
  const existing = migrateTickerMessages(storedMessages || [])
  const byText = new Map(existing.map((m) => [m.text, m]))
  return lines.map((line) => {
    const prev = byText.get(line)
    return prev ? { ...prev, text: line } : createTickerMessage(line, { enabled: false })
  })
}

function tickerPayload(v) {
  const graphic = getGraphicById(tickerSession.graphicId) || tickerGraphic()
  const storedLayout = graphic?.data?.layout || {}
  return {
    data: {
      // The whole array is only sent when the text changed.
      messages: tickerMessagesFromText(v.messages, graphic?.data?.messages),
      speed: formNumber(v.speed, 90),
      textInsetLeft: clampInsetPercent(v.tickerInsetLeftNum ?? v.textInsetLeft, 16),
      textInsetRight: clampInsetPercent(v.tickerInsetRightNum ?? v.textInsetRight, 1),
      fadeWidth: formNumber(v.fadeWidth, 4),
      fontSize: Number(v.fontSize) || 30,
      color: v.color,
      layout: {
        background: String(v.background || '').trim(),
        barHeight: isFullFrameBackground(storedLayout) ? Math.max(80, Number(v.barHeight) || 230) : undefined
      }
    }
  }
}

tickerForm?.addEventListener('submit', async (event) => {
  event.preventDefault()
  const id = tickerSession.graphicId
  if (!id) return
  const submit = event.submitter || tickerForm.querySelector('[type="submit"]')
  await withPending(submit, () => saveFormSession(tickerSession, id, { successMessage: 'Ticker saved' }))
})

countdownForm?.addEventListener('input', updateCountdownPreview)
countdownForm?.fontFamily?.addEventListener('change', updateCountdownPreview)

hockeyTypeForm?.addEventListener('input', (event) => {
  const target = event.target
  if (target instanceof HTMLInputElement && target.type === 'range') {
    const out = hockeyTypeForm.querySelector(`output[for="${target.id}"]`)
    if (out) out.textContent = target.value
  }
  scheduleHockeyTypePatch()
})
hockeyTypeForm?.addEventListener('change', scheduleHockeyTypePatch)

const countdownStartDuration = document.getElementById('countdown-start-duration')
countdownStartDuration?.addEventListener('click', async () => {
  const id = countdownSession.graphicId
  if (!id || !countdownForm) return
  const data = new FormData(countdownForm)
  const targetDateTime = countdownTargetFromDuration(data.get('startMinutes'), data.get('startSeconds'))
  countdownForm.targetDateTime.value = toDatetimeLocalValue(targetDateTime)
  updateCountdownPreview()
  // Only the target time — never the rest of the (possibly stale) data.
  const saved = await withPending(countdownStartDuration, () =>
    enqueue(id, () => patchGraphic(id, { data: { targetDateTime } }))
  )
  if (saved) {
    countdownSession.acceptCurrent('targetDateTime')
    showToast('Countdown started', { type: 'success', duration: 2500 })
  }
})

rosterSearch?.addEventListener('input', () => fillRosterPanel())

transitionIn?.addEventListener('change', saveTransition)
transitionOut?.addEventListener('change', saveTransition)
transitionDuration?.addEventListener('change', saveTransition)

quizAdd?.addEventListener('click', () => openQuizForm())

quizCancel?.addEventListener('click', () => closeQuizForm())

quizReveal?.addEventListener('click', async () => {
  const graphic = quizGraphic()
  if (!graphic) return
  await patchGraphic(graphic.id, { data: { revealed: !graphic.data?.revealed } })
})

quizList?.addEventListener('click', async (event) => {
  const graphic = quizGraphic()
  if (!graphic) return
  const showId = event.target.closest('[data-quiz-show]')?.dataset.quizShow
  const editId = event.target.closest('[data-quiz-edit]')?.dataset.quizEdit
  const deleteId = event.target.closest('[data-quiz-delete]')?.dataset.quizDelete

  if (showId) {
    await patchGraphic(graphic.id, {
      visible: true,
      data: { activeQuestionId: showId, revealed: false }
    })
    return
  }
  if (editId) {
    openQuizForm((graphic.data?.questions || []).find((q) => q.id === editId))
    return
  }
  if (deleteId) {
    if (!confirm('Delete this question?')) return
    const questions = (graphic.data?.questions || []).filter((q) => q.id !== deleteId)
    const patch = { data: { questions } }
    if (graphic.data?.activeQuestionId === deleteId) {
      patch.visible = false
      patch.data.activeQuestionId = null
      patch.data.revealed = false
    }
    await patchGraphic(graphic.id, patch)
  }
})

quizEntryForm?.addEventListener('submit', async (event) => {
  event.preventDefault()
  const graphic = quizGraphic()
  if (!graphic) return
  const entry = {
    question: quizQuestionInput?.value?.trim() || '',
    options: quizOptInputs.map((input) => input?.value?.trim() || ''),
    correct: Number(quizCorrect?.value) || 0
  }
  if (!entry.question) return
  const id = quizEntryId?.value
  const questions = [...(graphic.data?.questions || [])]
  if (id) {
    const idx = questions.findIndex((q) => q.id === id)
    if (idx !== -1) questions[idx] = { ...questions[idx], ...entry }
  } else {
    questions.push({ id: `q-${Date.now().toString(36)}`, ...entry })
  }
  // Built from the latest server state at save time; the array is replaced whole.
  const saved = await enqueue(graphic.id, () => patchGraphic(graphic.id, { data: { questions } }))
  if (!saved) return
  closeQuizForm()
  showToast('Question saved', { type: 'success', duration: 2500 })
})

rosterAdd?.addEventListener('click', () => openRosterForm())

/** Lower-thirds entry request. Resolves to the JSON body, or null after an error toast. */
async function rosterRequest(url, init, failureText) {
  let res
  try {
    res = await fetch(url, init)
  } catch {
    showErrorToast(`${failureText} — ProVerlay server unreachable`)
    return null
  }
  if (!res.ok) {
    const body = await res.json().catch(() => null)
    showErrorToast(`${failureText}: ${body?.error || `Request failed (HTTP ${res.status})`}`)
    return null
  }
  return res.json().catch(() => ({}))
}

rosterCancel?.addEventListener('click', () => closeRosterForm())

rosterList?.addEventListener('click', async (event) => {
  const graphic = rosterGraphic()
  if (!graphic) return
  const showId = event.target.closest('[data-roster-show]')?.dataset.rosterShow
  const editId = event.target.closest('[data-roster-edit]')?.dataset.rosterEdit
  const deleteId = event.target.closest('[data-roster-delete]')?.dataset.rosterDelete

  if (showId) {
    await rosterRequest(`/api/graphics/${graphic.id}/entries/${showId}/show`, { method: 'POST' }, 'Could not show person')
    return
  }
  if (editId) {
    const entry = (graphic.data?.entries || []).find((e) => e.id === editId)
    if (entry) openRosterForm(entry)
    return
  }
  if (deleteId) {
    if (!confirm('Delete this person?')) return
    await rosterRequest(`/api/graphics/${graphic.id}/entries/${deleteId}`, { method: 'DELETE' }, 'Person not deleted')
  }
})

rosterEntryForm?.addEventListener('submit', async (event) => {
  event.preventDefault()
  const graphic = rosterGraphic()
  if (!graphic) return
  const payload = {
    name: rosterName?.value?.trim(),
    title: rosterTitle?.value?.trim() || '',
    company: rosterCompany?.value?.trim() || ''
  }
  const id = rosterEntryId?.value
  const body = id && rosterFormBase ? diffPatch(rosterFormBase, payload) : payload
  if (id && isEmptyPatch(body)) {
    closeRosterForm()
    return
  }
  const saved = await rosterRequest(
    id ? `/api/graphics/${graphic.id}/entries/${id}` : `/api/graphics/${graphic.id}/entries`,
    {
      method: id ? 'PATCH' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    },
    'Person not saved'
  )
  if (!saved) return
  closeRosterForm()
  showToast('Person saved', { type: 'success', duration: 2500 })
})

rosterSaveTemplate?.addEventListener('click', async () => {
  const id = rosterTemplateSession.graphicId
  if (!id) return
  await withPending(rosterSaveTemplate, () =>
    saveFormSession(rosterTemplateSession, id, { successMessage: 'Template saved' })
  )
})

countdownForm?.addEventListener('submit', async (event) => {
  event.preventDefault()
  const id = countdownSession.graphicId
  if (!id) return
  const submit = event.submitter || countdownForm.querySelector('[type="submit"]')
  await withPending(submit, () => saveFormSession(countdownSession, id, { successMessage: 'Countdown saved' }))
})

let countdownPreviewTimer = null
function ensureCountdownPreviewTimer() {
  const graphic = countdownGraphic()
  if (!graphic || !countdownShouldTick(graphic)) {
    if (countdownPreviewTimer) clearInterval(countdownPreviewTimer)
    countdownPreviewTimer = null
    return
  }
  if (!countdownPreviewTimer) {
    countdownPreviewTimer = setInterval(updateCountdownPreview, 1000)
  }
}

widgetAdd?.addEventListener('click', async () => {
  const type = widgetTypeAdd?.value
  if (!type) return
  const defaultNames = {
    matchScoreboard: 'Match score',
    customTicker: 'Ticker',
    streamCountdown: 'Stream countdown',
    lowerThird: 'Lower third',
    lowerThirdShow: 'Lower thirds',
    quizShow: 'Quiz',
    message: 'Message',
    f1Timing: 'F1 timing',
    hockeyScorebug: 'Hockey scorebug',
    image: 'Images',
    motion: 'Motion',
    infoBar: 'Info bar',
    upNext: 'Up next',
    programmeBoard: 'Programme board',
    results: 'Results',
    titleCard: 'Title card',
    lowerThirds: 'Lower thirds'
  }
  const defaultName = defaultNames[type] || 'New widget'
  const name = await promptName({
    title: 'Add widget',
    label: 'Widget name',
    defaultValue: defaultName
  })
  if (!name) return
  try {
    const res = await fetch('/api/graphics', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type, name })
    })
    if (!res.ok) {
      const err = await res.json().catch(() => ({}))
      throw new Error(err.error || 'Failed to add widget')
    }
    const created = await res.json()
    selectedGraphicId = created.id
    showToast(`Added “${created.name || name}” — use Go live when it is ready`, { type: 'success' })
  } catch (err) {
    showErrorToast(err.message || 'Failed to add widget')
  }
})

widgetRemove?.addEventListener('click', async () => {
  const graphic = getSelectedGraphic()
  if (!graphic) return
  if (!window.confirm(`Remove widget "${graphic.name}"?`)) return
  try {
    const res = await fetch(`/api/graphics/${graphic.id}`, { method: 'DELETE' })
    if (!res.ok) throw new Error('Failed to remove widget')
    selectedGraphicId = null
    showToast(`Removed “${graphic.name}”`, { type: 'success' })
  } catch (err) {
    showErrorToast(err.message || 'Failed to remove widget')
  }
})

copyBtn?.addEventListener('click', async () => {
  const url = `${window.location.origin}/render`
  const copied = await copyTextWithFallback(url, {
    successMessage: '',
    fallbackMessage: 'Clipboard unavailable — copy the combined render URL:'
  })
  if (copied) {
    copyBtn.textContent = 'Copied'
    setTimeout(() => { copyBtn.textContent = COPY_ALL_RENDER_LABEL }, 1500)
  }
})

wireGraphicsListActions()
wireRenderPreviewLinks(document, () => currentState?.settings)

const socket = sharedSocket()
wireConnectionState(socket, {
  pill: connectionStatus,
  controls: [document.querySelector('.shell-grid')]
})
socket.on('stateChanged', applyState)
followResults(socket, () => {}) // the cards read the results on every tick
// Project created/renamed/duplicated/deleted/imported/activated in another
// window (or via Companion): refresh the dropdown right away.
socket.on('projectsChanged', (list) => {
  if (!Array.isArray(list)) return
  projects = list
  renderProjectOptions()
})

fetch('/api/state')
  .then((res) => res.json())
  .then(async (state) => {
    const cfg = configureGraphicId()
    if (cfg && state.graphics?.some((g) => g.id === cfg)) {
      selectedGraphicId = cfg
    }
    applyState(state)
    await Promise.all([loadProjects(), loadNetworkUrls()])
  })

;(function initMobileOperatorHint() {
  const hint = document.getElementById('mobile-operator-hint')
  const dismiss = document.getElementById('mobile-operator-hint-dismiss')
  if (!hint || window.matchMedia('(min-width: 768px)').matches) return
  if (sessionStorage.getItem('pv-dismiss-mobile-hint') === '1') return
  hint.hidden = false
  dismiss?.addEventListener('click', () => {
    hint.hidden = true
    sessionStorage.setItem('pv-dismiss-mobile-hint', '1')
  })
})()
