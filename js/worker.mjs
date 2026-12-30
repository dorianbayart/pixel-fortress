'use strict'

const pathCache = new Map()
const PATH_CACHE_MAX_SIZE = 1500
const DX = [1, -1, 0, 0] // East, West, North, South
const DY = [0, 0, -1, 1] // East, West, North, South
let currentMapDimensions = null
let weights = null // Cost of each tile, row by row

// Memory of a search, one value per tile. Created once per map size, and used again by each search
let gScores = null // Lowest cost known from the start
let closedList = null // 1 once the tile is done
let parents = null // Tile it is reached from

// Tiles to visit, as a binary heap: the lowest estimated cost comes first. A tile can be there several times
let heapTiles = null
let heapCosts = null
let heapSize = 0

/**
 * Function to create a unique cache key from start and end points
 * This key is used to store complete paths in a cache
 */
const getCacheKey = (startX, startY, endX, endY) => {
  return `${startX},${startY}-${endX},${endY}`
}

/** Clean the paths cache stored in a Map */
function clearPathCache() {
  pathCache.clear()
}

/** Prepare the memory of the searches for a map of this size */
function setMapDimensions(mapDimensions) {
  const mapSize = mapDimensions.width * mapDimensions.height
  currentMapDimensions = mapDimensions
  if (gScores?.length === mapSize) return
  gScores = new Float64Array(mapSize) // Crossing water costs more than 32 bits can hold
  closedList = new Uint8Array(mapSize)
  parents = new Int32Array(mapSize)
  heapTiles = new Int32Array(mapSize + DX.length) // The search stops when the heap is as big as the map
  heapCosts = new Float64Array(mapSize + DX.length)
}

/** Index of a tile in the arrays */
const getTileIndex = (x, y) => y * currentMapDimensions.width + x

/** Check if coords are in bounds */
const isInBounds = (x, y) => x >= 0 && x < currentMapDimensions.width && y >= 0 && y < currentMapDimensions.height

/** Add a tile to visit */
function heapPush(tile, cost) {
  let current = heapSize++
  while (current > 0) {
    const parent = (current - 1) >> 1
    if (heapCosts[parent] <= cost) break
    heapTiles[current] = heapTiles[parent]
    heapCosts[current] = heapCosts[parent]
    current = parent
  }
  heapTiles[current] = tile
  heapCosts[current] = cost
}

/** Take the tile with the lowest estimated cost. The heap must not be empty. */
function heapPop() {
  const result = heapTiles[0]
  heapSize--
  const tile = heapTiles[heapSize]
  const cost = heapCosts[heapSize]
  let current = 0

  while (true) {
    let child = 2 * current + 1
    if (child >= heapSize) break
    if (child + 1 < heapSize && heapCosts[child + 1] < heapCosts[child]) child++
    if (heapCosts[child] >= cost) break
    heapTiles[current] = heapTiles[child]
    heapCosts[current] = heapCosts[child]
    current = child
  }
  heapTiles[current] = tile
  heapCosts[current] = cost

  return result
}

/** Remember the answer to a request, until the map changes */
function cachePath(key, path) {
  if (pathCache.size >= PATH_CACHE_MAX_SIZE) pathCache.delete(pathCache.keys().next().value) // The oldest one
  pathCache.set(key, path)
}

/** Follow the parents back from the end to the start */
function buildPath(endTile) {
  const { width } = currentMapDimensions
  const path = []
  for (let tile = endTile; tile !== -1; tile = parents[tile]) {
    path.push({ x: tile % width, y: Math.floor(tile / width), weight: weights[tile] })
  }
  return path.reverse()
}

/**
 * A* pathfinding algorithm implementation
 * Finds the shortest path between two points on the map accounting for obstacles and terrain costs.
 * Uses a binary heap for performance optimization and caches results for repeated queries.
 *
 * @param {number} startX - Starting X coordinate
 * @param {number} startY - Starting Y coordinate
 * @param {number} endX - Destination X coordinate
 * @param {number} endY - Destination Y coordinate
 * @returns {Array|null} Array of path nodes or null if no path found. To be sent (which copies it), not modified
 */
function aStar(startX, startY, endX, endY) {
  // Check cache first
  const cacheKey = getCacheKey(startX, startY, endX, endY)
  if (pathCache.has(cacheKey)) return pathCache.get(cacheKey)

  // The start and the end may be walls, but not outside the map
  if (!isInBounds(startX, startY) || !isInBounds(endX, endY)) return null

  const { width, maxWeight } = currentMapDimensions
  const mapSize = gScores.length
  const startTile = getTileIndex(startX, startY)
  const endTile = getTileIndex(endX, endY)

  gScores.fill(Infinity)
  closedList.fill(0)
  heapSize = 0

  gScores[startTile] = 0
  parents[startTile] = -1
  heapPush(startTile, Math.abs(startX - endX) + Math.abs(startY - endY))

  while (heapSize > 0 && heapSize < mapSize) {
    const tile = heapPop()

    if (tile === endTile) {
      const path = buildPath(endTile)
      cachePath(cacheKey, path)
      return path
    }

    // Already done, from a shorter way
    if (closedList[tile]) continue
    closedList[tile] = 1

    const x = tile % width
    const y = Math.floor(tile / width)
    for (let i = 0; i < DX.length; i++) {
      const nx = x + DX[i]
      const ny = y + DY[i]
      if (!isInBounds(nx, ny)) continue

      const neighbor = getTileIndex(nx, ny)
      if (closedList[neighbor]) continue
      if (weights[neighbor] >= maxWeight && neighbor !== endTile) continue // A wall

      const gScore = gScores[tile] + (weights[neighbor] || 1)
      if (gScore >= gScores[neighbor]) continue
      gScores[neighbor] = gScore
      parents[neighbor] = tile
      heapPush(neighbor, gScore + Math.abs(nx - endX) + Math.abs(ny - endY)) // Manhattan distance
    }
  }

  cachePath(cacheKey, null) // The whole map has been searched for nothing: remember it
  return null // no path found
}

self.onmessage = (event) => {
  const { type, id, startX, startY, endX, endY, mapDimensions } = event.data

  if (type === 'FIND_PATH') {
    self.postMessage({ type: 'PATH_RESULT', id, path: aStar(startX, startY, endX, endY) })
  } else if (type === 'UPDATE_MAP_DIMENSIONS') {
    setMapDimensions(mapDimensions)
  } else if (type === 'UPDATE_MAP') {
    weights = event.data.weights
    clearPathCache()
  }
}
