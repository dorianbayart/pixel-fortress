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
 * Tests for the light of the day, the marks on the ground and the worn grass
 */

import { test, assertClose, assertDeepEqual, assertEqual } from './testRunner.mjs'
import 'gameLoop' // Same loading order as the game: the display modules import each other
import { DAY_DURATION, getDaylight, getHour, holdHour } from 'daylight'
import { initMapDimensions } from 'dimensions'
import gameState from 'state'
import { getHumanGrids, initVisibility } from 'visibility'
import { clearWear, getWearStats, getWearTexture, updateWear, wearGround } from 'wear'
import { nextTick } from 'simulation'
import { getSwayingTexture } from 'wind'

test('The light never jumps, and is the same every day', () => {
  const STEP = 1000
  let previous = getDaylight(0)
  for (let time = STEP; time <= DAY_DURATION; time += STEP) {
    const light = getDaylight(time)
    const values = [...light.color, light.night, light.shadow.opacity]
    const before = [...previous.color, previous.night, previous.shadow.opacity]
    values.forEach((value, i) => {
      assertEqual(value >= 0 && value <= 1, true, `Value ${i} at ${getHour(time).toFixed(1)} h, from 0 to 1:`)
      assertClose(value, before[i], 0.1, `Value ${i} at ${getHour(time).toFixed(1)} h:`)
    })
    previous = light
  }
  assertClose(getDaylight(DAY_DURATION).color[0], getDaylight(0).color[0], 1e-9, 'The next day:')
})

test('A shadow is hidden when it changes side, at sunrise and at sunset', () => {
  let previous = getDaylight(0).shadow
  for (let time = 100; time <= DAY_DURATION; time += 100) {
    const { shadow } = getDaylight(time)
    if (Math.abs(shadow.lean - previous.lean) > 0.1) assertClose(shadow.opacity, 0, 0.05, `Opacity at ${getHour(time).toFixed(2)} h:`)
    previous = shadow
  }
})

test('The worn grass grows again, but not in the fog', () => {
  gameState.clearHumanPlayer()
  gameState.clearAiPlayers()
  gameState.updateSettings({ mapSize: 'small', fogOfWar: true, gameMode: 'classic' })
  initMapDimensions()
  initVisibility()
  gameState.humanPlayer = { id: 'human', getUnits: () => [], getBuildings: () => [], clear() {} }
  clearWear()
  getWearTexture()
  for (let i = 0; i < 5; i++) wearGround(100, 100)
  const { max } = getWearStats()
  assertEqual(max > 60, true, 'Worn:')

  const waitOneMinute = () => { for (let i = 0; i < 1800; i++) { nextTick(); updateWear() } }
  waitOneMinute()
  assertEqual(getWearStats().max, max, 'After a minute in the fog:')
  getHumanGrids().fogGrid.forEach(column => column.fill(0))
  waitOneMinute()
  assertEqual(getWearStats().max < max, true, 'After a minute in sight of the player:')
  gameState.clearHumanPlayer()
  clearWear()
})

test('The light can stay the same behind the menu, then the time passes again', () => {
  const morning = getHour(0)
  holdHour(18.6)
  assertEqual(getHour(0), 18.6, 'Held:')
  assertDeepEqual(getDaylight(0), getDaylight(DAY_DURATION / 3), 'Whatever the time:')
  holdHour(null)
  assertEqual(getHour(0), morning, 'Afterwards:')
})

test('The trees of the next games do not fill their sheet', () => {
  let drawn = 0
  const { document } = globalThis
  globalThis.document = { createElement: () => ({ getContext: () => ({ drawImage: () => { drawn++ } }) }) }
  const play = () => { // Each game loads its own images of the 6 kinds of trees
    for (let i = 0; i < 6; i++) getSwayingTexture({ frame: { x: i * 16, y: 0 }, source: {} }, 0)
    return drawn
  }
  const first = play()
  assertEqual(first > 0, true, 'Drawn by the first game.')
  play()
  assertEqual(play(), first, 'Drawn after three games:')
  globalThis.document = document
})
