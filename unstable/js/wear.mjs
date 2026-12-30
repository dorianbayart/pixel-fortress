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

export { WEAR_CELL, getWearStats, clearWear, getWearTexture, updateWear, wearGround }

'use strict'

import { getMapDimensions, getTileSize } from 'dimensions'
import * as PIXI from 'pixijs'
import { getGameTime } from 'simulation'
import { isPositionVisible } from 'visibility'

/**
 * Grass worn by the units: where they always walk, a path appears. The more they pass, the clearer it is.
 * It is an image of one pixel per cell of the ground, read when the terrain is drawn (see terrainBitmaps.mjs).
 * The grass grows again, but only where the player sees it: nothing changes in the fog.
 */

const WEAR_CELL = 2 // Side of a cell, in pixels of the game
const STEP_WEAR = 24 // Added by each footprint, out of 255
const REGROWTH_INTERVAL = 5000 // Time of game for the grass to recover 1 (ms)
const UPLOAD_INTERVAL = 500

let cells = null // [y * width + x] → 0 (grass) to 255
let width = 0
let height = 0
let texture = null
let hasChanged = false
let lastUpload = 0
let lastRegrowth = 0

/** Image of the wear, created for each new map */
function getWearTexture() {
  if (!texture) {
    const map = getMapDimensions()
    width = map.width * getTileSize() / WEAR_CELL
    height = map.height * getTileSize() / WEAR_CELL
    cells = new Uint8Array(width * height)
    texture = new PIXI.Texture({ source: new PIXI.BufferImageSource({ resource: cells, width, height, format: 'r8unorm', scaleMode: 'nearest' }) })
  }
  return texture
}

/** Call before a new game */
function clearWear() {
  texture?.destroy(true)
  texture = cells = null
  hasChanged = false
  lastUpload = lastRegrowth = 0
}

/** For the tests: how many cells are worn, and how much at most */
const getWearStats = () => ({ worn: cells.reduce((count, value) => count + (value > 60), 0), max: cells.reduce((max, value) => Math.max(max, value), 0) })

/** A foot on the grass, at this position in pixels */
function wearGround(x, y) {
  if (!cells) return
  const column = Math.floor(x / WEAR_CELL), row = Math.floor(y / WEAR_CELL)
  for (let dx = -1; dx <= 1; dx++) {
    for (let dy = -1; dy <= 1; dy++) {
      if (column + dx < 0 || column + dx >= width || row + dy < 0 || row + dy >= height) continue
      const cell = (row + dy) * width + column + dx
      cells[cell] = Math.min(255, cells[cell] + (dx || dy ? STEP_WEAR / 3 : STEP_WEAR))
    }
  }
  hasChanged = true
}

/** Let the grass grow, and show what has changed. Call once per frame. */
function updateWear() {
  if (!cells) return
  const time = getGameTime()
  if (time - lastRegrowth >= REGROWTH_INTERVAL) {
    lastRegrowth = time
    const cellsPerTile = getTileSize() / WEAR_CELL
    for (let i = 0; i < cells.length; i++) {
      if (cells[i] === 0) continue
      if (!isPositionVisible(Math.floor(i % width / cellsPerTile), Math.floor(i / width / cellsPerTile))) continue
      cells[i]--
      hasChanged = true
    }
  }
  if (!hasChanged || time - lastUpload < UPLOAD_INTERVAL) return
  lastUpload = time
  hasChanged = false
  texture.source.update()
}
