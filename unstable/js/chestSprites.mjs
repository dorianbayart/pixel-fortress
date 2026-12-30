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
 * Draws the chests as the player last saw them: in grey in the fog, even if somebody has opened them since then.
 * Those opened in its sight stay open for a moment.
 */

export { clearChestSprites, drawChests, initChestSprites }

'use strict'

import { getTileSize } from 'dimensions'
import * as PIXI from 'pixijs'
import { getGreyTexture } from 'playerColors'
import { containers } from 'renderer'
import { ShadowKind, addShadow } from 'shadows'
import { getGameTime } from 'simulation'
import { sprites } from 'sprites'
import gameState from 'state'
import { isPositionVisible } from 'visibility'

// Times of game since a chest has been opened (ms)
const FADE_START = 3000
const END = 4000

const shown = new Map() // Chest → its sprite
const opened = new Map() // Chest → when it was opened

/** Call once, when the page loads */
function initChestSprites() {
  gameState.events.on('chest-opened', ({ chest }) => {
    if (isPositionVisible(chest.x, chest.y)) opened.set(chest, getGameTime())
  })
}

/** Call before a new game */
function clearChestSprites() {
  for (const chest of shown.keys()) remove(chest)
  opened.clear()
}

/** Call once per frame */
function drawChests() {
  const known = gameState.humanPlayer.knownChests
  for (const chest of known) if (!opened.has(chest)) draw(chest, sprites.tile_2_29)

  for (const [chest, time] of opened) {
    const age = getGameTime() - time
    if (age >= END) opened.delete(chest)
    else draw(chest, sprites.tile_3_29, Math.min(1, (END - age) / (END - FADE_START)))
  }

  for (const chest of shown.keys()) if (!known.has(chest) && !opened.has(chest)) remove(chest)
}

function draw(chest, texture, alpha = 1) {
  const SPRITE_SIZE = getTileSize()
  let sprite = shown.get(chest)
  if (sprite?.parent !== containers.world) { // The containers are replaced with the renderer
    sprite = containers.world.addChild(new PIXI.Sprite(texture))
    addShadow(sprite, ShadowKind.BUILDING, SPRITE_SIZE)
    sprite.position.set(chest.x * SPRITE_SIZE, chest.y * SPRITE_SIZE)
    sprite.zIndex = (chest.y + 0.5) * SPRITE_SIZE // A unit on the same tile is in front of it
    shown.set(chest, sprite)
  }
  sprite.texture = isPositionVisible(chest.x, chest.y) ? texture : getGreyTexture(texture)
  sprite.alpha = alpha
}

function remove(chest) {
  const sprite = shown.get(chest)
  if (!sprite.destroyed) sprite.destroy() // Also removes it from its container
  shown.delete(chest)
}
