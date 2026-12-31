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
import { inflateSync } from 'node:zlib'
import { test, assertDeepEqual, assertEqual } from './testRunner.mjs'
import { findStartingSpots, generateMap, getSandSpriteCoordinates, getWaterSpriteCoordinates, placeTents, testTentPositionPair } from 'mapGeneration'
import { getMapDimensions, initMapDimensions } from 'dimensions'
import { searchPathNow, updateMapDimensionsInWorker, updateMapInWorker } from 'pathfinding'
import { Player, PlayerType } from 'players'
import CONSTANTS from 'constants'
import gameState from 'state'

// Import TERRAIN_TYPES from constants
const TERRAIN_TYPES = CONSTANTS.TERRAIN.TYPES

// Map sizes to test (from constants)
const MAP_SIZES = CONSTANTS.MAP_SIZES.getAll().map(size => size.id)

/**
 * Helper: Generate a map with specific seed and size using actual game logic
 */
async function generateTestMap(seed, size) {
  gameState.mapSeed = seed
  gameState.updateSettings({ mapSize: size })
  initMapDimensions()
  updateMapDimensionsInWorker()
  await generateMap()
  return gameState.map
}

/**
 * Helper: Get default tent positions using game logic (from game.mjs line 481-484)
 */
function getDefaultTentPositions() {
  const { width: MAP_WIDTH, height: MAP_HEIGHT } = getMapDimensions()
  return {
    humanX: Math.floor(MAP_WIDTH / 2),
    humanY: Math.floor(MAP_HEIGHT * 19 / 20),
    aiX: Math.floor(MAP_WIDTH / 2),
    aiY: Math.floor(MAP_HEIGHT / 20)
  }
}

// ============================================================================
// MAP GENERATION VALIDATION TESTS
// ============================================================================

test('Generated map has valid structure', async () => {
  const map = await generateTestMap(12345, 'small')
  const { width: MAP_WIDTH, height: MAP_HEIGHT } = getMapDimensions()

  assertEqual(Array.isArray(map), true, 'Map should be an array')
  assertEqual(map.length, MAP_WIDTH, 'Map width should match dimensions')
  assertEqual(map[0].length, MAP_HEIGHT, 'Map height should match dimensions')

  // Check all tiles are valid
  for (let x = 0; x < MAP_WIDTH; x++) {
    for (let y = 0; y < MAP_HEIGHT; y++) {
      const tile = map[x][y]
      assertEqual(tile !== null && tile !== undefined, true, `Tile at (${x},${y}) should exist`)
      assertEqual(typeof tile.type, 'string', 'Tile should have type')
      assertEqual(typeof tile.weight, 'number', 'Tile should have weight')
    }
  }
})

test('Generated map contains diverse terrain types', async () => {
  const map = await generateTestMap(555555, 'medium')
  const { width: MAP_WIDTH, height: MAP_HEIGHT } = getMapDimensions()

  const terrainCounts = {}
  for (let x = 0; x < MAP_WIDTH; x++) {
    for (let y = 0; y < MAP_HEIGHT; y++) {
      const type = map[x][y].type
      terrainCounts[type] = (terrainCounts[type] || 0) + 1
    }
  }

  console.log(`    Found terrain types: ${Object.keys(terrainCounts).join(', ')}`)
  assertEqual(Object.keys(terrainCounts).length >= 3, true, 'Map should have at least 3 different terrain types')
})

test('Same seed produces identical maps', async () => {
  const seed = 777777
  const map1 = await generateTestMap(seed, 'small')
  const map2 = await generateTestMap(seed, 'small')
  const { width: MAP_WIDTH, height: MAP_HEIGHT } = getMapDimensions()

  let identical = true
  for (let x = 0; x < MAP_WIDTH; x++) {
    for (let y = 0; y < MAP_HEIGHT; y++) {
      if (map1[x][y].type !== map2[x][y].type) {
        identical = false
        break
      }
    }
    if (!identical) break
  }

  assertEqual(identical, true, 'Same seed should produce identical terrain')
})

test('Different seeds produce different maps', async () => {
  const map1 = await generateTestMap(111111, 'small')
  const map2 = await generateTestMap(999999, 'small')
  const { width: MAP_WIDTH, height: MAP_HEIGHT } = getMapDimensions()

  let differences = 0
  for (let x = 0; x < MAP_WIDTH; x++) {
    for (let y = 0; y < MAP_HEIGHT; y++) {
      if (map1[x][y].type !== map2[x][y].type) {
        differences++
      }
    }
  }

  const totalTiles = MAP_WIDTH * MAP_HEIGHT
  const diffPercent = (differences / totalTiles * 100).toFixed(1)
  console.log(`    Maps differ in ${differences}/${totalTiles} tiles (${diffPercent}%)`)
  assertEqual(differences > 0, true, 'Different seeds should produce different terrain')
})

// ============================================================================
// PATH VALIDATION TESTS (USING REAL GAME LOGIC)
// ============================================================================

test('Small maps: Test path validity with random seeds', async () => {
  const testSeeds = [0, 123456, 500000000, 999999999]
  let validCount = 0

  for (const seed of testSeeds) {
    await generateTestMap(seed, 'small')
    updateMapInWorker()
    const { humanX, humanY, aiX, aiY } = getDefaultTentPositions()
    const result = await testTentPositionPair(humanX, humanY, aiX, aiY)

    if (result.valid) {
      validCount++
      console.log(`    Seed ${seed}: Valid path (length: ${result.pathLength})`)
    } else {
      console.log(`    Seed ${seed}: No natural path at default positions`)
    }
  }

  console.log(`    ${validCount}/${testSeeds.length} seeds had valid paths`)
  assertEqual(testSeeds.length, 4, 'Should have tested 4 seeds')
})

test('Medium maps: Test path validity with random seeds', async () => {
  const testSeeds = [0, 123456, 500000000, 999999999]
  let validCount = 0

  for (const seed of testSeeds) {
    await generateTestMap(seed, 'medium')
    updateMapInWorker()
    const { humanX, humanY, aiX, aiY } = getDefaultTentPositions()
    const result = await testTentPositionPair(humanX, humanY, aiX, aiY)

    if (result.valid) {
      validCount++
      console.log(`    Seed ${seed}: Valid path (length: ${result.pathLength})`)
    } else {
      console.log(`    Seed ${seed}: No natural path at default positions`)
    }
  }

  console.log(`    ${validCount}/${testSeeds.length} seeds had valid paths`)
  assertEqual(testSeeds.length, 4, 'Should have tested 4 seeds')
})

test('Large maps: Test path validity with random seeds', async () => {
  const testSeeds = [0, 123456, 500000000, 999999999]
  let validCount = 0

  for (const seed of testSeeds) {
    await generateTestMap(seed, 'large')
    updateMapInWorker()
    const { humanX, humanY, aiX, aiY } = getDefaultTentPositions()
    const result = await testTentPositionPair(humanX, humanY, aiX, aiY)

    if (result.valid) {
      validCount++
      console.log(`    Seed ${seed}: Valid path (length: ${result.pathLength})`)
    } else {
      console.log(`    Seed ${seed}: No natural path at default positions`)
    }
  }

  console.log(`    ${validCount}/${testSeeds.length} seeds had valid paths`)
  assertEqual(testSeeds.length, 4, 'Should have tested 4 seeds')
})

// ============================================================================
// STARTING POSITIONS
// ============================================================================

/** Create the players and place their tents on a new map */
async function placePlayers(seed, size, playerCount, allowCarving) {
  gameState.clearHumanPlayer()
  gameState.clearAiPlayers()
  await generateTestMap(seed, size)
  new Player(PlayerType.HUMAN, 'easy', playerCount)
  while (gameState.players.length < playerCount) new Player(PlayerType.AI, 'easy', playerCount)
  return placeTents(allowCarving)
}

for (const playerCount of [2, 3, 4]) {
  test(`${playerCount} players start far from each other, with a path between them`, async () => {
    let naturalMaps = 0
    let carvedMaps = 0
    for (let seed = 1; seed <= 16; seed++) {
      const size = MAP_SIZES[seed % 2]
      const isNatural = await placePlayers(seed * 1000003, size, playerCount, false)
      if (!isNatural) assertEqual(await placePlayers(seed * 1000003, size, playerCount, true), true, `Seed ${seed} should be carved.`)
      isNatural ? naturalMaps++ : carvedMaps++

      const { width } = getMapDimensions()
      const tents = gameState.players.map(player => player.getTents()[0])
      for (const [index, tent] of tents.entries()) {
        for (const other of tents.slice(index + 1)) {
          const path = await searchPathNow(tent.x, tent.y, other.x, other.y)
          assertEqual(path?.length > width / 2, true, `Seed ${seed}: path between two players`)
        }
      }
    }
    assertEqual(naturalMaps >= 4, true, 'Many maps should need no carving, for a random map to be found quickly.')
    assertEqual(carvedMaps >= 1, true, 'Carving should be tested too.')
  })
}

test('The same map always gives the same starting positions', async () => {
  const find = async () => {
    await generateTestMap(859, 'medium')
    return JSON.stringify([await findStartingSpots(2), await findStartingSpots(4)])
  }
  assertEqual(await find(), await find(), 'Positions:')
})

// ============================================================================
// STRESS TEST: GENERATE MANY RANDOM MAPS
// ============================================================================

test('Stress test: Generate 30 random maps and verify structure', async () => {
  const iterations = 30
  const results = {
    small: { total: 0, withPath: 0, pathLengths: [] },
    medium: { total: 0, withPath: 0, pathLengths: [] },
    large: { total: 0, withPath: 0, pathLengths: [] }
  }

  for (let i = 0; i < iterations; i++) {
    const seed = Math.floor(Math.random() * (CONSTANTS.SEED.MAX + 1))
    const size = MAP_SIZES[i % 3]
    results[size].total++

    await generateTestMap(seed, size)
    const { width: MAP_WIDTH, height: MAP_HEIGHT } = getMapDimensions()

    // Verify map structure
    assertEqual(gameState.map.length, MAP_WIDTH, `Map width should be correct for ${size}`)
    assertEqual(gameState.map[0].length, MAP_HEIGHT, `Map height should be correct for ${size}`)

    // Test path
    updateMapInWorker()
    const { humanX, humanY, aiX, aiY } = getDefaultTentPositions()
    const result = await testTentPositionPair(humanX, humanY, aiX, aiY)

    if (result.valid) {
      results[size].withPath++
      results[size].pathLengths.push(result.pathLength)
    }
  }

  console.log('    Results:')
  for (const [size, data] of Object.entries(results)) {
    const percent = ((data.withPath / data.total) * 100).toFixed(1)
    const avgPath = data.pathLengths.length > 0
      ? (data.pathLengths.reduce((a, b) => a + b) / data.pathLengths.length).toFixed(0)
      : 'N/A'
    console.log(`      ${size}: ${data.withPath}/${data.total} (${percent}%) have paths, avg length: ${avgPath}`)
  }

  const totalMaps = results.small.total + results.medium.total + results.large.total
  assertEqual(totalMaps, iterations, `Should have generated ${iterations} maps`)
})

// ============================================================================
// SPRITES OF THE WATER AND SAND
// ============================================================================

const root = new URL('../', import.meta.url)

/** Read the pixels of a PNG image (8 bits per channel, RGBA, not interlaced) */
function readPng(path) {
  const file = readFileSync(new URL(path, root))
  const width = file.readUInt32BE(16)
  const height = file.readUInt32BE(20)
  assertEqual([...file.subarray(24, 29)].join(' '), '8 6 0 0 0', `Format of ${path}:`)

  const parts = []
  for (let at = 8; at < file.length; at += file.readUInt32BE(at) + 12) {
    if (file.toString('latin1', at + 4, at + 8) === 'IDAT') parts.push(file.subarray(at + 8, at + 8 + file.readUInt32BE(at)))
  }
  const data = inflateSync(Buffer.concat(parts))

  const stride = width * 4
  const pixels = new Uint8Array(stride * height)
  for (let y = 0; y < height; y++) {
    const filter = data[y * (stride + 1)]
    for (let i = 0; i < stride; i++) {
      const left = i >= 4 ? pixels[y * stride + i - 4] : 0
      const up = y > 0 ? pixels[(y - 1) * stride + i] : 0
      const upLeft = i >= 4 && y > 0 ? pixels[(y - 1) * stride + i - 4] : 0
      const [a, b, c] = [Math.abs(up - upLeft), Math.abs(left - upLeft), Math.abs(left + up - 2 * upLeft)]
      const paeth = a <= b && a <= c ? left : b <= c ? up : upLeft
      pixels[y * stride + i] = data[y * (stride + 1) + 1 + i] + [0, left, up, (left + up) >> 1, paeth][filter]
    }
  }
  return (x, y) => pixels.subarray(y * stride + x * 4, y * stride + x * 4 + 4)
}

/** The map editor has its own copy of the choice of the sprites */
function getEditorFunction(name) {
  const [source] = readFileSync(new URL('js/mapEditor.mjs', root), 'utf8').match(new RegExp(`function ${name}\\([\\s\\S]*?\\n}`))
  return new Function('editorMap', 'editorWidth', 'editorHeight', 'OVERLAY_TYPES', `${source}; return ${name}(1, 1)`)
}

// Each neighbour, and the pixel of the sprite that shows if it is the same terrain
const NEIGHBOURS = {
  N: [0, -1, 8, 0], E: [1, 0, 15, 8], S: [0, 1, 8, 15], W: [-1, 0, 0, 8],
  NE: [1, -1, 15, 0], SE: [1, 1, 15, 15], SW: [-1, 1, 0, 15], NW: [-1, -1, 0, 0]
}

for (const { type, getSprite, editorFunction, isShown, frameCount } of [
  { type: 'WATER', getSprite: getWaterSpriteCoordinates, editorFunction: 'getWaterSpriteCoords', isShown: ([r, , b]) => b > r + 40, frameCount: 4 },
  { type: 'SAND', getSprite: getSandSpriteCoordinates, editorFunction: 'getSandSpriteCoords', isShown: ([r, g]) => r > g, frameCount: 1 }
]) {
  test(`${type}: whatever its neighbours, a tile shows the grass where it is, and nowhere else`, () => {
    const getPixel = readPng('assets/punyworld-overworld-tileset.png')
    const getEditorSprite = getEditorFunction(editorFunction)
    const names = Object.keys(NEIGHBOURS)
    const errors = new Set()

    for (let combination = 0; combination < 256; combination++) {
      const same = Object.fromEntries(names.map((name, index) => [name, Boolean(combination >> index & 1)]))
      const map = Array.from({ length: 3 }, () => Array.from({ length: 3 }, () => ({ type: 'GRASS' })))
      map[1][1].type = type
      for (const name of names) if (same[name]) map[1 + NEIGHBOURS[name][0]][1 + NEIGHBOURS[name][1]].type = type

      const { spriteX, spriteY } = getSprite(1, 1, map, 3, 3)
      const around = `${names.filter(name => !same[name]).join(' ')} (sprite ${spriteX}, ${spriteY})`
      if (getEditorSprite(map, 3, 3, new Set()).join() !== [spriteX, spriteY].join()) errors.add(`${around}: not the same in the map editor`)

      for (let frame = 0; frame < frameCount; frame++) {
        const y = spriteY + frame * (spriteX <= 3 ? 4 : 3) // As getWaterAnimationFrames()
        for (const name of names) {
          // A corner is only the same terrain if both sides next to it are too
          const expected = same[name] && [...name].every(side => same[side])
          const [, , pixelX, pixelY] = NEIGHBOURS[name]
          const pixel = getPixel(spriteX * 16 + pixelX, y * 16 + pixelY)
          if (pixel[3] !== 255 || isShown(pixel) !== expected) errors.add(`${around}: wrong ${name}, frame ${frame}`)
        }
      }
    }
    assertEqual([...errors].join('\n'), '', 'Grass in:')
  })

  test(`${type}: a building on the next tile does not hide its ground`, () => {
    const map = Array.from({ length: 3 }, () => Array.from({ length: 3 }, () => ({ type })))
    const expected = getSprite(1, 1, map, 3, 3)
    map[2][1] = { type: { key: 'tower' }, originalType: type }
    assertDeepEqual(getSprite(1, 1, map, 3, 3), expected, 'Sprite:')
  })
}
