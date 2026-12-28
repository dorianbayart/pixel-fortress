// js/fogOfWar.js
export {
  initFogOfWar,
  renderFog,
  resetFogTexture
}

'use strict'

import CONSTANTS from 'constants'
import { getMapDimensions, getTileSize } from 'dimensions'
import { drawBack } from 'globals'
import * as PIXI from 'pixijs'
import { app, containers, viewport } from 'renderer'
import gameState from 'state'
import { updateAndDisplayFog, clearFogBitmap, getFogSprite } from 'fogBitmaps'
import { getHumanGrids } from 'visibility'

// Fog of war constants (from centralized constants)
const FOG_COLOR = CONSTANTS.FOG_OF_WAR.COLOR
const FOG_ALPHA_EXPLORED = CONSTANTS.FOG_OF_WAR.ALPHA_EXPLORED

// Internal state
let fogContainer = null
let fogTime = 0
let fogSpriteMap = new Map() // Map<tileKey, PIXI.Sprite> - cached fog sprites per tile
let fogTexture = null // Cached texture for fog tiles

/**
 * Prepare the display of the fog: new game, or new renderer.
 * It never changes what the players see (see visibility.mjs).
 */
function initFogOfWar() {
  clearFogBitmap()

  fogContainer = containers.fog
  fogSpriteMap.clear()

  if (!fogTexture) {
    const tileSize = getTileSize()
    const graphics = new PIXI.Graphics()
      .rect(0, 0, tileSize, tileSize)
      .fill({ color: FOG_COLOR })
    fogTexture = app.renderer.generateTexture(graphics)
    graphics.destroy()
  }

  renderFog(0)

  return true
}

/**
 * Reset fog texture to force regeneration with new renderer
 * Call this after renderer recreation
 */
function resetFogTexture() {
  // Clear fog bitmaps
  clearFogBitmap()

  if (fogTexture) {
    fogTexture.destroy()
    fogTexture = null
  }
}

/**
 * Render the fog of war
 * @param {number} delay - Time since last frame
 */
function renderFog(delay) {
  if (!fogContainer) return

  // Update fog animation
  fogTime += delay

  const { width, height } = getMapDimensions()
  const tileSize = getTileSize()

  if (!gameState.settings.fogOfWar) {
    const fogSprite = getFogSprite()
    if (fogSprite) {
      fogSprite.visible = false
    }
    return
  }

  const viewTransform = gameState.UI?.mouse?.getViewTransform()

  // Get human player's grids for rendering
  if (!gameState.humanPlayer) return
  const { fogGrid, exploredGrid } = getHumanGrids()

  // Use bitmap rendering if enabled
  if (CONSTANTS.BITMAP_RENDERING.ENABLED) {
    // Calculate viewport for fog bitmap
    const fogViewport = {
      x: Math.max(0, Math.floor(viewTransform?.x / tileSize) || 0),
      y: Math.max(0, Math.floor(viewTransform?.y / tileSize) || 0),
      width: Math.ceil(app.renderer.width / (tileSize * (viewTransform?.scale || 1))),
      height: Math.ceil(app.renderer.height / (tileSize * (viewTransform?.scale || 1)))
    }

    // Update and display fog bitmap
    // - Displays fog sprite every frame (cheap)
    // - Updates bitmap contents periodically based on FOG_UPDATE_INTERVAL_MS (expensive)
    updateAndDisplayFog(fogViewport, fogGrid, exploredGrid, fogContainer, app)

    drawBack()
    return
  }

  // Fallback to sprite-based rendering (original implementation)
  if (!fogTexture) return

  // Get the visible viewport for culling
  const viewportLocal = {
    x: Math.max(0, Math.floor(viewTransform?.x / tileSize) || 0),
    y: Math.max(0, Math.floor(viewTransform?.y / tileSize) || 0),
    width: Math.ceil(app.renderer.width / (tileSize * (viewTransform?.scale || 1))),
    height: Math.ceil(app.renderer.height / (tileSize * (viewTransform?.scale || 1)))
  }

  // Add buffer to prevent edge artifacts while scrolling
  const buffer = 2
  const startX = Math.max(0, viewportLocal.x - buffer)
  const startY = Math.max(0, viewportLocal.y - buffer)
  const endX = Math.min(width, viewportLocal.x + viewportLocal.width + buffer)
  const endY = Math.min(height, viewportLocal.y + viewportLocal.height + buffer)

  // Track which fog sprites should be visible this frame
  const visibleFogTiles = new Set()

  // Update fog sprites for visible viewport - INCLUDING unexplored areas
  for (let x = startX; x < endX; x++) {
    for (let y = startY; y < endY; y++) {
      // Skip if coordinates are invalid
      if (x < 0 || x >= width || y < 0 || y >= height) continue

      const isExplored = exploredGrid[x][y]
      const fogValue = fogGrid[x][y]

      // Determine if this tile needs fog
      let needsFog = false
      let fogAlpha = 0

      if (!isExplored) {
        // Unexplored: fully opaque fog
        needsFog = true
        fogAlpha = 1.0
      } else if (fogValue > 0.1) {
        // Explored but not fully visible
        needsFog = true
        if (fogValue > 0.9) {
          fogAlpha = FOG_ALPHA_EXPLORED
        } else {
          fogAlpha = fogValue * FOG_ALPHA_EXPLORED
        }
      }

      if (!needsFog) continue

      // This tile needs fog - get or create sprite
      const tileKey = `${x}_${y}`
      visibleFogTiles.add(tileKey)

      let fogSprite = fogSpriteMap.get(tileKey)

      if (!fogSprite) {
        // Create new fog sprite
        fogSprite = new PIXI.Sprite(fogTexture)
        fogSprite.x = x * tileSize
        fogSprite.y = y * tileSize
        fogSpriteMap.set(tileKey, fogSprite)
        fogContainer.addChild(fogSprite)
      }

      // Update alpha
      fogSprite.alpha = fogAlpha
      fogSprite.visible = true
    }
  }

  // Hide fog sprites that are no longer in viewport (with extended buffer)
  const extendedBuffer = buffer * 4
  const farStartX = Math.max(0, viewportLocal.x - extendedBuffer)
  const farStartY = Math.max(0, viewportLocal.y - extendedBuffer)
  const farEndX = Math.min(width, viewportLocal.x + viewportLocal.width + extendedBuffer)
  const farEndY = Math.min(height, viewportLocal.y + viewportLocal.height + extendedBuffer)

  for (const [tileKey, fogSprite] of fogSpriteMap.entries()) {
    if (!visibleFogTiles.has(tileKey)) {
      const [x, y] = tileKey.split('_').map(Number)

      // If far outside viewport, remove sprite to free memory
      if (x < farStartX || x >= farEndX || y < farStartY || y >= farEndY) {
        fogContainer.removeChild(fogSprite)
        fogSprite.destroy()
        fogSpriteMap.delete(tileKey)
      } else {
        // Just hide if within extended buffer
        fogSprite.visible = false
      }
    }
  }

  drawBack()
}
