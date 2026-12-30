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
 * Tests for what the player is shown of the map: the fog of war, the minimap and the ground
 */

import { test, assertEqual } from './testRunner.mjs'
import 'gameLoop' // Same loading order as the game: the display modules import each other
import CONSTANTS from 'constants'
import { initMapDimensions, getMapDimensions } from 'dimensions'
import { clearFogBitmap, fillFogPixels } from 'fogBitmaps'
import { initFogOfWar, renderFog } from 'fogOfWar'
import { clearLastSeen, drawLastSeen, getHiddenStumps, onTreeDepleted } from 'lastSeen'
import { fillMinimapColors } from 'minimap'
import { containers } from 'renderer'
import { nextTick } from 'simulation'
import { loadSprites } from 'sprites'
import gameState from 'state'
import { getTileSprites, prepareTerrain } from 'terrainSprites'
import { getHumanGrids, initVisibility } from 'visibility'

const COLORS = CONSTANTS.MINIMAP.COLORS

test('The fog hides what is unknown, and darkens what is no longer seen', () => {
  const pixels = new Uint8Array(2 * 3 * 4)
  // Two columns of three tiles
  fillFogPixels(pixels, [[0, 0.5, 1], [1, 1, 0.05]], [[true, true, true], [false, true, true]])
  const alphaAt = (x, y) => pixels[(y * 2 + x) * 4 + 3]
  assertEqual(alphaAt(0, 0), 0, 'Seen:')
  assertEqual(alphaAt(0, 1), Math.round(0.35 * 255), 'Hardly seen:')
  assertEqual(alphaAt(0, 2), Math.round(0.7 * 255), 'Explored, but no longer seen:')
  assertEqual(alphaAt(1, 0), 255, 'Unknown:')
  assertEqual(alphaAt(1, 1), Math.round(0.7 * 255), 'Explored next to the unknown:')
  assertEqual(alphaAt(1, 2), 0, 'Well seen:')
})

test('The minimap shows the terrain, the units and the buildings, but nothing hidden by the fog', () => {
  const { map } = gameState
  gameState.clearHumanPlayer()
  gameState.clearAiPlayers()
  gameState.updateSettings({ mapSize: 'small', fogOfWar: true, gameMode: 'classic' })
  initMapDimensions()
  const { width, height } = getMapDimensions()
  gameState.map = Array.from({ length: width }, () => Array.from({ length: height }, () => ({ type: 'GRASS', weight: 2 })))
  const createPlayer = (id, color, units, buildings) => ({ id, color, knownChests: new Set(), getUnits: () => units, getBuildings: () => buildings })
  const human = createPlayer('human', 0x112233, [{ x: 5 * 16 + 9, y: 6 * 16 + 3 }], [{ x: 7, y: 8 }])
  const ai = createPlayer('ai_1', 0xaabbcc, [{ x: 9 * 16, y: 9 * 16 }, { x: 10 * 16, y: 10 * 16 }], [{ x: 12, y: 12 }])
  gameState.map[1][2] = { type: 'WATER' }
  gameState.map[7][8] = { type: { key: 'quarry' }, originalType: 'ROCK' }
  gameState.map[12][12] = { type: { key: 'quarry' }, originalType: 'ROCK' }

  Object.defineProperty(gameState, 'players', { value: [human, ai], configurable: true })
  Object.defineProperty(gameState, 'humanPlayer', { value: human, configurable: true })
  try {
    initVisibility()
    const { fogGrid, exploredGrid } = getHumanGrids()
    for (let x = 0; x < width; x++) {
      fogGrid[x].fill(1)
      exploredGrid[x].fill(x < 20)
    }
    fogGrid[9][9] = 0

    const colors = new Uint32Array(width * height)
    fillMinimapColors(colors)
    const bytes = new Uint8Array(colors.buffer)
    const colorAt = (x, y) => {
      const i = (y * width + x) * 4
      return `${((bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2]).toString(16).padStart(6, '0')} ${bytes[i + 3]}`
    }
    const expected = (hex) => `${hex.toString(16).padStart(6, '0')} 255`
    assertEqual(colorAt(1, 2), expected(COLORS.WATER), 'Water:')
    assertEqual(colorAt(3, 3), expected(COLORS.GRASS), 'Grass:')
    assertEqual(colorAt(25, 3), expected(COLORS.UNEXPLORED), 'Unknown:')
    assertEqual(colorAt(5, 6), expected(human.color), 'Unit of the player:')
    assertEqual(colorAt(7, 8), expected(human.color), 'Building of the player:')
    assertEqual(colorAt(9, 9), expected(ai.color), 'Enemy it sees:')
    assertEqual(colorAt(10, 10), expected(COLORS.GRASS), 'Enemy in the fog:')
    assertEqual(colorAt(12, 12), expected(COLORS.ROCK), 'Enemy building in the fog, still a rock for the player:')
  } finally {
    delete gameState.players
    delete gameState.humanPlayer
    gameState.map = map
  }
})

test('Nothing covers the map when the fog of war is disabled', () => {
  const { fog } = containers
  let sprites = 0
  containers.fog = { addChild: () => sprites++ }
  Object.defineProperty(gameState, 'humanPlayer', { value: { id: 'human', knownChests: new Set() }, configurable: true })
  try {
    for (const fogOfWar of [true, false]) {
      sprites = 0
      gameState.updateSettings({ mapSize: 'small', fogOfWar })
      initMapDimensions()
      initVisibility()
      initFogOfWar()
      renderFog()
      assertEqual(sprites, fogOfWar ? 1 : 0, `Images of the fog, ${fogOfWar ? 'enabled' : 'disabled'}:`)
    }
  } finally {
    clearFogBitmap()
    containers.fog = fog
    delete gameState.humanPlayer
  }
})

/** Just enough of a PixiJS container to know what it shows. It gives its own sprites: PixiJS has a stand-in here */
class FakeWorld {
  drawn = new Set()
  addChild() {
    const sprite = { parent: this, children: [], position: { set() {} }, destroy: () => { sprite.destroyed = true; this.drawn.delete(sprite) } }
    this.drawn.add(sprite)
    return sprite
  }
}

test('The places hidden by the fog stay as the player last saw them', async () => {
  const { map } = gameState
  const { world } = containers
  const { document, fetch } = globalThis
  const { drawn } = containers.world = new FakeWorld()
  globalThis.document = { createElement: () => globalThis.__anything }
  globalThis.fetch = async () => ({ json: async () => ({}) })

  const owner = { id: 'ai_1', color: 0xaabbcc }
  const createBuilding = (x, y) => ({ x, y, owner, level: 1, type: { sprite_coords: { cyan: { x: 3, y: 41 } } } })
  const buildings = [createBuilding(5, 5), createBuilding(9, 9)]
  const ai = { ...owner, getBuildings: () => buildings, getUnits: () => [] }
  Object.defineProperty(gameState, 'aiPlayers', { value: [ai], configurable: true })
  Object.defineProperty(gameState, 'humanPlayer', { value: { id: 'human', knownChests: new Set() }, configurable: true })
  Object.defineProperty(gameState, 'players', { value: [ai], configurable: true })
  try {
    await loadSprites()
    gameState.updateSettings({ mapSize: 'small', fogOfWar: true })
    initMapDimensions()
    const { width, height } = getMapDimensions()
    gameState.map = Array.from({ length: width }, () => Array.from({ length: height }, () => ({ type: 'GRASS' })))
    for (const building of buildings) gameState.map[building.x][building.y].building = building
    initVisibility()
    const { fogGrid, exploredGrid } = getHumanGrids()
    const shown = () => {
      drawLastSeen()
      return [...drawn].filter(sprite => sprite.visible).length
    }

    assertEqual(shown(), 0, 'Never seen:')
    fogGrid[5][5] = 0
    assertEqual(shown(), 0, 'Seen now, the building itself is drawn:')
    fogGrid[5][5] = 1
    assertEqual(shown(), 1, 'No longer seen:')

    gameState.map[5][5].building = undefined
    buildings.shift()
    ai.isEliminated = true
    assertEqual(shown(), 1, 'Destroyed in the meantime by another player, this one does not know:')
    fogGrid[5][5] = 0
    assertEqual(shown(), 0, 'The player comes back:')
    fogGrid[5][5] = 1
    assertEqual(shown(), 0, 'And leaves again:')

    // On the minimap, with a tree felled out of sight
    const colors = new Uint32Array(width * height)
    const colorAt = (x, y) => {
      fillMinimapColors(colors)
      const [r, g, b] = new Uint8Array(colors.buffer, (y * width + x) * 4, 3)
      return (r << 16) | (g << 8) | b
    }
    const wait = () => { for (let i = 0; i < 15; i++) nextTick() }
    const seeAll = (isSeen) => { for (const [x, y] of [[9, 9], [12, 12]]) { fogGrid[x][y] = isSeen ? 0 : 1; exploredGrid[x][y] = true } }
    gameState.map[12][12].type = 'TREE'
    await prepareTerrain()
    seeAll(true)
    shown()
    assertEqual(colorAt(9, 9), owner.color, 'Building seen:')
    seeAll(false)
    assertEqual(shown(), 1, 'Another building, no longer seen:')
    gameState.map[12][12].type = 'DEPLETED_TREE'
    onTreeDepleted({ x: 12, y: 12 })
    wait()
    shown()
    assertEqual(colorAt(9, 9), COLORS.HIDDEN_BUILDING, 'Building in the fog:')
    assertEqual(colorAt(12, 12), COLORS.TREE, 'Tree felled in the fog, it still stands for the player:')
    seeAll(true)
    wait()
    assertEqual(shown(), 0, 'Everything is seen again:')
    assertEqual(colorAt(9, 9), owner.color, 'The building is still there:')
    assertEqual(colorAt(12, 12), COLORS.DEPLETED_TREE, 'The tree is not:')
    assertEqual(getHiddenStumps().size, 0, 'Nothing left to discover:')
  } finally {
    clearLastSeen()
    delete gameState.aiPlayers
    delete gameState.players
    delete gameState.humanPlayer
    gameState.map = map
    containers.world = world
    Object.assign(globalThis, { document, fetch })
  }
})

test('The ground is under the buildings that are on the map from the start', async () => {
  const { map } = gameState
  const { document, fetch } = globalThis
  globalThis.document = { createElement: () => globalThis.__anything }
  globalThis.fetch = async () => ({ json: async () => ({}) })
  try {
    await loadSprites()
    gameState.updateSettings({ mapSize: 'small' })
    initMapDimensions()
    const { width, height } = getMapDimensions()
    gameState.map = Array.from({ length: width }, () => Array.from({ length: height }, () => ({ type: 'GRASS' })))
    const terrains = ['TREE', 'ROCK', 'WATER', 'DEPLETED_TREE'] // Not the gold: its image needs the graphics card
    terrains.forEach((originalType, x) => { gameState.map[x][5] = { type: { key: 'quarry' }, originalType } })
    await prepareTerrain()
    // Without it, the tree cannot be drawn once the building is destroyed
    terrains.forEach((terrain, x) => assertEqual(Boolean(getTileSprites(x, 5).sprite), true, `${terrain}:`))
  } finally {
    gameState.map = map
    Object.assign(globalThis, { document, fetch })
  }
})
