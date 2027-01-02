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

export { initGame, tick }

'use strict'

import { applyActions, clearActions } from 'actions'
import { Building, findExtraTile } from 'building'
import { onGameLoop as campaignTick } from 'campaign'
import { placeChests, updateChests } from 'chests'
import CONSTANTS from 'constants'
import { initMapDimensions, setMapDimensions } from 'dimensions'
import { generateMap, placeTents } from 'mapGeneration'
import { applyCustomMap, countAiPositions, findPredefinedMap, loadCustomMap, rememberCustomMap } from 'maps'
import { deliverPaths, resetPaths, updateMapDimensionsInWorker, updateMapInWorker } from 'pathfinding'
import { Player, PlayerType } from 'players'
import { resetProjectiles, updateProjectiles } from 'projectile'
import { nextTick, resetSimulation, runTimers } from 'simulation'
import gameState from 'state'
import { TICK_MS } from 'tick'
import { initVisibility, updateVisibility } from 'visibility'

/**
 * The game itself: creates a game and advances it, tick by tick. It displays nothing: neither this
 * module nor those it imports may import a module that draws, plays a sound or touches the page.
 * They change the state and emit events; gameLoop.mjs runs the ticks and draws the result.
 */

const MAP_UPDATE_TICKS = Math.round(CONSTANTS.PATHFINDING.MAP_UPDATE_INTERVAL / TICK_MS)

let gameNumber = 0 // Incremented for each new game

/**
 * Choose where each player starts. In a skirmish, all the places are drawn at random, for the human player too.
 * The draw is kept in gameState.startingPlaces: starting the same map again gives the same game.
 * @param {number} count - Number of places on the map. There may be more of them than players
 * @param {boolean} isDrawn - False to leave them in the order of the map: the human player, then the AIs
 * @returns {number[]} Index of the place of each player, then of those left empty
 */
const choosePlaces = (count, isDrawn) => {
  const places = Array.from({ length: count }, (_, index) => index)
  if (!isDrawn) return places

  const known = gameState.startingPlaces?.filter(place => place < count)
  if (known?.length === count) return known

  for (let i = count - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1)) // Like the number of a random map: the game has not started yet
    ;[places[i], places[j]] = [places[j], places[i]]
  }
  gameState.startingPlaces = places
  return places
}

/** Who a place is for in the file of a map */
const getPlaceName = (place) => place === 0 ? 'human' : `ai_${place}`

/**
 * Place the buildings of a custom map. They belong to whoever starts at the place of their owner. Call after the starting Tents: the base of a player is its first building.
 * The game does not check the ground: whoever made the map has chosen it.
 * @param {Object} mapData - Map data from JSON
 * @param {number[]} places - Place of each player (see choosePlaces())
 */
const placeMapBuildings = ({ buildings = [] }, places) => {
  // The wide ones last: they take a tile that the others have left free
  const typeOf = ({ type }) => Object.values(Building.TYPES).find(({ key }) => key === type)
  const isWide = (building) => !!typeOf(building)?.isWide
  const inOrder = [...buildings].sort((a, b) => isWide(a) - isWide(b))
  inOrder.forEach(({ type, owner, x, y }) => {
    const player = gameState.players[places.findIndex(place => getPlaceName(place) === owner)]
    if (!player) return // The game may have fewer AIs than the map

    const buildingType = typeOf({ type })
    const tile = gameState.map[x]?.[y]
    if (!buildingType || !tile || tile.building || (buildingType.isWide && !findExtraTile({ x, y }))) {
      console.warn(`Building of the map ignored: ${type} at [${x},${y}]`)
      return
    }
    player.receiveBuilding(x, y, buildingType)
  })
}

/**
 * Create a new game with the current settings
 * @param {Object} [demoMap] - Map of the game behind the menu (see demoGame.mjs). The map chosen by the player is then left alone
 * @returns {Promise<boolean>} False if there is no map to play on
 */
const initGame = async (demoMap = null) => {
  resetSimulation()
  resetPaths()
  clearActions()
  resetProjectiles()
  gameNumber++

  // A predefined map may only be a seed and a size: it is generated like a random map
  const chosenMapId = demoMap ? null : gameState.customMapId
  const predefinedMap = chosenMapId ? await findPredefinedMap(chosenMapId) : null
  const isSeedMap = predefinedMap?.type === 'seed'
  if (isSeedMap) {
    gameState.updateSettings({ mapSize: predefinedMap.size })
    gameState.mapSeed = predefinedMap.seed
    initMapDimensions()
  }

  // Check if user wants to load a custom map
  const customMapId = isSeedMap ? null : chosenMapId
  if (customMapId) console.log(`Loading custom map: ${customMapId}`)
  const mapData = demoMap ?? (customMapId ? await loadCustomMap(customMapId) : null)

  // Create players (a custom map may not have room for all the AIs asked for)
  const { aiCount = 1, difficulty } = gameState.settings
  const playerCount = 1 + (mapData ? Math.min(aiCount, countAiPositions(mapData)) : aiCount)
  const isSkirmish = !demoMap && gameState.settings.gameMode !== 'campaign'
  const places = choosePlaces(mapData ? 1 + countAiPositions(mapData) : playerCount, isSkirmish)
  new Player(PlayerType.HUMAN, difficulty, playerCount)
  while (gameState.players.length < playerCount) new Player(PlayerType.AI, difficulty, playerCount)

  updateMapDimensionsInWorker()

  if (customMapId && !mapData) {
    console.error(`Failed to load custom map: ${customMapId}`)
    // Fall back to random generation
    gameState.customMapId = null
  }
  if (mapData) {
    // Apply the custom map data
    const success = await applyCustomMap(mapData)
    if (!success) {
      console.error(`Failed to apply custom map: ${mapData.id}`)
      return false
    }
    if (!demoMap) rememberCustomMap(mapData)

    // Set dimensions directly from the loaded map (not from constants)
    setMapDimensions(mapData.mapSize.width, mapData.mapSize.height)

    // Update map dimensions for the loaded map
    updateMapDimensionsInWorker()

    // Place tents at predefined positions
    gameState.players.forEach((player, index) => {
      const position = mapData.startingPositions.find(pos => pos.player === getPlaceName(places[index]))
      if (position) player.addBuilding(position.x, position.y, Building.TYPES.TENT)
    })
    placeMapBuildings(mapData, places)
    placeChests()

    updateMapInWorker()
    initVisibility()

    console.log(`✓ Custom map loaded successfully: ${mapData.name}`)
    return true
  }

  // Standard map generation (random or seed-based)
  const isRandomMode = gameState.mapSeed === null
  const userSpecifiedSeed = gameState.mapSeed

  console.log(isRandomMode ? 'Generating random map...' : `Generating map with seed ${userSpecifiedSeed}...`)

  if (isRandomMode) {
    // Random mode: Keep trying different seeds until we find a naturally valid one
    let attempts = 0
    let maxAttempts = 150
    let foundValidMap = false

    while (!foundValidMap && attempts < maxAttempts) {
      attempts++

      // Generate a new random seed for each attempt
      gameState.mapSeed = Math.floor(Math.random() * (CONSTANTS.SEED.MAX + 1))

      console.log(`Attempt ${attempts}: Trying seed ${gameState.mapSeed}`)
      await generateMap()

      const result = await placeTents(false, places) // false = no carving allowed

      if (result) {
        foundValidMap = true
        console.log(`✓ Found naturally valid map after ${attempts} attempts with seed ${gameState.mapSeed}`)
      } else {
        console.log(`  Seed ${gameState.mapSeed} has no natural path, trying another...`)
      }
    }

    if (!foundValidMap) {
      console.error(`Failed to find naturally valid map after ${maxAttempts} attempts`)
      return false
    }

  } else {
    // User specified a seed: Use smart placement + carving if needed
    console.log(`Using user-specified seed: ${userSpecifiedSeed}`)
    await generateMap()

    const result = await placeTents(true, places) // true = allow carving if needed

    if (!result) {
      console.error('Map generation failed unexpectedly!')
      return false
    }

    console.log(`✓ Map generated successfully with seed ${userSpecifiedSeed}`)
  }

  placeChests()
  updateMapInWorker() // Initial map update
  initVisibility()

  return true
}


// Lets everything already triggered finish: a message is handled after all the pending promises
const { port1: messageIn, port2: messageOut } = new MessageChannel()
const settle = () => new Promise(resolve => {
  messageIn.onmessage = resolve
  messageOut.postMessage(null)
})

/**
 * Advance the simulation by one tick.
 * The order of the steps matters: it is what makes a game reproducible.
 * @returns {Promise<boolean>} False if the game is over
 */
const tick = async () => {
  const game = gameNumber
  const isOver = () => game !== gameNumber || !gameState.isRunning

  // Start with nothing pending from the previous tick
  await settle()
  if (isOver()) return false // The player may have left the game in the meantime
  const currentTick = nextTick()

  // Give the paths requested earlier, and let the units, buildings and AI use them
  if (await deliverPaths()) await settle()
  if (isOver()) return false

  runTimers()
  applyActions()

  // Update map in worker periodically
  if (currentTick % MAP_UPDATE_TICKS === 0) updateMapInWorker()

  // Update players and units
  gameState.players.forEach(player => player.update(TICK_MS))

  // Check for game over condition (same for both skirmish and campaign). The game behind the menu has no end
  if (!gameState.isDemo && gameState.humanPlayer.getTents().length === 0) {
    gameState.gameStatus = 'gameOver'
    return false
  }

  // Check for win condition: the last one standing
  // (skirmish only — campaign win is handled by campaign.mjs phases)
  const isCampaign = gameState.settings.gameMode === 'campaign'
  if (!gameState.isDemo && (!isCampaign || gameState.campaignEliminatesAi)) {
    gameState.aiPlayers.forEach(ai => {
      if (!ai.isEliminated && ai.getTents().length === 0) ai.eliminate()
    })
    if (!isCampaign && gameState.aiPlayers.every(ai => ai.isEliminated)) {
      gameState.gameStatus = 'win'
      return false
    }
  }

  // Update projectiles (arrows in flight)
  updateProjectiles(TICK_MS)

  // Update what each player sees
  if (gameState.settings.fogOfWar) {
    updateVisibility(TICK_MS)
    updateChests()
  }

  // Update campaign state (phase triggers, AI script timers)
  if (gameState.settings.gameMode === 'campaign') {
    campaignTick(TICK_MS)
  }

  return true
}
