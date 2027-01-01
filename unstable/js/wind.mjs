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

export { blowWind, getSwayingTexture, getWindOffset, isGusty }

'use strict'

import * as PIXI from 'pixijs'
import { worldObjectSpriteMap } from 'renderer'
import { getGameTime } from 'simulation'
import gameState from 'state'

/** The wind blows to the right: it carries the clouds, the smoke and the leaves, and makes the trees lean. */

const CLOUD_SPEED = [0.009, 0.003] // Pixels of the game per ms
const SWAY_INTERVAL = 110 // Time of game between two moves of the trees (ms)
const TILE = 16
const MARGIN = 2 // Room on each side of a leaning tree

const swaying = new Map() // Place of a tree in the tileset → [straight, leaning, leaning more]
let sheet = null // One picture for all of them: PixiJS draws them all together
let lastSway = 0

/** How far the wind has pushed the clouds, in pixels of the game */
function getWindOffset() {
  const time = getGameTime()
  return { x: time * CLOUD_SPEED[0], y: time * CLOUD_SPEED[1] }
}

/** Strength of the wind on a tile, from 0 to 1. The gusts cross the map to the right. */
function getWind(x, y, time) {
  const wave = Math.sin(x * 0.22 - time * 0.0011 + Math.sin(y * 0.31) * 1.3) * 0.6 + Math.sin(x * 0.09 + y * 0.13 - time * 0.00047) * 0.4
  return Math.max(0, wave)
}

/** Whether a gust is strong enough to tear leaves off the tree of this tile */
const isGusty = (x, y) => getWind(x, y, getGameTime()) > 0.75

/** The image of a tree, straight or leaning. The higher, the further its pixels are pushed. */
function getSwayingTexture(texture, lean) {
  // Not by texture: each game creates its own, and the sheet would soon be full
  const key = `${texture.frame.x},${texture.frame.y}`
  if (!swaying.has(key)) swaying.set(key, createLeaningTextures(texture))
  return swaying.get(key)[lean]
}

function createLeaningTextures(texture) {
  const COLUMNS = 3
  const CELL = TILE + 2 * MARGIN
  if (!sheet) {
    const canvas = document.createElement('canvas')
    canvas.width = COLUMNS * CELL
    canvas.height = 16 * CELL
    sheet = { ctx: canvas.getContext('2d'), rows: 0, source: new PIXI.ImageSource({ resource: canvas, scaleMode: 'nearest' }) }
  }
  const row = sheet.rows++
  const { x, y } = texture.frame
  const textures = [0, 1, 2].map(lean => {
    const left = lean * CELL, top = row * CELL
    for (let line = 0; line < TILE; line++) {
      // The trunk and the shadow at its foot do not move
      const push = line < 5 ? lean : line < 10 ? Math.ceil(lean / 2) : 0
      sheet.ctx.drawImage(texture.source.resource, x, y + line, TILE, 1, left + MARGIN + push, top + line, TILE, 1)
    }
    return new PIXI.Texture({
      source: sheet.source,
      frame: new PIXI.Rectangle(left, top, CELL, TILE),
      orig: new PIXI.Rectangle(0, 0, TILE, TILE),
      trim: new PIXI.Rectangle(-MARGIN, 0, CELL, TILE)
    })
  })
  sheet.source.update()
  return textures
}

/** Make the trees lean. Call once per frame. */
function blowWind() {
  const time = getGameTime()
  if (Math.abs(time - lastSway) < SWAY_INTERVAL) return
  lastSway = time
  const isBlowing = gameState.settings.lightEffects
  for (const sprite of worldObjectSpriteMap.values()) {
    if (!sprite.visible || !sprite._treeTexture) continue
    const wind = isBlowing ? getWind(sprite._tileX, sprite._tileY, time) : 0
    // A tree does not stay still in a gust
    const shake = Math.sin(time * 0.006 + sprite._tileX * 2.1 + sprite._tileY * 3.7) * 0.18
    const strength = wind + (wind > 0.25 ? shake : 0)
    sprite.texture = getSwayingTexture(sprite._treeTexture, strength > 0.75 ? 2 : strength > 0.38 ? 1 : 0)
  }
}
