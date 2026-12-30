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
 * Tests that the options are kept from one visit to the next
 */

import { initOptions } from 'options'
import gameState from 'state'
import { test, assertDeepEqual, assertEqual } from './testRunner.mjs'

const KEY = 'pixelFortress.options'

/** Run a visit of the game with these saved options, then put everything back */
function visit(saved, run) {
  const storage = { [KEY]: saved }
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  const { settings, events: { listeners } } = gameState
  Object.defineProperty(globalThis, 'localStorage', {
    value: { getItem: (key) => storage[key] ?? null, setItem: (key, value) => { storage[key] = value } }, configurable: true, writable: true
  })
  gameState.events.listeners = {}
  try {
    initOptions()
    run(() => JSON.parse(storage[KEY]))
  } finally {
    gameState.events.listeners = {}
    gameState.updateSettings(settings)
    gameState.events.listeners = listeners
    previous ? Object.defineProperty(globalThis, 'localStorage', previous) : delete globalThis.localStorage
  }
}

test('The options are found again at the next visit', () => {
  const chosen = { debugMode: true, showHealthBars: false, extraParticles: false, lightEffects: false, antialiasing: true, fpsCap: 30, sfxVolume: 0, musicVolume: 0.2 }
  let kept
  visit(undefined, (read) => {
    gameState.updateSettings({ ...chosen, fullscreen: true, difficulty: 'hard' })
    kept = read()
  })
  assertDeepEqual(kept, chosen, 'Saved, without what is not an option to keep:')

  visit(JSON.stringify(kept), () => {
    for (const [name, value] of Object.entries(chosen)) assertEqual(gameState.settings[name], value, `${name}:`)
  })
})

test('The options changed with a shortcut are kept too', () => {
  visit(undefined, (read) => {
    gameState.toggleDebug()
    gameState.showHealthBars = false
    assertDeepEqual([read().debugMode, read().showHealthBars], [true, false], 'D, then H:')
  })
})

test('Damaged or unknown saved options do not prevent playing', () => {
  const { settings } = gameState
  visit('{"fpsCap":"fast","sfxVolume":null,"other":1,"musicVolume":0.1}', () => {
    assertDeepEqual(gameState.settings, { ...settings, musicVolume: 0.1 }, 'Only the valid option is used:')
  })
  const { warn } = console
  console.warn = () => {}
  try {
    visit('not JSON', () => assertDeepEqual(gameState.settings, settings, 'Unchanged:'))
  } finally {
    console.warn = warn
  }
})

test('The debug info follows the option as well as the shortcut', () => {
  visit(undefined, () => {
    const shown = []
    gameState.events.on('debug-changed', (value) => shown.push(value))
    gameState.updateSettings({ debugMode: true })
    assertEqual(gameState.debug, true, 'Ticked in the options:')
    gameState.updateSettings({ fpsCap: 60 })
    gameState.toggleDebug()
    assertEqual(gameState.settings.debugMode, false, 'The shortcut changes the option:')
    assertDeepEqual(shown, [true, false], 'The display is told of each change, once:')
  })
})
