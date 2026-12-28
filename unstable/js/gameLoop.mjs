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

import { updateEffects } from 'effects'
import { renderFog } from 'fogOfWar'
import { tick } from 'game'
import { isDrawBackRequested } from 'globals'
import { updateAllParticles } from 'particles'
import { drawBackground, drawMain, drawMinimap, drawProjectiles } from 'renderer'
import gameState from 'state'
import { animateWater } from 'terrainSprites'
import { TickPacer } from 'tick'
import { handleMouseInteraction, updateUI } from 'ui'
import { updateUnitSprites } from 'unitSprites'

// Game timing variables
const pacer = new TickPacer() // Turns the time of each frame into simulation ticks
let loopNumber = 0 // Incremented for each new loop
let elapsed = null // Time of the previous frame, null if the game was not running
let elapsedBack = 0
let nextFrameTime = 0 // For FPS limiting - when the next frame should be rendered

// Rates shown in the debug info, measured every second
const RATES_INTERVAL_MS = 1000
const rates = { fps: 0, ticksPerSecond: 0 }
let measureStart = 0
let imagesShown = 0
let isImageWaiting = false // Whether an image is drawn and not on the screen yet
let ticksRun = 0

/** Start a new measure of the rates */
const resetRates = (now) => {
  measureStart = now
  imagesShown = ticksRun = 0
}

/**
 * Measure the images displayed and the simulation ticks per second.
 * With an FPS cap above the refresh rate of the screen, several images are drawn between two
 * refreshes: only one of them is displayed, and counted.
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
  if (!isImageWaiting) {
    isImageWaiting = true
    requestAnimationFrame(() => {
      isImageWaiting = false
      imagesShown++
    })
  }
}

/** Run and draw the game just created. The loop of the previous game stops. */
const startGameLoop = () => {
  pacer.reset()
  elapsed = null
  elapsedBack = nextFrameTime = performance.now()
  gameLoop(++loopNumber)
}

/**
 * Main game loop: runs the ticks due since the previous frame, then draws one frame
 * @param {number} loop - Number of this loop: it stops when another one starts
 */
const gameLoop = async (loop) => {
  if(loop !== loopNumber) return

  if(gameState.gameStatus === 'paused') {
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
  
  // Render game, between the last two ticks
  drawMain(gameState.humanPlayer, gameState.aiPlayers, pacer.progress)
  drawProjectiles(pacer.progress)

  // Render minimap (throttled to once per second)
  drawMinimap(now)

  // Render fog of war
  if (gameState.settings.fogOfWar) {
    renderFog(delay)
  }

  // Render UI
  measureRates(now, ticks)
  updateUI(rates)

  // Schedule next frame intelligently based on FPS cap
  const fpsCap = gameState.settings?.fpsCap || 0
  if (fpsCap > 0) {
    const targetInterval = 1000 / fpsCap

    // Initialize nextFrameTime on first frame
    if (nextFrameTime === 0) nextFrameTime = now

    // Always schedule at fixed interval from last target
    nextFrameTime += targetInterval

    // If we're behind, reset to catch up
    const timeNow = performance.now()
    if (nextFrameTime < timeNow) {
      nextFrameTime = timeNow + targetInterval
    }

    // Schedule next frame
    const schedulerDelay = Math.max(0, nextFrameTime - timeNow)
    setTimeout(() => gameLoop(loop), schedulerDelay)
  } else {
    requestAnimationFrame(() => gameLoop(loop))
  }
}
