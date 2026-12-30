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

export { getExplorationPercent, getHumanGrids, initVisibility, isBuildingVisible, isPositionExplored, isPositionVisible, updateVisibility }

'use strict'

import CONSTANTS from 'constants'
import { getMapDimensions, getTileSize } from 'dimensions'
import gameState from 'state'

/**
 * What each player sees and has explored. It belongs to the simulation: units only attack what
 * their player sees, and explore what it has not seen. Drawing the fog is in fogOfWar.mjs.
 */

let fogGridsByTeam = new Map() // Map<teamId, 2D array> - fog grid per team
let exploredGridsByTeam = new Map() // Map<teamId, 2D array> - explored grid per team
let exploredCountsByTeam = new Map() // Map<teamId, number> - how many tiles of the explored grid are true
let timeSinceUpdate = 0

/**
 * Get the team ID for a player
 * For now, each player is their own team (player === team)
 * In the future, this will support multiple players on the same team
 * @param {Player} player - The player object
 * @returns {string} - The team ID
 */
function getTeamId(player) {
  return player.id
}

/**
 * Initialize fog grids for a specific team
 * @param {string} teamId - The team ID
 * @returns {object} - Object containing fogGrid and exploredGrid
 */
function initTeamGrids(teamId) {
  const { width, height } = getMapDimensions()

  const fogGrid = Array(width).fill().map(() => Array(height).fill(1)) // 1 = fully fogged
  const exploredGrid = Array(width).fill().map(() => Array(height).fill(false)) // false = not explored

  fogGridsByTeam.set(teamId, fogGrid)
  exploredGridsByTeam.set(teamId, exploredGrid)
  exploredCountsByTeam.set(teamId, 0)

  return { fogGrid, exploredGrid }
}

/**
 * Get fog grids for a specific team (creates if not exists)
 * @param {string} teamId - The team ID
 * @returns {object} - Object containing fogGrid and exploredGrid
 */
function getTeamGrids(teamId) {
  if (!fogGridsByTeam.has(teamId)) {
    return initTeamGrids(teamId)
  }
  return {
    fogGrid: fogGridsByTeam.get(teamId),
    exploredGrid: exploredGridsByTeam.get(teamId)
  }
}

/**
 * Remember that a team has seen a tile
 * @returns {boolean} False if it already knew it
 */
function markExplored(teamId, exploredGrid, x, y) {
  if (exploredGrid[x][y]) return false
  exploredGrid[x][y] = true
  exploredCountsByTeam.set(teamId, exploredCountsByTeam.get(teamId) + 1)
  return true
}

/** What the human player sees, to draw the fog */
function getHumanGrids() {
  return getTeamGrids('human')
}

/**
 * Start a new game: nothing is explored, except around the first building of each player.
 * Call after the players and their buildings are created.
 */
function initVisibility() {
  if (!gameState.settings.fogOfWar) return

  fogGridsByTeam.clear()
  exploredGridsByTeam.clear()
  exploredCountsByTeam.clear()
  updateStartingVisibility()
  updateVisibility(0, true)
}

/**
 * Update visibility for a specific player
 * @param {Player} player - The player to update visibility for
 */
function updatePlayerVisibility(player) {
  const { width, height } = getMapDimensions()
  const teamId = getTeamId(player)
  const { fogGrid, exploredGrid } = getTeamGrids(teamId)

  // Reset fog to fully dark
  for (let x = 0; x < width; x++) {
    for (let y = 0; y < height; y++) {
      fogGrid[x][y] = 1 // 1 = fully fogged
    }
  }

  // Reveal areas around player's units
  const revealFromEntities = (entities) => {
    entities.forEach(entity => {
      if (!entity) return

      const tileX = entity.currentNode ? Math.round(entity.x / getTileSize()) : entity.x
      const tileY = entity.currentNode ? Math.round(entity.y / getTileSize()) : entity.y
      const visibilityRange = entity.visibilityRange / getTileSize()

      // Reveal circular area around entity
      const rangeSquared = visibilityRange * visibilityRange

      for (let dx = -Math.ceil(visibilityRange); dx <= Math.ceil(visibilityRange); dx++) {
        for (let dy = -Math.ceil(visibilityRange); dy <= Math.ceil(visibilityRange); dy++) {
          const distanceSquared = dx * dx + dy * dy

          if (distanceSquared <= rangeSquared) {
            const x = tileX + dx
            const y = tileY + dy

            // Check if within map bounds
            if (x >= 0 && x < width && y >= 0 && y < height) {
              // Defensive check: Ensure fogGrid[x] is an array
              if (!Array.isArray(fogGrid[x])) {
                fogGrid[x] = Array(height).fill(1) // Re-initialize this column
                exploredGrid[x] = Array(height).fill(false) // Re-initialize corresponding explored column
              }

              // Calculate fog factor based on distance (closer = clearer)
              const distanceFactor = Math.min(1, 1 - Math.log(0.4 + (Math.sqrt(distanceSquared) / visibilityRange)))

              // Brighter at center, darker at edges
              fogGrid[x][y] = Math.min(fogGrid[x][y], 1 - distanceFactor)

              // Mark as explored (emit event only for newly explored tiles)
              if (markExplored(teamId, exploredGrid, x, y)) {
                gameState.events.emit('tile-explored', { x, y, teamId })
              }
            }
          }
        }
      }
    })
  }

  // Update from player's units and buildings
  revealFromEntities(player.getUnits())
  revealFromEntities(player.getBuildings())
}

/**
 * Update the visibility grid based on unit and building positions for all players
 * @param {number} delay - Time since last update
 * @param {boolean} force - Force update regardless of interval
 */
function updateVisibility(delay, force = false) {
  timeSinceUpdate += delay

  // Only update at set intervals to save performance
  if (!force && timeSinceUpdate < CONSTANTS.FOG_OF_WAR.UPDATE_INTERVAL) {
    return
  }

  timeSinceUpdate = 0

  gameState.players.forEach(updatePlayerVisibility)
}

/**
 * Set initial visibility for a player's starting area
 * @param {Player} player - The player to update
 */
function updatePlayerStartingVisibility(player) {
  const { width, height } = getMapDimensions()
  const teamId = getTeamId(player)
  const { exploredGrid } = getTeamGrids(teamId)

  const startingBuildings = player.getBuildings()

  if (startingBuildings.length > 0) {
    const startBuilding = startingBuildings[0]
    const tileX = Math.floor(startBuilding.x)
    const tileY = Math.floor(startBuilding.y)
    const initialRange = 12 // Initial visibility range in tiles

    // Reveal a large area around starting position
    for (let dx = -initialRange; dx <= initialRange; dx++) {
      for (let dy = -initialRange; dy <= initialRange; dy++) {
        const distSq = dx*dx + dy*dy
        if (distSq > initialRange*initialRange) continue

        const x = tileX + dx
        const y = tileY + dy

        // Check if within map bounds
        if (x >= 0 && x < width && y >= 0 && y < height) {
          markExplored(teamId, exploredGrid, x, y)
        }
      }
    }
  }
}

/**
 * Set initial visibility for all players' starting areas
 */
function updateStartingVisibility() {
  gameState.players.forEach(updatePlayerStartingVisibility)
}

/**
 * Check if a position is visible
 * @param {number} x - X coordinate in tiles
 * @param {number} y - Y coordinate in tiles
 * @param {Player} player - Optional player to check visibility for (defaults to human player)
 * @returns {boolean} True if visible
 */
function isPositionVisible(x, y, player = null) {
  // Always return true if fog of war is disabled
  if (!gameState.settings?.fogOfWar) return true

  // Default to human player if no player specified
  const checkPlayer = player || gameState.humanPlayer
  if (!checkPlayer) return true

  const teamId = getTeamId(checkPlayer)
  const { fogGrid } = getTeamGrids(teamId)

  // Always return true if no grid exists
  if (!fogGrid) return true

  // Check if coordinates are valid
  if (x < 0 || x >= fogGrid.length || y < 0 || y >= fogGrid[0].length) {
    return false
  }

  // Return true if fog value is less than 0.9 (10% or more visible)
  return fogGrid[x][y] < 0.9
}

/**
 * Get the percentage of the map explored by a player (0–100).
 * @param {Player} player - Optional player (defaults to human player)
 * @returns {number} Percentage explored (0–100)
 */
function getExplorationPercent(player = null) {
  if (!gameState.settings?.fogOfWar) return 100
  const checkPlayer = player || gameState.humanPlayer
  if (!checkPlayer) return 0
  const { width, height } = getMapDimensions()
  const explored = exploredCountsByTeam.get(getTeamId(checkPlayer)) ?? 0
  return (explored / (width * height)) * 100
}

/**
 * Check if a position has been explored
 * @param {number} x - X coordinate in tiles
 * @param {number} y - Y coordinate in tiles
 * @param {Player} player - Optional player to check exploration for (defaults to human player)
 * @returns {boolean} True if explored
 */
function isPositionExplored(x, y, player = null) {
  // Always return true if fog of war is disabled
  if (!gameState.settings?.fogOfWar) return true

  // Default to human player if no player specified
  const checkPlayer = player || gameState.humanPlayer
  if (!checkPlayer) return true

  const teamId = getTeamId(checkPlayer)
  const { exploredGrid } = getTeamGrids(teamId)

  // Always return true if no grid exists
  if (!exploredGrid) return true

  // Check if coordinates are valid
  if (x < 0 || x >= exploredGrid.length || y < 0 || y >= exploredGrid[0].length) {
    return false
  }

  // Return true if the position has been explored
  return exploredGrid[x][y]
}

/**
 * Whether a player sees a building: one of its tiles is enough for a wide one
 * @param {{x: number, y: number, extraTile: ?{x: number, y: number}}} building
 * @param {Player} player - The human player by default
 */
function isBuildingVisible({ x, y, extraTile }, player = null) {
  return isPositionVisible(x, y, player) || (!!extraTile && isPositionVisible(extraTile.x, extraTile.y, player))
}
