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

export { getGreyTexture, getPlayerTexture, hexToHue, recolor, turnGrey }

'use strict'

import * as PIXI from 'pixijs'

/**
 * The images of the units and buildings are drawn in cyan. Each of them is recoloured once per
 * player, then displayed like any other image: PixiJS draws them all together, which it cannot do
 * with a filter on each unit.
 */

const recoloredSources = new WeakMap() // Original image → Map(colour → recoloured image)
const recoloredTextures = new WeakMap() // Original texture → Map(colour → recoloured texture)
const GREY = 'grey' // Instead of the colour of a player, in these two maps

/**
 * Converts a 0xRRGGBB hex integer to the HSL hue of that colour (0–360°).
 * @param {number} hex - Colour as 0xRRGGBB integer (e.g. 0x00BFBF)
 * @returns {number} Hue in degrees
 */
function hexToHue(hex) {
  return getHue((hex >> 16) & 0xff, (hex >> 8) & 0xff, hex & 0xff)
}

/** Hue (0–360°) of a colour, 0 for a grey. The three values share any scale. */
function getHue(r, g, b) {
  const max = Math.max(r, g, b)
  const delta = max - Math.min(r, g, b)
  if (delta === 0) return 0

  let hue
  if (max === r) hue = ((g - b) / delta) % 6
  else if (max === g) hue = (b - r) / delta + 2
  else hue = (r - g) / delta + 4

  hue *= 60
  return hue < 0 ? hue + 360 : hue
}

/**
 * Give the pixels of a player its hue. They keep their saturation and lightness, so the shades remain.
 * They are those shown in white by the mask, and those that are cyan (hue 140–210°).
 * @param {Uint8ClampedArray} pixels - RGBA values of the image, changed in place
 * @param {Uint8ClampedArray} mask - RGBA values of its mask, of the same size
 * @param {number} hue - Hue of the player (0–360°)
 */
function recolor(pixels, mask, hue) {
  // How much of the strongest component each of red, green and blue gets with this hue (0 to 1)
  const sector = hue / 60
  const share = [sector, sector + 4, sector + 2].map(position => Math.min(1, Math.max(0, Math.abs(position % 6 - 3) - 1)))

  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i + 3] < 3) continue // Transparent
    const max = Math.max(pixels[i], pixels[i + 1], pixels[i + 2])
    const min = Math.min(pixels[i], pixels[i + 1], pixels[i + 2])
    if (max === min) continue // Grey: it has no hue to change

    if (mask[i] < 128) {
      const lightness = (max + min) / 510
      const saturation = (max - min) / 255 / (1 - Math.abs(2 * lightness - 1))
      const ownHue = getHue(pixels[i], pixels[i + 1], pixels[i + 2])
      if (saturation <= 0.15 || ownHue < 140 || ownHue > 210) continue
    }

    // Same strongest and weakest components: same saturation and lightness
    for (let c = 0; c < 3; c++) pixels[i + c] = min + (max - min) * share[c]
  }
}

/**
 * Take the colours of an image away
 * @param {Uint8ClampedArray} pixels - RGBA values of the image, changed in place
 */
function turnGrey(pixels) {
  for (let i = 0; i < pixels.length; i += 4) {
    pixels[i] = pixels[i + 1] = pixels[i + 2] = 0.3 * pixels[i] + 0.59 * pixels[i + 1] + 0.11 * pixels[i + 2]
  }
}

/** RGBA values of an image, on a canvas that can be drawn on */
function readPixels(source) {
  const canvas = document.createElement('canvas')
  canvas.width = source.pixelWidth
  canvas.height = source.pixelHeight
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  ctx.drawImage(source.resource, 0, 0)
  return { canvas, ctx, image: ctx.getImageData(0, 0, canvas.width, canvas.height) }
}

function createPlayerSource(source, maskSource, color) {
  const { canvas, ctx, image } = readPixels(source)
  recolor(image.data, readPixels(maskSource).image.data, hexToHue(color))
  ctx.putImageData(image, 0, 0)
  return new PIXI.ImageSource({ resource: canvas, scaleMode: source.scaleMode })
}

function createGreySource(source) {
  const { canvas, ctx, image } = readPixels(source)
  turnGrey(image.data)
  ctx.putImageData(image, 0, 0)
  return new PIXI.ImageSource({ resource: canvas, scaleMode: source.scaleMode })
}

/** Value of `cache` for this image and this colour, created the first time */
function getOrCreate(cache, key, color, create) {
  if (!cache.has(key)) cache.set(key, new Map())
  const byColor = cache.get(key)
  if (!byColor.has(color)) byColor.set(color, create())
  return byColor.get(color)
}

/**
 * Get a sprite in the colour of a player
 * @param {PIXI.Texture} texture - The sprite, as it was drawn
 * @param {PIXI.Texture} maskTexture - Mask of the whole image the sprite comes from
 * @param {number} color - Colour of the player (0xRRGGBB)
 * @returns {PIXI.Texture}
 */
function getPlayerTexture(texture, maskTexture, color) {
  return getOrCreate(recoloredTextures, texture, color, () => new PIXI.Texture({
    source: getOrCreate(recoloredSources, texture.source, color, () => createPlayerSource(texture.source, maskTexture.source, color)),
    frame: texture.frame
  }))
}

/** Get a sprite in shades of grey */
function getGreyTexture(texture) {
  return getOrCreate(recoloredTextures, texture, GREY, () => new PIXI.Texture({
    source: getOrCreate(recoloredSources, texture.source, GREY, () => createGreySource(texture.source)),
    frame: texture.frame
  }))
}
