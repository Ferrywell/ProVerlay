/**
 * Made-up results, to show the Results widget without a race or the internet.
 * A race starts when the widget goes on air: a few times are in, then a new
 * pair every few seconds, until the result is official. The skaters do not exist.
 */
import { RESULTS_COUNT } from '../public/shared/results.js'

const PAIR_MS = 5000
const START = 4 // skaters that are in when the widget goes on air

const PEOPLE = {
  F: ['Eva de Graaf NED', 'Ingvild Solbakken NOR', 'Lena Hofmeister GER', 'Sanne van der Kolk NED', 'Marika Nowicka POL', 'Yui Tanabata JPN', 'Claire Montclair FRA', 'Noor Hazelaar NED', 'Kate Whitlock USA', 'Femke Oosterdijk NED', 'Elin Bergkvist SWE', 'Giulia Ferrantini ITA'],
  M: ['Bram Kuiperstra NED', 'Sondre Fjellheim NOR', 'Jonas Reuterberg GER', 'Thijs van den Akker NED', 'Pawel Zielonka POL', 'Ren Kurosawi JPN', 'Hugo Lamartin FRA', 'Daan Wiersbergen NED', 'Tyler Brookfield USA', 'Jelle Noordstra NED', 'Axel Lindhagen SWE', 'Marco Bellandini ITA']
}
/** How much slower than the winner, in the order in which they skate. */
const BEHIND = [0.62, 0.95, 0.41, 1.2, 0.78, 0.33, 0.54, 0.21, 0.88, 0, 0.47, 0.12]

const RACES = {
  'competition:1': { name: '500m Women', meters: 500, category: 'F', best: 37.42 },
  'competition:2': { name: '500m Men', meters: 500, category: 'M', best: 34.38 },
  'competition:3': { name: '1000m Women', meters: 1000, category: 'F', best: 74.16 },
  'competition:4': { name: '1000m Men', meters: 1000, category: 'M', best: 67.71 },
  'standings:sprint_women': { name: 'Sprint Women', category: 'F', best: 149.655 },
  'standings:sprint_men': { name: 'Sprint Men', category: 'M', best: 137.42 }
}

export function demoLists() {
  const pick = (kind) => Object.entries(RACES).filter(([id]) => id.startsWith(kind)).map(([id, { name }]) => ({ id, name }))
  return { competitions: pick('competition'), standings: pick('standings') }
}

const timeText = (s) => (s < 60 ? s.toFixed(2) : `${Math.floor(s / 60)}:${(s % 60).toFixed(2).padStart(5, '0')}`)

/** `runningMs`: how long the widget is on air (0 when it is not). */
export function demoSnapshot(list, runningMs) {
  const race = RACES[list]
  if (!race) throw new Error('This list is not in the test results')
  const standings = list.startsWith('standings')
  const people = PEOPLE[race.category]
  const done = standings ? people.length : Math.min(people.length, START + 2 * Math.floor(runningMs / PAIR_MS))
  const rows = people
    .slice(0, done)
    .map((text, i) => ({ name: text.slice(0, -4), country: text.slice(-3), score: race.best + BEHIND[i] * (race.meters === 1000 ? 1.8 : standings ? 2.35 : 1) }))
    .sort((a, b) => a.score - b.score)
    .slice(0, RESULTS_COUNT.max)
    .map(({ name, country, score }, i) => ({ rank: i + 1, name, country, value: standings ? score.toFixed(3) : timeText(score) }))
  const common = { category: race.category, group: '', official: done === people.length, rows }
  return standings ? { kind: 'standings', ...common, group: 'sprint', stages: 4, reached: 2 } : { kind: 'competition', meters: race.meters, name: race.name, nth: 0, ...common }
}
