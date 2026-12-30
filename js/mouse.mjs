export { Mouse }

'use strict'

import CONSTANTS from 'constants'
import { getCanvasDimensions, getMapDimensions, getTileSize } from 'dimensions'
import { drawBack } from 'globals'
import { app, updateZoom } from 'renderer'
import gameState from 'state'

const ZOOM = CONSTANTS.ZOOM.CAMERA

let listeners = null // AbortController of everything the current mouse listens to

class Mouse {
  constructor(xPixels = 0, yPixels = 0) {
    this.xPixels = xPixels
    this.yPixels = yPixels
    this.x = null
    this.y = null
    this.worldX = 0 // World coordinates (accounting for zoom/pan)
    this.worldY = 0
    this.canvas = null
    this.isDragging = false
    this.isPinching = false
    this.isSingleFinger = true // False from the second finger on, until all are lifted: a pinch is never a click
    this.clicked = false
    this.dragStartX = 0
    this.dragStartY = 0
    this.lastX = 0
    this.lastY = 0
    this.prevDistance = 0 // distance between fingers
    this.scale = null
    this.zoom = null // Chosen by the player: the view shows the closest level, see getZoomLevel()
    this.zoomCenter = { x: 0, y: 0 } // Point of the canvas that stays in place while zooming
    this.lastWheelTime = -Infinity
    this.zoomChanged = false

    // Keyboard movement speed
    this.keyboardMoveSpeed = 1500 // pixels per second

    // Key tracking
    this.keysPressed = {
      ArrowUp: false,
      ArrowDown: false,
      ArrowLeft: false,
      ArrowRight: false
    }

    // Mouse drag physics
    this.dragVelocity = { x: 0, y: 0 }
    this.previousDragPosition = { x: 0, y: 0 }
    this.dragTime = 0
    this.isDraggingMomentum = false

    // Pending drag delta (accumulated across pointermove events, applied once per game loop frame)
    this._pendingDragDX = 0
    this._pendingDragDY = 0

    this.friction = 0.85 // Slows down the map after a drag

    // Store view transformation for zoom calculation
    this.viewTransform = {
      scale: null,
      x: 0,
      y: 0
    }

    // What was displayed after the last move: see applyBoundaryConstraints()
    this.lastView = null

    // Track if initial position has been set
    this.initialPositionSet = false
  }

  /**
   * Listen to the mouse, the fingers and the arrow keys
   * @param {HTMLCanvasElement} canvas - Where the game is drawn
   */
  initMouse(canvas) {
    this.canvas = canvas

    // Each game has its own mouse, on the same page: the previous one must no longer react
    listeners?.abort()
    listeners = new AbortController()
    const { signal } = listeners

    // Update keyboard event handling for continuous movement
    window.addEventListener('keydown', (e) => {
      if (this.keysPressed.hasOwnProperty(e.key)) {
        this.keysPressed[e.key] = true
        e.preventDefault()
      }
    }, { signal })
    
    window.addEventListener('keyup', (e) => {
      if (this.keysPressed.hasOwnProperty(e.key)) {
        this.keysPressed[e.key] = false
      }
    }, { signal })

    // Use this method to update mouse position from event handlers
    this.updatePosition = (clientX, clientY) => {
      if (!this._canvasRect || this._rectUpdateNeeded) {
        this._canvasRect = canvas.getBoundingClientRect()
        this._rectUpdateNeeded = false
      }

      // Screen coordinates
      this.xPixels = (clientX - this._canvasRect.left)
      this.yPixels = (clientY - this._canvasRect.top)

      // Only calculate world coordinates when needed (not for every cursor update)
      if (this._needWorldCoords) {
        // Convert to normalized coordinates (0-1 across canvas)
        const normalizedX = this.xPixels / this._canvasRect.width
        const normalizedY = this.yPixels / this._canvasRect.height
        
        // Convert to world coordinates based on current view
        const { width, height } = this.getCanvasSize()
        this.worldX = ((normalizedX * width / (this.viewTransform.scale || 1)) + this.viewTransform.x)
        this.worldY = ((normalizedY * height / (this.viewTransform.scale || 1)) + this.viewTransform.y)
        
        // Convert to grid coordinates
        this.x = (this.worldX / getTileSize()) | 0
        this.y = (this.worldY / getTileSize()) | 0

        this._needWorldCoords = false
      }
    }
  
    const distanceBetweenTouches = (touch1, touch2) => {
      const dx = touch1.clientX - touch2.clientX
      const dy = touch1.clientY - touch2.clientY
      return Math.sqrt(dx * dx + dy * dy)
    }

    // Setup event listeners for Pixi.js view
    const pixiView = canvas

    pixiView.addEventListener('pointerdown', (e) => {
      if (e.button === 0) { // Primary button
        // The canvas is told of the release wherever it happens, even over the bars of the interface
        pixiView.setPointerCapture(e.pointerId)
        this.isSingleFinger = e.isPrimary

        this.isDragging = true
        this.dragStartX = e.clientX
        this.dragStartY = e.clientY
        this._needWorldCoords = true
        this.updatePosition(e.clientX, e.clientY)

        // Reset drag velocity when starting a new drag
        this.dragVelocity = { x: 0, y: 0 }
        this.previousDragPosition = { x: e.clientX, y: e.clientY }
        this.dragTime = performance.now()
        this.isDraggingMomentum = false

        // Sync lastX/lastY and reset pending delta
        this.lastX = e.clientX
        this.lastY = e.clientY
        this._pendingDragDX = 0
        this._pendingDragDY = 0
      }
    }, { signal })

    pixiView.addEventListener('pointerup', (e) => {
      if (e.button === 0) { // Primary button
        // If barely moved, treat as a click
        const dx = Math.abs(e.clientX - this.dragStartX)
        const dy = Math.abs(e.clientY - this.dragStartY)
        if (this.isSingleFinger && dx < 5 && dy < 5) {
            this.clicked = true

            // Handle building selection
            const tile = gameState.map[this.x][this.y]
            const clickedBuilding = tile?.building

            if (clickedBuilding?.owner.type === 'human') {
                // If another building was selected, unselect it
                if (gameState.selectedBuilding && gameState.selectedBuilding !== clickedBuilding) {
                    gameState.selectedBuilding.selected = false
                }
                // Toggle selection of the clicked building
                clickedBuilding.selected = !clickedBuilding.selected
                gameState.selectedBuilding = clickedBuilding.selected ? clickedBuilding : null
            } else if (gameState.selectedBuilding) {
                // If no building was clicked, unselect the current one
                gameState.selectedBuilding.selected = false
                gameState.selectedBuilding = null
            }
        } else {
          // Enable momentum scrolling if we were dragging with significant velocity
          const dragSpeed = Math.sqrt(this.dragVelocity.x * this.dragVelocity.x + this.dragVelocity.y * this.dragVelocity.y)
          
          if (dragSpeed > 1) {
            this.isDraggingMomentum = true
          }
        }
          
        this.isDragging = false
        this._needWorldCoords = true
        this.updatePosition(e.clientX, e.clientY)
      }
    }, { signal })

    pixiView.addEventListener('wheel', (e) => {
      e.preventDefault()
      if (!e.deltaY) return // Sideways, on a touchpad

      // Update position first
      this._needWorldCoords = true
      this.updatePosition(e.clientX, e.clientY)
      
      // The first turn always reaches the next level, then the levels follow the distance
      const now = performance.now()
      const isNewMove = now - this.lastWheelTime > ZOOM.WHEEL_PAUSE
      this.lastWheelTime = now
      const levels = -e.deltaY * (e.deltaMode ? 33 : 1) / ZOOM.WHEEL_STEP // In lines in some browsers
      const { dpr } = getCanvasDimensions()
      this.chooseZoom(isNewMove
        ? this.getZoomLevel(this.zoom) + Math.sign(levels) * Math.max(1, Math.abs(levels)) / dpr
        : this.zoom + levels / dpr, (ZOOM.initial || 1) + 1)
    }, { signal })

    // Mouse move event
    pixiView.addEventListener('pointermove', (e) => {
      // Handle dragging (panning the view)
      if (this.isDragging) {
        const now = performance.now()
        const dt = now - this.dragTime

        // Calculate velocity from movement
        if (dt > 0) {
          this.dragVelocity.x = (e.clientX - this.previousDragPosition.x) / dt * 16 // Scale to roughly match 60fps
          this.dragVelocity.y = (e.clientY - this.previousDragPosition.y) / dt * 16

          // Store current position and time for next frame
          this.previousDragPosition = { x: e.clientX, y: e.clientY }
          this.dragTime = now
        }

        // Accumulate drag delta — applied once per game loop frame to prevent event flooding
        this._pendingDragDX += (e.clientX - this.lastX)
        this._pendingDragDY += (e.clientY - this.lastY)

        this._needWorldCoords = true
      }
      
      // Store current position for next move event
      this.lastX = e.clientX
      this.lastY = e.clientY
      
      // Update mouse position
      this._needWorldCoords = true
      this.updatePosition(e.clientX, e.clientY)
    }, { signal })

    // Touch start event
    pixiView.addEventListener('touchstart', (e) => {
      e.preventDefault()

      // Get position of touch
      const touchX = e.touches[0].clientX
      const touchY = e.touches[0].clientY

      if (e.touches.length === 1) { // Single finger touch
        this.isDragging = true
        this.dragStartX = e.touches[0].clientX
        this.dragStartY = e.touches[0].clientY
        this.lastX = e.touches[0].clientX
        this.lastY = e.touches[0].clientY
        this._needWorldCoords = true
        this.updatePosition(e.touches[0].clientX, e.touches[0].clientY)
      } else if (e.touches.length === 2) { // Two fingers (pinch)
        this.isPinching = true
        this.isDragging = false
        this.prevDistance = distanceBetweenTouches(e.touches[0], e.touches[1])
        
        // Calculate pinch center
        const centerX = (e.touches[0].clientX + e.touches[1].clientX) / 2
        const centerY = (e.touches[0].clientY + e.touches[1].clientY) / 2
        this._needWorldCoords = true
        this.updatePosition(centerX, centerY)
      }
    }, { signal })

    // Touch move event
    pixiView.addEventListener('touchmove', (e) => {
      e.preventDefault()

      if (e.touches.length === 1 && this.isDragging) { // Single finger move
        // Calculate drag distance
        const dx = (e.touches[0].clientX - this.lastX) / this.viewTransform.scale
        const dy = (e.touches[0].clientY - this.lastY) / this.viewTransform.scale
        
        // Update view offset
        this.viewTransform.x -= dx
        this.viewTransform.y -= dy
        
        // Apply boundary constraints
        this.applyBoundaryConstraints()

        // Store current position
        this.lastX = e.touches[0].clientX
        this.lastY = e.touches[0].clientY
        
        // Update mouse position and flag changes
        this._needWorldCoords = true
        this.updatePosition(e.touches[0].clientX, e.touches[0].clientY)
        this.zoomChanged = true
      } else if (e.touches.length === 2 && this.isPinching) { // Pinch zoom
        // Calculate new distance between touches
        const currentDistance = distanceBetweenTouches(e.touches[0], e.touches[1])
        const scaleChange = currentDistance / this.prevDistance
        this.prevDistance = currentDistance
        
        // Calculate pinch center
        const centerX = (e.touches[0].clientX + e.touches[1].clientX) / 2
        const centerY = (e.touches[0].clientY + e.touches[1].clientY) / 2
        this._needWorldCoords = true
        this.updatePosition(centerX, centerY)
        
        // The view follows the fingers, then applyZoom() joins the closest level once they are lifted
        this.chooseZoom(this.viewTransform.scale * scaleChange, this._calculateInitialZoom())
        this.zoomAround(this.zoom, this.zoomCenter)
      }
    }, { signal })

    // Touch end event
    pixiView.addEventListener('touchend', (e) => {
      e.preventDefault()
      
      if (e.touches.length < 2) {
        this.isPinching = false
      }
      
      if (e.touches.length === 0) {
        // If touching a UI element
        if (e.changedTouches.length > 0) {
          const touchX = e.changedTouches[0].clientX
          const touchY = e.changedTouches[0].clientY

          const dx = Math.abs(touchX - this.dragStartX)
          const dy = Math.abs(touchY - this.dragStartY)

          // If barely moved, treat as a click
          if (this.isSingleFinger && dx < 10 && dy < 10) {
            this.clicked = true
            this._needWorldCoords = true
            this.updatePosition(touchX, touchY)
          }
        }
        this.isDragging = false
      }
    }, { signal })

    // Right-click: cancel current action + prevent context menu
    pixiView.addEventListener('contextmenu', (e) => {
      e.preventDefault()
      this.rightClicked = true
    }, { signal })
  }

  applyKeyboardMovement(deltaTime) {
    // Skip if game is not in playing state
    if (gameState.gameStatus !== 'playing') return false

    // Fixed movement speed in pixels per second
    const moveSpeed = this.keyboardMoveSpeed * deltaTime / 1000
    let moveX = 0
    let moveY = 0

    if (this.keysPressed.ArrowUp) moveY -= moveSpeed
    if (this.keysPressed.ArrowDown) moveY += moveSpeed
    if (this.keysPressed.ArrowLeft) moveX -= moveSpeed
    if (this.keysPressed.ArrowRight) moveX += moveSpeed

    // No movement needed
    if (moveX === 0 && moveY === 0) return false

    // Apply movement directly
    this.viewTransform.x += moveX / this.viewTransform.scale
    this.viewTransform.y += moveY / this.viewTransform.scale

    // Apply boundary constraints
    this.applyBoundaryConstraints()
    updateZoom()
    drawBack()

    return true
  }

  applyMouseDrag() {
    if (this._pendingDragDX === 0 && this._pendingDragDY === 0) return false

    this.viewTransform.x -= this._pendingDragDX / this.viewTransform.scale
    this.viewTransform.y -= this._pendingDragDY / this.viewTransform.scale

    this._pendingDragDX = 0
    this._pendingDragDY = 0

    this.applyBoundaryConstraints()
    updateZoom()
    drawBack()

    return true
  }

  applyDragMomentum(deltaTime) {
    if (!this.isDraggingMomentum) return false

    // Skip if game is not in playing state
    if (gameState.gameStatus !== 'playing') {
        this.isDraggingMomentum = false
        return false
    }
    
    // Apply friction to slow down momentum
    this.dragVelocity.x *= this.friction
    this.dragVelocity.y *= this.friction
    
    // Stop momentum if velocity is very small
    if (Math.abs(this.dragVelocity.x) < 0.1 && Math.abs(this.dragVelocity.y) < 0.1) {
        this.isDraggingMomentum = false
        return false
    }
    
    // Apply velocity
    const dx = this.dragVelocity.x * (deltaTime / 16) / this.viewTransform.scale
    const dy = this.dragVelocity.y * (deltaTime / 16) / this.viewTransform.scale
    
    this.viewTransform.x -= dx
    this.viewTransform.y -= dy
    
    // Apply boundary constraints
    this.applyBoundaryConstraints()

    updateZoom()
    drawBack()
    
    return true
  }

  /**
   * Zoom level close to a scale. All the pixels of the game have the same size only when each of them
   * is a whole number of pixels of the screen: the zoom only stops at these levels.
   * @param {number} scale - Size of a pixel of the game, in CSS pixels
   * @param {Function} round - Math.round for the closest level, Math.ceil for the one above
   * @returns {number} Size of a pixel of the game at this level, in CSS pixels
   */
  getZoomLevel(scale, round = Math.round) {
    const { dpr } = getCanvasDimensions()
    return Math.max(1, round(scale * dpr)) / dpr
  }

  /** Lowest level where the map still fills the canvas */
  getMinZoom() {
    const { width, height } = getMapDimensions()
    const canvas = this.getCanvasSize()
    return this.getZoomLevel(Math.max(ZOOM.MIN, canvas.width / (width * getTileSize()), canvas.height / (height * getTileSize())), Math.ceil)
  }

  /** The player chooses another zoom, around the mouse or between the fingers */
  chooseZoom(zoom, maxZoom) {
    this.zoom = Math.max(this.getMinZoom(), Math.min(maxZoom, zoom))
    this.zoomCenter = { x: this.xPixels, y: this.yPixels }
  }

  /** Change the scale of the view: a point of the canvas keeps showing the same place of the map */
  zoomAround(scale, { x, y }) {
    this.viewTransform.x += x / this.viewTransform.scale - x / scale
    this.viewTransform.y += y / this.viewTransform.scale - y / scale
    this.viewTransform.scale = scale
    this.applyBoundaryConstraints()

    // Set flag for renderer to update
    this.zoomChanged = true
  }

  /** Bring the view smoothly to the level of the chosen zoom. Call every frame. */
  applyZoom(deltaTime) {
    const { scale } = this.viewTransform
    if (!scale || !this.zoom || this.isPinching) return

    const level = this.getZoomLevel(this.zoom)
    if (scale === level) return
    const remaining = Math.log(level / scale) * Math.exp(-deltaTime / ZOOM.EASING)
    this.zoomAround(Math.abs(remaining) < 0.01 ? level : level / Math.exp(remaining), this.zoomCenter)
  }

  /**
   * Call when the canvas or the pixels of the screen change size (window, zoom of the browser, other screen).
   * The levels are no longer the same: show the one closest to the chosen zoom, around the same center.
   */
  adaptToScreen() {
    const level = this.getZoomLevel(this.zoom)
    if (this.lastView && this.zoom && !this.isPinching && level !== this.viewTransform.scale) {
      this.viewTransform.scale = level
      this.lastView = { ...this.lastView, scale: level, width: null } // Like another size: the player did not move the view
    }
    this.applyBoundaryConstraints()
  }

  /**
   * Set the initial Zoom level
   * @returns {number} The initial zoom level
   */
  setInitialZoom() {
    // Update initial zoom value for reference
    ZOOM.initial = this._calculateInitialZoom()
    
    return ZOOM.initial;
  }

  /**
   * Calculate the initial zoom level based on map size and canvas dimensions
   * This sets an appropriate zoom so that a reasonable portion of the map is visible
   * @returns {number} The calculated initial zoom value
   */
  _calculateInitialZoom() {
    // Set max tiles to display
    const mapPixelWidth = ZOOM.TILES * getTileSize()
    const mapPixelHeight = ZOOM.TILES * getTileSize()
    
    // Get canvas dimensions
    const canvasWidth = app.renderer.width
    const canvasHeight = app.renderer.height
    
    // Calculate zoom
    const zoomForPortion = Math.min(canvasWidth / mapPixelWidth, canvasHeight / mapPixelHeight)
    
    // Ensure zoom is within reasonable bounds
    return this.getZoomLevel(Math.min(Math.max(zoomForPortion, ZOOM.MIN), ZOOM.MAX))
  }

  /**
   * Size of the canvas, in CSS pixels
   * @returns {{width: number, height: number}}
   */
  getCanvasSize() {
    return { width: app.renderer.width, height: app.renderer.height }
  }

  /**
   * Apply constraints to keep the map within view bounds
   * This prevents the user from scrolling beyond the edges of the map
   * Centers the map when zoomed out enough to see the entire width/height
   * When the canvas changes size (window, zoom of the browser, phone turned), the center of the view stays the same
   */
  applyBoundaryConstraints() {
    const { width, height } = getMapDimensions()
    const mapWidth = width * getTileSize()
    const mapHeight = height * getTileSize()
    const canvas = this.getCanvasSize()
    const { scale } = this.viewTransform
    const viewWidth = canvas.width / scale
    const viewHeight = canvas.height / scale

    // The center is the one chosen by the player, not the one imposed by the edges of the map at another size
    const last = this.lastView
    let center = last?.center
    if (!last || last.scale !== scale) {
      center = { x: this.viewTransform.x + viewWidth / 2, y: this.viewTransform.y + viewHeight / 2 }
    } else if (last.width !== canvas.width || last.height !== canvas.height) {
      this.viewTransform.x = center.x - viewWidth / 2
      this.viewTransform.y = center.y - viewHeight / 2
    } else {
      if (this.viewTransform.x !== last.x) center = { ...center, x: this.viewTransform.x + viewWidth / 2 }
      if (this.viewTransform.y !== last.y) center = { ...center, y: this.viewTransform.y + viewHeight / 2 }
    }

    // If zoomed out enough to see entire map width, center it
    if (viewWidth >= mapWidth) {
      this.viewTransform.x = (mapWidth - viewWidth) / 2
    } else {
      // Otherwise, prevent scrolling past map edges
      this.viewTransform.x = Math.max(
        0, 
        Math.min(this.viewTransform.x, mapWidth - viewWidth)
      )
    }
    
    // If zoomed out enough to see entire map height, center it
    if (viewHeight >= mapHeight) {
      this.viewTransform.y = (mapHeight - viewHeight) / 2
    } else {
      // Otherwise, prevent scrolling past map edges
      this.viewTransform.y = Math.max(
        0,
        Math.min(this.viewTransform.y, mapHeight - viewHeight)
      )
    }

    this.lastView = scale ? { ...canvas, scale, x: this.viewTransform.x, y: this.viewTransform.y, center } : null
  }
  
  /**
   * Set the initial camera position centered on the human player's tent
   */
  setInitialCameraPosition() {
    if (this.initialPositionSet || !app.renderer) return

    // Now calculate initial zoom based on map and canvas size
    const initialZoom = this.setInitialZoom()
    this.scale = initialZoom
    this.viewTransform.scale = initialZoom
    this.zoom = initialZoom

    // Get map dimensions in pixels
    const mapWidth = getMapDimensions().width * getTileSize()
    const mapHeight = getMapDimensions().height * getTileSize()
    const tileSize = getTileSize()

    // Calculate visible view dimensions in world space at current scale
    const viewWidth = app.renderer.width / this.viewTransform.scale
    const viewHeight = app.renderer.height / this.viewTransform.scale

    // Get human player's tent position
    const humanTents = gameState.humanPlayer?.getTents()
    if (humanTents && humanTents.length > 0) {
      const tent = humanTents[0]
      const tentWorldX = tent.x * tileSize
      const tentWorldY = tent.y * tileSize

      // Center the view on the tent position
      this.viewTransform.x = (tentWorldX - viewWidth / 2) | 0
      this.viewTransform.y = (tentWorldY - viewHeight / 2) | 0

      console.log(`Initial camera centered on tent at (${tent.x}, ${tent.y})`)
    } else {
      // Fallback to center bottom if no tent found (shouldn't happen)
      this.viewTransform.x = (mapWidth - viewWidth) / 2 | 0
      this.viewTransform.y = mapHeight - viewHeight | 0

      console.warn('No tent found, using fallback camera position')
    }

    // Apply constraints to ensure valid position
    this.applyBoundaryConstraints()

    // Mark as set and trigger redraw
    this.initialPositionSet = true
    this.zoomChanged = true
  }
  
  /*
  * Helper to get current view transform for renderer
  */
  getViewTransform() {
    return { ...this.viewTransform };
  }
}