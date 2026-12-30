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
 * What the player last saw of the places now hidden by the fog, only for the display. Nothing changes there
 * until one of its units or buildings sees the place again, whatever happens in the meantime:
 * - the enemy buildings stay, in grey, even if they have been upgraded or destroyed;
 * - the trees that have been felled still stand.
 */

export { clearLastSeen, drawLastSeen, getHiddenBuildings, getHiddenStumps, onTreeDepleted }

'use strict'

import CONSTANTS from 'constants'
import { getTileSize } from 'dimensions'
import * as PIXI from 'pixijs'
import { getGreyTexture } from 'playerColors'
import { containers, drawLevel } from 'renderer'
import { getGameTime } from 'simulation'
import { ShadowKind, addShadow } from 'shadows'
import gameState from 'state'
import { showDepletedTree } from 'terrainSprites'
import { getBuildingLeft, getBuildingSprite, getLevelSprite } from 'unitSprites'
import { isBuildingVisible, isPositionVisible } from 'visibility'

const seenBuildings = new Map() // Enemy building → { x, y, extraTile, texture, levelTexture, sprite }, as the player last saw it
const hiddenStumps = new Set() // { x, y } of the trees felled out of its sight
let lastStumpCheck = 0

/** Call before a new game */
function clearLastSeen() {
  for (const building of seenBuildings.keys()) forget(building)
  hiddenStumps.clear()
  lastStumpCheck = 0
}

/** The tiles { x, y, extraTile } of the enemy buildings the player remembers but does not see. They may be gone. */
function getHiddenBuildings() {
  return [...seenBuildings.values()].filter(seen => !isBuildingVisible(seen))
}

/** The tiles of the trees that the player does not know to be felled */
function getHiddenStumps() {
  return hiddenStumps
}

/** Call when a tree has no wood left */
function onTreeDepleted({ x, y }) {
  if (isPositionVisible(x, y)) showDepletedTree(x, y)
  else hiddenStumps.add({ x, y })
}

/** Remember what the player sees now, and draw what it no longer sees. Call once per frame. */
function drawLastSeen() {
  if (!gameState.settings.fogOfWar) return

  for (const ai of gameState.aiPlayers) {
    for (const building of ai.getBuildings()) {
      if (isBuildingVisible(building)) remember(building)
    }
  }

  for (const [building, seen] of seenBuildings) {
    const isVisible = isBuildingVisible(seen)
    if (isVisible && gameState.map[seen.x][seen.y].building !== building) forget(building) // The player sees that it is gone
    else if (!isVisible) drawInGrey(seen)
    else if (seen.sprite) seen.sprite.visible = false // The building itself is drawn
  }

  // Not more often than the fog changes: there may be hundreds of them
  if (getGameTime() - lastStumpCheck < CONSTANTS.FOG_OF_WAR.UPDATE_INTERVAL) return
  lastStumpCheck = getGameTime()
  for (const stump of hiddenStumps) {
    if (!isPositionVisible(stump.x, stump.y)) continue
    showDepletedTree(stump.x, stump.y)
    hiddenStumps.delete(stump)
  }
}

function remember(building) {
  if (!seenBuildings.has(building)) seenBuildings.set(building, { sprite: null })
  const { x, y, extraTile } = building
  Object.assign(seenBuildings.get(building), { x, y, extraTile, texture: getBuildingSprite(building), levelTexture: getLevelSprite(building.level) })
}

function forget(building) {
  const { sprite } = seenBuildings.get(building)
  if (!sprite?.destroyed) sprite?.destroy() // Also removes it from its container
  seenBuildings.delete(building)
}

function drawInGrey(seen) {
  const SPRITE_SIZE = getTileSize()

  // The containers are replaced with the renderer
  if (seen.sprite?.parent !== containers.world) {
    seen.sprite = containers.world.addChild(new PIXI.Sprite(getGreyTexture(seen.texture)))
    addShadow(seen.sprite, ShadowKind.BUILDING, seen.texture.height)
  }

  const { y, sprite, texture, levelTexture } = seen
  sprite.visible = true
  sprite.texture = getGreyTexture(texture)
  sprite.position.set(getBuildingLeft(seen) * SPRITE_SIZE, (y + 1) * SPRITE_SIZE - texture.height)
  sprite.zIndex = (y + 1) * SPRITE_SIZE
  drawLevel(sprite, levelTexture && getGreyTexture(levelTexture))
}
