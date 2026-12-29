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
 * Tests for the camera: zooming in the browser, resizing the window or turning a phone must not lose the base
 */

import { test, assertClose, assertEqual } from './testRunner.mjs'

const { default: gameState } = await import('state')
const { getMapDimensions, getTileSize, initMapDimensions } = await import('dimensions')
const { Mouse } = await import('mouse')

function createCamera(width, height) {
  gameState.updateSettings({ mapSize: 'medium' })
  initMapDimensions()
  const camera = new Mouse()
  const resize = (newWidth, newHeight) => {
    camera.getCanvasSize = () => ({ width: newWidth, height: newHeight })
    camera.applyBoundaryConstraints()
  }
  camera.viewTransform.scale = 2
  resize(width, height)
  const center = () => {
    const { width: canvasWidth, height: canvasHeight } = camera.getCanvasSize()
    return { x: camera.viewTransform.x + canvasWidth / 4, y: camera.viewTransform.y + canvasHeight / 4 }
  }
  const lookAt = (x, y) => {
    camera.viewTransform.x += x - center().x
    camera.viewTransform.y += y - center().y
    camera.applyBoundaryConstraints()
  }
  return { camera, resize, center, lookAt }
}

test('The center of the view stays the same when the canvas changes size', () => {
  const { resize, center, lookAt } = createCamera(1440, 686)
  lookAt(700, 800)
  for (const [width, height] of [[720, 343], [960, 423], [390, 756], [1440, 686]]) {
    resize(width, height)
    assertClose(center().x, 700, 0.001, `x at ${width}x${height}:`)
    assertClose(center().y, 800, 0.001, `y at ${width}x${height}:`)
  }
})

test('A base near the edge of the map is found again after zooming out then in', () => {
  const { camera, resize, center, lookAt } = createCamera(800, 400)
  const bottom = getMapDimensions().height * getTileSize() - 110
  lookAt(210, bottom)
  resize(2880, 1476) // The edges of the map push the view away
  assertEqual(center().y < bottom - 100, true, 'The view does not go past the edge:')
  camera.applyBoundaryConstraints() // Every frame
  resize(800, 400)
  assertClose(center().x, 210, 0.001, 'x:')
  assertClose(center().y, bottom, 0.001, 'y:')
})

test('A move of the player after a change of size is kept', () => {
  const { resize, center, lookAt } = createCamera(1440, 686)
  lookAt(700, 800)
  resize(960, 423)
  lookAt(600, 500)
  resize(1440, 686)
  assertClose(center().x, 600, 0.001, 'x:')
  assertClose(center().y, 500, 0.001, 'y:')
})
