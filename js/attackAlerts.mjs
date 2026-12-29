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

export { getAttackAlerts, initAttackAlerts }

'use strict'

import { getTileSize } from 'dimensions'
import { isOnScreen, playAlertSound } from 'gameSounds'
import { getGameTime } from 'simulation'
import gameState from 'state'
import { WorkerUnit } from 'unit'

/**
 * Warns the player that their base is attacked: the minimap shows where, and a sound is played
 * if the place is not on the screen. Only buildings and workers count: soldiers are there to fight.
 */

const SAME_PLACE = 10 // Tiles: the hits closer than this belong to the same attack
const DISPLAY_DURATION = 4000 // How long it is shown after the last hit (ms, game time)
const QUIET_DURATION = 15000 // Without any hit for this long, the next one is a new attack (ms, game time)

let attacks = [] // { x, y, start, lastHit }, in tiles and game time

/** Follow the events of the simulation. Call once, when the game is loaded. */
function initAttackAlerts() {
  gameState.events.on('target-hit', ({ target }) => onHit(target))
  gameState.events.on('projectile-hit', ({ projectile }) => onHit(projectile.target))
  gameState.events.on('game-status-changed', (status) => {
    if (status === 'initialize' || status === 'menu') attacks = []
  })
}

function onHit(target) {
  if (!gameState.humanPlayer || target?.owner !== gameState.humanPlayer) return
  const isWorker = target instanceof WorkerUnit
  if (target.currentNode && !isWorker) return // Another unit: a building has no currentNode

  const x = isWorker ? Math.round(target.x / getTileSize()) : target.x
  const y = isWorker ? Math.round(target.y / getTileSize()) : target.y
  const now = getGameTime()
  attacks = attacks.filter(attack => now - attack.lastHit < QUIET_DURATION)

  const known = attacks.find(attack => Math.max(Math.abs(attack.x - x), Math.abs(attack.y - y)) <= SAME_PLACE)
  if (known) {
    Object.assign(known, { x, y, lastHit: now }) // The attack may move
    return
  }
  attacks.push({ x, y, start: now, lastHit: now })
  if (!isOnScreen(x, y)) playAlertSound()
}

/** The attacks to show now: { x, y } in tiles, and the time since they started (ms) */
function getAttackAlerts() {
  const now = getGameTime()
  return attacks.filter(attack => now - attack.lastHit < DISPLAY_DURATION).map(({ x, y, start }) => ({ x, y, age: now - start }))
}
