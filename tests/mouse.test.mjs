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

/**
 * Tests for the mouse: selecting a building and moving the map
 */

import { test, assertEqual } from './testRunner.mjs'
import 'gameLoop' // Same loading order as the game: the display modules import each other
import CONSTANTS from 'constants'
import { setMapDimensions } from 'dimensions'
import { Mouse } from 'mouse'
import gameState from 'state'

const WIDTH = 320
const HEIGHT = 160

/** Just enough of a canvas: the events of a mouse, and which of them it captures */
class FakeCanvas extends EventTarget {
  captured = []
  getBoundingClientRect() { return { left: 0, top: 0, width: WIDTH, height: HEIGHT } }
  setPointerCapture(id) { this.captured.push(id) }
  send(type, x, y, data) { this.dispatchEvent(Object.assign(new Event(type), { button: 0, pointerId: 7, isPrimary: true, clientX: x, clientY: y, ...data })) }
  click(x, y) {
    this.send('pointerdown', x, y)
    this.send('pointerup', x, y)
  }
}

/** Start a game: a new mouse on the same canvas */
async function createMouse(canvas) {
  const mouse = new Mouse()
  mouse.getCanvasSize = () => ({ width: WIDTH, height: HEIGHT })
  mouse.viewTransform.scale = 1
  await mouse.initMouse(canvas)
  return mouse
}

/** Without a page: the keys are listened to on the window */
async function withWindow(run) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'window')
  Object.defineProperty(globalThis, 'window', { value: new EventTarget(), configurable: true, writable: true })
  try {
    await run()
  } finally {
    if (previous) Object.defineProperty(globalThis, 'window', previous)
    else delete globalThis.window
  }
}

test('A click selects a building, then unselects it, even after several games', () => withWindow(async () => {
  const canvas = new FakeCanvas()
  const { map } = gameState
  const building = { owner: { type: 'human' }, selected: false, life: 1 }
  gameState.map = Array.from({ length: 20 }, (_, x) => Array.from({ length: 10 }, (_, y) => x === 3 && y === 2 ? { building } : {}))

  for (let game = 1; game <= 3; game++) {
    await createMouse(canvas)
    canvas.click(3 * 16 + 8, 2 * 16 + 8)
    assertEqual(building.selected, true, `Game ${game}, first click:`)
    canvas.click(3 * 16 + 8, 2 * 16 + 8)
    assertEqual(building.selected, false, `Game ${game}, second click:`)
  }
  gameState.selectedBuilding = null
  gameState.map = map
}))

test('The keys only move the map of the current game', () => withWindow(async () => {
  const canvas = new FakeCanvas()
  const previous = await createMouse(canvas)
  const current = await createMouse(canvas)
  window.dispatchEvent(Object.assign(new Event('keydown'), { key: 'ArrowUp' }))
  assertEqual(previous.keysPressed.ArrowUp, false, 'Previous game:')
  assertEqual(current.keysPressed.ArrowUp, true, 'Current game:')
}))

test('The canvas is told when the button is released, wherever the mouse is', () => withWindow(async () => {
  const canvas = new FakeCanvas()
  const mouse = await createMouse(canvas)
  canvas.send('pointerdown', 100, 100)
  assertEqual(canvas.captured.join(), '7', 'Captured pointer:')
  assertEqual(mouse.isDragging, true, 'While the button is pressed:')
  canvas.send('pointermove', 100, 400) // Over the bottom bar
  canvas.send('pointerup', 100, 400)
  assertEqual(mouse.isDragging, false, 'Once it is released:')
}))

/** Puts a finger down or lifts it, with the two kinds of events a browser sends. `others`: the fingers that stay on the screen */
const finger = (canvas, type, id, [x, y], others = []) => {
  const touches = [...others, ...type === 'down' ? [[x, y]] : []].map(([clientX, clientY]) => ({ clientX, clientY }))
  canvas.send(type === 'down' ? 'pointerdown' : 'pointerup', x, y, { pointerId: id, isPrimary: id === 1 })
  canvas.send(type === 'down' ? 'touchstart' : 'touchend', x, y, { touches, changedTouches: [{ clientX: x, clientY: y }] })
}

test('A pinch is never a click, even when a finger does not move', () => withWindow(async () => {
  const { map } = gameState
  gameState.map = Array.from({ length: 20 }, () => Array.from({ length: 10 }, () => ({})))
  const canvas = new FakeCanvas()
  const mouse = await createMouse(canvas)
  const still = [200, 80]
  for (const lifted of ['the still finger', 'the other finger']) {
    finger(canvas, 'down', 1, [40, 80])
    finger(canvas, 'down', 2, still, [[40, 80]])
    if (lifted === 'the still finger') {
      finger(canvas, 'up', 2, still, [[100, 80]])
      finger(canvas, 'up', 1, [100, 80])
    } else {
      finger(canvas, 'up', 1, [100, 80], [still])
      finger(canvas, 'up', 2, still)
    }
    assertEqual(mouse.clicked, false, `Lifting ${lifted} first:`)
  }

  finger(canvas, 'down', 1, still)
  finger(canvas, 'up', 1, still)
  assertEqual(mouse.clicked, true, 'A tap with a single finger, afterwards:')
  gameState.map = map
}))

/** Start a game with a map of 60x60 tiles, at zoom 3 */
async function createZoomedMouse(canvas) {
  setMapDimensions(60, 60)
  CONSTANTS.ZOOM.CAMERA.initial = 3
  const mouse = await createMouse(canvas)
  Object.assign(mouse.viewTransform, { scale: 3, x: 400, y: 400 })
  mouse.zoom = 3
  mouse._calculateInitialZoom = () => 3
  mouse.applyBoundaryConstraints()
  return mouse
}

const settle = (mouse) => { for (let i = 0; i < 60; i++) mouse.applyZoom(16) }

test('A notch of the wheel changes the zoom by one level, around the mouse', () => withWindow(async () => {
  const canvas = new FakeCanvas()
  const mouse = await createZoomedMouse(canvas)
  const turn = (deltaY, isNewMove = true) => {
    if (isNewMove) mouse.lastWheelTime = -Infinity
    canvas.send('wheel', 200, 40, { deltaY })
    settle(mouse)
    return mouse.viewTransform.scale
  }
  const placeUnderMouse = () => [200 / mouse.viewTransform.scale + mouse.viewTransform.x, 40 / mouse.viewTransform.scale + mouse.viewTransform.y].map(value => value.toFixed(3)).join()

  const place = placeUnderMouse()
  assertEqual(turn(100), 2, 'One notch down:')
  assertEqual(placeUnderMouse(), place, 'Place under the mouse:')
  assertEqual(turn(-100), 3, 'One notch up:')
  assertEqual(placeUnderMouse(), place, 'Place under the mouse, back at the same zoom:')
  assertEqual(turn(-4), 4, 'A small turn is enough for the next level:')
  assertEqual(turn(-100), 4, 'Not beyond the highest one:')
  assertEqual(turn(3), 3, 'Start of a slide on a touchpad:')
  assertEqual(turn(30, false), 3, 'It goes on:')
  assertEqual(turn(30, false), 2, 'Far enough for the next level:')
  assertEqual(turn(0), 2, 'Slide sideways:')
}))

test('The view follows the fingers, then stops at the closest level', () => withWindow(async () => {
  const canvas = new FakeCanvas()
  const mouse = await createZoomedMouse(canvas)
  const touches = (distance) => ({ touches: [{ clientX: 100, clientY: 80 }, { clientX: 100 + distance, clientY: 80 }] })
  canvas.send('touchstart', 0, 0, touches(100))
  canvas.send('touchmove', 0, 0, touches(80))
  settle(mouse)
  assertEqual(mouse.viewTransform.scale.toFixed(3), '2.400', 'Between the fingers:')
  canvas.send('touchend', 0, 0, { touches: [], changedTouches: [] })
  settle(mouse)
  assertEqual(mouse.viewTransform.scale, 2, 'Once they are lifted:')
}))
