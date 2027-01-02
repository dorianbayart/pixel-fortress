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

export { drawGround, drawMap, getLand, getTroops, loadPictures }

'use strict'

import CONSTANTS from 'constants'
import { getSandSpriteCoordinates, getWaterSpriteCoordinates } from 'mapGeneration'
import { getTerrainType, loadCustomMap } from 'maps'
import { recolor } from 'playerColors'
import { PerlinNoise } from 'utils'

/**
 * The pictures of the skirmish page (see skirmish.mjs): the armies, with a piece of the chosen map under their feet,
 * and the small maps of the list.
 * Uses modules of the game: load it with import(), after loadGame().
 */

const { TYPES } = CONSTANTS.TERRAIN
const TILE = 16
const TILESET = { relativeToRoot: 'assets/punyworld-overworld-tileset.png', mask: 'assets/punyworld-overworld-tileset-Mask.png' }

// ── Pictures ───────────────────────────────────────────────────

const pictures = new Map() // Path → image
let units = null // assets/unitsSpritesDescription.json
let loading = null

/** Already downloaded by the game: see loading.mjs. Call it before drawing */
function loadPictures() {
  loading ??= downloadPictures().catch(error => {
    loading = null // Try again next time
    throw error
  })
  return loading
}

async function downloadPictures() {
  units = await (await fetch('./assets/unitsSpritesDescription.json')).json()
  const names = new Set(Object.values(ARMIES).flat().map(([name]) => name))
  const paths = [TILESET, ...[...names].map(name => units[name])].flatMap(({ relativeToRoot, mask }) => [relativeToRoot, mask])
  await Promise.all(paths.map(async path => {
    const image = new Image()
    image.src = path
    await image.decode()
    pictures.set(path, image)
  }))
}

function createCanvas(width, height) {
  return Object.assign(document.createElement('canvas'), { width, height })
}

// ── Armies ─────────────────────────────────────────────────────

/** Who waits beside the tent: name of the sprite, then its place from the middle of the army, in pixels of the game */
const ARMIES = {
  player: [['archer', -30, 7], ['knight', -14, -6], ['warrior', 12, -9], ['human-soldier', 30, 1]],
  easy: [['human-soldier', -17, 2], ['human-soldier', 16, -2]],
  medium: [['archer', -24, 6], ['warrior', -12, -5], ['warrior', 20, -2]],
  hard: [['archer', -28, 8], ['knight', -16, -5], ['warrior', 9, -9], ['knight', 27, -3]]
}
const STARTING_TENT = [13, 14, 15, 16].map(x => ({ x: x * TILE, y: 42 * TILE - 20, width: TILE, height: 20 })) // As in unitSprites.mjs

const recolored = new Map() // Only the sprites shown here, for each hue tried by the player

/** A piece of a picture, in the colour of a player */
function getSprite({ relativeToRoot, mask }, hue, { x, y, width, height }) {
  const key = [relativeToRoot, hue, x, y].join()
  if (recolored.has(key)) return recolored.get(key)

  const read = (path) => {
    const canvas = createCanvas(width, height)
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    ctx.drawImage(pictures.get(path), x, y, width, height, 0, 0, width, height)
    return { canvas, ctx, image: ctx.getImageData(0, 0, width, height) }
  }
  const { canvas, ctx, image } = read(relativeToRoot)
  recolor(image.data, read(mask).image.data, hue)
  ctx.putImageData(image, 0, 0)
  recolored.set(key, canvas)
  return canvas
}

/**
 * The tent and the units of a player
 * @param {string} army - 'player', or the difficulty of the AIs
 * @param {number} hue - Of the player (0–360)
 * @param {number} [count] - Only the last units, on a small screen
 * @returns {Array<{frames: HTMLCanvasElement[], x: number, bottom: number}>} From the back to the front
 */
function getTroops(army, hue, count = Infinity) {
  const isPlayer = army === 'player'
  const direction = isPlayer ? 'e' : 'w' // Face to face
  const tent = { frames: STARTING_TENT.map(frame => getSprite(TILESET, hue, frame)), x: isPlayer ? -4 : 4, bottom: 26 }
  const soldiers = ARMIES[army].slice(-count).sort((a, b) => b[2] - a[2]).map(([name, x, bottom]) => {
    const width = units[name].width ?? 32, height = units[name].height ?? 32
    const frames = Object.values(units[name].static).map(({ [direction]: frame }) => getSprite(units[name], hue, { x: frame.x * width, y: frame.y * height, width, height }))
    return { frames, x, bottom }
  })
  return [tent, ...soldiers]
}

// ── Terrain ────────────────────────────────────────────────────

const lands = new Map() // The files are heavy: each one is only read once

/**
 * The terrain of a map
 * @param {{id: string, type?: string, seed?: number, size: string}} map - Made of its seed and its size if its type is 'seed'
 * @returns {Promise<{width: number, height: number, terrain: string[][], starts: Array<{x: number, y: number}>}|null>}
 */
async function getLand({ id, type, seed, size }) {
  const key = type === 'seed' ? `${seed} ${size}` : id
  if (lands.has(key)) return lands.get(key)

  let land = null
  if (type === 'seed') {
    const { width, height } = CONSTANTS.MAP_SIZES.getById(size)
    const noise = new PerlinNoise(seed)
    const terrain = Array.from({ length: width }, (_, x) => Array.from({ length: height }, (_, y) => getTerrainType(noise, x, y).type))
    land = { width, height, terrain, starts: [] }
  } else {
    const mapData = await loadCustomMap(id)
    if (!mapData) return null // Try again next time
    land = { ...mapData.mapSize, terrain: mapData.terrain, starts: mapData.startingPositions }
  }
  lands.set(key, land)
  return land
}

const clamp = (value, max) => Math.min(max, Math.max(0, value))

/** Around the map, its edge goes on */
const getType = ({ width, height, terrain }, x, y) => terrain[clamp(x, width - 1)][clamp(y, height - 1)]

/** Always the same number for a tile: the map looks the same each time it is shown */
function hash(x, y) {
  let number = Math.imul(x, 374761393) + Math.imul(y, 668265263) | 0
  number = Math.imul(number ^ (number >>> 13), 1274126177)
  return (number ^ (number >>> 16)) >>> 1
}

let goldSprite = null

/** Tinted like in the game */
function getGoldSprite() {
  if (goldSprite) return goldSprite
  goldSprite = createCanvas(TILE, TILE)
  const ctx = goldSprite.getContext('2d')
  const { x: [x], y: [y] } = TYPES.GOLD.spriteRange
  const draw = () => ctx.drawImage(pictures.get(TILESET.relativeToRoot), x * TILE, y * TILE, TILE, TILE, 0, 0, TILE, TILE)
  draw()
  ctx.globalCompositeOperation = 'multiply'
  ctx.fillStyle = `#${CONSTANTS.BITMAP_RENDERING.GOLD_TINT.toString(16).padStart(6, '0')}`
  ctx.fillRect(0, 0, TILE, TILE)
  ctx.globalCompositeOperation = 'destination-in' // Only the gold, not the grass around it
  draw()
  return goldSprite
}

/**
 * Draw a piece of a map, at the size of its pictures
 * @param {HTMLCanvasElement} canvas
 * @param {Object} land - From getLand()
 * @param {{x: number, y: number, columns: number, rows: number}} piece - In tiles. It may be partly outside the map
 * @param {(x: number, y: number) => boolean} [isCleared] - Tiles of the piece that only have grass
 */
function drawPiece(canvas, land, { x: startX, y: startY, columns, rows }, isCleared = () => false) {
  const OBSTACLES = [TYPES.WATER.type, TYPES.TREE.type, TYPES.ROCK.type, TYPES.GOLD.type]
  const map = Array.from({ length: columns }, (_, x) => Array.from({ length: rows }, (_, y) => {
    const type = getType(land, startX + x, startY + y)
    return { type: OBSTACLES.includes(type) && isCleared(x, y) ? TYPES.GRASS.type : type }
  }))

  canvas.width = columns * TILE
  canvas.height = rows * TILE
  const ctx = canvas.getContext('2d')
  const draw = (spriteX, spriteY, x, y) => ctx.drawImage(pictures.get(TILESET.relativeToRoot), spriteX * TILE, spriteY * TILE, TILE, TILE, x * TILE, y * TILE, TILE, TILE)

  for (let x = 0; x < columns; x++) {
    for (let y = 0; y < rows; y++) {
      const { type } = map[x][y]
      if (type === TYPES.SAND.type || type === TYPES.WATER.type) {
        const { spriteX, spriteY } = (type === TYPES.SAND.type ? getSandSpriteCoordinates : getWaterSpriteCoordinates)(x, y, map, columns, rows)
        draw(spriteX, spriteY, x, y)
        continue
      }
      const number = hash(startX + x, startY + y)
      draw(number % 3, (number >> 4) % 3, x, y)
      const { tiles, spriteRange } = TYPES[type]
      if (tiles) draw(...tiles[(number >> 7) % tiles.length], x, y)
      else if (type === TYPES.GOLD.type) ctx.drawImage(getGoldSprite(), x * TILE, y * TILE)
      else if (type !== TYPES.GRASS.type) draw(spriteRange.x[0], spriteRange.y[0], x, y)
    }
  }
}

/** How varied a piece of map is: the share of each type of terrain counts up to a limit */
function getVariety(counts, total, limits) {
  return Object.entries(limits).reduce((sum, [type, [limit, weight]]) => sum + Math.min(limit, (counts[type] ?? 0) / total) / limit * weight, 0)
}

const GROUND_VARIETY = { WATER: [0.18, 1.2], TREE: [0.3, 1], SAND: [0.2, 1], ROCK: [0.1, 1], GRASS: [0.3, 1] }
const BLOCKED_COST = 14 // Of the tiles that have to be cleared under the armies

/**
 * Draw the piece of a map where the armies have the most room and the most to see around them
 * @param {HTMLCanvasElement} canvas
 * @param {Object} land - From getLand()
 * @param {Object} options
 * @param {number} options.columns - Size of the piece, in tiles
 * @param {number} options.rows
 * @param {Array<{x: number, y: number}>} options.feet - Middle of each army, in tiles
 * @param {number} options.reach - Half the width of an army, in tiles
 */
function drawGround(canvas, land, { columns, rows, feet, reach }) {
  const isUnderArmy = (x, y) => feet.some(foot => ((x + 0.5 - foot.x) / reach) ** 2 + ((y + 0.5 - foot.y) / 2) ** 2 < 1)
  const tiles = []
  for (let x = 0; x < columns; x++) {
    for (let y = 0; y < rows; y++) tiles.push([x, y, isUnderArmy(x, y)])
  }

  // A bit outside the map too. Fewer places are tried on the very big ones
  const { WATER, TREE, ROCK } = TYPES
  const MARGIN = 4, step = Math.max(2, Math.round(Math.max(land.width, land.height) / 60))
  let best = -Infinity, piece = { x: 0, y: 0 }
  for (let startX = -MARGIN; startX <= Math.max(-MARGIN, land.width - columns + MARGIN); startX += step) {
    for (let startY = -MARGIN; startY <= Math.max(-MARGIN, land.height - rows + MARGIN); startY += step) {
      const counts = {}
      let blocked = 0
      for (const [x, y, isUnder] of tiles) {
        const type = getType(land, startX + x, startY + y)
        counts[type] = (counts[type] ?? 0) + 1
        if (isUnder && (type === WATER.type || type === TREE.type || type === ROCK.type)) blocked++
      }
      const score = getVariety(counts, tiles.length, GROUND_VARIETY) - blocked / tiles.length * BLOCKED_COST
      if (score > best) {
        best = score
        piece = { x: startX, y: startY }
      }
    }
  }
  drawPiece(canvas, land, { ...piece, columns, rows }, isUnderArmy)
}

/**
 * The picture of a map in the list: the whole map in small, with a white square on each place where a player may start.
 * It does not tell who starts where: the places are drawn at random (see choosePlaces() in game.mjs)
 */
function drawMap(canvas, { width, height, terrain, starts }) {
  const PICTURE_SIZE = 256, START_SIZE = 0.06 // Of the longest side of the map
  const COLORS = CONSTANTS.MINIMAP.COLORS
  const longest = Math.max(width, height)
  const scale = Math.max(1, Math.round(PICTURE_SIZE / longest)) // Pixels for each tile
  canvas.width = width * scale
  canvas.height = height * scale
  const ctx = canvas.getContext('2d')

  for (let x = 0; x < width; x++) {
    for (let y = 0; y < height; y++) {
      ctx.fillStyle = `#${(COLORS[terrain[x][y]] ?? COLORS.GRASS).toString(16).padStart(6, '0')}`
      ctx.fillRect(x * scale, y * scale, scale, scale)
    }
  }

  const side = Math.round(longest * START_SIZE * scale), edge = Math.round(side / 5)
  for (const start of starts) {
    const x = Math.round((start.x + 0.5) * scale - side / 2), y = Math.round((start.y + 0.5) * scale - side / 2)
    ctx.fillStyle = '#1a0f0a' // So that it stands out on the sand too
    ctx.fillRect(x - edge, y - edge, side + 2 * edge, side + 2 * edge)
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(x, y, side, side)
  }
}
