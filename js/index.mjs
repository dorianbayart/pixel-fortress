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

'use strict'

import { initAnalytics } from 'analytics'
import { loadSounds } from 'audio'
import CONSTANTS from 'constants'
import { init as initI18n } from 'i18n'
import { hideLoader, initLoading, loadGame, loadMenuPictures } from 'loading'
import { initHomeMenu, loadMenuExtras } from 'menu'
import { initOptions } from 'options'
import { followPlayTime, loadGameStats } from 'playerStats'
import gameState from 'state'

initAnalytics()
initLoading()
initOptions()
followPlayTime()
start()

/**
 * Show the menu as soon as it is complete, then load the game while it is displayed.
 * Nothing imported here may need PixiJS: see tests/loading.test.mjs
 */
async function start() {
  await Promise.all([
    initI18n(),
    loadGameStats(), // Campaign progression
    loadMenuPictures(),
    document.fonts.load('1em Jacquarda-Bastarda-9').catch(error => console.error('Error loading font:', error)),
  ])

  initHomeMenu()
  document.getElementById('homeMenu').style.display = ''
  gameState.gameStatus = 'menu'
  hideLoader()

  loadSounds()
  await loadMenuExtras()
  if (!await loadGame()) return
  const { preloadSprites } = await import('sprites')
  await preloadSprites()

  // Last, as it downloads everything needed to play offline
  // Not in dev mode: a modified file would only be used at the second reload
  if ('serviceWorker' in navigator && !CONSTANTS.DEV_MODE.isEnabled()) {
    navigator.serviceWorker.register('sw.js')
  }
}
