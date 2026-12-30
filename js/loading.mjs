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
 * What is loaded, and when: first the menu alone, then the game while the menu is displayed.
 */

export { hideLoader, initLoading, loadGame, loadMenuPictures }

'use strict'

import gameState from 'state'

const loader = () => document.getElementById('loader')
const hideLoader = () => { loader().hidden = true }

/** The game being loaded, or already loaded */
let game = null

/**
 * Load the game itself (PixiJS, units, buildings...), only once
 * @returns {Promise<boolean>} false if it could not be loaded: the next call tries again
 */
function loadGame() {
  game ??= import('init')
    .then(({ initializeGame }) => initializeGame())
    .then(() => true, (error) => {
      console.error('The game could not be loaded:', error)
      game = null
      return false
    })
  return game
}

/**
 * Wait for the pictures of the menu: its icons, and the ones play.html asks for in advance
 */
function loadMenuPictures() {
  const icons = [...document.querySelectorAll('#homeMenu img')]
  const backgrounds = [...document.querySelectorAll('link[rel="preload"][as="image"]')].map(link => {
    const image = new Image()
    image.crossOrigin = link.crossOrigin
    image.src = link.href
    return image
  })
  // A missing picture does not block the menu
  return Promise.allSettled([...icons, ...backgrounds].map(image => image.decode()))
}

/**
 * Show the loader each time a game is being prepared, and only then: the menus never need it
 */
function initLoading() {
  gameState.events.on('game-status-changed', async (status) => {
    if (status === 'menu') document.getElementById('homeMenu').style.display = ''
    if (status !== 'initialize') return hideLoader()

    loader().hidden = false
    // The player may be faster than the connection: the game starts once it is loaded
    if (!await loadGame()) gameState.gameStatus = 'menu'
  })
}
