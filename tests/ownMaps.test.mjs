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
 * Tests for the player's own maps: opened from a file, which may have been made by anyone, or made with the editor
 */

import { readFileSync } from 'node:fs'
import { Building } from 'building'
import { addOwnMap, countAiPositions, getOwnMaps, loadCustomMap } from 'maps'
import { test, assertDeepEqual, assertEqual } from './testRunner.mjs'

/** A small map that can be played */
const createMap = (changes = {}) => ({
  name: 'Test',
  mapSize: { width: 20, height: 30 },
  terrain: Array.from({ length: 20 }, () => Array.from({ length: 30 }, () => 'GRASS')),
  startingPositions: [{ player: 'human', x: 3, y: 25 }, { player: 'ai_1', x: 3, y: 4 }],
  ...changes
})

test('A map of the player can be chosen like the others', async () => {
  const buildings = [{ type: 'tower', owner: 'human', x: 5, y: 25 }]
  const { id, problem } = addOwnMap(createMap({ id: 'custom_4698963', size: 'medium', buildings }))
  assertEqual(problem, undefined, 'Problem:')
  const map = await loadCustomMap(id)
  assertEqual(getOwnMaps()[0], map, 'It should be in the list.')
  assertEqual(map.id, id, 'It should not take the place of the map with the identifier of its file:')
  assertEqual(map.size, '20x30', 'Size, whatever the file says:')
  assertDeepEqual(map.buildings, buildings, 'Buildings:')
  assertEqual(countAiPositions(map), 1, 'Room for the AIs:')
})

test('A map that has been changed replaces the previous one', async () => {
  const [first, other, second] = ['Same', 'Other', 'Same'].map(name => addOwnMap(createMap({ name })).id)
  assertEqual(getOwnMaps().slice(0, 2).map(({ id }) => id).join(' '), `${second} ${other}`, 'The last one first:')
  assertEqual(getOwnMaps().some(({ id }) => id === first), false, 'The previous one should be gone.')
})

test('A file that is not a map is refused', () => {
  const column = Array.from({ length: 30 }, () => 'GRASS')
  const files = {
    nothing: null,
    text: 'map',
    list: [],
    'no terrain': createMap({ terrain: undefined }),
    'unknown terrain': createMap({ terrain: Array.from({ length: 20 }, () => column.with(3, 'LAVA')) }),
    'property of any object': createMap({ terrain: Array.from({ length: 20 }, () => column.with(3, 'constructor')) }),
    'building as a terrain': createMap({ terrain: Array.from({ length: 20 }, () => column.with(3, 'BUILDING')) }),
    'missing column': createMap({ terrain: Array.from({ length: 19 }, () => column) }),
    'too small': createMap({ mapSize: { width: 2, height: 2 }, terrain: [['GRASS', 'GRASS'], ['GRASS', 'GRASS']] }),
    'too big': createMap({ mapSize: { width: 1e9, height: 1e9 } }),
    'no positions': createMap({ startingPositions: undefined }),
    'wrong buildings': createMap({ buildings: {} })
  }
  const count = getOwnMaps().length
  for (const [name, file] of Object.entries(files)) assertEqual(addOwnMap(file).problem, 'invalid', `${name}:`)
  assertEqual(getOwnMaps().length, count, 'Nothing should be added:')
})

test('A map needs a start for the player and for an opponent', () => {
  const [human, ai] = createMap().startingPositions
  assertEqual(addOwnMap(createMap({ startingPositions: [] })).problem, 'noStart', 'Empty:')
  assertEqual(addOwnMap(createMap({ startingPositions: [ai, { ...human, x: 20 }] })).problem, 'noStart', 'Outside the map:')
  assertEqual(addOwnMap(createMap({ startingPositions: [human, { ...ai, player: 'ai_2' }] })).problem, 'noEnemy', 'Without the first AI:')
})

test('What is wrong in a map is left out', async () => {
  const { id } = addOwnMap(createMap({
    name: { toString: () => 'Trap' },
    description: 12,
    seed: 'abc',
    unknown: true,
    startingPositions: [...createMap().startingPositions, null, { player: 'ai_2', x: 500, y: 2 }],
    buildings: [null, { type: 'tower', owner: 'human', x: 'constructor', y: 'prototype' }, { type: 'tower', owner: 'human', x: 1.5, y: 2 }, { type: 'well', owner: 'human', x: 1, y: 2 }]
  }), 'From the file')
  const map = await loadCustomMap(id)
  assertEqual(map.name, 'From the file', 'Name:')
  assertEqual(`${map.description}|${map.seed}|${map.unknown}`, '|null|undefined', 'Description, seed and unknown field:')
  assertEqual(map.startingPositions.map(({ player }) => player).join(' '), 'human ai_1', 'Players:')
  assertEqual(map.buildings.map(({ type }) => type).join(' '), 'well', 'Buildings:')
})

test('The palette of the map editor has every building, with its image', () => {
  const source = readFileSync(new URL('../js/mapEditor.mjs', import.meta.url), 'utf8')
  const [palette] = source.match(/const BUILDING_DEFS = \[[\s\S]*?\n\]/)
  const [images] = source.match(/const BUILDING_SPRITES = \{[\s\S]*?\n\}/)
  const expected = Object.values(Building.TYPES).map(({ key }) => key).sort().join(' ')
  assertEqual([...palette.matchAll(/type: '(\w+)'/g)].map(match => match[1]).sort().join(' '), expected, 'Palette:')
  assertEqual([...images.matchAll(/^ {2}(\w+):/gm)].map(match => match[1]).sort().join(' '), expected, 'Images:')
})

test('Every problem of a map has its message', () => {
  const { problems } = JSON.parse(readFileSync(new URL('../locales/en.json', import.meta.url), 'utf8')).ownMaps
  assertEqual(Object.keys(problems).sort().join(' '), 'invalid noEnemy noStart', 'Messages:')
})
