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

export { MAX_TICKS_PER_FRAME, TICK_MS, TICKS_PER_SECOND, TickPacer }

'use strict'

/**
 * The simulation always advances by the same amount of time, whatever the
 * display does. The game speed changes how many ticks run, never their length.
 */
const TICKS_PER_SECOND = 30
const TICK_MS = 1000 / TICKS_PER_SECOND

// Beyond this, a slow device slows the game down instead of falling further and further behind
const MAX_TICKS_PER_FRAME = 8

/**
 * Tells how many ticks each frame has to run.
 * It is given the elapsed time and never reads a clock itself.
 */
class TickPacer {
  constructor() {
    this.pendingMs = 0 // Game time not simulated yet
  }

  /**
   * Account for the time of one frame.
   * @param {number} elapsedMs - Real time since the previous frame (ms)
   * @param {number} speed - Game speed multiplier
   * @returns {number} Number of ticks to run now
   */
  advance(elapsedMs, speed = 1) {
    this.pendingMs += elapsedMs * speed
    const ticks = Math.floor(this.pendingMs / TICK_MS)

    if (ticks > MAX_TICKS_PER_FRAME) {
      this.pendingMs = 0
      return MAX_TICKS_PER_FRAME
    }

    this.pendingMs -= ticks * TICK_MS
    return ticks
  }

  /**
   * Position of the frame between the last two ticks, to draw smooth movements.
   * @returns {number} 0 = previous tick, 1 = last tick
   */
  get progress() {
    return Math.min(1, Math.max(0, this.pendingMs / TICK_MS))
  }

  /** Forget the pending time (new game) */
  reset() {
    this.pendingMs = 0
  }
}
