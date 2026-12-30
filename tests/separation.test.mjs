/*
 * Pixel Fortress - A 2D real-time strategy game
 * Copyright (C) 2026 Dorian Bayart
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License
 * along with this program.  If not, see <https://www.gnu.org/licenses/>.
 */

/**
 * Tests that the simulation stays separate from the display: it must run without a page, a screen
 * or a sound, and give the same game everywhere.
 */

import { readFileSync } from 'node:fs'
import { test, assertEqual } from './testRunner.mjs'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
const importMap = JSON.parse(read('play.html').match(/<script type="importmap">([\s\S]*?)<\/script>/)[1]).imports

/** All the modules the simulation is made of. A module that displays something has no place here. */
const SIMULATION = [
  'actions', 'building', 'campaign', 'chests', 'constants', 'dimensions', 'game', 'mapGeneration', 'maps', 'objectives',
  'pathfinding', 'players', 'projectile', 'simulation', 'state', 'tick', 'unit', 'utils', 'visibility'
]

/** What the simulation must not use, except where it cannot change the game */
const FORBIDDEN = /\bMath\.random\b|\bperformance\b|\bDate\b|\bset(?:Timeout|Interval)\b|\brequestAnimationFrame\b|\b(?:document|window|navigator|localStorage)\./g
const ALLOWED = {
  constants: ['window.', 'navigator.'], // Size of the interface, number of workers, debug mode
  dimensions: ['window.'], // Size of the canvas
  game: ['Math.random'], // Choice of the map seed
  mapGeneration: ['Math.random'], // Choice of the map seed
  maps: ['Date'], // Name of an exported map
  pathfinding: ['performance'], // Statistics of the workers
  utils: ['setTimeout'] // debounce(), for the interface
}

const importsOf = (source) => [...source.matchAll(/\bfrom\s*'([^']+)'|\bimport\s*\(?\s*'([^']+)'/g)].map(match => match[1] ?? match[2])
const withoutComments = (source) => source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '')

test('The simulation imports no module that displays something', () => {
  const found = new Set()
  const add = (name) => {
    if (found.has(name)) return
    found.add(name)
    importsOf(withoutComments(read(importMap[name]))).forEach(add)
  }
  ;['game', 'actions', 'campaign'].forEach(add)
  assertEqual([...found].sort().join(' '), SIMULATION.join(' '), 'Modules of the simulation:')
})

test('The simulation uses neither the page, nor the clock, nor unseeded randomness', () => {
  for (const name of SIMULATION) {
    const used = new Set(withoutComments(read(importMap[name])).match(FORBIDDEN))
    const unexpected = [...used].filter(word => !ALLOWED[name]?.includes(word))
    assertEqual(unexpected.join(' '), '', `${name}.mjs should not use:`)
  }
})
