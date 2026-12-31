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

export { initOptions }

'use strict'

import gameState from 'state'

const STORAGE_KEY = 'pixelFortress.options'

/**
 * The options kept from one visit to the next. Not the fullscreen: a browser only allows it after a click.
 * The language is kept by i18n.
 */
const KEPT_OPTIONS = ['debugMode', 'showHealthBars', 'extraParticles', 'lightEffects', 'antialiasing', 'fpsCap', 'sfxVolume', 'musicVolume']

/**
 * Find the options of the last visit, then save them each time one changes, in the menu or with a shortcut.
 * Call once, when the page loads.
 */
function initOptions() {
  loadOptions()
  for (const event of ['settings-changed', 'debug-changed', 'show-health-bars-changed', 'sfx-volume-changed', 'music-volume-changed']) {
    gameState.events.on(event, saveOptions)
  }
}

function loadOptions() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY)) ?? {}
    const { settings } = gameState
    const known = KEPT_OPTIONS.filter(name => typeof saved[name] === typeof settings[name])
    gameState.updateSettings(Object.fromEntries(known.map(name => [name, saved[name]])))
  } catch (error) {
    console.warn('[options] Failed to load the options:', error)
  }
}

function saveOptions() {
  try {
    const { chosenSettings: settings } = gameState
    localStorage.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(KEPT_OPTIONS.map(name => [name, settings[name]]))))
  } catch (error) {
    console.warn('[options] Failed to save the options:', error)
  }
}
