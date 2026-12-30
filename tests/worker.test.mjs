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

import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import { test, assertEqual } from './testRunner.mjs'

const WALL = 0x7FFFFFFF
const WATER = WALL / 4 | 0
const WEIGHTS = { '#': WALL, '~': WATER }

/** Search a path with the real worker. Fails instead of blocking the tests if the search never ends. */
function findPaths(rows, ...requests) {
  const answers = []
  const context = vm.createContext({ self: { postMessage: ({ path }) => answers.push(path) }, console })
  vm.runInContext(readFileSync(new URL('../js/worker.mjs', import.meta.url), 'utf8'), context)

  const width = rows[0].length
  const weights = Float64Array.from(rows.join(''), tile => WEIGHTS[tile] ?? 1)
  const messages = [
    { type: 'UPDATE_MAP_DIMENSIONS', mapDimensions: { width, height: rows.length, maxWeight: WALL } },
    { type: 'UPDATE_MAP', weights },
    ...requests.map(([startX, startY, endX, endY]) => ({ type: 'FIND_PATH', startX, startY, endX, endY }))
  ]
  for (const data of messages) {
    context.data = data
    vm.runInContext('self.onmessage({ data })', context, { timeout: 1000 })
  }
  return answers.map(path => path && Array.from(path, ({ x, y }) => `${x},${y}`).join(' '))
}

test('The worker goes around the obstacles', () => {
  const [path] = findPaths(['..#.', '..#.', '....'], [1, 0, 3, 0])
  assertEqual(path, '1,0 1,1 1,2 2,2 3,2 3,1 3,0')
})

test('The worker answers when there is no path, and goes on working', () => {
  const enclosed = ['.....', '..#..', '.#.#.', '..#..', '.....']
  const answers = findPaths(enclosed, [0, 0, 2, 2], [0, 0, 2, 2], [0, 0, 0, 2])
  assertEqual(answers[0], null, 'No path to an enclosed tile.')
  assertEqual(answers[1], null, 'Same answer from the cache.')
  assertEqual(answers[2], '0,0 0,1 0,2', 'The next request should get its path.')
})

test('A unit that has to swim crosses as little water as possible', () => {
  const lake = [
    '.~~~~~~~~~~.',
    '.~~~~~~~~~~.',
    '.~~~....~~~.',
    '.~~~~~~~~~~.'
  ]
  const [path] = findPaths(lake, [0, 0, 11, 0])
  const isWater = (tile) => {
    const [x, y] = tile.split(',')
    return lake[y][x] === '~'
  }
  assertEqual(path.split(' ').filter(isWater).length, 6, 'Tiles of water, by the island:')
})
