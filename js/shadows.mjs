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

export { ShadowKind, addShadow, drawShadows }

'use strict'

import { getDaylight } from 'daylight'
import { getTileSize } from 'dimensions'
import * as PIXI from 'pixijs'
import { containers } from 'renderer'
import { getGameTime } from 'simulation'
import gameState from 'state'
import { ViewPicture } from 'viewPicture'

/**
 * Shadows of the units, the buildings, the trees, the rocks and the gold on the ground. They are all drawn in black on one picture,
 * which is transparent as a whole: two shadows that cross are not darker.
 * The shape of each one is made pixel by pixel, on a sheet drawn again when the sun has moved enough.
 */

const COLOR = 0x101820
const CELL_WIDTH = 72
const CELL_HEIGHT = 56
const COLUMNS = 8
const ROWS = 8
const STEP = 1 / 16 // The sheet is drawn again when the top of something 16 pixels high moves by a pixel

// depth: thickness of the object, seen from above. stain: size of the shadow right under it, `stainRise` pixels above
// its foot (trees and rocks have theirs in their image). 'outline': the shape of the object itself, one pixel lower.
// farther: from this column (from the middle), what the image shows lies this many pixels farther on the ground, not higher
const ShadowKind = {
  UNIT: { depth: 3, stain: [10, 4], stainRise: 0 },
  TREE: { depth: 3, stain: null },
  ROCK: { depth: 3, stain: null },
  GOLD: { depth: 2, stain: 'outline', stainRise: -1, farther: [1, 2] }, // Two nuggets side by side
  BUILDING: { depth: 7, stain: [18, 5], stainRise: 1.5 }
}

const MIN_OPACITY = 0.16 // At sunrise and sunset, only the stains remain: the shadows change side
const LENGTH = 0.34 // Of the shadow of something 1 pixel high, up

const shadows = new Map() // Sprite → { image, foot, kind, shadow, stain }
const cells = new Map() // Key of an image → { index, texture, rows }
let picture = null
let sheet = null // { ctx, source, lean }: the shapes, and the position of the sun they are drawn for

/**
 * Give a shadow to a sprite. It follows it, and disappears with it.
 * @param {PIXI.Sprite} sprite
 * @param {Object} kind - One of ShadowKind
 * @param {number} foot - Row of its image that touches the ground
 * @param {PIXI.Texture} image - Image that gives the shape of the shadow
 */
function addShadow(sprite, kind, foot, image = sprite.texture) {
  shadows.set(sprite, { image, foot, kind, shadow: null, stain: null })
}

/** The opaque pixels of an image, from its foot to its top: a list of rows of [left, right, farther] from its middle */
function readRows({ image, foot, kind }) {
  if (kind === ShadowKind.UNIT) { // The same body for all of them, whatever they do: it does not flicker when they walk
    return [3, 3, 4, 4, 4, 4, 4, 5, 5, 5, 4, 4, 3, 2].map(half => [[-half, half]])
  }
  const { x, y, width } = image.frame
  const canvas = Object.assign(document.createElement('canvas'), { width, height: foot })
  const ctx = canvas.getContext('2d')
  ctx.drawImage(image.source.resource, x, y, width, foot, 0, 0, width, foot)
  const { data } = ctx.getImageData(0, 0, width, foot)
  const rows = Array.from({ length: foot }, () => [])
  const [fartherFrom, distance] = kind.farther ?? [Infinity, 0]
  for (let row = foot - 1; row >= 0; row--) {
    for (let column = 0; column < width; column++) {
      if (data[(row * width + column) * 4 + 3] < 128) continue // The stain at the foot of the trees is lighter
      const x = column - width / 2
      const farther = x >= fartherFrom ? distance : 0
      const runs = rows[Math.max(0, foot - 1 - row - farther)]
      const last = runs.at(-1)
      if (last?.[1] === x && last[2] === farther) last[1]++
      else runs.push([x, x + 1, farther])
    }
  }
  return rows
}

/** Draw the shape of a shadow in its cell. The point under the object is in the middle. */
function drawShape({ index, rows, kind }) {
  const { ctx } = sheet
  const left = index % COLUMNS * CELL_WIDTH, top = Math.floor(index / COLUMNS) * CELL_HEIGHT
  ctx.clearRect(left, top, CELL_WIDTH, CELL_HEIGHT)
  ctx.fillStyle = '#fff'
  rows.forEach((runs, height) => {
    const x = left + CELL_WIDTH / 2 + Math.round(sheet.lean * height)
    const y = top + CELL_HEIGHT / 2 - Math.round(LENGTH * height) - kind.depth
    for (const [start, end, farther = 0] of runs) ctx.fillRect(x + start, y - farther, end - start, kind.depth)
  })
}

/** The cell of the sheet with the shadow of an image, created the first time */
function getCell(cast) {
  const { x, y } = cast.image.frame
  const key = cast.kind === ShadowKind.UNIT ? 'unit' : `${x},${y}` // The same shape for all the players
  if (!cells.has(key)) {
    const index = cells.size
    const frame = new PIXI.Rectangle(index % COLUMNS * CELL_WIDTH, Math.floor(index / COLUMNS) * CELL_HEIGHT, CELL_WIDTH, CELL_HEIGHT)
    const cell = { index, kind: cast.kind, rows: readRows(cast), texture: new PIXI.Texture({ source: sheet.source, frame }) }
    cells.set(key, cell)
    drawShape(cell)
    sheet.source.update()
  }
  return cells.get(key)
}

function createSheet(lean) {
  const canvas = Object.assign(document.createElement('canvas'), { width: COLUMNS * CELL_WIDTH, height: ROWS * CELL_HEIGHT })
  sheet = { ctx: canvas.getContext('2d'), source: new PIXI.ImageSource({ resource: canvas, scaleMode: 'nearest' }), lean }
}

/** The dark stain under an object, which is there at any hour */
const stainTextures = new Map()
function createStain({ stain: size }, rows) {
  const isOutline = size === 'outline'
  const [width, height] = isOutline ? [getTileSize(), rows.length] : size
  const key = isOutline ? size : `${width}x${height}`
  if (!stainTextures.has(key)) {
    const canvas = Object.assign(document.createElement('canvas'), { width, height })
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = '#fff'
    if (isOutline) {
      rows.forEach((runs, row) => {
        for (const [start, end, farther] of runs) ctx.fillRect(width / 2 + start, height - 1 - row - farther, end - start, 1)
      })
    } else {
      ctx.fillRect(0, 1, width, height - 2)
      ctx.fillRect(1, 0, width - 2, height)
    }
    const texture = PIXI.Texture.from(canvas)
    if (isOutline) texture.source.scaleMode = 'nearest' // It never moves: as sharp as the object
    stainTextures.set(key, texture)
  }
  const stain = new PIXI.Sprite(stainTextures.get(key))
  stain.anchor.set(0.5, isOutline ? 1 : 0.5)
  stain.alpha = 0.6
  return stain
}

/** Draw the shadows of what is displayed. Call once per frame, after everything else is in its place. */
function drawShadows() {
  const isShown = gameState.settings.lightEffects
  if (picture && (!isShown || !picture.isUsable(containers.ground))) {
    picture.destroy()
    picture = null
    for (const cast of shadows.values()) cast.shadow = cast.stain = null
  }
  forgetRemoved()
  if (!isShown) return
  if (!picture) {
    picture = new ViewPicture(containers.ground)
    picture.sprite.tint = COLOR
  }

  const { lean, opacity } = getDaylight(getGameTime()).shadow
  picture.sprite.alpha = Math.max(MIN_OPACITY, opacity)
  if (!sheet) createSheet(lean)
  if (Math.abs(sheet.lean - lean) >= STEP) {
    sheet.lean = lean
    cells.forEach(drawShape)
    sheet.source.update()
  }

  for (const [sprite, cast] of shadows) {
    if (!cast.shadow) {
      if (!sprite.visible) continue
      const { texture, rows } = getCell(cast)
      cast.shadow = picture.world.addChild(new PIXI.Sprite(texture))
      cast.shadow.anchor.set(0.5)
      if (cast.kind.stain) cast.stain = picture.world.addChild(createStain(cast.kind, rows))
    }
    const { shadow, stain } = cast
    const isCast = sprite.visible && !(cast.kind === ShadowKind.UNIT && isSwimming(sprite, cast.foot))
    shadow.visible = isCast
    if (stain) stain.visible = isCast
    if (!isCast) continue

    // A building may become another one, higher
    if (cast.kind === ShadowKind.BUILDING && cast.image !== sprite.texture) {
      cast.image = sprite.texture
      cast.foot = sprite.texture.height
      shadow.texture = getCell(cast).texture
    }
    shadow.alpha = Math.min(1, opacity / MIN_OPACITY)
    // Not rounded: it would shake under a unit that walks
    shadow.position.set(sprite.x + sprite.texture.width / 2, sprite.y + cast.foot)
    stain?.position.set(shadow.x, shadow.y - cast.kind.stainRise)
    if (stain && cast.kind === ShadowKind.BUILDING) stain.scale.x = (sprite.texture.width + 2) / (getTileSize() + 2) // 1 pixel on each side
  }
  picture.render()
}

/** A unit in the water has no shadow on the ground */
function isSwimming(sprite, foot) {
  const SPRITE_SIZE = getTileSize()
  const tile = gameState.map[Math.floor((sprite.x + sprite.texture.width / 2) / SPRITE_SIZE)]?.[Math.floor((sprite.y + foot - 2) / SPRITE_SIZE)]
  return tile?.type === 'WATER'
}

/** Forget the sprites that are no longer displayed */
function forgetRemoved() {
  for (const [sprite, { shadow, stain }] of shadows) {
    if (!sprite.destroyed && sprite.parent) continue
    for (const drawn of [shadow, stain]) if (drawn && !drawn.destroyed) drawn.destroy()
    shadows.delete(sprite)
  }
}
