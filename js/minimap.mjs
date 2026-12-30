export { fillMinimapColors, initMinimap, updateMinimap, resizeMinimap }

'use strict'

import { getAttackAlerts } from 'attackAlerts'
import CONSTANTS from 'constants'
import { getCanvasDimensions, getMapDimensions, getTileSize } from 'dimensions'
import { getHiddenBuildings, getHiddenStumps } from 'lastSeen'
import gameState from 'state'
import { getHumanGrids, isPositionVisible } from 'visibility'

const MINIMAP_SIZE = CONSTANTS.MINIMAP.SIZE
const MINIMAP_CONTENT_ALPHA = CONSTANTS.MINIMAP.CONTENT_ALPHA
const MINIMAP_UPDATE_INTERVAL = CONSTANTS.MINIMAP.UPDATE_INTERVAL
const COLORS = CONSTANTS.MINIMAP.COLORS
const TERRAIN_TYPES = CONSTANTS.TERRAIN.TYPES
const ALERT_COLOR = '#ff2d20'
const ALERT_MARGIN = 8 // Smallest distance between an attack and the edge of the minimap
const ALERT_PULSE_DURATION = 900 // Time for the ring to grow (ms)

let mainCanvas = null
let ctx = null
let tileCtx = null // Small canvas of one pixel per tile, stretched on the main one
let tileImage = null // Its pixels...
let tileColors = null // ...and the same ones, as one number per tile
let lastContentUpdate = 0
let _minimapToggleHandler = null
let _minimapContainerHandler = null

/** 0xRRGGBB colour as an opaque pixel: its bytes are red, green, blue and alpha, in this order */
const toPixel = (hex) => new Uint32Array(new Uint8Array([hex >> 16, hex >> 8, hex, 255]).buffer)[0]

const TILE_PIXELS = Object.fromEntries(Object.keys(TERRAIN_TYPES).map(type => [type, toPixel(COLORS[type] ?? COLORS.GRASS)]))
const GRASS_PIXEL = toPixel(COLORS.GRASS)
const UNEXPLORED_PIXEL = toPixel(COLORS.UNEXPLORED)
const HIDDEN_BUILDING_PIXEL = toPixel(COLORS.HIDDEN_BUILDING)
const CHEST_PIXEL = toPixel(COLORS.CHEST)

/**
 * Initialize the minimap using a dedicated HTML canvas element.
 * No parameters — the canvas is found by ID in the DOM.
 */
function initMinimap() {
  mainCanvas = document.getElementById('minimap-canvas')
  if (!mainCanvas) return

  const dpr = window.devicePixelRatio || 1
  mainCanvas.width = MINIMAP_SIZE * dpr
  mainCanvas.height = MINIMAP_SIZE * dpr
  ctx = mainCanvas.getContext('2d')
  ctx.scale(dpr, dpr)

  lastContentUpdate = 0

  // Toggle button (all devices) — stopPropagation prevents double-firing with container handler
  const toggleBtn = document.getElementById('minimap-toggle')
  if (toggleBtn) {
    if (_minimapToggleHandler) toggleBtn.removeEventListener('click', _minimapToggleHandler)
    _minimapToggleHandler = (e) => {
      e.stopPropagation()
      document.body.classList.toggle('minimap-minimized')
    }
    toggleBtn.addEventListener('click', _minimapToggleHandler)
  }

  // Mobile only: click anywhere on the minimap container to minimize/expand
  const container = document.getElementById('minimap-container')
  if (container) {
    if (_minimapContainerHandler) container.removeEventListener('click', _minimapContainerHandler)
    _minimapContainerHandler = () => {
      if (window.matchMedia(CONSTANTS.UI.MOBILE_QUERY).matches) {
        document.body.classList.toggle('minimap-minimized')
      }
    }
    container.addEventListener('click', _minimapContainerHandler)
  }

  // Default to minimized on mobile
  if (window.matchMedia(CONSTANTS.UI.MOBILE_QUERY).matches) {
    document.body.classList.add('minimap-minimized')
  }

  console.log('Minimap initialized')
}

/**
 * Update the minimap display — called every frame.
 * Content (terrain/buildings/units) is throttled; viewport rect updates every frame.
 * @param {number} timestamp - Current timestamp in milliseconds
 */
function updateMinimap(timestamp = performance.now()) {
  if (!ctx || !gameState.map) return

  if (timestamp - lastContentUpdate >= MINIMAP_UPDATE_INTERVAL) {
    updateMinimapContent()
    lastContentUpdate = timestamp
  }

  renderMinimap()
}

/**
 * Colour each tile: terrain, then buildings, then units.
 * Throttled to MINIMAP_UPDATE_INTERVAL.
 */
function updateMinimapContent() {
  const { width, height } = getMapDimensions()
  if (tileImage?.width !== width || tileImage?.height !== height) {
    tileCtx = Object.assign(document.createElement('canvas'), { width, height }).getContext('2d')
    tileImage = tileCtx.createImageData(width, height)
    tileColors = new Uint32Array(tileImage.data.buffer)
  }

  fillMinimapColors(tileColors)
  tileCtx.putImageData(tileImage, 0, 0)
}

/** The tiles of a building: a wide one has two */
const tilesOf = ({ x, y, extraTile }) => extraTile ? [{ x, y }, extraTile] : [{ x, y }]

/**
 * @param {Uint32Array} colors - One pixel per tile, row by row
 */
function fillMinimapColors(colors) {
  const { width, height } = getMapDimensions()
  const tileSize = getTileSize()
  const { map, players, humanPlayer } = gameState
  const exploredGrid = gameState.settings.fogOfWar ? getHumanGrids().exploredGrid : null

  for (let x = 0; x < width; x++) {
    for (let y = 0; y < height; y++) {
      const { type, originalType } = map[x][y] // Under a building: the player may not know that it is there
      colors[y * width + x] = exploredGrid && !exploredGrid[x][y]
        ? UNEXPLORED_PIXEL
        : TILE_PIXELS[originalType ?? type] ?? GRASS_PIXEL
    }
  }

  // In the fog, what the player last saw
  if (exploredGrid) {
    for (const { x, y } of getHiddenStumps()) if (exploredGrid[x][y]) colors[y * width + x] = TILE_PIXELS.TREE
    for (const building of getHiddenBuildings()) {
      for (const { x, y } of tilesOf(building)) colors[y * width + x] = HIDDEN_BUILDING_PIXEL
    }
  }

  for (const { x, y } of humanPlayer.knownChests) colors[y * width + x] = CHEST_PIXEL

  const drawEntity = (player, pixel, x, y) => {
    if (x < 0 || x >= width || y < 0 || y >= height) return
    if (player === humanPlayer || isPositionVisible(x, y)) colors[y * width + x] = pixel
  }
  const playerPixels = players.map(player => toPixel(player.color))
  players.forEach((player, i) => {
    player.getBuildings().flatMap(tilesOf).forEach(({ x, y }) => drawEntity(player, playerPixels[i], x, y))
  })
  players.forEach((player, i) => {
    player.getUnits().forEach(({ x, y }) => drawEntity(player, playerPixels[i], Math.floor(x / tileSize), Math.floor(y / tileSize)))
  })
}

/**
 * Part of the map shown on the minimap: a square, as large as the smallest side of the map,
 * centered on what the player looks at. In tiles.
 */
function getMinimapView() {
  const { width: mapWidth, height: mapHeight } = getMapDimensions()
  const tileSize = getTileSize()
  const viewTransform = gameState.UI?.mouse?.getViewTransform()
  const { width: canvasWidth, height: canvasHeight } = getCanvasDimensions()

  const scale = viewTransform?.scale || 1
  const screen = {
    x: (viewTransform?.x || 0) / tileSize,
    y: (viewTransform?.y || 0) / tileSize,
    width: canvasWidth / (tileSize * scale),
    height: canvasHeight / (tileSize * scale)
  }

  const size = Math.min(mapWidth, mapHeight)
  const getStart = (center, mapSize) => Math.max(0, Math.min(Math.floor(center - size / 2), mapSize - size))
  return {
    screen,
    size,
    startX: getStart(screen.x + screen.width / 2, mapWidth),
    startY: getStart(screen.y + screen.height / 2, mapHeight),
    pixelSize: MINIMAP_SIZE / size
  }
}

/**
 * Draw the tiles, the viewport indicator and the attacks — called every frame.
 */
function renderMinimap() {
  const { screen, size, startX, startY, pixelSize } = getMinimapView()

  ctx.clearRect(0, 0, MINIMAP_SIZE, MINIMAP_SIZE)
  ctx.globalAlpha = MINIMAP_CONTENT_ALPHA
  ctx.imageSmoothingEnabled = false
  ctx.drawImage(tileCtx.canvas, startX, startY, size, size, 0, 0, MINIMAP_SIZE, MINIMAP_SIZE)

  // What the screen shows
  ctx.globalAlpha = 0.8
  ctx.strokeStyle = '#ffffff'
  ctx.lineWidth = 1.5
  ctx.strokeRect((screen.x - startX) * pixelSize, (screen.y - startY) * pixelSize, screen.width * pixelSize, screen.height * pixelSize)
  ctx.globalAlpha = 1

  drawAttackAlerts(startX, startY, pixelSize)
}

/**
 * Draw a red dot and a growing ring where the base of the player is attacked.
 * An attack outside the minimap is shown on its edge.
 */
function drawAttackAlerts(startX, startY, pixelSize) {
  const zoom = Math.min(2, MINIMAP_SIZE / (mainCanvas.clientWidth || MINIMAP_SIZE)) // Still easy to see on a folded minimap
  const clamp = (value) => Math.max(zoom * ALERT_MARGIN, Math.min(MINIMAP_SIZE - zoom * ALERT_MARGIN, value))

  for (const { x, y, age } of getAttackAlerts()) {
    const centerX = clamp((x + 0.5 - startX) * pixelSize)
    const centerY = clamp((y + 0.5 - startY) * pixelSize)
    const progress = age % ALERT_PULSE_DURATION / ALERT_PULSE_DURATION

    ctx.globalAlpha = 1 - progress
    ctx.strokeStyle = ALERT_COLOR
    ctx.lineWidth = zoom * 3
    ctx.beginPath()
    ctx.arc(centerX, centerY, zoom * (5 + progress * 15), 0, 2 * Math.PI)
    ctx.stroke()

    ctx.globalAlpha = 1
    ctx.fillStyle = ALERT_COLOR
    ctx.strokeStyle = '#ffffff'
    ctx.lineWidth = 1.5
    ctx.beginPath()
    ctx.arc(centerX, centerY, zoom * 4.5, 0, 2 * Math.PI)
    ctx.fill()
    ctx.stroke()
  }
}

/**
 * Resize the minimap on window resize — recreates canvases at new DPR.
 */
function resizeMinimap() {
  initMinimap()
}
