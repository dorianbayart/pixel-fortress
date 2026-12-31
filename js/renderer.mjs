export {
  app,
  backgroundSpriteMap,
  containers,
  createProgressIndicator,
  createRangeCircle,
  drawBackground,
  drawLevel,
  drawMain,
  drawProjectiles,
  indicatorMap,
  initCanvases,
  isRendererReady,
  removeProgressIndicator,
  resizeCanvases,
  unitSpriteMap,
  updateProgressIndicator,
  updateZoom,
  worldObjectSpriteMap,
  drawMinimap,
  renderFrame,
  createHealthBar,
  updateHealthBar,
  removeHealthBar,
  recreateRenderer,
  getRenderStats,
  viewport,
}

'use strict'

import CONSTANTS from 'constants'
import { getCanvasDimensions, getMapDimensions, getTileSize } from 'dimensions'
import { initFogOfWar } from 'fogOfWar'
import { DEBUG, backDrawn } from 'globals'
import { handleWindowResize } from 'init'
import { initMinimap, updateMinimap, resizeMinimap } from 'minimap'
import { ParticleEffect, createParticleEmitter, initParticleSystem } from 'particles'
import * as PIXI from 'pixijs'
import { getPlayerTexture } from 'playerColors'
import { getProjectiles } from 'projectile'
import { UNIT_SPRITE_SIZE, sprites, unitsMaskTextures, buildingMaskSprites, updateAllTexturesScaleMode } from 'sprites'
import gameState from 'state'
import { isTerrainBitmapEnabled, updateTerrainBitmapDisplay, clearTerrainBitmaps } from 'terrainBitmaps'
import { getCurrentWaterFrame, getTileSprites } from 'terrainSprites'
import { ShadowKind, addShadow } from 'shadows'
import { recreateUIElements } from 'ui'
import { setUnitLevel } from 'unitLevels'
import { getBuildingLeft, getBuildingSprite, getLevelSprite, getUnitSprite } from 'unitSprites'
import { isBuildingVisible, isPositionExplored, isPositionVisible } from 'visibility'
import { getSwayingTexture } from 'wind'

const TERRAIN_TYPES = CONSTANTS.TERRAIN.TYPES

// Row of an image that touches the ground, where its shadow starts
const UNIT_FOOT = 23
const TREE_FOOT = 15
const ROCK_FOOT = 14 // Gold too

// Whether the game was auto-paused by losing focus/mouse (vs. intentionally by the menu)
let _autopaused = false
let _focusPauseSetup = false

/**
 * Set up window-level focus/blur listeners to auto-pause when the player leaves the browser.
 * Called once; safe to call on renderer re-init (no-op after first call).
 */
function setupFocusPause() {
  if (_focusPauseSetup) return
  _focusPauseSetup = true

  const tryPause = () => {
    if (gameState.gameStatus === 'playing') {
      gameState.gameStatus = 'paused'
      _autopaused = true
      document.body.classList.add('auto-paused') // Tells the player why nothing moves
    }
  }

  const tryResume = () => {
    if (_autopaused && gameState.gameStatus === 'paused') {
      gameState.gameStatus = 'playing'
      _autopaused = false
      document.body.classList.remove('auto-paused')
    }
  }

  // Mouse leaves the browser viewport
  document.addEventListener('mouseleave', (e) => {
    if (e.relatedTarget === null) tryPause()
  })

  document.addEventListener('mouseenter', () => {
    tryResume()
  })

  // Browser window loses / regains focus (Alt-Tab, etc.)
  window.addEventListener('blur', tryPause)
  window.addEventListener('focus', tryResume)
}

// Pixi.js Application
let app = null

// Containers for organizing display objects
const containers = {
  background: null,
  marks: null, // Footprints, burns... (see groundMarks.mjs)
  ground: null, // Shadows
  world: null, // For all depth-sorted game objects (units, buildings, trees, etc.)
  units: null,
  particles: null,
  light: null, // Darkens what is below (see lighting.mjs)
  glow: null, // What shines, even at night
  indicators: null,
  ui: null,
  debug: null
}

const indicatorMap = new Map()
const healthBarMap = new Map()
const unitSpriteMap = new Map()
const backgroundSpriteMap = new Map()
const worldObjectSpriteMap = new Map()
const worldRowMap = new Map() // Depth → PIXI.Container of the trees, stumps... of this depth
const arrowMap = new Map() // Projectile → PIXI.Sprite
let selectionSquare = null // Around the selected building
let selectionRange = null // How far it shoots

// Position of the current frame between the last two simulation ticks (0 to 1)
let tickProgress = 1

/** Where to draw a unit: between its positions at the last two ticks */
const getUnitDrawX = (unit) => unit.previousX + (unit.x - unit.previousX) * tickProgress
const getUnitDrawY = (unit) => unit.previousY + (unit.y - unit.previousY) * tickProgress

// Pre-allocated scratch array for drawMain — reused each frame to avoid allocations
const _allEntitiesScratch = []

// Sprite coordinates for special tiles
let spriteCoords_Start = { x: 21, y: 5 }
let spriteCoords_End = { x: 22, y: 4 }
let spriteCoords_Path = { x: 22, y: 5 }
let spriteCoords_Mouse = { x: 21, y: 4 }

// Performance tracking
let drawMainTimings = new Array(50).fill(10)

// Viewport tracking for culling
let viewport = {
  x: 0,
  y: 0,
  width: 0,
  height: 0,
  // Buffer size in tiles to render outside visible area (prevents pop-in during scrolling)
  buffer: 2
}

// Last viewport state for dirty tracking (optimization)
let lastViewportCheck = {
  x: 0,
  y: 0,
  width: 0,
  height: 0
}

// Rendering statistics (updated each frame)
let renderStats = {
  tilesRendered: 0,
  backgroundSpritesVisible: 0,
  worldObjectSpritesVisible: 0,
  unitSpritesVisible: 0,
  viewportTiles: { startX: 0, startY: 0, endX: 0, endY: 0 }
}



/**
 * Get rendering statistics for debug display
 * @returns {Object} Current render statistics
 */
function getRenderStats() {
  return renderStats
}

/**
 * Pixels drawn for each CSS pixel: as many as the screen has, and twice as many with antialiasing (supersampling)
 * @returns {number}
 */
function getRenderResolution() {
  const { dpr } = getCanvasDimensions()
  return gameState.settings?.antialiasing ? dpr * 2 : dpr
}

/**
 * Initialize Pixi.js application and containers
 */
async function initCanvases() {
  // Get canvas dimensions from centralized system
  const { width, height } = getCanvasDimensions()

  // Create Pixi Application
  if(!app) {
    const useAntialiasing = gameState.settings?.antialiasing ?? false
    const renderResolution = getRenderResolution()

    app = new PIXI.Application()
    await app.init({
      width: width,
      height: height,
      // backgroundColor: 0x228b22, // Forestgreen background
      backgroundAlpha: 0,
      autoStart: false, // Otherwise PixiJS draws at each refresh of the screen: see renderFrame()
      resolution: renderResolution,  // Higher resolution for antialiasing
      autoDensity: true, // This adjusts the CSS size automatically
      antialias: false,  // Multisampling: slow, and it adds nothing to the higher resolution
      canvas: document.getElementById('canvas'),
      roundPixels: true,  // Always keep true to prevent gaps between tiles
      preference: 'webgl',  // Force WebGL for best performance
      // Garbage collection configuration (PixiJS 8.15.0+)
      gc: {
        gcActive: true,
        gcMaxUnusedTime: 3600,  // Keep unused resources longer (default: 60 seconds)
        gcFrequency: 600        // Run GC less frequently (default: 60 frames)
      }
    })

    // Log renderer information
    const rendererType = app.renderer.type || 'unknown'
    console.log('Renderer initialized. Type:', rendererType)
    console.log('Resolution:', renderResolution, 'Antialias:', useAntialiasing)
    
    // Add the view to the document
    document.getElementById('canvas').replaceWith(app.canvas)
    app.canvas.id = 'canvas'
    
  
    setupFocusPause()

    // Listen for antialiasing setting changes (only once, not at each new game)
    gameState.events.on('settings-changed', async ({ newSettings, oldSettings }) => {
      if (newSettings.antialiasing !== undefined && newSettings.antialiasing !== oldSettings?.antialiasing) {
        // Recreate the entire renderer with new settings
        await recreateRenderer()

        // Trigger a full redraw
        if (gameState.gameStatus === 'playing') {
          // Force redraw on next frame
          console.log('Antialiasing toggled - renderer recreated')
        }
      }
    })
  } else {
    // Clear terrain bitmaps before clearing containers
    clearTerrainBitmaps()

    // Clear all containers to remove game elements from canvas
    for (const container of Object.values(containers)) {
      if (container) {
        for (const subcontainer of Object.values(container)) {
          if (subcontainer) {
            // Remove all children but keep the container itself
            if(subcontainer.removeChildren && subcontainer.children) subcontainer.removeChildren()
            //if(subcontainer.destroy) subcontainer.destroy()
          }
        }
        // Remove all children but keep the container itself
        if(container.removeChildren && container.children) container.removeChildren()
        if(container.destroy) container.destroy()
      }
    }

    // Clear the renderer to reset the canvas
    app.renderer.clear()

    app.renderer.resolution = getRenderResolution()
    app.renderer.antialias = false
  }

  app.canvas.style.opacity = 1
  
  // Set up containers for organizing content
  containers.background = new PIXI.Container()
  containers.marks = new PIXI.Container()
  containers.ground = new PIXI.Container()
  containers.world = new PIXI.Container()
  containers.particles = new PIXI.Container()
  containers.light = new PIXI.Container()
  containers.glow = new PIXI.Container()
  containers.fog = new PIXI.Container()
  containers.debug = new PIXI.Container()
  containers.indicators = new PIXI.Container()
  containers.ui = new PIXI.Container()

  containers.world.sortableChildren = true

  app.stage.addChild(containers.background)
  app.stage.addChild(containers.marks)
  app.stage.addChild(containers.ground)
  app.stage.addChild(containers.world)
  app.stage.addChild(containers.particles)
  app.stage.addChild(containers.light)
  app.stage.addChild(containers.glow)
  app.stage.addChild(containers.fog)
  app.stage.addChild(containers.debug)
  app.stage.addChild(containers.indicators)
  app.stage.addChild(containers.ui)

  // Initialize particle system
  initParticleSystem()

  // Initialize minimap
  initMinimap()
  
  console.log("Canvas initialized:", app.canvas.width, "x", app.canvas.height, app)

  // Apply initial canvas rendering mode
  updateCanvasRendering(gameState.settings?.antialiasing ?? false)

  // Reset cached sprite maps
  backgroundSpriteMap.clear()
  // Still in the container of their row: only destroyed do the trees lose their shadow
  for (const sprite of worldObjectSpriteMap.values()) sprite.destroy()
  worldObjectSpriteMap.clear()
  worldRowMap.clear()
  // Clean up unit sprites properly
  for (const [unitId, sprite] of unitSpriteMap.entries()) {
    if (containers.units && sprite.parent === containers.units) {
      containers.units.removeChild(sprite)
    }
    if (sprite.destroy) {
      sprite.destroy()
    }
  }
  unitSpriteMap.clear()
  // Clean up health bars
  healthBarMap.clear()
  // Clean up indicators
  indicatorMap.clear()
  arrowMap.clear()
  // Reset viewport check state
  lastViewportCheck.x = 0
  lastViewportCheck.y = 0
  lastViewportCheck.width = 0
  lastViewportCheck.height = 0
}

/**
 * Update canvas CSS rendering mode based on antialiasing setting
 */
function updateCanvasRendering(antialiasing) {
  const canvas = document.getElementById('canvas')
  if (!canvas) return

  if (antialiasing) {
    canvas.style.imageRendering = 'auto'  // Standard smooth rendering
  } else {
    canvas.style.imageRendering = 'pixelated'  // Sharp, pixelated rendering
  }

  console.log('Canvas CSS rendering updated:', antialiasing ? 'smooth' : 'pixelated')
}

let isRecreated = true // false while recreateRenderer() is at work

/** Whether the game can be drawn */
const isRendererReady = () => isRecreated

/**
 * Recreate the entire renderer with new antialiasing settings
 * This allows dynamic quality changes without page refresh
 */
async function recreateRenderer() {
  console.log('Recreating renderer with new settings...')
  isRecreated = false

  // Store game status and pause during recreation
  const previousStatus = gameState.gameStatus
  if (previousStatus === 'playing') {
    gameState.gameStatus = 'paused'
  }

  const useAntialiasing = gameState.settings?.antialiasing ?? false
  const { width, height, dpr } = getCanvasDimensions()

  const renderResolution = getRenderResolution()

  // Store canvas parent for re-insertion
  const oldCanvas = document.getElementById('canvas')
  const canvasParent = oldCanvas ? oldCanvas.parentNode : document.body

  // CRITICAL: Store current camera position and zoom before destroying
  const savedViewTransform = gameState.UI?.mouse?.getViewTransform()

  if (app) {
    clearTerrainBitmaps()

    if (app.stage) {
      app.stage.removeChildren()
    }

    backgroundSpriteMap.clear()
    worldObjectSpriteMap.clear()
    unitSpriteMap.clear()
    healthBarMap.clear()
    indicatorMap.clear()
    arrowMap.clear()

    for (const key in containers) {
      if (containers[key] && containers[key].destroy) {
        try {
          containers[key].destroy({ children: true, texture: false, baseTexture: false })
        } catch (e) {
          console.warn('Error destroying container:', key, e)
        }
      }
      containers[key] = null
    }

    try {
      await app.destroy(true, { children: true, texture: false, baseTexture: false })
    } catch (e) {
      console.warn('Error destroying app:', e)
    }
    app = null
  }

  if (oldCanvas && oldCanvas.parentNode) {
    oldCanvas.parentNode.removeChild(oldCanvas)
  }

  // Create new application with updated settings
  app = new PIXI.Application()
  await app.init({
    width: width,
    height: height,
    backgroundAlpha: 0,
    autoStart: false, // Otherwise PixiJS draws at each refresh of the screen: see renderFrame()
    resolution: renderResolution,
    autoDensity: true,
    antialias: false,
    roundPixels: true,  // Always keep true to prevent gaps between tiles
    preference: 'webgl',  // Force WebGL for best performance
    // Garbage collection configuration (PixiJS 8.15.0+)
    gc: {
      gcActive: true,
      gcMaxUnusedTime: 3600,  // Keep unused resources longer (default: 60 seconds)
      gcFrequency: 600        // Run GC less frequently (default: 60 frames)
    }
  })

  // Log renderer information
  const rendererType = app.renderer.type || 'unknown'
  console.log('Renderer recreated. Type:', rendererType)
  console.log('Resolution:', renderResolution, 'Antialias:', useAntialiasing)

  // Set canvas properties
  app.canvas.id = 'canvas'
  app.canvas.style.opacity = 1

  // Insert new canvas as FIRST child of body (important for z-index and event handling)
  if (canvasParent === document.body) {
    document.body.insertBefore(app.canvas, document.body.firstChild)
  } else {
    canvasParent.appendChild(app.canvas)
  }

  // Focus/blur listeners are set up once via setupFocusPause() — no re-add needed here

  // Recreate containers
  containers.background = new PIXI.Container()
  containers.marks = new PIXI.Container()
  containers.ground = new PIXI.Container()
  containers.world = new PIXI.Container()
  containers.particles = new PIXI.Container()
  containers.light = new PIXI.Container()
  containers.glow = new PIXI.Container()
  containers.fog = new PIXI.Container()
  containers.debug = new PIXI.Container()
  containers.indicators = new PIXI.Container()
  containers.ui = new PIXI.Container()

  containers.world.sortableChildren = true

  app.stage.addChild(containers.background)
  app.stage.addChild(containers.marks)
  app.stage.addChild(containers.ground)
  app.stage.addChild(containers.world)
  app.stage.addChild(containers.particles)
  app.stage.addChild(containers.light)
  app.stage.addChild(containers.glow)
  app.stage.addChild(containers.fog)
  app.stage.addChild(containers.debug)
  app.stage.addChild(containers.indicators)
  app.stage.addChild(containers.ui)

  // Reinitialize systems
  initParticleSystem()
  initMinimap()

  // Update CSS rendering
  updateCanvasRendering(useAntialiasing)

  // Update texture scale modes
  updateAllTexturesScaleMode()

  // Clear all cached sprites to force regeneration with new renderer
  backgroundSpriteMap.clear()
  worldObjectSpriteMap.clear()
  unitSpriteMap.clear()

  console.log('Renderer recreated successfully with antialiasing:', useAntialiasing)
  console.log('Resolution:', renderResolution, 'DPR:', dpr)

  // Reinitialize mouse with new canvas - CRITICAL for event listeners
  if (gameState.UI?.mouse) {
    if (!gameState.isDemo) gameState.UI.mouse.initMouse(app.canvas) // Nobody plays the game behind the menu

    // Restore camera position and zoom
    if (savedViewTransform) {
      gameState.UI.mouse.viewTransform.x = savedViewTransform.x
      gameState.UI.mouse.viewTransform.y = savedViewTransform.y
      gameState.UI.mouse.viewTransform.scale = savedViewTransform.scale
    }
  }

  if (CONSTANTS.BITMAP_RENDERING.ENABLED && gameState.map) {
    console.log('Regenerating terrain bitmaps after renderer recreation...')
    const { generateTerrainBitmaps } = await import('terrainBitmaps')
    await generateTerrainBitmaps(gameState.map, app, containers)
    console.log('✓ Terrain bitmaps regenerated')
  }

  // Initialize fog after view transform restored
  if (gameState.settings?.fogOfWar) {
    initFogOfWar()
  }

  recreateUIElements()
  isRecreated = true

  // Restore game status LAST - ensures game loop runs immediately
  if (previousStatus === 'playing') {
    gameState.gameStatus = 'playing'
  }

  // Trigger window resize handler to force viewport update and render
  handleWindowResize()
}

/** Show on the screen everything drawn since the last time. Nothing else does it. */
function renderFrame() {
  if (app?.renderer) app.render()
}

/**
 * Resize the Pixi.js canvas to fit the window
 */
function resizeCanvases() {
  // Get updated dimensions
  const { width, height } = getCanvasDimensions()

  if(!app?.renderer) return

  // The device pixel ratio may have changed (other screen, zoom of the browser)
  app.renderer.resolution = getRenderResolution()

  // Resize the renderer
  app.renderer.resize(width, height)

  // Resize minimap
  resizeMinimap()

  // Force update for mouse controller
  if (gameState.UI?.mouse) {
    gameState.UI.mouse._rectUpdateNeeded = true
  }

  renderFrame() // A canvas that changes size is erased
}

/**
 * Check if viewport has changed significantly enough to warrant sprite cleanup, since the last time it had
 * Only run expensive sprite map iteration when viewport moves significantly
 *
 * @returns {boolean} - True if viewport changed significantly
 */
function hasViewportChangedSignificantly() {
  // Threshold in tiles - only check if viewport moved 5+ tiles or resized
  const MOVEMENT_THRESHOLD = 5

  const moved = Math.abs(viewport.x - lastViewportCheck.x) > MOVEMENT_THRESHOLD ||
                Math.abs(viewport.y - lastViewportCheck.y) > MOVEMENT_THRESHOLD

  const resized = viewport.width !== lastViewportCheck.width ||
                  viewport.height !== lastViewportCheck.height

  if (!moved && !resized) return false
  lastViewportCheck.x = viewport.x
  lastViewportCheck.y = viewport.y
  lastViewportCheck.width = viewport.width
  lastViewportCheck.height = viewport.height
  return true
}

/**
 * Show what stands on a tile and never moves (tree, stump, rock...), creating its sprite if needed.
 * The sprites of the same depth share a container: when a unit moves, only these containers
 * are sorted again with the units and the buildings, not each tree.
 * @param {number} depth - zIndex among the units and the buildings
 * @param {string} type - Type of terrain: the trees lean in the wind, and all but the stumps have a shadow
 */
function showWorldObject(uid, x, y, texture, depth, type) {
  let sprite = worldObjectSpriteMap.get(uid)

  if (!sprite || sprite._baseTexture !== texture) {
    const isTree = type === TERRAIN_TYPES.TREE.type
    sprite?.removeFromParent()
    sprite = new PIXI.Sprite(isTree ? getSwayingTexture(texture, 0) : texture)
    sprite._baseTexture = texture
    sprite._treeTexture = isTree ? texture : null
    if (type === TERRAIN_TYPES.GOLD.type) sprite.tint = CONSTANTS.BITMAP_RENDERING.GOLD_TINT
    if (isTree) addShadow(sprite, ShadowKind.TREE, TREE_FOOT, texture)
    else if (ShadowKind[type]) addShadow(sprite, ShadowKind[type], ROCK_FOOT)
    sprite.x = x * getTileSize()
    sprite.y = y * getTileSize()
    sprite._tileX = x // Store tile position for cleanup
    sprite._tileY = y
    worldObjectSpriteMap.set(uid, sprite)

    // The containers are emptied or replaced for a new game or a new renderer
    let row = worldRowMap.get(depth)
    if (row?.parent !== containers.world) {
      row = new PIXI.Container()
      row.zIndex = depth
      worldRowMap.set(depth, row)
      containers.world.addChild(row)
    }
    row.addChild(sprite)
  }
  sprite.visible = true
}

/**
 * Update the viewport data based on current camera position and zoom
 * This determines which portions of the map need to be rendered
 * and calculates the visibility boundaries with buffer for smooth scrolling
 *
 * @param {Object} viewTransform - Camera transform information containing:
 *   @param {number} viewTransform.scale - Current zoom level
 *   @param {number} viewTransform.x - X offset of the viewport
 *   @param {number} viewTransform.y - Y offset of the viewport
 */
function updateViewport(viewTransform) {
  const { width, height } = getMapDimensions()
  const SPRITE_SIZE = getTileSize()
  const scale = viewTransform.scale

  // Calculate visible area in world coordinates
  viewport.x = Math.max(0, viewTransform.x / SPRITE_SIZE | 0)
  viewport.y = Math.max(0, viewTransform.y / SPRITE_SIZE | 0)

  // Calculate visible viewport size in tiles
  viewport.width = Math.ceil(app.renderer.width / (SPRITE_SIZE * scale))
  viewport.height = Math.ceil(app.renderer.height / (SPRITE_SIZE * scale))

  // Add buffer area for smoother scrolling
  // Clamp buffer to prevent rendering too many tiles when zoomed out
  viewport.buffer = 2

  // Calculate boundaries with buffer
  viewport.startX = Math.max(0, viewport.x - viewport.buffer)
  viewport.startY = Math.max(0, viewport.y - viewport.buffer)
  viewport.endX = Math.min(width, viewport.x + viewport.width + viewport.buffer)
  viewport.endY = Math.min(height, viewport.y + viewport.height + viewport.buffer)
}

/**
 * Draw all game units
 * @param {Object} player - Human player
 * @param {Array} AIs - AI players
 * @param {number} progress - Position of the frame between the last two ticks (0 to 1)
 */
function drawMain(player, AIs, progress = 1) {
  tickProgress = progress
  const SPRITE_SIZE = getTileSize()
  if(gameState.debug) var start = performance.now()

  if(!gameState.isRunning) return

  // Get current viewport from the mouse
  const viewTransform = gameState.UI?.mouse?.getViewTransform()
  if (viewTransform) {
    updateViewport(viewTransform)
  }

  // Reset unit sprite counter
  renderStats.unitSpritesVisible = 0

  // Reuse scratch array to avoid per-frame allocations
  _allEntitiesScratch.length = 0
  const humanUnits = player.getUnits()
  const humanBuildings = player.getBuildings()
  for (let i = 0; i < humanUnits.length; i++) _allEntitiesScratch.push(humanUnits[i])
  for (let i = 0; i < humanBuildings.length; i++) _allEntitiesScratch.push(humanBuildings[i])

  // Add AI entities if they are within viewport and visible
  for (let a = 0; a < AIs.length; a++) {
    const aiEntityLists = [AIs[a].getUnits(), AIs[a].getBuildings()]
    for (let l = 0; l < 2; l++) {
      const list = aiEntityLists[l]
      for (let i = 0; i < list.length; i++) {
        const entity = list[i]
        const entityX = entity.currentNode ? entity.x : entity.x * SPRITE_SIZE
        const entityY = entity.currentNode ? entity.y : entity.y * SPRITE_SIZE
        const tileX = Math.floor(entityX / SPRITE_SIZE)
        const tileY = Math.floor(entityY / SPRITE_SIZE)
        if (viewTransform && (
          tileX >= viewport.startX &&
          tileX <= viewport.endX &&
          tileY >= viewport.startY &&
          tileY <= viewport.endY
        )) {
          if (!gameState.settings.fogOfWar || (entity.currentNode ? isPositionVisible(tileX, tileY) : isBuildingVisible(entity))) {
            _allEntitiesScratch.push(entity)
          }
        }
      }
    }
  }

  const allEntities = _allEntitiesScratch

  const currentEntityIds = new Set()

  allEntities.forEach(entity => {
    const isUnit = !!entity.currentNode
    const entityX = isUnit ? entity.x : entity.x * SPRITE_SIZE
    const entityY = isUnit ? entity.y : entity.y * SPRITE_SIZE
    const tileX = Math.floor(entityX / SPRITE_SIZE)
    const tileY = Math.floor(entityY / SPRITE_SIZE)

    // Culling check
    if (viewTransform && (
      tileX < viewport.startX || 
      tileX > viewport.endX || 
      tileY < viewport.startY || 
      tileY > viewport.endY
    )) {
      currentEntityIds.add(entity.uid)
      let sprite = unitSpriteMap.get(entity.uid)
      if (sprite) {
        sprite.visible = false
      }
      // Also hide its bars if they exist
      for (const bar of [indicatorMap.get(entity.uid), healthBarMap.get(entity.uid)]) {
        if (bar) bar.visible = false
      }
      return
    }

    currentEntityIds.add(entity.uid)

    // --- Sprite Handling (for both units and buildings) ---
    const drawnTexture = isUnit ? getUnitSprite(entity) : getBuildingSprite(entity)
    const maskTexture = isUnit
      ? unitsMaskTextures[entity.spriteName]
      : buildingMaskSprites[`tile_${entity.type.sprite_coords.cyan.x}_${entity.type.sprite_coords.cyan.y}`]
    const texture = drawnTexture && maskTexture && entity.owner
      ? getPlayerTexture(drawnTexture, maskTexture, entity.owner.color)
      : drawnTexture
    let sprite = unitSpriteMap.get(entity.uid)

    if (sprite && !sprite.texture) {
      containers.world.removeChild(sprite)
      unitSpriteMap.delete(entity.uid)
      sprite = null
    }

    if (!sprite) {
      sprite = new PIXI.Sprite(texture)
      if (isUnit) addShadow(sprite, ShadowKind.UNIT, UNIT_FOOT + texture.height - UNIT_SPRITE_SIZE)
      else addShadow(sprite, ShadowKind.BUILDING, texture.height)
      unitSpriteMap.set(entity.uid, sprite)
      containers.world.addChild(sprite)
    } else if (sprite.texture !== texture) {
      sprite.texture = texture
    }

    sprite.visible = entity.visible !== false

    if (isUnit) {
      const drawY = getUnitDrawY(entity)
      sprite.x = getUnitDrawX(entity) - UNIT_SPRITE_SIZE/4
      sprite.y = drawY + UNIT_SPRITE_SIZE*3/4 - 2 - texture.height // A rider is taller
      sprite.zIndex = drawY + UNIT_SPRITE_SIZE/2
      setUnitLevel(sprite, entity.level)
    } else {
      sprite.x = getBuildingLeft(entity) * SPRITE_SIZE
      sprite.y = getBuildingTop(entity)
      sprite.zIndex = (entity.y + 1) * SPRITE_SIZE
      drawLevel(sprite, getLevelSprite(entity.level))
    }

    // Track visible unit sprites
    if (sprite.visible) {
      renderStats.unitSpritesVisible++
    }

    // --- Progress Indicator Handling (for both units and buildings) ---
    if (entity.showProgressIndicator) {
      let indicator = indicatorMap.get(entity.uid)
      if (!indicator) {
        // Create indicator if it doesn't exist
        indicator = createProgressIndicator(entity, 10, entity.indicatorColor)
      }
      indicator.visible = true
      updateProgressIndicator(entity, entity.progress || 0)
    } else if (indicatorMap.has(entity.uid)) {
      // Remove indicator if it's no longer needed
      removeProgressIndicator(entity.uid)
    }

    // --- Health Bar Handling (for both units and buildings) ---
    // Only show health bars when enabled, entity has health properties, and is damaged (life < maxLife)
    if (gameState.settings.showHealthBars && entity.life !== undefined && entity.maxLife !== undefined && entity.life < entity.maxLife && sprite.visible) {
      let healthBar = healthBarMap.get(entity.uid)
      if (!healthBar) {
        // Create health bar if it doesn't exist
        healthBar = createHealthBar(entity, 10)
      }
      healthBar.visible = true
      updateHealthBar(entity)
    } else if (healthBarMap.has(entity.uid)) {
      // Remove health bar if it's no longer needed
      removeHealthBar(entity.uid)
    }
  })

  // Remove sprites for units that no longer exist
  for (const [unitId, sprite] of unitSpriteMap.entries()) {
    if (!currentEntityIds.has(unitId)) {
        containers.world.removeChild(sprite)
        unitSpriteMap.delete(unitId)
    }
  }
  
  // Remove indicators for entities that no longer exist
  for (const entityId of indicatorMap.keys()) {
    if (!currentEntityIds.has(entityId)) {
      removeProgressIndicator(entityId)
    }
  }

  // Remove health bars for entities that no longer exist
  for (const entityId of healthBarMap.keys()) {
    if (!currentEntityIds.has(entityId)) {
      removeHealthBar(entityId)
    }
  }

  drawSelection()
  
  if(gameState.debug) {
    // Track performance
    drawMainTimings.push((performance.now() - start))
    drawMainTimings.shift()

    if(Math.random() > 0.9975) console.log('Drawing entities: ' + (drawMainTimings.reduce((res, curr) => res + curr, 0) / drawMainTimings.length).toFixed(2) + ' ms')
  }
}

/**
 * Draw the arrows in flight, pointing at their target.
 * Fireballs and snowballs are made of particles only (see effects.mjs).
 * @param {number} progress - Position of the frame between the last two ticks (0 to 1)
 */
function drawProjectiles(progress) {
  const projectiles = getProjectiles()
  const SPRITE_SIZE = getTileSize()

  for (const arrow of projectiles) {
    if (arrow.kind !== 'arrow') continue

    let sprite = arrowMap.get(arrow)
    if (!sprite) {
      sprite = new PIXI.Sprite(sprites.tile_20_41)
      sprite.anchor.set(0.5)
      containers.particles.addChild(sprite)
      arrowMap.set(arrow, sprite)
    }
    const x = arrow.previousX + (arrow.x - arrow.previousX) * progress
    const y = arrow.previousY + (arrow.y - arrow.previousY) * progress
    sprite.position.set(x, y)
    sprite.visible = isPositionVisible(Math.floor(x / SPRITE_SIZE), Math.floor(y / SPRITE_SIZE))
    sprite.rotation = Math.atan2(arrow.lastTargetPos.y - arrow.y, arrow.lastTargetPos.x - arrow.x)
  }

  for (const [arrow, sprite] of arrowMap) {
    if (projectiles.has(arrow)) continue
    sprite.destroy() // Also removes it from its container
    arrowMap.delete(arrow)
  }
}

/**
 * Render world objects (trees, stumps, rocks and gold) into the world container
 * These objects need depth sorting, unlike static terrain
 * @param {Array} map - Game map
 * @param {Object} viewport - Current viewport bounds
 */
function renderWorldObjects(map, viewport) {
  const { width, height } = getMapDimensions()
  const SPRITE_SIZE = getTileSize()

  const visibleWorldObjectSprites = new Set()

  const startX = viewport.startX || 0
  const startY = viewport.startY || 0
  const endX = viewport.endX || width
  const endY = viewport.endY || height

  // Render only those in viewport
  for (let x = startX; x < endX; x++) {
    for (let y = startY; y < endY; y++) {
      const tile = map[x][y]
      const tileType = tile.type

      // Skip unexplored tiles entirely for performance
      if (gameState.settings.fogOfWar && !isPositionExplored(x, y)) continue

      // Render living trees (trees with resources) - these need depth sorting - and the stumps of the others
      const isStump = tileType === TERRAIN_TYPES.DEPLETED_TREE.type
      if (isStump || (tileType === TERRAIN_TYPES.TREE.type && tile.resource > 0)) {
        visibleWorldObjectSprites.add(tile.uid)

        const { sprite } = getTileSprites(x, y)
        const top = y * SPRITE_SIZE
        showWorldObject(tile.uid, x, y, sprite, isStump ? top : top + sprite.height, tileType) // Units walk over a stump
      }

      // Rocks and gold stay under a building, behind it: the player may not know that it is there
      const terrainType = tile.originalType ?? tileType
      if (terrainType === TERRAIN_TYPES.ROCK.type || terrainType === TERRAIN_TYPES.GOLD.type) {
        visibleWorldObjectSprites.add(tile.uid)
        showWorldObject(tile.uid, x, y, getTileSprites(x, y).sprite, y * SPRITE_SIZE + ROCK_FOOT, terrainType)
      }

      // Note: Buildings are rendered by drawMain(), not here
    }
  }

  // Update stats
  renderStats.worldObjectSpritesVisible = visibleWorldObjectSprites.size

  // Hide/remove world object sprites outside viewport
  const shouldCleanup = hasViewportChangedSignificantly()

  if (shouldCleanup) {
    const extendedBuffer = viewport.buffer * 3
    const farStartX = Math.max(0, viewport.x - extendedBuffer)
    const farStartY = Math.max(0, viewport.y - extendedBuffer)
    const farEndX = Math.min(width, viewport.x + viewport.width + extendedBuffer)
    const farEndY = Math.min(height, viewport.y + viewport.height + extendedBuffer)

    for (const [key, sprite] of worldObjectSpriteMap.entries()) {
      if (!visibleWorldObjectSprites.has(key)) {
        const x = sprite._tileX
        const y = sprite._tileY

        if (x === undefined || y === undefined) {
          sprite.removeFromParent()
          worldObjectSpriteMap.delete(key)
          continue
        }

        if (x < farStartX || x >= farEndX || y < farStartY || y >= farEndY) {
          sprite.removeFromParent()
          worldObjectSpriteMap.delete(key)
        } else {
          sprite.visible = false
        }
      }
    }
  } else {
    // Fast path: Just hide non-visible sprites
    for (const [key, sprite] of worldObjectSpriteMap.entries()) {
      if (!visibleWorldObjectSprites.has(key)) {
        sprite.visible = false
      }
    }
  }
}

/**
 * Emit gold sparkle particles on visible gold tiles.
 * Iterates the precomputed gameState.goldTiles list and viewport-culls each,
 * avoiding the per-frame scan of every tile in the viewport.
 * Gold tiles never change type (gold is not depleted), so the list is stable
 * after map generation.
 * @param {number} SPRITE_SIZE - Size of a tile in pixels
 */
function emitGoldSparkles(SPRITE_SIZE) {
  const goldTiles = gameState.goldTiles
  if (!goldTiles || goldTiles.length === 0) return

  const halfTileSize = SPRITE_SIZE / 2
  const fog = gameState.settings.fogOfWar
  const sX = viewport.startX, sY = viewport.startY
  const eX = viewport.endX,   eY = viewport.endY

  for (let i = 0; i < goldTiles.length; i++) {
    const { x, y } = goldTiles[i]
    if (x < sX || x >= eX || y < sY || y >= eY) continue
    if (fog && !isPositionExplored(x, y)) continue
    if (Math.random() > 0.945) {
      createParticleEmitter(ParticleEffect.GOLD_SPARKLE, {
        x: x * SPRITE_SIZE + halfTileSize,
        y: y * SPRITE_SIZE + halfTileSize,
        duration: 1000
      })
    }
  }
}

/**
 * Draw the background terrain
 * @param {Array} map - Game map
 */
function drawBackground(map) {
  if(!map || !gameState.map) return

  const { width, height } = getMapDimensions()
  const SPRITE_SIZE = getTileSize()

  // Check if bitmap rendering is enabled
  const useBitmapRendering = CONSTANTS.BITMAP_RENDERING.ENABLED && isTerrainBitmapEnabled()

  if (useBitmapRendering) {
    // Bitmap rendering path - much faster!
    const currentWaterFrame = getCurrentWaterFrame()
    updateTerrainBitmapDisplay(currentWaterFrame, containers)

    // Render world objects (living trees and buildings)
    renderWorldObjects(map, viewport)

    // Update stats
    renderStats.tilesRendered = width * height
    renderStats.backgroundSpritesVisible = 1 // Just the bitmap sprite

    // Gold sparkle effects — iterate precomputed goldTiles instead of scanning viewport
    emitGoldSparkles(SPRITE_SIZE)

    backDrawn()
    return
  }

  // Fallback to sprite-based rendering (original implementation)
  // Sets to track sprites that should be visible this frame
  const visibleBackgroundSprites = new Set()
  const visibleWorldObjectSprites = new Set()

  // Draw only visible map tiles plus buffer area
  const startX = viewport.startX || 0
  const startY = viewport.startY || 0
  const endX = viewport.endX || width
  const endY = viewport.endY || height

  // Reset render statistics
  renderStats.tilesRendered = 0
  renderStats.backgroundSpritesVisible = 0
  renderStats.worldObjectSpritesVisible = 0
  renderStats.viewportTiles = { startX, startY, endX, endY }

  // Pre-calculate values outside inner loop for performance
  const currentWaterFrame = getCurrentWaterFrame()

  // Draw all map tiles
  for (let x = startX; x < endX; x++) {
    for (let y = startY; y < endY; y++) {
      // Skip rendering if using fog of war and tile hasn't been explored
      if (gameState.settings.fogOfWar && !isPositionExplored(x, y)) {
        continue
      }

      // Track tiles rendered
      renderStats.tilesRendered++

      const tileKey = map[x][y].uid
      const tileType = map[x][y].type
      const tileSprites = getTileSprites(x, y)
      const isWorldObject = ['TREE', 'DEPLETED_TREE', 'ROCK', 'GOLD'].includes(tileType)// || map[x][y].building

      // Draw background (grass under objects)
      if (tileSprites.back) {
        const backKey = tileKey + (width * height) | 0
        visibleBackgroundSprites.add(backKey)

        let backSprite = backgroundSpriteMap.get(backKey)

        if (!backSprite || backSprite.texture !== tileSprites.back) {
          if (backSprite) {
              containers.background.removeChild(backSprite)
          }
          backSprite = new PIXI.Sprite(tileSprites.back)
          backSprite.x = x * SPRITE_SIZE
          backSprite.y = y * SPRITE_SIZE
          backSprite._tileX = x  // Store tile position for cleanup
          backSprite._tileY = y
          backgroundSpriteMap.set(backKey, backSprite)
          containers.background.addChild(backSprite)
        }
        backSprite.visible = true
      }

      // Handle terrain sprites
      if (isWorldObject) {
        // This is a tree, rock or gold - add it to the sortable world container
        // (buildings are rendered by drawMain)
        visibleWorldObjectSprites.add(tileKey)
        showWorldObject(tileKey, x, y, tileSprites.sprite, y * SPRITE_SIZE + tileSprites.sprite.height, tileType)
      } else {
        // This is flat ground - add it to the non-sorted background container
        visibleBackgroundSprites.add(tileKey)
        let backSprite = backgroundSpriteMap.get(tileKey)

        // Get the appropriate sprite texture (animated water or static terrain).
        // Under a building, it is the terrain: drawMain draws the building itself.
        let spriteTexture = tileSprites.sprite
        if (tileSprites.waterFrames?.length === 4) {
          // Use animated water frame (pre-calculated outside loop)
          spriteTexture = tileSprites.waterFrames[currentWaterFrame]
        }

        if (!backSprite || backSprite.texture !== spriteTexture) {
            if (backSprite) {
                containers.background.removeChild(backSprite)
            }
            backSprite = new PIXI.Sprite(spriteTexture)
            backSprite.x = x * SPRITE_SIZE
            backSprite.y = y * SPRITE_SIZE
            backSprite._tileX = x  // Store tile position for cleanup
            backSprite._tileY = y
            backgroundSpriteMap.set(tileKey, backSprite)
            containers.background.addChild(backSprite)
        }
        backSprite.visible = true
      }
    }
  }

  // Gold sparkle effects — iterate precomputed goldTiles instead of scanning viewport
  emitGoldSparkles(SPRITE_SIZE)

  // Update visible sprite counts
  renderStats.backgroundSpritesVisible = visibleBackgroundSprites.size
  renderStats.worldObjectSpritesVisible = visibleWorldObjectSprites.size

  // Only run expensive sprite cleanup when viewport changes significantly (dirty tracking optimization)
  const shouldCleanup = hasViewportChangedSignificantly()

  if (shouldCleanup) {
    // Define extended viewport for memory management
    const extendedBuffer = viewport.buffer * 3
    const farStartX = Math.max(0, viewport.x - extendedBuffer)
    const farStartY = Math.max(0, viewport.y - extendedBuffer)
    const farEndX = Math.min(width, viewport.x + viewport.width + extendedBuffer)
    const farEndY = Math.min(height, viewport.y + viewport.height + extendedBuffer)

    // Hide or remove background sprites outside viewport
    for (const [key, sprite] of backgroundSpriteMap.entries()) {
        if (!visibleBackgroundSprites.has(key)) {
            // Use stored tile position instead of recalculating from key
            const x = sprite._tileX
            const y = sprite._tileY

            if (x < farStartX || x >= farEndX || y < farStartY || y >= farEndY) {
                containers.background.removeChild(sprite)
                backgroundSpriteMap.delete(key)
            } else {
                sprite.visible = false
            }
        }
    }

    // Hide or remove world object sprites outside viewport
    for (const [key, sprite] of worldObjectSpriteMap.entries()) {
        if (!visibleWorldObjectSprites.has(key)) {
            // Use stored tile position (works for both buildings and terrain objects)
            const x = sprite._tileX
            const y = sprite._tileY

            // If position not stored, remove sprite (shouldn't happen with current code)
            if (x === undefined || y === undefined) {
                sprite.removeFromParent()
                worldObjectSpriteMap.delete(key)
                continue
            }

            if (x < farStartX || x >= farEndX || y < farStartY || y >= farEndY) {
                sprite.removeFromParent()
                worldObjectSpriteMap.delete(key)
            } else {
                sprite.visible = false
            }
        }
    }
  } else {
    // Fast path: Just hide non-visible sprites without position calculations or removal
    for (const [key, sprite] of backgroundSpriteMap.entries()) {
        if (!visibleBackgroundSprites.has(key)) {
            sprite.visible = false
        }
    }

    for (const [key, sprite] of worldObjectSpriteMap.entries()) {
        if (!visibleWorldObjectSprites.has(key)) {
            sprite.visible = false
        }
    }
  }

  // Debug: draw unit paths
  if (DEBUG()) {
    if(Math.random() > 0.5) {
      // Reuse existing sprites instead of creating new ones
      let spriteIndex = 0

      if (gameState.humanPlayer) {
        gameState.humanPlayer.getUnits().forEach((unit) => {
          for (var i = 1; i < (unit.path || []).length; i++) {
            let pathSprite = containers.debug.children[spriteIndex]

            if (!pathSprite) {
              // Create new sprite only if needed
              pathSprite = new PIXI.Sprite(sprites[`tile_${spriteCoords_Path.x}_${spriteCoords_Path.y}`])
              containers.debug.addChild(pathSprite)
            }

            pathSprite.x = unit.path[i].x * SPRITE_SIZE
            pathSprite.y = unit.path[i].y * SPRITE_SIZE
            pathSprite.visible = true
            spriteIndex++
          }
        })
      }

      // Hide extra sprites instead of removing them
      for (let i = spriteIndex; i < containers.debug.children.length; i++) {
        containers.debug.children[i].visible = false
      }
    }
  } else if (containers.debug.children?.length) {
    // Hide all debug sprites when debug is off
    containers.debug.children.forEach(child => child.visible = false)
  }
  
  backDrawn()
}

/**
 * Update zoom level
 */
async function updateZoom() {
  // Get current view transform
  const viewTransform = gameState.UI?.mouse?.getViewTransform()

  const containersToTransform = [
    containers.background,
    containers.marks,
    containers.ground,
    containers.world,
    containers.particles,
    containers.light,
    containers.glow,
    containers.fog,
    containers.debug,
    containers.indicators
  ];

  // Apply scale to each container
  containersToTransform.forEach(container => {
    if (!container) return;
    // Apply new scale and position
    container.scale.set(viewTransform.scale, viewTransform.scale)

    // Invert the translation caused by scale
    const offsetX = -viewTransform.x * viewTransform.scale
    const offsetY = -viewTransform.y * viewTransform.scale

    // Apply translation
    container.position.set(offsetX, offsetY)
  })

  // Update the viewport for culling calculations
  updateViewport(viewTransform)

  // UI container shouldn't be affected by zoom/pan (for cursor and HUD)
  containers.ui.scale.set(1, 1)
  containers.ui.position.set(0, 0)
}

/**
 * Draw the minimap
 * @param {number} timestamp - Current timestamp for throttling updates
 */
function drawMinimap(timestamp) {
  updateMinimap(timestamp)
}

/**
 * Create a progress indicator for an entity
 * @param {Object} entity - Unit or building to create indicator for
 * @param {number} width - Width of the indicator
 * @param {number} color - Color of the progress bar
 * @returns {PIXI.Container} The created indicator container
 */
function createProgressIndicator(entity, width = 10, color = 0x00FF00) {
  const indicator = new PIXI.Container()

  // Create pixelated background (dark border)
  const background = new PIXI.Graphics()
    .rect(0, 0, width, 3)
    .fill({ color: 0x000000, alpha: 0.6 })

  // Create progress bar at full width - we'll scale it to show progress
  const progressBar = new PIXI.Graphics()
    .rect(0, 0, width - 2, 1) // Full width minus 2px for border
    .fill({ color: color, alpha: 1 })

  // Position the bar with 1px offset for border
  progressBar.x = 1
  progressBar.y = 1

  // Store the max width for scaling calculations
  progressBar._maxWidth = width - 2
  progressBar._lastColor = color

  indicator.addChild(background)
  indicator.addChild(progressBar)

  // Add to container and map
  containers.indicators.addChild(indicator)
  indicatorMap.set(entity.uid, indicator)

  return indicator
}

/** Show the level of a building at the bottom of its image. Its texture is null at level 1. */
function drawLevel(sprite, texture) {
  let nails = sprite.children[0]
  if (!nails && texture) nails = sprite.addChild(new PIXI.Sprite())
  if (!nails) return
  nails.visible = !!texture
  if (texture) nails.texture = texture
  nails.y = sprite.texture.height - getTileSize()
}

/** Top of the image of a building, in pixels: the tall ones go over the tile behind */
function getBuildingTop(building) {
  return (building.y + 1) * getTileSize() - getBuildingSprite(building).height
}

/** Middle of a building, in pixels */
function getBuildingCenter(building) {
  return (getBuildingLeft(building) + (building.extraTile ? 1 : 0.5)) * getTileSize()
}

/** How much higher than the others a unit is, in pixels: a rider */
function getExtraHeight(unit) {
  return (unitSpriteMap.get(unit.uid)?.texture.height ?? UNIT_SPRITE_SIZE) - UNIT_SPRITE_SIZE
}

/** Draw a square around the selected building, if any */
function drawSelection() {
  const building = gameState.selectedBuilding
  const isSelected = building?.life > 0 && building.owner === gameState.humanPlayer
  const SPRITE_SIZE = getTileSize()
  drawSelectionRange(isSelected ? building : null)

  // Another width, or the containers are emptied or replaced for a new game or a new renderer
  const width = building?.extraTile ? 2 * SPRITE_SIZE : SPRITE_SIZE
  if (isSelected && (selectionSquare?.parent !== containers.indicators || selectionSquare.tileWidth !== width)) {
    if (!selectionSquare?.destroyed) selectionSquare?.destroy()
    selectionSquare = new PIXI.Graphics()
      .rect(0, 0, width, SPRITE_SIZE)
      .stroke({ width: 0.25, color: 0xFFFF00 })
    selectionSquare.tileWidth = width
    containers.indicators.addChild(selectionSquare)
  }

  if (!selectionSquare || selectionSquare.destroyed) return
  selectionSquare.visible = isSelected
  if (isSelected) selectionSquare.position.set(getBuildingLeft(building) * SPRITE_SIZE, building.y * SPRITE_SIZE)
}

/**
 * Create the circle that shows how far a building shoots
 * @param {number} range - In pixels of the game
 * @returns {PIXI.Graphics} Its position is its centre
 */
function createRangeCircle(range) {
  return new PIXI.Graphics()
    .circle(0, 0, range)
    .fill({ color: 0xFFFF00, alpha: 0.05 })
    .stroke({ width: 0.5, color: 0xFFFF00, alpha: 0.45 })
}

/** Draw how far the selected building shoots, if any and if it does */
function drawSelectionRange(building) {
  const range = building?.attackRange
  const SPRITE_SIZE = getTileSize()

  // Another tower, an upgrade, or other containers
  if (range && (selectionRange?.parent !== containers.indicators || selectionRange.range !== range)) {
    if (!selectionRange?.destroyed) selectionRange?.destroy()
    selectionRange = Object.assign(createRangeCircle(range), { range })
    containers.indicators.addChildAt(selectionRange, 0) // Under the bars
  }

  if (!selectionRange || selectionRange.destroyed) return
  selectionRange.visible = !!range
  if (range) selectionRange.position.set((building.x + 0.5) * SPRITE_SIZE, (building.y + 0.5) * SPRITE_SIZE)
}

/**
 * Update a progress indicator's position and value
 * @param {Object} entity - Unit or building the indicator belongs to
 * @param {number} progress - Progress value (0-1)
 */
async function updateProgressIndicator(entity, progress) {
  const indicator = indicatorMap.get(entity.uid)
  if (!indicator) return

  const SPRITE_SIZE = getTileSize()

  // Position above entity (different for units vs buildings)
  if (entity.currentNode) {
    // Unit
    if (entity.assignedBuilding && !entity.visible) {
      // Unit is hidden in a building, position indicator on the building
      indicator.x = entity.assignedBuilding.x * SPRITE_SIZE + SPRITE_SIZE/4 - 1
      indicator.y = entity.assignedBuilding.y * SPRITE_SIZE - 5
    } else {
      // Unit is visible, position indicator on the unit
      indicator.x = getUnitDrawX(entity) + 3
      indicator.y = getUnitDrawY(entity) - 8 - getExtraHeight(entity)
    }
  } else {
    // Building
    indicator.x = getBuildingCenter(entity) - SPRITE_SIZE/4 - 1
    indicator.y = getBuildingTop(entity) - 5
  }

  // Update progress bar using scale instead of redrawing (avoids GC)
  const progressBar = indicator.getChildAt(1)
  const clampedProgress = Math.min(1, Math.max(0, progress))

  // Use scale.x to adjust width - much faster than clear/redraw
  progressBar.scale.x = clampedProgress

  // Only redraw if color changed (rare case)
  const newColor = entity.indicatorColor || 0x00FF00
  if (progressBar._lastColor !== newColor) {
    progressBar._lastColor = newColor
    progressBar.clear()
      .rect(0, 0, progressBar._maxWidth, 1)
      .fill({ color: newColor, alpha: 1 })
  }
}

/**
 * Remove a progress indicator
 * @param {number} entityUid - UID of entity to remove indicator for
 */
async function removeProgressIndicator(entityUid) {
  const indicator = indicatorMap.get(entityUid)
  if (indicator) {
    containers.indicators.removeChild(indicator)
    indicatorMap.delete(entityUid)
  }
}

/**
 * Create a health bar for an entity
 * @param {Object} entity - Unit or building to create health bar for
 * @param {number} width - Width of the health bar
 * @returns {PIXI.Container} The created health bar container
 */
function createHealthBar(entity, width = 10) {
  const healthBar = new PIXI.Container()

  // Create pixelated background (dark border)
  const background = new PIXI.Graphics()
    .rect(0, 0, width, 3)
    .fill({ color: 0x000000, alpha: 0.6 })

  // Create health bar at full width - we'll scale it to show health
  const bar = new PIXI.Graphics()
    .rect(0, 0, width - 2, 1)
    .fill({ color: 0x00FF00, alpha: 1 })

  // Position the bar with 1px offset for border
  bar.x = 1
  bar.y = 1

  // Store the max width and last color for optimization
  bar._maxWidth = width - 2
  bar._lastColor = 0x00FF00

  healthBar.addChild(background)
  healthBar.addChild(bar)

  // Add to container and map
  containers.indicators.addChild(healthBar)
  healthBarMap.set(entity.uid, healthBar)

  return healthBar
}

/**
 * Get color based on health percentage
 * @param {number} healthPercent - Health percentage (0-1)
 * @returns {number} Color hex value
 */
function getHealthBarColor(healthPercent) {
  if (healthPercent > 0.6) {
    return 0x00FF00 // Green
  } else if (healthPercent > 0.3) {
    return 0xFFFF00 // Yellow
  } else {
    return 0xFF0000 // Red
  }
}

/**
 * Update a health bar's position and value
 * @param {Object} entity - Unit or building the health bar belongs to
 */
async function updateHealthBar(entity) {
  const healthBar = healthBarMap.get(entity.uid)
  if (!healthBar) return

  const SPRITE_SIZE = getTileSize()

  // Calculate health percentage
  const healthPercent = Math.max(0, Math.min(1, entity.life / entity.maxLife))

  // Position above entity (different for units vs buildings)
  if (entity.currentNode) {
    // Unit
    healthBar.x = getUnitDrawX(entity) + 3
    healthBar.y = getUnitDrawY(entity) - 6 - getExtraHeight(entity)
  } else {
    // Building
    healthBar.x = getBuildingCenter(entity) - SPRITE_SIZE/4 - 1
    healthBar.y = getBuildingTop(entity) - 3
  }

  // Update health bar using scale and tint (avoids GC)
  const bar = healthBar.getChildAt(1)
  const color = getHealthBarColor(healthPercent)

  // Use scale.x to adjust width - much faster than clear/redraw
  bar.scale.x = healthPercent

  // Only redraw if color changed (health crossed a threshold)
  if (bar._lastColor !== color) {
    bar._lastColor = color
    bar.clear()
      .rect(0, 0, bar._maxWidth, 1)
      .fill({ color: color, alpha: 1 })
  }
}

/**
 * Remove a health bar
 * @param {number} entityUid - UID of entity to remove health bar for
 */
async function removeHealthBar(entityUid) {
  const healthBar = healthBarMap.get(entityUid)
  if (healthBar) {
    containers.indicators.removeChild(healthBar)
    healthBarMap.delete(entityUid)
  }
}
