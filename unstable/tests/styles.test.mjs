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
 * Tests for the stylesheets of the game: the zoom of the browser must enlarge everything alike
 */

import { readFileSync } from 'node:fs'
import CONSTANTS from 'constants'
import { test, assertEqual } from './testRunner.mjs'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('The bottom bar and the map change size under the same condition', () => {
  const heights = { 'css/game-ui.css': /#game-bottom-bar \{\s*height: (\d+)px/, 'css/menu.css': /#canvas \{\s*height: calc\(100dvh - 32px - (\d+)px\)/ }
  for (const [path, height] of Object.entries(heights)) {
    const [, block] = read(path).split(`@media ${CONSTANTS.UI.MOBILE_QUERY} {`)
    assertEqual(Number(block?.match(height)?.[1]), CONSTANTS.UI.BOTTOM_BAR_HEIGHT_MOBILE, `${path} should follow MOBILE_QUERY.`)
  }
})

test('No text size depends on the height of the screen alone: the zoom would not change it', () => {
  for (const path of ['css/menu.css', 'css/modal.css', 'css/skirmish.css', 'css/game-ui.css']) {
    const sizes = read(path).match(/font-size:[^;]*vh[^;]*;/g) ?? []
    assertEqual(sizes.filter(size => !/calc\([^)]*px \+/.test(size)).join(' '), '', `${path}:`)
  }
})

test('Nothing stays highlighted after a tap in the game: a touch screen keeps the hover style of the last button', () => {
  const css = read('css/game-ui.css').replace(/@media \(hover: hover\) \{\n(?:  .*\n)+\}/g, '')
  assertEqual((css.match(/.*:hover.*/g) ?? []).join(' '), '', 'Out of @media (hover: hover):')
})
