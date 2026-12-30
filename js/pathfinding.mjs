export { deliverPaths, getPathfindingStats, resetPaths, searchPath, searchPathNow, updateMapDimensionsInWorker, updateMapInWorker, getQueueStats }

'use strict'

import CONSTANTS from 'constants'
import { getMapDimensions } from 'dimensions'
import { getTick } from 'simulation'
import gameState from "state"

const NUM_PATHFINDING_WORKERS = CONSTANTS.PATHFINDING.NUM_WORKERS
const MAX_CONCURRENT_PER_WORKER = CONSTANTS.PATHFINDING.MAX_CONCURRENT_PER_WORKER
const ANSWER_DELAY_TICKS = CONSTANTS.PATHFINDING.ANSWER_DELAY_TICKS

// Worker management
const pathfindingWorkers = []
const workerQueues = Array.from({ length: NUM_PATHFINDING_WORKERS }, () => [])
const workerActiveCount = Array.from({ length: NUM_PATHFINDING_WORKERS }, () => 0)
let nextWorkerIndex = 0

// Promise management
const pathfindingPromises = new Map()
let nextPathfindingId = 0

// Stats tracking
const STATS_DURATION_MS = 10000
const workerCalculations = Array.from({ length: NUM_PATHFINDING_WORKERS }, () => [])

// Request deduplication - track pending requests by coordinate key
const pendingRequests = new Map() // key -> [promise resolvers]
let mapVersion = 0 // Two requests are the same only if they are about the same map

// Answers to give to the simulation: tick -> [{ path (promise), resolve }]
let answersByTick = new Map()

/**
 * Create a unique key for deduplication
 */
function getRequestKey(startX, startY, endX, endY) {
  return `${mapVersion}:${startX},${startY}->${endX},${endY}`
}

/**
 * Send the queued messages of a worker, in order, while it has capacity.
 * Map updates are queued with the path requests: a path is always searched on the map
 * as it was when the path was requested, however busy the worker is.
 * @param {number} workerIndex - Index of the worker
 */
function processQueue(workerIndex) {
  const queue = workerQueues[workerIndex]
  while (queue.length > 0) {
    if (queue[0].type === 'FIND_PATH') {
      if (workerActiveCount[workerIndex] >= MAX_CONCURRENT_PER_WORKER) return
      workerActiveCount[workerIndex]++
      countCalculation(workerCalculations[workerIndex])
    }
    pathfindingWorkers[workerIndex].postMessage(queue.shift())
  }
}

/** Send a message to every worker, after the ones already queued */
function sendToAllWorkers(message) {
  workerQueues.forEach((queue, workerIndex) => {
    queue.push(message)
    processQueue(workerIndex)
  })
}


/**
 * Initialize pathfinding workers
 */
for (let i = 0; i < NUM_PATHFINDING_WORKERS; i++) {
  const worker = new Worker('./js/worker.mjs', { type: 'module' })
  pathfindingWorkers.push(worker)

  worker.onmessage = (event) => {
    const { type, id, path } = event.data

    if (type === 'PATH_RESULT') {
      // Get the request key for deduplication
      const resolve = pathfindingPromises.get(id)
      if (resolve) {
        const requestKey = resolve.requestKey

        // Always resolve the primary request
        resolve(path)

        // Also resolve any duplicate requests waiting for the same path
        if (requestKey && pendingRequests.has(requestKey)) {
          const resolvers = pendingRequests.get(requestKey)
          resolvers.forEach(r => r(path && [...path])) // Units modify their path: never share it
          pendingRequests.delete(requestKey)
        }

        pathfindingPromises.delete(id)
      }

      // Decrement active count and process next queued messages
      workerActiveCount[i]--
      processQueue(i)
    }
  }
}

/**
 * Search a path for the simulation. The answer always comes at the start of the same tick,
 * a fixed number of ticks after the request, whatever the time the workers take.
 *
 * @param {number} startX - Starting X coordinate
 * @param {number} startY - Starting Y coordinate
 * @param {number} endX - Destination X coordinate
 * @param {number} endY - Destination Y coordinate
 * @returns {Promise<Array|null>} Promise that resolves with an array of path nodes or null if no path found
 */
function searchPath(startX, startY, endX, endY) {
  const tick = getTick() + ANSWER_DELAY_TICKS
  const path = searchPathNow(startX, startY, endX, endY)

  return new Promise((resolve) => {
    if (!answersByTick.has(tick)) answersByTick.set(tick, [])
    answersByTick.get(tick).push({ path, resolve })
  })
}

/**
 * Give the simulation the paths due at the current tick, in the order they were requested.
 * Waits for the workers if they are late.
 * @returns {Promise<boolean>} True if there were paths to give
 */
async function deliverPaths() {
  const answers = answersByTick.get(getTick())
  if (!answers) return false
  answersByTick.delete(getTick())

  const game = answersByTick
  const paths = await Promise.all(answers.map(({ path }) => path))
  if (game !== answersByTick) return false // Another game has started in the meantime

  answers.forEach(({ resolve }, index) => resolve(paths[index]))
  return true
}

/** Forget the paths requested by the previous game */
function resetPaths() {
  answersByTick = new Map()
}

/**
 * Sends a pathfinding request to a worker and returns a Promise that resolves with the path,
 * as soon as it is found. Outside the simulation only (map generation): see searchPath().
 * Uses round-robin worker distribution and request deduplication.
 * Requests are queued if workers are at capacity.
 *
 * @param {number} startX - Starting X coordinate
 * @param {number} startY - Starting Y coordinate
 * @param {number} endX - Destination X coordinate
 * @param {number} endY - Destination Y coordinate
 * @returns {Promise<Array|null>} Promise that resolves with an array of path nodes or null if no path found
 */
function searchPathNow(startX, startY, endX, endY) {
  // Check for duplicate pending requests
  const requestKey = getRequestKey(startX, startY, endX, endY)

  // If this exact path is already being calculated, return a promise that will be resolved
  // when the original request completes (deduplication)
  if (pendingRequests.has(requestKey)) {
    return new Promise((resolve) => {
      pendingRequests.get(requestKey).push(resolve)
    })
  }

  const id = nextPathfindingId++
  const workerIndex = nextWorkerIndex
  nextWorkerIndex = (nextWorkerIndex + 1) % NUM_PATHFINDING_WORKERS

  const message = {
    type: 'FIND_PATH',
    id,
    startX,
    startY,
    endX,
    endY,
  }

  return new Promise((resolve) => {
    // Store resolver with request key for deduplication
    const resolverWithKey = resolve
    resolverWithKey.requestKey = requestKey
    pathfindingPromises.set(id, resolverWithKey)

    // Track this as a pending request for deduplication
    if (!pendingRequests.has(requestKey)) {
      pendingRequests.set(requestKey, [])
    }

    // Sent immediately if the worker has capacity
    workerQueues[workerIndex].push(message)
    processQueue(workerIndex)
  })
}

/** Remember when a path is requested, and forget the requests too old for the statistics */
function countCalculation(calculations) {
  const now = performance.now()
  while (calculations[0] < now - STATS_DURATION_MS) calculations.shift()
  calculations.push(now)
}

/**
 * Returns the number of pathfinding calculations per second for each worker calculated over the last 10 seconds.
 * @returns {Array<number>} An array where each element is the number of calculations for a worker.
 */
function getPathfindingStats() {
  const start = performance.now() - STATS_DURATION_MS
  return workerCalculations.map(calculations => {
    // Filter out old timestamps and return the count
    return calculations.filter(timestamp => timestamp > start).length / (STATS_DURATION_MS / 1000)
  })
}

/**
 * Get queue statistics for monitoring
 * @returns {Object} Queue stats including per-worker queues and active counts
 */
function getQueueStats() {
  return {
    workerQueueSizes: workerQueues.map(q => q.length),
    workerActiveCounts: [...workerActiveCount],
    pendingRequestCount: pendingRequests.size
  }
}

/**
 * Sends the current map dimensions to the worker.
 * This should be called once at the start of the game or when map dimensions change.
 */
async function updateMapDimensionsInWorker() {
  sendToAllWorkers({ type: 'UPDATE_MAP_DIMENSIONS', mapDimensions: getMapDimensions() })
}

/** Send the cost of each tile to the workers, with the units that are in the way */
async function updateMapInWorker() {
  const { width, height } = getMapDimensions()

  // Row by row, as in worker.mjs. Not an Int32Array: the weights are not all integers,
  // and a unit on a tile of the highest weight would make it negative
  const weights = new Float64Array(width * height)
  for (let x = 0; x < width; x++) {
    const column = gameState.map[x]
    for (let y = 0; y < height; y++) weights[y * width + x] = column[y].weight
  }

  const addWeight = ({ x, y }, weight) => {
    if (x >= 0 && x < width && y >= 0 && y < height) weights[y * width + x] += weight
  }

  // Add weight for each unit on a tile (10 per unit at current position, 5 at next position)
  for (const player of gameState.players) {
    for (const { currentNode, nextNode } of player.getUnits()) {
      if (currentNode) addWeight(currentNode, 10)
      if (nextNode && (nextNode.x !== currentNode?.x || nextNode.y !== currentNode?.y)) addWeight(nextNode, 5)
    }
  }

  mapVersion++
  sendToAllWorkers({ type: 'UPDATE_MAP', weights })
}
