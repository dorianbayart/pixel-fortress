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

export { getBuildingSprite, getUnitSprite, updateUnitSprites }

'use strict'

import CONSTANTS from 'constants'
import { getGameTime } from 'simulation'
import { sprites, unitsSprites, unitsSpritesDescription } from 'sprites'
import gameState from 'state'
import { TICK_MS } from 'tick'

/**
 * Chooses the sprite of each unit and building, from what the simulation says of them:
 * what a unit does (`animation`), the direction it goes, the type of a building.
 */

const PI = CONSTANTS.MATH.PI
const FRAME_DURATION = 300 // Time of game each frame of an animation lasts (ms)

const animations = new WeakMap() // Unit → { timer, sprite }

/** Texture of a unit */
function getUnitSprite(unit) {
  return animations.get(unit)?.sprite ?? unitsSprites[unit.spriteName]['static']['_0']['s']
}

/** Texture of a building (always the cyan one: see playerColors.mjs for the colour of its player) */
function getBuildingSprite(building) {
  const { x, y } = building.type.sprite_coords.cyan
  return sprites[`tile_${x}_${y}`]
}

/** Move on the animation of the units. Call after each tick. */
function updateUnitSprites() {
  const time = getGameTime()
  for (const player of gameState.players) {
    for (const unit of player.getUnits()) {
      // A unit without a goal keeps its last sprite. A new one gets its first: it may replace another unit
      if (unit.lastMoveUpdate === time || !animations.has(unit)) animate(unit)
    }
  }
}

function animate(unit) {
  let state = animations.get(unit)
  if (!state) animations.set(unit, state = { timer: 0, sprite: null })

  const frameCount = Object.keys(unitsSpritesDescription[unit.spriteName][unit.animation]).length
  state.timer = (state.timer + TICK_MS) % (frameCount * FRAME_DURATION)
  if (unit.directionX === null) return // It never moved: it faces the player

  const frame = unitsSprites[unit.spriteName][unit.animation][`_${state.timer / FRAME_DURATION | 0}`]
  state.sprite = frame?.[getDirection(unit)] ?? state.sprite
}

/** Direction of the sprite: 's', 'se', 'e', 'ne', 'n', 'nw', 'w' or 'sw' */
function getDirection({ directionX, directionY }) {
  const theta = -Math.atan2(directionY, directionX) // The y axis of the map goes down
  if (theta < -11*PI/12) return 'w'
  if (theta <= -7*PI/12) return 'sw'
  if (theta < -5*PI/12) return 's'
  if (theta < -PI/12) return 'se'
  if (theta < PI/12) return 'e'
  if (theta < 5*PI/12) return 'ne'
  if (theta < 7*PI/12) return 'n'
  if (theta < 11*PI/12) return 'nw'
  return 'w'
}
