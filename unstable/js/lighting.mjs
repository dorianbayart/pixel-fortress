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

export { addFlash, clearFlashes, drawLighting }

'use strict'

import { getDaylight } from 'daylight'
import { getMapDimensions, getTileSize } from 'dimensions'
import { getBuildingEffect } from 'effects'
import { ParticleEffect } from 'particles'
import * as PIXI from 'pixijs'
import { getProjectiles } from 'projectile'
import { containers } from 'renderer'
import { getGameTime } from 'simulation'
import gameState from 'state'
import { ViewPicture } from 'viewPicture'
import { isPositionVisible } from 'visibility'
import { getWindOffset } from 'wind'

/**
 * Light of the day, shadows of the clouds, and what gives light: fires, fireballs, windows at night.
 * The light is a picture by which the colours of the game are multiplied. Bright things also have a halo,
 * added over them: it is the only thing visible by day.
 */

const CLOUD_SIZE = 256 // Side of the picture of the clouds
const CLOUD_SCALE = 4 // Pixels of the game for each of its pixels: it repeats every 64 tiles
const CLOUD_OPACITY = 0.24
const MENU_CLOUD_OPACITY = 0.1 // A single cloud may cover the whole screen of a phone
const LIGHT_SIZE = 64

const FIRE_COLOR = 0xFF7A28
const WINDOW_COLOR = 0xFFB454
const PROJECTILE_LIGHTS = {
  fireball: { color: 0xFF8A38, radius: 2.6, halo: 0.16 },
  snowball: { color: 0x90D0FF, radius: 2, halo: 0.12 }
}

let picture = null
let clouds = null
let cloudTexture = null
let lightTexture = null
const flashes = new Set() // { x, y, color, radius, halo, start, duration }

/** Light of an explosion, which fades. Position in pixels, radius in tiles. */
function addFlash({ x, y, color, radius, halo, duration }) {
  flashes.add({ x, y, color, radius, halo, duration, start: getGameTime() })
}

/** Call before a new game: its clock starts again from zero */
const clearFlashes = () => flashes.clear()

/** Smooth random values that repeat every `period`, between 0 and 1 */
function createNoise(period) {
  const values = Float32Array.from({ length: period * period }, Math.random)
  const at = (x, y) => values[(y % period) * period + x % period]
  const smooth = (t) => t * t * (3 - 2 * t)
  return (x, y) => {
    const left = Math.floor(x), top = Math.floor(y)
    const tx = smooth(x - left), ty = smooth(y - top)
    const above = at(left, top) * (1 - tx) + at(left + 1, top) * tx
    const below = at(left, top + 1) * (1 - tx) + at(left + 1, top + 1) * tx
    return above * (1 - ty) + below * ty
  }
}

function createTexture(size, getOpacity, scaleMode) {
  const resource = new Uint8Array(size * size * 4)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const value = Math.round(getOpacity(x, y) * 255)
      resource.fill(value, (y * size + x) * 4, (y * size + x) * 4 + 4) // White, and already multiplied by its opacity
    }
  }
  const source = new PIXI.BufferImageSource({
    resource, width: size, height: size, format: 'rgba8unorm', alphaMode: 'premultiplied-alpha', scaleMode, addressMode: 'repeat'
  })
  return new PIXI.Texture({ source })
}

function createCloudTexture() {
  const octaves = [[4, 0.55], [8, 0.27], [16, 0.13], [32, 0.05]].map(([period, weight]) => ({ period, weight, noise: createNoise(period) }))
  return createTexture(CLOUD_SIZE, (x, y) => {
    const value = octaves.reduce((sum, { period, weight, noise }) => sum + weight * noise(x * period / CLOUD_SIZE, y * period / CLOUD_SIZE), 0)
    return Math.min(1, Math.max(0, (value - 0.52) / 0.09))
  }, 'linear')
}

/** A disc of light, in a few rings like the rest of the pictures of the game */
function createLightTexture() {
  const center = (LIGHT_SIZE - 1) / 2
  return createTexture(LIGHT_SIZE, (x, y) => {
    const distance = Math.sqrt((x - center) ** 2 + (y - center) ** 2) / center
    return Math.max(0, 1 - distance) ** 1.4
  }, 'linear')
}

/** Everything that gives light and that the player sees. Radius in tiles, `glow` and `halo` from 0 to 1. */
function* getLights(night) {
  const SPRITE_SIZE = getTileSize()
  const time = getGameTime()
  const flicker = (seed) => 1 + 0.07 * Math.sin(time / 90 + seed * 7) + 0.05 * Math.sin(time / 37 + seed * 13)

  for (const player of gameState.players) {
    for (const building of player.getBuildings()) {
      const { x, y, uid, isInitialTent } = building
      if (!isPositionVisible(x, y)) continue
      const place = (dx, dy) => ({ x: (x + dx) * SPRITE_SIZE, y: (y + dy) * SPRITE_SIZE })
      if (night > 0) yield { ...place(0.5, 0.8), color: WINDOW_COLOR, radius: 2.4, glow: 0.62 * night, halo: 0.1 * night }
      if (isInitialTent) yield { ...place(0.78, 0.8), color: FIRE_COLOR, radius: 4 * flicker(uid), glow: 0.8 * night, halo: 0.06 + 0.12 * night }
      const shown = getBuildingEffect(building)
      if (shown?.effect !== ParticleEffect.BUILDING_FIRE) continue
      for (const [dx, dy] of shown.spots) {
        yield { ...place(dx, dy), color: FIRE_COLOR, radius: 2.6 * flicker(uid + dx), glow: 0.15 + 0.6 * night, halo: 0.1 + 0.08 * night }
      }
    }
  }

  for (const { kind, x, y } of getProjectiles()) {
    const light = PROJECTILE_LIGHTS[kind]
    if (light && isPositionVisible(Math.floor(x / SPRITE_SIZE), Math.floor(y / SPRITE_SIZE))) yield { x, y, glow: 0.2 + 0.7 * night, ...light }
  }

  for (const flash of flashes) {
    const rest = 1 - (time - flash.start) / flash.duration
    if (rest <= 0) flashes.delete(flash)
    else yield { ...flash, glow: rest * (0.3 + 0.7 * night), halo: flash.halo * rest }
  }
}

/** Draw the light. Call once per frame. */
function drawLighting() {
  const isShown = gameState.settings.lightEffects
  if (picture && (!isShown || !picture.isUsable(containers.light))) {
    picture.destroy()
    picture = null
    containers.light?.removeChildren()
    containers.glow?.removeChildren()
  }
  if (!isShown) return

  if (!picture) {
    picture = new ViewPicture(containers.light, { texel: 2, scaleMode: 'linear' })
    picture.sprite.blendMode = 'multiply'
    cloudTexture ??= createCloudTexture()
    lightTexture ??= createLightTexture()
    clouds = picture.world.addChild(new PIXI.TilingSprite({ texture: cloudTexture, width: 1, height: 1 }))
    clouds.tileScale.set(CLOUD_SCALE)
    clouds.tint = 0x05070F
    picture.lights = picture.world.addChild(new PIXI.Container())
    picture.halos = containers.glow.addChildAt(new PIXI.Container(), 0)

    // Nothing to light out of the map
    const { width, height } = getMapDimensions()
    for (const lit of [picture.sprite, picture.halos]) {
      const map = lit.parent.addChild(new PIXI.Graphics().rect(0, 0, width * getTileSize(), height * getTileSize()).fill(0xFFFFFF))
      lit.mask = map
    }
  }

  const { color, night } = getDaylight(getGameTime())
  const { x, y, scale } = gameState.UI.mouse.getViewTransform()

  // The clouds cover the view, and stay in their place of the map when it moves
  const left = Math.floor(x) - 4, top = Math.floor(y) - 4
  const offset = getWindOffset()
  clouds.position.set(left, top)
  clouds.width = innerWidth / scale + 16
  clouds.height = innerHeight / scale + 16
  clouds.tilePosition.set(offset.x - left, offset.y - top)
  clouds.alpha = (gameState.isDemo ? MENU_CLOUD_OPACITY : CLOUD_OPACITY) * (1 - 0.8 * night)

  let count = 0
  for (const { x, y, color, radius, glow, halo } of getLights(night)) {
    for (const [layer, alpha] of [[picture.lights, glow], [picture.halos, halo]]) {
      let light = layer.children[count]
      if (!light) {
        light = layer.addChild(new PIXI.Sprite(lightTexture))
        light.anchor.set(0.5)
        light.blendMode = 'add'
      }
      light.visible = true
      light.position.set(x, y)
      light.width = light.height = radius * 2 * getTileSize()
      light.tint = color
      light.alpha = alpha
    }
    count++
  }
  for (const layer of [picture.lights, picture.halos]) {
    for (let i = count; i < layer.children.length; i++) layer.children[i].visible = false
  }

  picture.render([...color, 1])
}
