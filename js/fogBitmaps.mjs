/* Pixel Fortress - Fog of War Bitmap Rendering System
 * Copyright (C) 2024-2025 Dorian Bayart
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
 * GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License
 * along with this program. If not, see <https://www.gnu.org/licenses/>.
 */

'use strict'

import * as PIXI from 'pixijs'
import CONSTANTS from 'constants'
import { getTileSize } from 'dimensions'

/**
 * The fog is a small image of one pixel per tile, stretched over the whole map. The graphics card
 * blends the pixels when it stretches them, which gives soft edges.
 */

const FOG_UPDATE_INTERVAL_MS = CONSTANTS.BITMAP_RENDERING.FOG_UPDATE_INTERVAL_MS
const FOG_COLOR = CONSTANTS.FOG_OF_WAR.COLOR
const FOG_ALPHA_EXPLORED = CONSTANTS.FOG_OF_WAR.ALPHA_EXPLORED

let fogPixels = null // RGBA values of the image
let fogTexture = null
let fogSprite = null
let lastUpdateTime = 0

/**
 * Opacity of the fog on a tile
 * @param {boolean} isExplored - Whether the player has already seen the tile
 * @param {number} fogValue - 0 where the player sees best, 1 where it does not see
 * @returns {number} From 0 to 1
 */
function getFogAlpha(isExplored, fogValue) {
  if (!isExplored) return 1
  if (fogValue <= 0.1) return 0
  return fogValue > 0.9 ? FOG_ALPHA_EXPLORED : fogValue * FOG_ALPHA_EXPLORED
}

/**
 * Write the opacity of the fog of each tile
 * @param {Uint8Array} pixels - RGBA values of the image: one pixel per tile, row by row
 * @param {Array} fogGrid - Fog values, by column
 * @param {Array} exploredGrid - Explored tiles, by column
 */
function fillFogPixels(pixels, fogGrid, exploredGrid) {
  const width = fogGrid.length
  for (let x = 0; x < width; x++) {
    const fogColumn = fogGrid[x]
    const exploredColumn = exploredGrid[x]
    for (let y = 0; y < fogColumn.length; y++) {
      pixels[(y * width + x) * 4 + 3] = Math.round(getFogAlpha(exploredColumn[y], fogColumn[y]) * 255)
    }
  }
}

/** Create the image, all of the colour of the fog: only its opacity changes afterwards */
function createFogSprite(width, height) {
  fogPixels = new Uint8Array(width * height * 4)
  for (let i = 0; i < fogPixels.length; i += 4) {
    fogPixels.set([(FOG_COLOR >> 16) & 0xff, (FOG_COLOR >> 8) & 0xff, FOG_COLOR & 0xff], i)
  }
  const source = new PIXI.BufferImageSource({ resource: fogPixels, width, height, format: 'rgba8unorm', scaleMode: 'linear' })
  fogTexture = new PIXI.Texture({ source })
  const sprite = new PIXI.Sprite(fogTexture)
  sprite.scale.set(getTileSize())
  return sprite
}

/**
 * Display the fog. Call every frame: the image itself is only updated from time to time.
 * @param {Array} fogGrid - Fog values grid
 * @param {Array} exploredGrid - Explored tiles grid
 * @param {PIXI.Container} fogContainer - Where the fog is displayed
 */
function updateAndDisplayFog(fogGrid, exploredGrid, fogContainer) {
  if (!fogSprite) {
    fogSprite = createFogSprite(fogGrid.length, fogGrid[0].length)
    fogContainer.addChild(fogSprite)
    lastUpdateTime = -Infinity
  }
  fogSprite.visible = true

  const now = performance.now()
  if (now - lastUpdateTime < FOG_UPDATE_INTERVAL_MS) return
  lastUpdateTime = now
  fillFogPixels(fogPixels, fogGrid, exploredGrid)
  fogTexture.source.update()
}

/** Remove the fog: new game, or new renderer */
function clearFogBitmap() {
  fogSprite?.destroy() // Also removes it from its container
  fogTexture?.destroy(true)
  fogSprite = null
  fogTexture = null
  fogPixels = null
}

/**
 * Get fog sprite for external manipulation (e.g., visibility)
 * @returns {PIXI.Sprite}
 */
function getFogSprite() {
  return fogSprite
}

export {
  updateAndDisplayFog,  // Call every frame
  clearFogBitmap,
  fillFogPixels,
  getFogSprite
}
