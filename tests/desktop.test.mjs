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
 * Tests what the desktop app saves, with the real main.js and preload.js but without Electron
 */

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { init, getLanguage, setLanguage } from 'i18n'
import { getGameStats, isLevelCompleted, loadGameStats, recordLevelComplete, saveGameStats } from 'playerStats'
import { test, assertDeepEqual, assertEqual } from './testRunner.mjs'

const root = new URL('../', import.meta.url)
const require = createRequire(import.meta.url)

/** Load main.js and preload.js, and give what they offer to the page */
function openApp(userData) {
  const handlers = {}
  let api = null
  const electron = {
    app: { getPath: () => userData, whenReady: () => new Promise(() => {}), on: () => {}, commandLine: { appendSwitch: () => {} } },
    ipcMain: { handle: (channel, handler) => { handlers[channel] = handler } },
    ipcRenderer: { invoke: async (channel, ...args) => structuredClone(await handlers[channel]({}, ...structuredClone(args))) },
    contextBridge: { exposeInMainWorld: (name, exposed) => { api = exposed } },
  }
  for (const file of ['main.js', 'preload.js']) {
    new Function('require', '__dirname', readFileSync(new URL(file, root), 'utf8'))(name => name === 'electron' ? electron : require(name), userData)
  }
  return api
}

test('The desktop app keeps the campaign progression and the language', async () => {
  const userData = mkdtempSync(join(tmpdir(), 'pixel-fortress-'))
  const file = join(userData, 'settings.json')
  const language = getLanguage()
  const page = {}
  const replaced = { window: page, fetch: async (path) => ({ ok: true, json: async () => JSON.parse(readFileSync(new URL(path, root), 'utf8')) }) }
  const previous = Object.keys(replaced).map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)])
  for (const [name, value] of Object.entries(replaced)) Object.defineProperty(globalThis, name, { value, configurable: true, writable: true })

  /** What is in memory, without saving it */
  const forget = async () => {
    page.electronAPI = { saveSettings: async () => true }
    getGameStats().levelsCompleted.length = 0
    await setLanguage(language)
  }

  try {
    writeFileSync(file, '"gameStats"') // As written by the versions before 0.0.6
    page.electronAPI = openApp(userData)
    await loadGameStats()
    assertDeepEqual(getGameStats().levelsCompleted, [], 'At first:')

    await setLanguage('de')
    recordLevelComplete('01_tutorial')
    saveGameStats()
    await setLanguage('es')
    assertDeepEqual(Object.keys(JSON.parse(readFileSync(file, 'utf8'))).sort(), ['gameStats', 'language'], 'Saved together:')

    await forget()
    page.electronAPI = openApp(userData) // Next launch
    await loadGameStats()
    await init()
    assertEqual(isLevelCompleted('01_tutorial'), true, 'The level is still completed:')
    assertEqual(getLanguage(), 'es', 'The language is the last one chosen:')
  } finally {
    await forget()
    for (const [name, descriptor] of previous) descriptor ? Object.defineProperty(globalThis, name, descriptor) : delete globalThis[name]
    rmSync(userData, { recursive: true })
  }
})
