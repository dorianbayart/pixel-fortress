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

export { drawUnitLevels, setUnitLevel }

'use strict'

import { getDaylight } from 'daylight'
import * as PIXI from 'pixijs'
import { containers } from 'renderer'
import { getGameTime } from 'simulation'
import gameState from 'state'

/** The level of a unit is a ring at its feet: bronze at level 2, silver at level 3, gold from level 4 */

const COLORS = [0xC77B45, 0xE8EEF2, 0xFFD23F]
const RING = [ // Its front half: the other one would be behind the unit
  '#............#',
  '#............#',
  '.#..........#.',
  '..##......##..',
  '....######....'
]
const RING_X = 9 // Position in the image of the unit
const RING_Y = 21

const rings = new Map() // Sprite of a unit → { ring, level }
let ringTexture = null

function createRingTexture() {
  const canvas = Object.assign(document.createElement('canvas'), { width: RING[0].length, height: RING.length })
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#fff'
  RING.forEach((line, y) => [...line].forEach((pixel, x) => { if (pixel === '#') ctx.fillRect(x, y, 1, 1) }))
  return new PIXI.Texture({ source: new PIXI.ImageSource({ resource: canvas, scaleMode: 'nearest' }) })
}

/** Tell the level of the unit shown by a sprite. Call each time it is drawn. */
function setUnitLevel(sprite, level) {
  if (!(level > 1)) return // Workers have none
  if (!rings.has(sprite)) rings.set(sprite, { ring: null, level })
  rings.get(sprite).level = level
}

/** Draw the rings over the light of the night, which would hide them. Call once per frame, after the units. */
function drawUnitLevels() {
  if (rings.size === 0) return
  ringTexture ??= createRingTexture()
  const { night } = getDaylight(getGameTime())
  for (const [sprite, shown] of rings) {
    if (sprite.destroyed || !sprite.parent) {
      if (shown.ring && !shown.ring.destroyed) shown.ring.destroy()
      rings.delete(sprite)
      continue
    }
    // The containers are emptied or replaced for a new game or a new renderer
    if (shown.ring?.parent !== containers.glow) shown.ring = containers.glow.addChild(new PIXI.Sprite(ringTexture))
    const { ring, level } = shown
    ring.visible = sprite.visible
    ring.tint = COLORS[Math.min(level, 4) - 2]
    ring.alpha = gameState.settings.lightEffects ? 1 - 0.25 * night : 1
    ring.position.set(sprite.x + RING_X, sprite.y + sprite.texture.height - 32 + RING_Y) // Not rounded: it would shake when the unit walks
  }
}
