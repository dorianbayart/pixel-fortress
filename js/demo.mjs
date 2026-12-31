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

export { camera, getScale, startDemo, stopDemo, toScreen }

'use strict'

import { drawChests } from 'chestSprites'
import { holdHour } from 'daylight'
import { createDemoGame, runDemoTick } from 'demoGame'
import { getTileSize, updateDimensions } from 'dimensions'
import { clearEffects, updateEffects } from 'effects'
import { drawBack, isDrawBackRequested } from 'globals'
import { drawMarks } from 'groundMarks'
import { drawLighting } from 'lighting'
import { loadCustomMap } from 'maps'
import { Mouse } from 'mouse'
import { updateAllParticles } from 'particles'
import { drawRemains } from 'remains'
import { containers, drawBackground, drawMain, drawProjectiles, initCanvases, isRendererReady, renderFrame, resizeCanvases, updateZoom } from 'renderer'
import { drawShadows } from 'shadows'
import { loadSprites } from 'sprites'
import gameState from 'state'
import { animateWater, prepareTerrain } from 'terrainSprites'
import { FramePacer, TickPacer } from 'tick'
import { drawUnitLevels } from 'unitLevels'
import { updateUnitSprites } from 'unitSprites'
import { updateWear } from 'wear'
import { blowWind } from 'wind'

/**
 * Displays the game that runs behind the menu (demoGame.mjs), like gameLoop.mjs does for the others: without the interface,
 * and with a camera that goes where it is told. The status of the game stays 'menu': for the statistics, the music or the
 * automatic pause, nobody is playing.
 */

const HOUR = 17.5 // Golden, before it gets dark
const WARM_UP_TICKS = 240 // The battle has already started when the scene appears
const MAX_SLICE = 12 // While the scene is being prepared, the menu goes on answering (ms)

let demoNumber = 0 // Incremented each time one starts or stops: the previous one gives up
let work = Promise.resolve() // What the current one is doing: its preparation, or a frame
let mouse = null // Only holds the view: it listens to nothing
const pacer = new TickPacer()
const framePacer = new FramePacer()

// ── Camera ─────────────────────────────────────────────────────

const camera = {
  target: { x: 0, y: 0, atX: 0.5, atY: 0.5, tiles: 30 },
  ease: 1, // About how long it takes to arrive (s)
  x: null, y: null, speedX: 0, speedY: 0, // Top left corner of the view, in pixels of the game

  /**
   * @param {Object} target - The tile to show (`x`, `y`), where on the screen (`atX`, `atY`, from 0 to 1), and how many `tiles`
   *   fit in the longest side of the screen
   */
  aim(target) {
    Object.assign(this.target, target)
  },

  /** Be there at once */
  jump() {
    this.x = null
  },
}

const getScale = () => mouse.viewTransform.scale

/** Position on the screen of a point of the map, given in tiles */
function toScreen(x, y) {
  const { x: left, y: top, scale } = mouse.viewTransform
  return { x: (x * getTileSize() - left) * scale, y: (y * getTileSize() - top) * scale }
}

/** Critically damped spring: the camera starts and stops smoothly, and never goes too far. Returns the new position and speed */
function follow(from, to, speed, delay, duration) {
  const omega = 2 / duration
  const step = omega * delay
  const decay = 1 / (1 + step + 0.48 * step * step + 0.235 * step * step * step)
  const change = from - to
  const push = (speed + omega * change) * delay
  return [to + (change + push) * decay, (speed - omega * push) * decay]
}

/** @param {number} delay - Time since the previous frame (ms) */
function moveCamera(delay) {
  const { x, y, atX, atY, tiles } = camera.target
  const size = getTileSize()
  const scale = mouse.getZoomLevel(Math.max(innerWidth, innerHeight) / (tiles * size))
  const goalX = x * size - atX * innerWidth / scale
  const goalY = y * size - atY * innerHeight / scale
  const view = mouse.viewTransform

  if (camera.x === null || view.scale !== scale) { // Always when the scene starts
    Object.assign(camera, { x: goalX, y: goalY, speedX: 0, speedY: 0 })
    view.scale = mouse.scale = mouse.zoom = scale
    mouse.lastView = null // Not a move of the player
  } else if (delay) {
    [camera.x, camera.speedX] = follow(camera.x, goalX, camera.speedX, delay / 1000, camera.ease);
    [camera.y, camera.speedY] = follow(camera.y, goalY, camera.speedY, delay / 1000, camera.ease)
  }

  // On the pixels of the screen
  const pixel = 1 / (scale * devicePixelRatio)
  view.x = Math.round(camera.x / pixel) * pixel
  view.y = Math.round(camera.y / pixel) * pixel
  mouse.applyBoundaryConstraints()
  updateZoom()
  drawBack()
}

// ── Preparation ────────────────────────────────────────────────

/**
 * Start a game behind the menu. Done when it is visible.
 * @param {Object} options
 * @param {Function} options.onProgress - Receives how far the preparation is, from 0 to 1
 * @param {Function} options.onFrame - Called before each frame, with the time since the previous one and the current time (ms):
 *   the place to tell the camera where to go
 * @returns {Promise<boolean>} False if it has been stopped in the meantime
 */
async function startDemo({ onProgress, onFrame }) {
  const number = ++demoNumber
  const [map] = await Promise.all([loadCustomMap('menu_scene'), loadSprites()])
  await work.catch(() => {}) // The previous one has given up, but may not have finished
  if (number !== demoNumber) return false
  if (!map) throw new Error('No map for the game behind the menu')

  work = prepare(number, map, onProgress)
  try {
    if (!await work || number !== demoNumber) return false
  } catch (error) {
    if (number === demoNumber) stopDemo()
    throw error
  }
  runLoop(number, onFrame)
  return true
}

/**
 * A real game is about to start, or the scene cannot be shown
 * @returns {Promise<void>} Done once this module no longer touches the game
 */
function stopDemo() {
  demoNumber++
  gameState.stopDemo()
  holdHour(null)
  return work.then(() => {}, () => {})
}

/** @returns {Promise<boolean>} False if it has been stopped in the meantime */
async function prepare(number, map, onProgress) {
  const isStopped = () => number !== demoNumber

  gameState.map = null
  gameState.clearHumanPlayer()
  gameState.clearAiPlayers()
  mouse = new Mouse()
  gameState.UI = { mouse }
  await updateDimensions()
  await initCanvases()
  if (isStopped()) return false

  clearEffects()
  holdHour(HOUR)
  if (!await createDemoGame(map)) {
    if (isStopped()) return false
    throw new Error('The game behind the menu could not be created')
  }
  await prepareTerrain()
  if (isStopped()) return false
  resizeCanvases()

  let sliceStart = performance.now()
  for (let i = 0; i < WARM_UP_TICKS; i++) {
    if (performance.now() - sliceStart > MAX_SLICE) {
      onProgress(i / WARM_UP_TICKS)
      await new Promise(resolve => setTimeout(resolve))
      sliceStart = performance.now()
    }
    if (isStopped() || !await runDemoTick()) return false
    if (i > WARM_UP_TICKS - 30) showTick() // The smoke, the footprints... of the last second
  }

  pacer.reset()
  return true
}

// ── Loop ───────────────────────────────────────────────────────

/** Follow what the last tick has changed */
function showTick() {
  updateUnitSprites()
  updateEffects()
}

function draw() {
  containers.indicators.visible = false // Progress of the buildings
  drawMain(gameState.humanPlayer, gameState.aiPlayers, pacer.progress)
  drawProjectiles(pacer.progress)
  drawRemains()
  drawChests()
  drawUnitLevels()
  blowWind()
  drawMarks()
  updateWear()
  drawShadows()
  drawLighting()
}

/** Run and draw the game until it is stopped */
function runLoop(number, onFrame) {
  const isStopped = () => number !== demoNumber
  const menu = document.getElementById('homeMenu')
  let previous = null // Time of the previous frame
  let previousBack = 0

  const runFrame = async (now) => {
    const isFirst = previous === null
    const elapsed = isFirst ? 0 : Math.min(now - previous, 250)
    const delay = Math.min(elapsed, 50) // For what is only displayed
    previous = now

    onFrame(delay, now)
    moveCamera(delay)
    if (isFirst) draw() // The background is drawn for the last view: it was that of another game
    animateWater(delay)
    if (isDrawBackRequested() && now - previousBack > 50 || now - previousBack > 400) {
      previousBack = now
      drawBackground(gameState.map)
    }

    const ticks = pacer.advance(elapsed, 1)
    for (let i = 0; i < ticks; i++) {
      if (!await runDemoTick()) return
      showTick()
    }
    if (isStopped() || !isRendererReady()) return
    updateAllParticles(delay)
    draw()
  }

  // As in gameLoop.mjs: a frame is shown at the next refresh of the screen, and the FPS may be capped
  const waitForTurn = (time) => {
    if (isStopped()) return
    const isVisible = menu.style.display !== 'none' && isRendererReady() // The map editor takes the whole screen
    if (!isVisible || !framePacer.isDue(time, gameState.settings.fpsCap)) return requestAnimationFrame(waitForTurn)
    work = runFrame(time)
    work.then(() => requestAnimationFrame(showFrame), error => console.error('The game behind the menu has stopped:', error))
  }
  const showFrame = (time) => {
    if (isStopped()) return
    renderFrame()
    waitForTurn(time)
  }
  requestAnimationFrame(waitForTurn)
}
