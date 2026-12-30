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
 * What a dead unit leaves behind, only for the display: it falls, then a sword marks the place for a while.
 */

export { addRemains, clearRemains, drawRemains }

'use strict'

import { getTileSize } from 'dimensions'
import * as PIXI from 'pixijs'
import { getPlayerTexture } from 'playerColors'
import { containers } from 'renderer'
import { getGameTime } from 'simulation'
import { UNIT_SPRITE_SIZE, sprites, unitsMaskTextures } from 'sprites'
import { getFallSprite } from 'unitSprites'
import { isPositionVisible } from 'visibility'

// Times of game since the death (ms)
const SWORD_START = 1500
const FADE_START = 7000
const END = 8000

const remains = new Map() // Dead unit → { time, sprite }

/** Call when a unit dies */
function addRemains(unit) {
  remains.set(unit, { time: getGameTime(), sprite: null })
}

/** Call before a new game: its clock starts again from zero */
function clearRemains() {
  for (const { sprite } of remains.values()) if (sprite && !sprite.destroyed) sprite.destroy()
  remains.clear()
}

/** Draw the units falling and the swords. Call once per frame. */
function drawRemains() {
  const SPRITE_SIZE = getTileSize()

  for (const [unit, remain] of remains) {
    const age = getGameTime() - remain.time
    if (age >= END) {
      if (!remain.sprite?.destroyed) remain.sprite?.destroy() // Also removes it from its container
      remains.delete(unit)
      continue
    }

    // The containers are replaced with the renderer
    if (remain.sprite?.parent !== containers.world) remain.sprite = containers.world.addChild(new PIXI.Sprite())

    const { sprite } = remain
    sprite.visible = isPositionVisible(Math.round(unit.x / SPRITE_SIZE), Math.round(unit.y / SPRITE_SIZE))
    if (age < SWORD_START) {
      // Same place as the living unit
      sprite.texture = getPlayerTexture(getFallSprite(unit, age), unitsMaskTextures[unit.spriteName], unit.owner.color)
      sprite.position.set(unit.x - UNIT_SPRITE_SIZE / 4, unit.y - UNIT_SPRITE_SIZE / 4 - 2)
    } else {
      sprite.texture = sprites.tile_21_41
      sprite.position.set(unit.x, unit.y)
    }
    sprite.zIndex = unit.y + SPRITE_SIZE / 2 // Behind the living units standing there
    sprite.alpha = Math.min(1, (END - age) / (END - FADE_START))
  }
}
