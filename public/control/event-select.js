/** Fill a dropdown with the events of ISU Results, for the Results widget. */
import { escapeHtml } from '/public/shared/operate-ui.js'
import { TEST_EVENT } from '/public/shared/results.js'

const day = (date) => new Date(date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })

export async function fillEventSelect(select, current = '') {
  const draw = (events, empty) => {
    const all = current && current !== TEST_EVENT && !events.some((e) => e.id === current) ? [{ id: current, name: current }, ...events] : events
    select.innerHTML = `<option value="">${empty}</option><option value="${TEST_EVENT}">Test results (made up, for a demo)</option>${all
      .map((e) => `<option value="${escapeHtml(e.id)}">${escapeHtml([e.name, e.city, e.start && day(e.start)].filter(Boolean).join(' · '))}</option>`)
      .join('')}`
    select.value = current
  }
  draw([], 'Loading…')
  const events = await fetch('/api/results/events').then((r) => (r.ok ? r.json() : null), () => null)
  draw(events || [], events ? 'Choose an event' : 'ISU Results is not reachable')
}
