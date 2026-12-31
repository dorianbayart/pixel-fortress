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
 * Tests that the menu does not wait for the game: on a slow connection, it must be displayed first
 */

import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { DATA, MODULES, PICTURES } from 'gameFiles'
import { test, assertEqual } from './testRunner.mjs'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
const page = read('play.html')
const importMap = JSON.parse(page.match(/<script type="importmap">([\s\S]*?)<\/script>/)[1]).imports

/** The modules loaded before the menu is displayed: import() is not one of them, it is used after */
const beforeMenu = new Set()
const add = (path) => {
  for (const [, name] of read(path).matchAll(/^import\b[^'"]*['"]([^'"]+)['"]/gm)) {
    if (beforeMenu.has(name)) continue
    beforeMenu.add(name)
    add(importMap[name])
  }
}
add('js/index.mjs')

test('The menu is displayed without loading the game', () => {
  const game = ['pixijs', 'init', 'game', 'renderer', 'ui', 'unit', 'building', 'map-editor', 'demo', 'demoGame'].filter(name => beforeMenu.has(name))
  assertEqual(game.join(' '), '', 'Not needed by the menu:')
})

test('The modules of the menu are all requested at once', () => {
  const preloaded = [...page.matchAll(/<link rel="modulepreload" href="([^"]+)">/g)].map(match => `./${match[1]}`)
  assertEqual(preloaded.sort().join(' '), [...beforeMenu].map(name => importMap[name]).sort().join(' '), 'modulepreload in play.html:')
})

test('Everything the scene behind the menu needs is requested at once', () => {
  const { modules, pictures, data } = createRequire(import.meta.url)('../scripts/build-game-files.js').findFiles()
  const listed = [...MODULES, ...PICTURES, ...DATA].map(([path]) => path)
  assertEqual(listed.sort().join(' '), [...modules, ...pictures, ...data].sort().join(' '), 'Run node scripts/build-game-files.js. In js/gameFiles.mjs:')
})
