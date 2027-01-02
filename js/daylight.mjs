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

export { DAY_DURATION, getDaylight, getHour, holdHour }

'use strict'

import gameState from 'state'

/** The light of each moment of the day, only for the display. It follows the time of the game, unless a level of the campaign chooses the hour. */

const DAY_DURATION = 10 * 60 * 1000 // Time of game a whole day lasts (ms)
const START_HOUR = 9

// Hour → light: red, green and blue (0 to 1), and how dark the night is (0 to 1)
const LIGHTS = [
  [0, 0.40, 0.48, 0.78, 1],
  [4.5, 0.40, 0.48, 0.78, 1],
  [6, 0.80, 0.66, 0.76, 0.4],
  [7.5, 1, 0.90, 0.80, 0],
  [10, 1, 1, 1, 0],
  [16, 1, 1, 1, 0],
  [18, 1, 0.88, 0.70, 0],
  [19.5, 0.86, 0.62, 0.62, 0.4],
  [21, 0.40, 0.48, 0.78, 1],
  [24, 0.40, 0.48, 0.78, 1]
]
const SUNRISE = 5.5
const SUNSET = 20

let heldHour = null

/**
 * Keep the light of an hour, whatever the time of the game
 * @param {number|null} hour - From 0 to 24, or null to let the time pass again
 */
const holdHour = (hour) => { heldHour = hour }

/** Hour of the day (0 to 24) */
const getHour = (time) => (heldHour ?? gameState.campaignHour ?? START_HOUR + time / DAY_DURATION * 24) % 24

/**
 * @param {number} time - Time of the game (ms)
 * @returns {{ color: number[], night: number, shadow: { lean: number, opacity: number } }}
 *   - color: of the light; - night: 0 during the day, 1 at night;
 *   - shadow: how far to the right the top of something 1 pixel high casts it (`lean`)
 */
function getDaylight(time) {
  const hour = getHour(time)
  const next = LIGHTS.findIndex(([end]) => end > hour)
  const [start, ...from] = LIGHTS[next - 1]
  const [end, ...to] = LIGHTS[next]
  const progress = (hour - start) / (end - start)
  const [red, green, blue, night] = from.map((value, i) => value + (to[i] - value) * progress)

  // From -1 at sunrise, in the east, to 1 at sunset. The moon does not move
  const isDay = hour > SUNRISE && hour < SUNSET
  const sun = isDay ? (hour - SUNRISE) / (SUNSET - SUNRISE) * 2 - 1 : 0.45
  const height = isDay ? Math.min(1, (1 - Math.abs(sun)) * 6) : Math.min(1, Math.abs(hour - (hour > 12 ? SUNSET : SUNRISE)) * 2)
  return {
    color: [red, green, blue],
    night,
    shadow: { lean: sun * 0.95, opacity: height * (isDay ? 0.36 : 0.24) }
  }
}
