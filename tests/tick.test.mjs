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

import { test, assertEqual, assertClose } from './testRunner.mjs'
import { FramePacer, MAX_TICKS_PER_FRAME, TICK_MS, TICKS_PER_SECOND, TickPacer } from 'tick'

/** Number of ticks run in `seconds` of real time on a display of `fps` frames per second. */
function ticksFor({ fps, speed = 1, seconds = 60 }) {
  const pacer = new TickPacer()
  let ticks = 0
  for (let frame = 0; frame < fps * seconds; frame++) ticks += pacer.advance(1000 / fps, speed)
  return ticks
}

test('The game runs at the same speed on every display', () => {
  for (const fps of [20, 30, 60, 75, 120, 144, 240]) {
    assertClose(ticksFor({ fps }), 60 * TICKS_PER_SECOND, 1, `${fps} FPS:`)
  }
})

test('The game speed multiplies the number of ticks', () => {
  for (const speed of [1.33, 2]) {
    for (const fps of [30, 60, 144]) {
      assertClose(ticksFor({ fps, speed }), 60 * TICKS_PER_SECOND * speed, 1, `x${speed} at ${fps} FPS:`)
    }
  }
})

test('A long freeze is not replayed', () => {
  const pacer = new TickPacer()
  assertEqual(pacer.advance(60000), MAX_TICKS_PER_FRAME, 'The catch-up should be limited.')
  assertEqual(pacer.advance(0), 0, 'Nothing should be left to catch up.')
})

test('The progress between two ticks follows the pending time', () => {
  const pacer = new TickPacer()
  assertEqual(pacer.advance(TICK_MS * 1.25), 1)
  assertClose(pacer.progress, 0.25, 1e-9)
  pacer.reset()
  assertEqual(pacer.progress, 0)
})

test('The FPS cap limits the images drawn, never above those of the screen', () => {
  const imagesPerSecond = (screen, fpsCap) => {
    const pacer = new FramePacer()
    let images = 0
    for (let i = 0; i < screen * 10; i++) {
      const jitter = i % 2 ? 0.4 : -0.4 // A screen is never perfectly regular
      if (pacer.isDue(5000 + i * 1000 / screen + jitter, fpsCap)) images++
    }
    return images / 10
  }
  for (const screen of [60, 144]) {
    assertEqual(imagesPerSecond(screen, 0), screen, `No cap, screen at ${screen} Hz:`)
    for (const fpsCap of [30, 40, 50, 60, 120]) {
      assertClose(imagesPerSecond(screen, fpsCap), Math.min(fpsCap, screen), 1, `Cap of ${fpsCap}, screen at ${screen} Hz:`)
    }
  }
})

test('After a freeze, the FPS cap does not let the late images through', () => {
  const pacer = new FramePacer()
  pacer.isDue(0, 30)
  const due = [5000, 5008, 5016, 5025, 5034].map(time => pacer.isDue(time, 30))
  assertEqual(due.join(), 'true,false,false,false,true')
})
