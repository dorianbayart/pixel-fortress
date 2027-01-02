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

export { applyActions, clearActions, requestAction }

'use strict'

import { Building } from 'building'
import gameState from 'state'
import { isPositionExplored } from 'visibility'

/**
 * Actions of the player on the game. The interface requests them at any time,
 * the simulation applies them at the start of the next tick.
 * An action is plain data: { type, player, x, y, ... }, where x and y are the tile of the building.
 */
let requested = []

/**
 * Request an action, applied at the next tick.
 * @param {{type: 'build'|'upgrade'|'specialize'|'branch'|'sell'|'buy'|'research'|'improve-load', x: number, y: number}} action
 *   With `building` (key of Building.TYPES) to build, `into` (same) to specialize a building
 *   or a tower, `resource` to choose what a market sells or buys (null for nothing), `topic` for
 *   the research of a University. `player` is the id of the player who acts, the human player by default.
 */
function requestAction(action) {
  requested.push(action)
}

/** Forget the actions not applied yet (new game) */
function clearActions() {
  requested = []
}

/** Apply the requested actions, in order. Called at the start of a tick. */
function applyActions() {
  const actions = requested
  requested = []
  actions.forEach(applyAction)
}

/** Things may have changed since the request: an action no longer possible does nothing. */
function applyAction(action) {
  const player = gameState.players.find(({ id }) => id === (action.player ?? 'human'))
  if (!player || player.isEliminated) return
  const building = gameState.map[action.x]?.[action.y]?.building

  if (action.type === 'build') {
    const buildingType = Building.TYPES[action.building]
    const isFree = !building && !gameState.map[action.x]?.[action.y]?.chest && isPositionExplored(action.x, action.y, player)
    if (isFree && player.canAffordBuilding(buildingType)) player.addBuilding(action.x, action.y, buildingType)
    return
  }

  if (building?.owner !== player) return

  switch (action.type) {
    case 'upgrade':
      building.handleBuildingUpgrade()
      break
    case 'specialize':
      building.handleSpecialization(action.into)
      break
    case 'branch': {
      const branch = building.getBranchChoices?.()?.find(choice => choice.typeName === action.into)
      if (branch) building.handleBranchUpgrade(branch)
      break
    }
    case 'sell':
      building.setSellingResource(action.resource)
      break
    case 'buy':
      building.setBuyingResource(action.resource)
      break
    case 'research':
      building.startResearch?.(action.topic)
      break
    case 'improve-load':
      building.startLoadImprovement?.()
      break
  }
}
