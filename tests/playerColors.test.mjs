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
 * Tests for playerColors.mjs: the colours of a player on its units and buildings
 */

import { readFileSync } from 'node:fs'
import { test, assertDeepEqual, assertEqual } from './testRunner.mjs'
import { hexToHue, recolor, turnGrey } from 'playerColors'

const approxEqual = (a, b, epsilon = 1) => Math.abs(a - b) < epsilon

// Pure red: hue = 0°
test('hexToHue returns 0 for pure red', () => {
  const hue = hexToHue(0xff0000)
  assertEqual(approxEqual(hue, 0, 1) || approxEqual(hue, 360, 1), true, `Expected ~0°, got ${hue}`)
})

// Pure green: hue = 120°
test('hexToHue returns 120 for pure green', () => {
  const hue = hexToHue(0x00ff00)
  assertEqual(approxEqual(hue, 120, 1), true, `Expected ~120°, got ${hue}`)
})

// Pure blue: hue = 240°
test('hexToHue returns 240 for pure blue', () => {
  const hue = hexToHue(0x0000ff)
  assertEqual(approxEqual(hue, 240, 1), true, `Expected ~240°, got ${hue}`)
})

// Cyan (0x00FFFF): hue = 180°
test('hexToHue returns 180 for cyan', () => {
  const hue = hexToHue(0x00ffff)
  assertEqual(approxEqual(hue, 180, 1), true, `Expected ~180°, got ${hue}`)
})

// Yellow (0xFFFF00): hue = 60°
test('hexToHue returns 60 for yellow', () => {
  const hue = hexToHue(0xffff00)
  assertEqual(approxEqual(hue, 60, 1), true, `Expected ~60°, got ${hue}`)
})

// Magenta (0xFF00FF): hue = 300°
test('hexToHue returns 300 for magenta', () => {
  const hue = hexToHue(0xff00ff)
  assertEqual(approxEqual(hue, 300, 1), true, `Expected ~300°, got ${hue}`)
})

// Pure white: all channels equal → delta = 0 → hue = 0 (achromatic)
test('hexToHue returns 0 for white (achromatic)', () => {
  const hue = hexToHue(0xffffff)
  assertEqual(hue, 0, 'White has no hue, should return 0')
})

// Player cyan default (0x00BFBF): should be near 180°
test('hexToHue returns ~180 for player cyan 0x00BFBF', () => {
  const hue = hexToHue(0x00bfbf)
  assertEqual(approxEqual(hue, 180, 2), true, `Expected ~180°, got ${hue}`)
})

// Player red default (0xCC2222): should be near 0° (red hue)
test('hexToHue returns ~0 for player red 0xCC2222', () => {
  const hue = hexToHue(0xcc2222)
  assertEqual(approxEqual(hue, 0, 5) || approxEqual(hue, 360, 5), true, `Expected ~0°, got ${hue}`)
})

// Result is always in [0, 360)
test('hexToHue result is always in [0, 360)', () => {
  const colors = [0xff0000, 0x00ff00, 0x0000ff, 0xffa500, 0x8822cc, 0x22aa22]
  colors.forEach(hex => {
    const hue = hexToHue(hex)
    assertEqual(hue >= 0 && hue < 360, true, `Hue ${hue} out of range for 0x${hex.toString(16)}`)
  })
})

const WHITE = [255, 255, 255, 255]
const BLACK = [0, 0, 0, 255]

/** Recolour a single pixel */
function recolorPixel(pixel, mask, hue) {
  const pixels = Uint8ClampedArray.from(pixel)
  recolor(pixels, Uint8ClampedArray.from(mask), hue)
  return [...pixels]
}

test('A pixel of the mask takes the hue of the player, and keeps its shade', () => {
  const cyan = [0, 180, 200, 255] // Lightest and darkest components: 200 and 0
  assertDeepEqual(recolorPixel(cyan, WHITE, 0), [200, 0, 0, 255], 'Red:')
  assertDeepEqual(recolorPixel(cyan, WHITE, 60), [200, 200, 0, 255], 'Yellow:')
  assertDeepEqual(recolorPixel(cyan, WHITE, 120), [0, 200, 0, 255], 'Green:')
  assertDeepEqual(recolorPixel(cyan, WHITE, 240), [0, 0, 200, 255], 'Blue:')
  assertDeepEqual(recolorPixel(cyan, WHITE, 300), [200, 0, 200, 255], 'Magenta:')
  assertDeepEqual(recolorPixel([60, 100, 100, 255], WHITE, 0), [100, 60, 60, 255], 'A pale pixel stays pale:')
})

test('Only the colours of the player change', () => {
  assertDeepEqual(recolorPixel([0, 180, 200, 255], BLACK, 0), [200, 0, 0, 255], 'Cyan is a colour of the player, even outside of the mask:')
  assertDeepEqual(recolorPixel([120, 80, 40, 255], BLACK, 0), [120, 80, 40, 255], 'Leather:')
  assertDeepEqual(recolorPixel([110, 120, 120, 255], BLACK, 0), [110, 120, 120, 255], 'Steel, hardly blue:')
  assertDeepEqual(recolorPixel([90, 90, 90, 255], WHITE, 0), [90, 90, 90, 255], 'Grey:')
  assertDeepEqual(recolorPixel([0, 180, 200, 0], WHITE, 0), [0, 180, 200, 0], 'Transparent:')
})

// A pixel of the image and the one that tells whether to recolour it are at the same place
test('Each mask has the size of its image', () => {
  const root = new URL('../', import.meta.url)
  const sizeOf = (path) => {
    const png = readFileSync(new URL(path, root))
    return `${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`
  }
  const units = Object.values(JSON.parse(readFileSync(new URL('assets/unitsSpritesDescription.json', root), 'utf8')))
  const images = [['assets/punyworld-overworld-tileset.png', 'assets/punyworld-overworld-tileset-Mask.png'], ...units.filter(unit => unit.mask).map(unit => [unit.relativeToRoot, unit.mask])]
  images.forEach(([image, mask]) => assertEqual(sizeOf(mask), sizeOf(image), `${mask}:`))

  // Every frame is inside its image, even those of the riders, who are taller
  for (const { relativeToRoot, height = 32, static: still, walk, attack, death, flee } of units) {
    const [imageWidth, imageHeight] = sizeOf(relativeToRoot).split('x').map(Number)
    const frames = [still, walk, attack, death, flee].filter(Boolean).flatMap(Object.values).flatMap(Object.values)
    assertEqual(frames.every(({ x, y }) => (x + 1) * 32 <= imageWidth && (y + 1) * height <= imageHeight), true, `Frames of ${relativeToRoot}:`)
  }
})

test('An image in shades of grey keeps its lightness', () => {
  const pixels = new Uint8ClampedArray([200, 0, 0, 255, 90, 90, 90, 255, 0, 0, 0, 0])
  turnGrey(pixels)
  assertDeepEqual([...pixels], [60, 60, 60, 255, 90, 90, 90, 255, 0, 0, 0, 0], 'Red, grey and transparent:')
})
