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

export { initMenuScene, openScene }

'use strict'

import { getMapDimensions, getTileSize } from 'dimensions'
import gameState from 'state'

/**
 * What is behind the menu: the place of the map shown by each button, and the fog of war around it.
 * Only the player changes the view, with the buttons: it stays where they have left it.
 * Loaded with the menu, before the game: it covers everything with fog until the scene is ready.
 */

const HOVER_DELAY = 120 // A mouse that only crosses the buttons does not move the camera (ms)
const FIRST_PLACE = 'skirmishButton'

// The modules demo.mjs and demoGame.mjs, once they are loaded
let demo = null, demoGame = null

/**
 * Button → tile in the middle of the screen, and what the fog lets see around it: half its width and height, in tiles.
 * Without it, only the corners of the screen are in the fog.
 */
const PLACES = {
  skirmishButton: { getTile: () => demoGame.getBattle() },
  campaignButton: { getTile: () => demoGame.PARADE, clear: [9.2, 5.8] },
  mapEditorButton: { getTile: () => demoGame.CAMP, clear: [10.8, 6.5] },
  options: { getTile: () => demoGame.MARKET, clear: [9.5, 5.8] },
  about: { getTile: () => demoGame.FIRE, clear: [7, 5.5] },
}

const isCalm = matchMedia('(prefers-reduced-motion: reduce)').matches

const clamp = (value) => Math.min(1, Math.max(0, value))
const mix = (from, to, progress) => from + (to - from) * progress

/** Always the same random number for a tile, from -0.5 to 0.5: the edge of the fog is uneven */
function getUnevenness(x, y) {
  let hash = Math.imul(x, 374761393) + Math.imul(y, 668265263) | 0
  hash = Math.imul(hash ^ (hash >>> 13), 1274126177)
  return ((hash ^ (hash >>> 16)) >>> 0) / 4294967296 - 0.5
}

// ── Place shown ────────────────────────────────────────────────

const choice = {
  pointed: null, pointedSince: 0, // Button under the mouse, or chosen with the keyboard
  shown: FIRST_PLACE, shownSince: 0,
}

function point(id) {
  if (choice.pointed === id) return
  choice.pointed = id
  choice.pointedSince = performance.now()
}

/** @param {string} id - Button whose place the camera goes to: a flame burns on it */
function show(id) {
  if (choice.shown === id) return
  choice.shown = id
  choice.shownSince = performance.now()
  lightButton()
}

function lightButton() {
  for (const button of getButtons()) button.classList.toggle('lit', button.id === choice.shown)
}

function showPointed(now) {
  if (choice.pointed && now - choice.pointedSince >= HOVER_DELAY) show(choice.pointed)
}

// ── Fog: one pixel per tile, like in the game ──────────────────

const MARGIN = 3 // Tiles around the screen: their fog is already up to date when the camera arrives
const RISE = 700, DROP = 260 // The fog comes back more slowly than it lifts (ms)

const getCanvas = () => document.getElementById('menuFog')
let image = null // Pixels of the canvas
let opacities = null // Of each tile of the map, as displayed
let waiting = 0 // Timer, while there is no scene to show

/** Give the canvas a size in tiles, and put it on the screen: `size` is that of a tile, in CSS pixels */
function placeFog(columns, rows, size, x, y) {
  const canvas = getCanvas()
  if (!image || canvas.width !== columns || canvas.height !== rows) {
    canvas.width = columns
    canvas.height = rows
    image = canvas.getContext('2d').createImageData(columns, rows)
  }
  canvas.style.width = `${columns * size}px`
  canvas.style.height = `${rows * size}px`
  canvas.style.transform = `translate(${x}px, ${y}px)`
}

/** Its grey slowly changes, not at the same time for each tile */
function paintTile(index, x, y, opacity, now) {
  const unevenness = getUnevenness(x, y)
  const { data } = image
  data[index] = data[index + 1] = data[index + 2] = 26 + (isCalm ? unevenness * 5 : Math.round(Math.sin(now / 2600 + unevenness * 60) * 2 + unevenness * 4))
  data[index + 3] = opacity * 255
}

/** No scene yet: the fog covers everything, and already moves */
function coverWithFog() {
  const cover = () => {
    const now = performance.now()
    const size = Math.max(32, Math.round(Math.max(innerWidth, innerHeight) / 30))
    const columns = Math.ceil(innerWidth / size), rows = Math.ceil(innerHeight / size)
    placeFog(columns, rows, size, 0, 0)
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < columns; x++) paintTile((y * columns + x) * 4, x, y, 1, now)
    }
    getCanvas().getContext('2d').putImageData(image, 0, 0)
    showPointed(now) // The scene will open on the last button chosen
  }
  clearInterval(waiting)
  waiting = setInterval(cover, 120)
  cover()
}

function drawFog(delay, now) {
  const { width, height } = getMapDimensions()
  const size = getTileSize() * demo.getScale()
  const origin = demo.toScreen(0, 0)
  const startX = Math.max(0, Math.floor(-origin.x / size) - MARGIN)
  const startY = Math.max(0, Math.floor(-origin.y / size) - MARGIN)
  const columns = Math.min(width - startX, Math.ceil(innerWidth / size) + 1 + 2 * MARGIN)
  const rows = Math.min(height - startY, Math.ceil(innerHeight / size) + 1 + 2 * MARGIN)
  placeFog(columns, rows, size, origin.x + startX * size, origin.y + startY * size)

  const rise = 1 - Math.exp(-delay / RISE), drop = 1 - Math.exp(-delay / DROP)
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const x = startX + column, y = startY + row, tile = y * width + x
      const density = getDensity(x, y, origin.x + (x + 0.5) * size, origin.y + (y + 0.5) * size, size, now)
      const opacity = opacities[tile] += (density - opacities[tile]) * (density > opacities[tile] ? rise : drop)
      // The same steps as in the game and the pause menu
      paintTile((row * columns + column) * 4, x, y, opacity > 0.9 ? 1 : Math.max(0, Math.round(opacity * 4) / 5), now)
    }
  }
  getCanvas().getContext('2d').putImageData(image, 0, 0)
}

/** How thick the fog has to be on a tile, from 0 to 1. `screenX` and `screenY`: middle of the tile, `size`: of a tile (CSS pixels) */
function getDensity(x, y, screenX, screenY, size, now) {
  const { stage, focus, opening } = view
  const unevenness = getUnevenness(x, y)
  const devX = Math.abs(screenX - stage.x), devY = Math.abs(screenY - stage.y)

  // A slow drift, and each tile that breathes at its own pace
  const drift = isCalm ? 0
    : Math.sin(x * 0.42 + now / 6100) * Math.sin(y * 0.55 - now / 7900) * 0.13 + Math.sin(now / 3300 + unevenness * 40) * 0.07

  // The corners of the view, which goes up to the top of the screen, and a little of its edges
  const middle = stage.bottom / 2
  const distance = Math.pow(Math.pow(devX / stage.halfWidth, 2.6) + Math.pow(Math.abs(screenY - middle) / (middle + size * 0.3), 2.6), 1 / 2.6)
  let density = (distance - 0.92) / 0.5 + unevenness * 0.31 + drift * 0.9

  // Closer around a place, but light: the menu must stay bright
  if (focus > 0.01) {
    const near = Math.hypot(devX / size / view.clearX, devY / size / view.clearY)
    const around = Math.min(0.45, (near - 0.94) / 0.75 + unevenness * 0.34 + drift)
    density = mix(density, Math.max(density, around), focus * focus * (3 - 2 * focus))
  }

  // The units see around them, as in the game
  if (density > 0.1) {
    for (const unit of view.units) {
      const unitDistance = Math.hypot(unit.x - x - 0.5, unit.y - y - 0.5)
      if (unitDistance < 2.4) density = Math.min(density, Math.max(unitDistance / 2.4 - 0.2, density - 0.45))
    }
  }

  // At first, it opens from the middle
  if (opening < 1) density = Math.max(density, (Math.hypot(devX / stage.halfWidth, devY / stage.halfHeight) + unevenness * 0.3 - opening * 1.7) * 4 + 1)
  return clamp(density)
}

// ── Each frame ─────────────────────────────────────────────────

const view = {
  place: null, // Where the camera goes: a button, or null when the scene has just started
  opening: 0, // How far the fog has lifted at the start, from 0 to 1
  focus: 0, clearX: 0, clearY: 0, // How much the fog closes in around the place, and how far
  stage: null, // Part of the screen between the title and the buttons
  units: [], // Positions of those of the player, in tiles
}

/** Where the title and the buttons are once in place, even while they move */
function getStage() {
  const title = document.getElementById('gameName')
  const top = title.offsetTop + title.offsetHeight, bottom = getBar().offsetTop
  return { x: innerWidth / 2, y: (top + bottom) / 2, halfWidth: innerWidth / 2, halfHeight: (bottom - top) / 2, bottom }
}

function onFrame(delay, now) {
  const { camera } = demo
  showPointed(now)
  const { getTile, clear } = PLACES[choice.shown]
  const tile = getTile()
  const isFirst = view.place === null

  if (isFirst) { // The scene has just started
    clearInterval(waiting)
    const { width, height } = getMapDimensions()
    opacities = new Float32Array(width * height).fill(1)
    Object.assign(view, { opening: 0, focus: 0, clearX: 9.2, clearY: 5.8 })
    camera.ease = 0.5
  } else if (view.place !== choice.shown) {
    const distance = Math.hypot(camera.target.x - tile.x, camera.target.y - tile.y)
    camera.ease = Math.min(0.9, Math.max(0.5, 0.45 + distance / 80))
    if (isCalm) { // No long journey
      camera.jump()
      opacities.fill(1)
    }
  } else if (choice.shown === FIRST_PLACE && now - choice.shownSince > 4000) {
    camera.ease = 2.6 // It follows the battle without hurrying
  }
  view.place = choice.shown

  view.stage = getStage()
  const isPhoneSideways = innerHeight <= 520 && innerWidth > innerHeight
  camera.aim({ x: tile.x, y: tile.y, atX: 0.5, atY: view.stage.y / innerHeight, tiles: isPhoneSideways ? 26 : 30 })

  const step = 1 - Math.exp(-delay / 420)
  view.focus = mix(view.focus, clear ? 1 : 0, step)
  if (clear) {
    view.clearX = mix(view.clearX, clear[0], step)
    view.clearY = mix(view.clearY, clear[1], step)
  }
  view.opening = isCalm ? 1 : Math.min(1, view.opening + delay / 1800)
  view.units = gameState.humanPlayer.getUnits().map(({ x, y }) => ({ x: x / getTileSize() + 1, y: y / getTileSize() + 1 }))

  if (!isFirst) drawFog(delay, now) // The camera has no position yet
}

// ── Mouse, keyboard and finger ─────────────────────────────────

const getBar = () => document.getElementById('mainMenuButtons')
const getButtons = () => getBar().querySelectorAll('.home-button')

function followButtons() {
  for (const button of getButtons()) {
    const leave = () => { if (choice.pointed === button.id) point(null) }
    button.addEventListener('pointerenter', ({ pointerType }) => { if (pointerType !== 'touch') point(button.id) })
    button.addEventListener('pointerleave', ({ pointerType }) => { if (pointerType !== 'touch') leave() })
    button.addEventListener('focus', () => { if (button.matches(':focus-visible')) point(button.id) })
    button.addEventListener('blur', leave)
    button.addEventListener('click', () => show(button.id))
  }
}

/** The camera leaves as soon as the finger is down, and follows it from one button to another. The button opens when it is lifted */
function followFinger() {
  const bar = getBar()
  const getButtonAt = ({ clientX, clientY }) => document.elementFromPoint(clientX, clientY)?.closest('#mainMenuButtons .home-button')
  let finger = null
  let pressed = null

  const press = (button) => {
    pressed?.classList.remove('pressed')
    pressed = button
    pressed?.classList.add('pressed')
    if (pressed) show(pressed.id)
  }

  bar.addEventListener('pointerdown', (event) => {
    if (event.pointerType !== 'touch' || finger !== null) return
    finger = event.pointerId
    event.target.releasePointerCapture?.(finger)
    press(getButtonAt(event))
  })
  addEventListener('pointermove', (event) => { if (event.pointerId === finger) press(getButtonAt(event)) })
  addEventListener('pointerup', (event) => {
    if (event.pointerId !== finger) return
    const button = getButtonAt(event)
    finger = null
    press(null)
    button?.click()
  })
  addEventListener('pointercancel', ({ pointerId }) => {
    if (pointerId !== finger) return
    finger = null
    press(null)
  })
  // Otherwise the browser would click too
  bar.addEventListener('touchend', (event) => { if (event.cancelable) event.preventDefault() }, { passive: false })
  bar.addEventListener('contextmenu', (event) => event.preventDefault())
}

// ── Start and stop ─────────────────────────────────────────────

/** Call once, when the menu is displayed */
function initMenuScene() {
  followButtons()
  followFinger()
  lightButton()
  coverWithFog()
  gameState.events.on('game-status-changed', (status) => {
    if (status === 'menu') coverWithFog()
    if (status === 'initialize') {
      clearInterval(waiting)
      document.getElementById('homeMenu').classList.remove('scene-ready')
    }
  })
}

/**
 * Let a game run behind the menu. Done when it is visible, or when the player has started another one.
 * @param {Object} modules - `demo` and `demoGame`
 * @param {Function} onProgress - Receives how far its preparation is, from 0 to 1
 */
async function openScene(modules, onProgress) {
  ({ demo, demoGame } = modules)
  view.place = null
  if (!await demo.startDemo({ onProgress, onFrame })) return
  const { classList } = document.getElementById('homeMenu')
  classList.remove('scene-failed')
  classList.add('scene-ready')
}
