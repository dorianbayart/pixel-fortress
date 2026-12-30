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
 * Tests for the statistics kept from one game to the next
 */

import { test, assertClose, assertEqual } from './testRunner.mjs'
import { followPlayTime, getGameStats } from 'playerStats'
import gameState from 'state'

test('The time spent playing is counted, without the pauses', () => {
  const page = new EventTarget()
  const saved = []
  let now = 0
  const replaced = { window: page, localStorage: { setItem: (_, json) => saved.push(JSON.parse(json).hoursPlayed) }, performance: { now: () => now } }
  const previous = Object.keys(replaced).map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)])
  for (const [name, value] of Object.entries(replaced)) Object.defineProperty(globalThis, name, { value, configurable: true, writable: true })
  const { gameStatus } = gameState
  const listeners = { ...gameState.events.listeners }
  gameState.events.listeners = {}
  const minutes = 60000

  try {
    gameState._gameStatus = 'initialize'
    followPlayTime()
    const start = getGameStats().hoursPlayed
    const played = () => (getGameStats().hoursPlayed - start) * 60

    gameState.gameStatus = 'playing'
    now += 10 * minutes
    gameState.gameStatus = 'paused'
    now += 60 * minutes
    gameState.gameStatus = 'playing'
    now += 5 * minutes
    gameState.gameStatus = 'win'
    assertClose(played(), 15, 0.001, 'Minutes played:')
    assertClose((saved.at(-1) - start) * 60, 15, 0.001, 'Minutes saved:')
    assertEqual(Number.isNaN(Date.parse(getGameStats().lastPlayedAt)), false, 'Date of the last game:')

    now += 30 * minutes // In the menu
    gameState.gameStatus = 'playing'
    now += 3 * minutes
    page.dispatchEvent(new Event('pagehide'))
    assertClose((saved.at(-1) - start) * 60, 18, 0.001, 'Minutes saved when the page is closed during a game:')
  } finally {
    gameState._gameStatus = gameStatus
    gameState.events.listeners = listeners
    for (const [name, descriptor] of previous) descriptor ? Object.defineProperty(globalThis, name, descriptor) : delete globalThis[name]
  }
})
