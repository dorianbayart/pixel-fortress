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

import CONSTANTS from 'constants'
import { handleWindowResize, initializeGame } from 'init'
import { setupViewportHandling } from 'viewport'
import { initAnalytics } from 'analytics'

// Initialize on load
window.addEventListener('load', initializeGame)
initAnalytics()

// Set up window event handlers
window.addEventListener('rotate', handleWindowResize)
window.addEventListener('resize', handleWindowResize)

if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', handleWindowResize)
    window.visualViewport.addEventListener('scroll', handleWindowResize)
  }

setupViewportHandling()

// Register service worker for PWA support
// Not in dev mode: a modified file would only be used at the second reload
if ('serviceWorker' in navigator && !CONSTANTS.DEV_MODE.isEnabled()) {
  navigator.serviceWorker.register('sw.js')
}
