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

export { MarkType, addMark, clearMarks, drawMarks, followSteps }

'use strict'

import CONSTANTS from 'constants'
import { getTileSize } from 'dimensions'
import * as PIXI from 'pixijs'
import { containers } from 'renderer'
import { getGameTime } from 'simulation'
import { sprites } from 'sprites'
import gameState from 'state'
import { isPositionVisible } from 'visibility'
import { wearGround } from 'wear'

/**
 * What stays on the ground for a while: footprints, burns, snow, arrows, rubble.
 * Like everything hidden by the fog, a mark does not change until the player sees its place again.
 */

const MarkType = { STEP_GRASS: 'step_grass', STEP_SAND: 'step_sand', BURN: 'burn', SNOW: 'snow', RUBBLE: 'rubble', ARROW: 'arrow' }

// Times of game (ms). A mark fades during the last part of its life, `fade`
const MARKS = {
  [MarkType.STEP_GRASS]: { duration: 7000, fade: 4000, opacity: 0.5 },
  [MarkType.STEP_SAND]: { duration: 16000, fade: 9000, opacity: 0.6 },
  [MarkType.BURN]: { duration: 22000, fade: 9000, opacity: 0.75 },
  [MarkType.SNOW]: { duration: 9000, fade: 5000, opacity: 0.85 },
  [MarkType.RUBBLE]: { duration: 45000, fade: 12000, opacity: 1 },
  [MarkType.ARROW]: { duration: 12000, fade: 2500, opacity: 1 }
}
const STEP_COLORS = { [MarkType.STEP_GRASS]: 0x55762A, [MarkType.STEP_SAND]: 0x8F7A34 }
const STEP_LENGTH = 5 // Pixels between two footprints
const MAX_MARKS = 3000
const FADE_STEPS = 8 // A mark that fades changes this many times, not at each frame

const marks = new Set() // { type, x, y, rotation, start, sprite }
const walks = new WeakMap() // Unit → { x, y, isLeft }: its last footprint

// Drawn by hand, in rows: one letter per pixel
const RUBBLE_COLORS = { d: '#3b3a34', s: '#77766a', l: '#a5a493', w: '#6a4a26', b: '#8f6a35' }
const RUBBLE = [
  '....d.......d...',
  '..dssd...w.dld..',
  '.dsllsd.wb.dssd.',
  '.dssssdwb...dd..',
  '..dddd.b..d.....',
  '.w....ddddssd...',
  '.bw..dsllssssd..',
  '..bw.dssssddd.w.',
  'dd..wwddddd..wb.',
  'dsd..bbw...dwb..',
  '.dd....bbdssd...',
  '.....dd...dd....'
]
let pictures = null

const createCanvas = (width, height) => Object.assign(document.createElement('canvas'), { width, height })

/** A stain with a ragged edge, darker or lighter in the middle */
function drawStain(ctx, left, size, colors) {
  const bumps = Array.from({ length: 3 }, (_, i) => ({ waves: 2 + i, phase: Math.random() * 7, height: 0.16 / (i + 1) }))
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x - size / 2 + 0.5) / (size / 2), dy = (y - size / 2 + 0.5) / (size / 2 * 0.72)
      const angle = Math.atan2(dy, dx)
      const edge = 0.72 + bumps.reduce((sum, { waves, phase, height }) => sum + height * Math.sin(angle * waves + phase), 0)
      const depth = 1 - Math.sqrt(dx * dx + dy * dy) / edge + (Math.random() - 0.5) * 0.3
      if (depth <= 0) continue
      ctx.fillStyle = colors[Math.min(colors.length - 1, Math.floor(depth * colors.length))]
      ctx.fillRect(left + x, y, 1, 1)
    }
  }
}

/** All the marks are on the same picture: PixiJS draws them all together */
function createPictures() {
  const VARIANTS = 4, SIZE = 20
  const canvas = createCanvas(VARIANTS * SIZE, SIZE * 3)
  const ctx = canvas.getContext('2d')
  const source = new PIXI.ImageSource({ resource: canvas, scaleMode: 'nearest' })
  const cut = (x, y, width, height) => new PIXI.Texture({ source, frame: new PIXI.Rectangle(x, y, width, height) })
  const stains = (row, colors) => Array.from({ length: VARIANTS }, (_, i) => {
    ctx.save()
    ctx.translate(0, row * SIZE)
    drawStain(ctx, i * SIZE, SIZE, colors)
    ctx.restore()
    return cut(i * SIZE, row * SIZE, SIZE, SIZE)
  })
  const burn = stains(0, ['rgba(74,62,34,.45)', 'rgba(56,44,28,.75)', 'rgba(38,31,24,.9)', 'rgba(25,22,20,1)'])
  const snow = stains(1, ['rgba(200,225,240,.6)', 'rgba(225,240,250,.85)', 'rgba(255,255,255,1)'])
  RUBBLE.forEach((line, y) => [...line].forEach((letter, x) => {
    if (letter === '.') return
    ctx.fillStyle = RUBBLE_COLORS[letter]
    ctx.fillRect(x, 2 * SIZE + y, 1, 1)
  }))
  ctx.fillStyle = '#fff'
  ctx.fillRect(18, 2 * SIZE, 2, 2)
  const step = [cut(18, 2 * SIZE, 1, 2), cut(18, 2 * SIZE, 2, 1)] // Walking up or down, or sideways
  source.update()
  return {
    [MarkType.STEP_GRASS]: step, [MarkType.STEP_SAND]: step, [MarkType.BURN]: burn, [MarkType.SNOW]: snow,
    [MarkType.RUBBLE]: [cut(0, 2 * SIZE, 16, RUBBLE.length)], [MarkType.ARROW]: [cutArrow()]
  }
}

/** An arrow in the ground: only its back half is visible */
function cutArrow() {
  const { source, frame } = sprites.tile_20_41
  return new PIXI.Texture({ source, frame: new PIXI.Rectangle(frame.x, frame.y, frame.width / 2, frame.height) })
}

/** Call before a new game: its clock starts again from zero */
function clearMarks() {
  for (const mark of marks) remove(mark)
}

function remove(mark) {
  if (mark.sprite && !mark.sprite.destroyed) mark.sprite.destroy() // Also removes it from its container
  marks.delete(mark)
}

const isSeen = ({ x, y }) => isPositionVisible(Math.floor(x / getTileSize()), Math.floor(y / getTileSize()))

/**
 * Leave a mark on the ground, if the player sees the place
 * @param {string} type - One of MarkType
 * @param {Object} options
 * @param {number} options.x - Position of its center, in pixels
 * @param {number} options.y
 * @param {number} options.variant - Which of its pictures, at random by default
 * @param {number} options.rotation
 */
function addMark(type, { x, y, variant, rotation = 0 }) {
  if (!gameState.settings.extraParticles || !isSeen({ x, y })) return
  pictures ??= createPictures()
  const textures = pictures[type]
  marks.add({ type, x, y, rotation, texture: textures[variant ?? Math.floor(Math.random() * textures.length)], start: getGameTime(), sprite: null })
  if (marks.size > MAX_MARKS) remove(marks.values().next().value) // The oldest
}

/** Footprints of a unit, left foot then right foot. Call after each tick when it walks. */
function followSteps(unit) {
  const { x, y, directionX, directionY } = unit
  const walk = walks.get(unit)
  if (walk && (x - walk.x) ** 2 + (y - walk.y) ** 2 < STEP_LENGTH ** 2) return
  walks.set(unit, { x, y, isLeft: !walk?.isLeft })

  const TILE = getTileSize()
  const side = walk?.isLeft ? 1.5 : -1.5
  const footX = x + TILE / 2 - directionY * side
  const footY = y + TILE - 3 + directionX * side
  const tile = gameState.map[Math.floor(footX / TILE)]?.[Math.floor(footY / TILE)]
  const { GRASS, SAND } = CONSTANTS.TERRAIN.TYPES
  if (tile?.type !== GRASS.type && tile?.type !== SAND.type) return
  if (!isSeen({ x: footX, y: footY })) return
  const isGrass = tile.type === GRASS.type
  addMark(isGrass ? MarkType.STEP_GRASS : MarkType.STEP_SAND, { x: footX, y: footY, variant: Math.abs(directionX) > Math.abs(directionY) ? 1 : 0 })
  if (isGrass && gameState.settings.extraParticles) wearGround(footX, footY)
}

/** Draw the marks, and remove the old ones. Call once per frame. */
function drawMarks() {
  const time = getGameTime()
  for (const mark of marks) {
    const { type, x, y, texture, rotation, start } = mark
    // The containers are emptied or replaced for a new game or a new renderer
    const isNew = !mark.sprite || mark.sprite.destroyed || mark.sprite.parent !== containers.marks
    const age = time - start
    const { duration, fade, opacity } = MARKS[type]
    if (!isNew && age < duration - fade) continue
    if (!isNew && !isSeen(mark)) continue
    if (age >= duration) {
      remove(mark)
      continue
    }
    if (isNew) {
      const sprite = mark.sprite = containers.marks.addChild(new PIXI.Sprite(texture))
      sprite.anchor.set(0.5)
      sprite.rotation = rotation
      sprite.tint = STEP_COLORS[type] ?? 0xFFFFFF
      sprite.position.set(Math.round(x - texture.width / 2) + texture.width / 2, Math.round(y - texture.height / 2) + texture.height / 2)
    }
    const alpha = opacity * Math.ceil(Math.min(1, (duration - age) / fade) * FADE_STEPS) / FADE_STEPS
    if (mark.sprite.alpha !== alpha) mark.sprite.alpha = alpha
  }
}
