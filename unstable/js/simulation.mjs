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

export { after, getGameTime, getTick, nextTick, nextUid, random, resetSimulation, runTimers, seedRandom }

'use strict'

import { TICK_MS } from 'tick'

/**
 * What the simulation uses instead of the clock, setTimeout() and Math.random(),
 * so that the same map and the same actions always give the same game.
 * What is only displayed (particles, sprites, water...) must not use random() from here:
 * it would change the numbers the simulation gets.
 */

let currentTick = 0
let timers = new Map() // tick → callbacks to run at that tick
let randomState = 0
let lastUid = 0

/** Start a new game at tick 0. The random numbers are seeded with the map. */
function resetSimulation() {
  currentTick = 0
  timers = new Map()
}

/** Move on to the next tick */
function nextTick() {
  return ++currentTick
}

/** Number of ticks since the start of the game */
function getTick() {
  return currentTick
}

/** Time since the start of the game (ms), at the speed of the game */
function getGameTime() {
  return currentTick * TICK_MS
}

/**
 * Run a callback later, like setTimeout() but in game time.
 * @param {number} delay - Game time to wait (ms), rounded to the nearest tick, at least one
 * @param {Function} callback
 */
function after(delay, callback) {
  const tick = currentTick + Math.max(1, Math.round(delay / TICK_MS))
  if (!timers.has(tick)) timers.set(tick, [])
  timers.get(tick).push(callback)
}

/** Run the callbacks due at the current tick, in the order they were registered */
function runTimers() {
  const due = timers.get(currentTick)
  timers.delete(currentTick)
  due?.forEach(callback => callback())
}

/** Choose the sequence of numbers given by random() */
function seedRandom(seed) {
  randomState = seed >>> 0
}

/**
 * Random number of the simulation (mulberry32 generator).
 * @returns {number} From 0 included to 1 excluded
 */
function random() {
  randomState = (randomState + 0x6D2B79F5) >>> 0
  let value = randomState
  value = Math.imul(value ^ (value >>> 15), value | 1)
  value ^= value + Math.imul(value ^ (value >>> 7), value | 61)
  return ((value ^ (value >>> 14)) >>> 0) / 4294967296
}

/** Identifier of a new unit or building, unique across games */
function nextUid() {
  return ++lastUid
}
