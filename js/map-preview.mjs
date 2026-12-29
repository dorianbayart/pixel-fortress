export { renderMapPreview, renderSeedPreview, renderCustomMapPreview }

'use strict'

import CONSTANTS from 'constants'
import { getTerrainType, loadCustomMap } from 'maps'
import { PerlinNoise } from 'utils'

// Terrain colors (matching minimap colors)
const TERRAIN_COLORS = CONSTANTS.MINIMAP.COLORS

/**
 * Render a map preview to a canvas element
 * @param {HTMLCanvasElement} canvas - Canvas element to render to
 * @param {Array<Array<string>>} terrain - 2D array of terrain types
 * @param {Object} mapSize - Map dimensions {width, height}
 * @param {number} maxSize - Maximum canvas size in pixels (default 256)
 */
function renderMapPreview(canvas, terrain, mapSize, maxSize = 256) {
  if (!canvas || !terrain || !mapSize) {
    console.error('Invalid parameters for renderMapPreview')
    return
  }

  const { width: mapWidth, height: mapHeight } = mapSize
  const ctx = canvas.getContext('2d')

  // Calculate scale to fit within maxSize while respecting aspect ratio
  const aspectRatio = mapWidth / mapHeight
  let canvasWidth, canvasHeight

  if (aspectRatio > 1) {
    // Wider than tall
    canvasWidth = Math.min(maxSize, mapWidth)
    canvasHeight = canvasWidth / aspectRatio
  } else {
    // Taller than wide
    canvasHeight = Math.min(maxSize, mapHeight)
    canvasWidth = canvasHeight * aspectRatio
  }

  // Set canvas dimensions
  canvas.width = canvasWidth
  canvas.height = canvasHeight

  // Calculate pixel size for each tile
  const pixelWidth = canvasWidth / mapWidth
  const pixelHeight = canvasHeight / mapHeight

  // Clear canvas
  ctx.clearRect(0, 0, canvasWidth, canvasHeight)

  // Draw terrain
  for (let x = 0; x < mapWidth; x++) {
    for (let y = 0; y < mapHeight; y++) {
      const terrainType = terrain[x]?.[y]
      if (!terrainType) continue

      // Get color for this terrain type
      let color = TERRAIN_COLORS.GRASS // default

      switch (terrainType) {
        case CONSTANTS.TERRAIN.TYPES.WATER.type:
          color = TERRAIN_COLORS.WATER
          break
        case CONSTANTS.TERRAIN.TYPES.GRASS.type:
          color = TERRAIN_COLORS.GRASS
          break
        case CONSTANTS.TERRAIN.TYPES.SAND.type:
          color = TERRAIN_COLORS.SAND
          break
        case CONSTANTS.TERRAIN.TYPES.TREE.type:
          color = TERRAIN_COLORS.TREE
          break
        case CONSTANTS.TERRAIN.TYPES.DEPLETED_TREE.type:
          color = TERRAIN_COLORS.DEPLETED_TREE
          break
        case CONSTANTS.TERRAIN.TYPES.ROCK.type:
          color = TERRAIN_COLORS.ROCK
          break
        case CONSTANTS.TERRAIN.TYPES.GOLD.type:
          color = TERRAIN_COLORS.GOLD
          break
      }

      // Convert hex color to CSS
      const cssColor = '#' + color.toString(16).padStart(6, '0')

      // Draw the pixel
      ctx.fillStyle = cssColor
      ctx.fillRect(
        Math.floor(x * pixelWidth),
        Math.floor(y * pixelHeight),
        Math.ceil(pixelWidth) + 1, // +1 to avoid gaps
        Math.ceil(pixelHeight) + 1
      )
    }
  }
}

/** Custom maps already loaded, by ID */
const customMaps = new Map()

/**
 * Render preview for a custom map by loading its data (only once, unless it fails)
 * @param {HTMLCanvasElement} canvas - Canvas element to render to
 * @param {string} mapId - Custom map ID
 * @param {number} maxSize - Maximum canvas size in pixels
 * @returns {Promise<boolean>} Success status
 */
async function renderCustomMapPreview(canvas, mapId, maxSize = 256) {
  try {
    const mapData = customMaps.get(mapId) ?? await loadCustomMap(mapId)
    if (!mapData) {
      console.error('Failed to load custom map for preview:', mapId)
      return false
    }
    customMaps.set(mapId, mapData)

    renderMapPreview(canvas, mapData.terrain, mapData.mapSize, maxSize)
    return true
  } catch (error) {
    console.error('Error rendering custom map preview:', error)
    return false
  }
}

/**
 * Draw the preview of a generated map. Only computes the tiles it displays, and does not change the game
 * @param {HTMLCanvasElement} canvas - Canvas element to render to
 * @param {number} seed - Map seed
 * @param {string} size - Map size (small, medium, large, huge)
 * @param {number} maxSize - Maximum canvas size in pixels
 */
function renderSeedPreview(canvas, seed, size = 'medium', maxSize = 256) {
  const map = CONSTANTS.MAP_SIZES.getById(size)
  const scale = Math.max(1, Math.max(map.width, map.height) / maxSize) // Tiles for each pixel
  const width = Math.round(map.width / scale)
  const height = Math.round(map.height / scale)
  const noise = new PerlinNoise(seed)

  const terrain = Array.from({ length: width }, (_, x) => Array.from({ length: height }, (_, y) =>
    getTerrainType(noise, Math.floor(x * scale), Math.floor(y * scale)).type))
  renderMapPreview(canvas, terrain, { width, height }, maxSize)
}
