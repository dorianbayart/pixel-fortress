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
 * Each of the last levels is played by the two players that it is made for: one who learns, and takes its time, and an expert.
 */

import { ARMIES, PLAYERS, playLevel, readLevel } from './campaignPlayer.mjs'
import { assertEqual, test } from './testRunner.mjs'

for (const id of ['06_until_dawn', '07_into_the_fog', '08_against_all']) {
  for (const [name, player] of Object.entries(PLAYERS)) {
    test(`The level ${id} is won by the player "${name}"`, async () => {
      const { status, seconds } = await playLevel(readLevel(id), { extras: ARMIES[id], ...player })
      assertEqual(status, 'win', `After ${seconds} seconds:`)
      assertEqual(seconds < 20 * 60, true, `It should not last ${seconds} seconds:`)
    })
  }
}
