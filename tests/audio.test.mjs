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
 * Tests for the music: it does not play while nobody sees the page
 */

import { musicManager, toggleMute } from 'audio'
import gameState from 'state'
import { test, assertEqual } from './testRunner.mjs'

test('The menu music stops while the page is hidden, then goes on where it was', async () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'document')
  const { gameStatus } = gameState
  const page = Object.assign(new EventTarget(), { hidden: false })
  const show = (isShown) => {
    page.hidden = !isShown
    page.dispatchEvent(new Event('visibilitychange'))
  }
  Object.defineProperty(globalThis, 'document', { value: page, configurable: true, writable: true })
  try {
    gameState.gameStatus = 'menu'
    await musicManager()
    const music = Audio.all.find(({ src }) => src?.includes('/music/'))
    assertEqual(music.paused, false, 'In the menu:')

    music.currentTime = 42
    show(false)
    assertEqual(music.paused, true, 'Page hidden:')
    show(true)
    assertEqual(music.paused, false, 'Page shown again:')
    assertEqual(music.currentTime, 42, 'Position in the music:')

    await toggleMute()
    show(false)
    show(true)
    assertEqual(music.paused, true, 'Sound turned off by the player:')
    await toggleMute()
    music.pause()
  } finally {
    gameState.gameStatus = gameStatus
    if (previous) Object.defineProperty(globalThis, 'document', previous)
    else delete globalThis.document
  }
})
