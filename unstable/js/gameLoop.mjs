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

export { startGameLoop }

'use strict'

import { drawChests } from 'chestSprites'
import { updateEffects } from 'effects'
import { renderFog } from 'fogOfWar'
import { drawMarks } from 'groundMarks'
import { tick } from 'game'
import { isDrawBackRequested } from 'globals'
import { drawLastSeen } from 'lastSeen'
import { drawLighting } from 'lighting'
import { updateAllParticles } from 'particles'
import { drawBackground, drawMain, drawMinimap, drawProjectiles, isRendererReady, renderFrame } from 'renderer'
import { drawRemains } from 'remains'
import { drawShadows } from 'shadows'
import gameState from 'state'
import { animateWater } from 'terrainSprites'
import { FramePacer, TickPacer } from 'tick'
import { handleMouseInteraction, updateUI } from 'ui'
import { drawUnitLevels } from 'unitLevels'
import { updateUnitSprites } from 'unitSprites'
import { updateWear } from 'wear'
import { blowWind } from 'wind'

// Game timing variables
const pacer = new TickPacer() // Turns the time of each frame into simulation ticks
const framePacer = new FramePacer() // Applies the FPS cap
let loopNumber = 0 // Incremented for each new loop
let elapsed = null // Time of the previous frame, null if the game was not running
let elapsedBack = 0

// Rates shown in the debug info, measured every second
const RATES_INTERVAL_MS = 1000
const rates = { fps: 0, ticksPerSecond: 0 }
let measureStart = 0
let imagesShown = 0
let ticksRun = 0

/** Start a new measure of the rates */
const resetRates = (now) => {
  measureStart = now
  imagesShown = ticksRun = 0
}

/**
 * Measure the images displayed and the simulation ticks per second.
 * @param {number} now - Time of this frame
 * @param {number} ticks - Number of ticks run by this frame
 */
const measureRates = (now, ticks) => {
  const duration = now - measureStart
  if (duration >= RATES_INTERVAL_MS) {
    rates.fps = 1000 * imagesShown / duration
    rates.ticksPerSecond = 1000 * ticksRun / duration
    resetRates(now)
  }

  ticksRun += ticks
  imagesShown++
}

/** Run and draw the game just created. The loop of the previous game stops. */
const startGameLoop = () => {
  pacer.reset()
  elapsed = null
  elapsedBack = performance.now()
  gameLoop(++loopNumber)
}

/**
 * Show the frame just drawn at the next refresh of the screen, then wait for the time of another one.
 * Showing it as soon as it is drawn would not be regular: a frame that runs a tick ends after the refresh.
 */
const scheduleFrame = (loop) => {
  const waitForTurn = (time) => {
    if (loop !== loopNumber) return
    if (framePacer.isDue(time, gameState.settings.fpsCap)) gameLoop(loop)
    else requestAnimationFrame(waitForTurn)
  }
  requestAnimationFrame((time) => {
    renderFrame()
    waitForTurn(time)
  })
}

/** Draw the game over its background, between the last two ticks */
const drawGame = (now) => {
  drawMain(gameState.humanPlayer, gameState.aiPlayers, pacer.progress)
  drawProjectiles(pacer.progress)
  drawRemains()
  drawLastSeen()
  drawChests()
  drawUnitLevels()
  blowWind()
  drawMarks()
  updateWear()
  drawShadows()
  drawLighting()

  // Render minimap (throttled to once per second)
  drawMinimap(now)

  // Render fog of war
  renderFog()
}

/**
 * Main game loop: runs the ticks due since the previous frame, then draws one frame
 * @param {number} loop - Number of this loop: it stops when another one starts
 */
const gameLoop = async (loop) => {
  if(loop !== loopNumber) return

  if(gameState.gameStatus === 'paused') {
    // Little changes during a pause: the size of the window, some options
    if (isDrawBackRequested() && isRendererReady()) {
      drawBackground(gameState.map)
      drawGame(performance.now())
    }
    renderFrame()
    setTimeout(() => gameLoop(loop), 125) // 8 FPS max in pause state
    elapsed = null // The time spent in pause does not count
    return
  }

  const now = performance.now()
  if (elapsed === null) resetRates(now)
  const actualDelay = elapsed === null ? 0 : now - elapsed // Real time since the previous frame
  const delay = Math.min(actualDelay, 50) // Capped delay for what is only displayed (water, particles, fog)
  elapsed = now

  if(['menu', 'initialize', 'gameOver', 'win'].includes(gameState.gameStatus)) {
    return // Stop the game loop
  }

  // Handle keyboard movement
  gameState.UI?.mouse?.applyKeyboardMovement(actualDelay)
  // Handle mouse drag (batched from pointermove events)
  gameState.UI?.mouse?.applyMouseDrag()
  // Handle drag momentum
  gameState.UI?.mouse?.applyDragMomentum(actualDelay)
  // Handle zoom, until it reaches its level
  gameState.UI?.mouse?.applyZoom(actualDelay)

  animateWater(delay)

  // Handle mouse interaction
  handleMouseInteraction(gameState.map, gameState.humanPlayer)

  // Background rendering
  if(isDrawBackRequested() && now - elapsedBack > 50 || now - elapsedBack > 400) {
    elapsedBack = now
    drawBackground(gameState.map)
  }
  
  // Run the simulation (a tick can pause the game, e.g. to show a story text)
  const ticks = pacer.advance(actualDelay, gameState.gameSpeedMultiplier)
  for (let i = 0; i < ticks && gameState.gameStatus === 'playing'; i++) {
    if (!await tick()) return // Stop the game loop
    updateUnitSprites()
    updateEffects()
  }

  // Update particles
  updateAllParticles(delay)
  
  drawGame(now)

  // Render UI
  measureRates(now, ticks)
  updateUI(rates)

  scheduleFrame(loop)
}
