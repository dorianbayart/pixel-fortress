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
 * Tests for the maps of the game: each one can be played, and gives the same chances to everybody
 */

import { readFileSync, readdirSync } from 'node:fs'
import { addOwnMap, countAiPositions } from 'maps'
import { drawMap } from 'skirmishScene'
import { test, assertEqual } from './testRunner.mjs'
import { neighborsOf } from 'utils'

const root = new URL('../', import.meta.url)
const read = (path) => JSON.parse(readFileSync(new URL(path, root), 'utf8'))
const { predefined_maps: list } = read('maps/seeds.json')
const maps = list.filter(({ type }) => type === 'custom').map(entry => ({ entry, map: read(entry.data_file) }))

const SIGHT = 11 // A player sees a bit further around its first Tent (tiles)

/** How far each tile is from a start, without crossing water nor trees. The tiles beside the ones walked on have a distance too */
function measureWalks({ terrain }, start) {
  const walks = terrain.map(column => column.map(() => Infinity))
  walks[start.x][start.y] = 0
  let reached = [start]
  while (reached.length > 0) {
    const next = []
    for (const tile of reached) {
      for (const { x, y } of neighborsOf(tile)) {
        if (!terrain[x]?.[y] || walks[x][y] < Infinity) continue
        walks[x][y] = walks[tile.x][tile.y] + 1
        if (['GRASS', 'SAND'].includes(terrain[x][y])) next.push({ x, y })
      }
    }
    reached = next
  }
  return walks
}

test('The list of the maps tells what is in their files', () => {
  assertEqual(maps.length >= 40, true, 'There should be at least 40 maps.')
  const files = readdirSync(new URL('maps/', root)).filter(file => file.endsWith('.json') && !['seeds.json', 'menu_scene.json'].includes(file))
  assertEqual(files.sort().join(' '), maps.map(({ entry }) => `${entry.id}.json`).sort().join(' '), 'Files and list:')
  for (const { entry: { id, size, difficulty, players }, map } of maps) {
    assertEqual(addOwnMap(map).problem, undefined, `Problem of ${id}:`)
    assertEqual([map.id, map.size, map.difficulty, 1 + countAiPositions(map)].join(' '), [id, size, difficulty, players].join(' '), `${id}:`)
  }
})

test('The picture of a map has a white square on each start', () => {
  for (const { entry: { id }, map: { mapSize, terrain, startingPositions } } of maps) {
    const squares = []
    const ctx = { fillRect(x, y, width, height) { if (this.fillStyle === '#ffffff') squares.push({ x, y, width, height }) } }
    const canvas = { getContext: () => ctx }
    drawMap(canvas, { ...mapSize, terrain, starts: startingPositions })
    const scale = canvas.width / mapSize.width
    const found = startingPositions.filter(start => squares.some(({ x, y, width, height }) =>
      Math.abs(x + width / 2 - (start.x + 0.5) * scale) <= 1 && Math.abs(y + height / 2 - (start.y + 0.5) * scale) <= 1))
    assertEqual(`${squares.length} ${found.length}`, `${startingPositions.length} ${startingPositions.length}`, `Squares on ${id}:`)
  }
})

test('On each map, every player can gather everything near its start, and reach all the others', () => {
  for (const { entry: { id }, map } of maps) {
    const { terrain, startingPositions } = map
    for (const start of startingPositions) {
      const walks = measureWalks(map, start)
      const name = `${start.player} on ${id}`
      assertEqual(terrain[start.x][start.y] in { GRASS: 1, SAND: 1 }, true, `The start of ${name} should be on free ground.`)
      for (const other of startingPositions) assertEqual(walks[other.x][other.y] < Infinity, true, `${name} should have a way to ${other.player}.`)

      const near = { TREE: 0, ROCK: 0, WATER: 0, GOLD: 0 }
      terrain.forEach((column, x) => column.forEach((type, y) => {
        if (type === 'GOLD') assertEqual(walks[x][y] < Infinity, true, `The gold at [${x},${y}] should be within reach of ${name}.`)
        if (type in near && walks[x][y] < 2 * SIGHT && Math.hypot(x - start.x, y - start.y) <= SIGHT) near[type]++
      }))
      for (const [type, least] of Object.entries({ TREE: 10, ROCK: 2, WATER: 3, GOLD: 2 })) {
        assertEqual(near[type] >= least, true, `${type} near ${name}: ${near[type]}.`)
      }
    }
  }
})
