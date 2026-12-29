export { getTile, findPredefinedMap, exportMapToJSON, loadMapsManifest, getPredefinedMaps }

'use strict'

import CONSTANTS from 'constants'
import { getMapDimensions } from 'dimensions'
import { random, seedRandom } from 'simulation'
import gameState from 'state'

/**
 * Returns the tile at the specified coordinates.
 * @param {number} x - X coordinate
 * @param {number} y - Y coordinate
 * @returns {Object} Tile object
 */
const getTile = (x, y) => gameState.map[x]?.[y]

// Cache for the maps manifest
let mapsManifestCache = null

/**
 * Load the maps manifest from seeds.json
 * @returns {Promise<Object>} Manifest object with predefined_maps array
 */
const loadMapsManifest = async () => {
  // Return cached version if available
  if (mapsManifestCache) {
    return mapsManifestCache
  }

  try {
    const response = await fetch('./maps/seeds.json')
    if (!response.ok) {
      throw new Error(`Failed to load maps manifest: ${response.status}`)
    }

    const manifest = await response.json()
    mapsManifestCache = manifest

    console.log(`✓ Loaded maps manifest: ${manifest.predefined_maps?.length || 0} predefined maps`)

    return manifest
  } catch (error) {
    console.error('Error loading maps manifest:', error)
    return { predefined_maps: [] }
  }
}

/**
 * Terrain of a tile of a generated map, before the paths are carved
 * @param {PerlinNoise} noise - Made from the seed of the map
 * @param {number} x
 * @param {number} y
 * @returns {{type: string, weight: number}}
 */
const getTerrainType = (noise, x, y) => {
  const { NOISE_SCALE, THRESHOLD, TYPES } = CONSTANTS.TERRAIN
  const value = (noise.noise(x * NOISE_SCALE, y * NOISE_SCALE) + 1) / 2

  if (value < THRESHOLD.WATER) return TYPES.WATER
  if (value < THRESHOLD.ROCK) return TYPES.ROCK
  if (value < THRESHOLD.TREE_NEXT_TO_WATER) return TYPES.TREE
  if (value >= THRESHOLD.GRASS_NEXT_TO_WATER && value < THRESHOLD.SAND) return TYPES.SAND
  if (value >= THRESHOLD.GRASS && value < THRESHOLD.TREE) return TYPES.TREE

  // Gold is only on grass. A different offset and scale give it another distribution, and make it rare
  const gold = (noise.noise((x + 500) * NOISE_SCALE * 3, (y + 500) * NOISE_SCALE * 3) + 1) / 2
  return gold > THRESHOLD.GOLD ? TYPES.GOLD : TYPES.GRASS
}

/**
 * Get the list of predefined maps from the manifest
 * @returns {Promise<Array>} Array of predefined map objects
 */
const getPredefinedMaps = async () => {
  const manifest = await loadMapsManifest()
  return manifest.predefined_maps || []
}

/**
 * Find a predefined map in the manifest. It is either a file (type 'custom'),
 * or a seed and a size to generate it (type 'seed').
 * @param {string} mapId - Map identifier (e.g., "paths_734")
 * @returns {Promise<Object|undefined>} The predefined map, if it exists
 */
const findPredefinedMap = async (mapId) => (await getPredefinedMaps()).find(map => map.id === mapId)

/**
 * Load a custom map from JSON file
 * @param {string} mapId - Map identifier (e.g., "custom_4698963")
 * @returns {Promise<Object|null>} Map data object or null if failed
 */
const loadCustomMap = async (mapId) => {
  try {
    // Construct file path based on map ID
    const filePath = `./maps/${mapId}.json`

    // Fetch the map JSON file
    const response = await fetch(filePath)
    if (!response.ok) {
      throw new Error(`Failed to load map: ${response.status} ${response.statusText}`)
    }

    const mapData = await response.json()

    // Validate map data structure
    if (!mapData.terrain || !mapData.mapSize || !mapData.startingPositions) {
      throw new Error('Invalid map data structure')
    }

    return mapData
  } catch (error) {
    console.error('Error loading custom map:', error)
    return null
  }
}

/**
 * Apply custom map data to game state
 * @param {Object} mapData - Map data from JSON
 * @returns {Promise<boolean>} Success status
 */
const applyCustomMap = async (mapData) => {
  try {
    const { width: MAP_WIDTH, height: MAP_HEIGHT } = mapData.mapSize
    const TERRAIN_TYPES = CONSTANTS.TERRAIN.TYPES

    // The same map always gives the same game
    seedRandom(mapData.seed ?? 0)

    // Initialize the map array
    gameState.map = new Array(MAP_WIDTH)

    // Populate map from terrain data
    for (let x = 0; x < MAP_WIDTH; x++) {
      gameState.map[x] = new Array(MAP_HEIGHT)

      for (let y = 0; y < MAP_HEIGHT; y++) {
        const terrainType = mapData.terrain[x][y]
        const terrainDef = TERRAIN_TYPES[terrainType]

        if (!terrainDef) {
          console.warn(`Unknown terrain type at [${x},${y}]: ${terrainType}`)
          // Fallback to grass
          gameState.map[x][y] = {
            uid: y * MAP_WIDTH + x,
            type: TERRAIN_TYPES.GRASS.type,
            weight: TERRAIN_TYPES.GRASS.weight
          }
        } else {
          // Create tile with uid (same calculation as generateMap)
          gameState.map[x][y] = {
            uid: y * MAP_WIDTH + x,
            type: terrainDef.type,
            weight: terrainDef.weight
          }

          // Add resource value for trees
          if (terrainDef.type === TERRAIN_TYPES.TREE.type) {
            gameState.map[x][y].resource = Math.floor(random() * 100) + 150 // 150-250 resources
          }
        }
      }
    }

    // Store map metadata
    gameState.mapSeed = mapData.seed || null
    gameState.customMapId = mapData.id
    gameState.customMapData = {
      name: mapData.name,
      description: mapData.description,
      startingPositions: mapData.startingPositions
    }

    // Update settings to match map size
    const sizeId = mapData.size || 'medium'
    gameState.updateSettings({ mapSize: sizeId })

    console.log(`✓ Applied custom map to game state (${MAP_WIDTH}x${MAP_HEIGHT})`)

    return true
  } catch (error) {
    console.error('Error applying custom map:', error)
    return false
  }
}

/**
 * Number of AIs a custom map has a starting position for
 * @param {Object} mapData - Map data from JSON
 * @returns {number} At least 1
 */
const countAiPositions = (mapData) => {
  let count = 0
  while (mapData.startingPositions.some(({ player }) => player === `ai_${count + 1}`)) count++
  return Math.max(1, count)
}

// Export new functions
export { applyCustomMap, countAiPositions, getTerrainType, loadCustomMap }

/**
 * Export the current game map to JSON format
 * @param {string} mapName - Optional name for the map
 * @param {string} description - Optional description for the map
 * @returns {Object} Map data in JSON format
 */
const exportMapToJSON = (mapName = 'Custom Map', description = 'Exported from Pixel Fortress') => {
  const { width: MAP_WIDTH, height: MAP_HEIGHT } = getMapDimensions()
  const TERRAIN_TYPES = CONSTANTS.TERRAIN.TYPES

  // Build 2D terrain array (excluding buildings - only export base terrain)
  const terrain = []
  for (let x = 0; x < MAP_WIDTH; x++) {
    const column = []
    for (let y = 0; y < MAP_HEIGHT; y++) {
      const tile = gameState.map[x][y]

      // If there's a building on this tile, export the underlying terrain
      // Buildings are placed on grass, so we default to GRASS
      if (tile.building) {
        // TODO: manage gold mines and quarrys
        column.push(TERRAIN_TYPES.GRASS.type)
      } else {
        column.push(tile.type)
      }
    }
    terrain.push(column)
  }

  // Find starting positions (tents)
  const startingPositions = []

  gameState.players.forEach(player => {
    const tent = player.getTents()[0]
    if (tent) startingPositions.push({ player: player.id, x: tent.x, y: tent.y })
  })

  // Get map size label
  const mapSizeLabel = CONSTANTS.MAP_SIZES.getById(gameState.settings.mapSize).label.toLowerCase()

  // Build the map JSON object
  const mapData = {
    id: `custom_${gameState.mapSeed || Date.now()}`,
    version: '1.0',
    name: mapName,
    description: description,
    category: 'custom',
    difficulty: gameState.settings.difficulty || 'medium',
    size: mapSizeLabel,
    mapSize: {
      width: MAP_WIDTH,
      height: MAP_HEIGHT
    },
    seed: gameState.mapSeed, // Include seed for reference
    terrain: terrain,
    startingPositions: startingPositions,
    exportDate: new Date().toISOString()
  }

  return mapData
}
