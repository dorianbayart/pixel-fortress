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

export { animateWater, getCurrentWaterFrame, getTileSprites, prepareTerrain, regenerateGoldTextures, showDepletedTree }

'use strict'

import CONSTANTS from 'constants'
import { getMapDimensions, getTileSize } from 'dimensions'
import { drawBack } from 'globals'
import { getSandSpriteCoordinates, getWaterSpriteCoordinates } from 'mapGeneration'
import * as PIXI from 'pixijs'
import { app, containers } from 'renderer'
import { sprites } from 'sprites'
import gameState from 'state'
import { generateTerrainBitmaps, regenerateTerrainRegion } from 'terrainBitmaps'

/**
 * The sprites of the terrain, tile by tile. The map only knows the type of each tile.
 */

const TERRAIN_TYPES = CONSTANTS.TERRAIN.TYPES

let tileSprites = [] // [x][y] → { back, sprite, waterFrames }: ground, what stands on it, water animation
let waterAnimationTimer = 0

/** Sprites of the terrain of a tile, whatever is built on it */
const getTileSprites = (x, y) => tileSprites[x][y]

/** Choose the sprites of a new map and draw its terrain. Call once the map is created. */
const prepareTerrain = async () => {
  assignSpritesOnMap()

  if (CONSTANTS.BITMAP_RENDERING.ENABLED) {
    console.log('Generating terrain bitmaps...')
    await generateTerrainBitmaps(gameState.map, app, containers)
  }
}

// Get all 4 animation frames for a water sprite
const getWaterAnimationFrames = (spriteX, spriteY) => {
  const frames = []

  // For X between 0-3: Y animation frames are at +4 intervals
  // For X between 4-11: Y animation frames are at +3 intervals
  const yIncrement = spriteX >= 0 && spriteX <= 3 ? 4 : 3

  for (let i = 0; i < 4; i++) {
    const frameY = spriteY + (i * yIncrement)
    const frameName = `tile_${spriteX}_${frameY}`
    if (sprites[frameName]) {
      frames.push(sprites[frameName])
    }
  }

  // Fallback to first frame if not all frames are available
  return frames.length === 4 ? frames : [sprites[`tile_${spriteX}_${spriteY}`]]
}

/**
 * Advance the water animation (4 frames of 300 ms), in real time, whatever the game speed
 * @param {number} delay - Time since the last frame (ms)
 */
const animateWater = (delay) => {
  waterAnimationTimer = (waterAnimationTimer + delay) % 1200
}

// Get current water animation frame index (0-3)
const getCurrentWaterFrame = () => {
  // Each frame lasts 300ms, 4 frames total
  return Math.floor(waterAnimationTimer / 300) % 4
}

/** Texture of the gold tiles: the rock of the tileset, tinted */
const createGoldTexture = () => {
  const SPRITE_SIZE = getTileSize()
  const { x, y } = TERRAIN_TYPES.GOLD.spriteRange
  const goldSprite = new PIXI.Sprite(sprites[`tile_${x[0]}_${y[0]}`])
  goldSprite.tint = 0xFFEA7D
  const texture = PIXI.RenderTexture.create({ width: SPRITE_SIZE, height: SPRITE_SIZE, scaleMode: PIXI.SCALE_MODES.NEAREST })
  app.renderer.render(goldSprite, { renderTexture: texture })
  goldSprite.destroy()
  return texture
}

/** Choose the sprites of all the tiles of a new map */
const assignSpritesOnMap = () => {
  const { width: MAP_WIDTH, height: MAP_HEIGHT } = getMapDimensions()

  gameState.goldTiles = []
  tileSprites = Array.from({ length: MAP_WIDTH }, () => Array.from({ length: MAP_HEIGHT }, () => ({})))

  for (let x = 0; x < MAP_WIDTH; x++) {
    for (let y = 0; y < MAP_HEIGHT; y++) {
      const tileSprite = tileSprites[x][y]
      const terrainType = TERRAIN_TYPES[gameState.map[x][y].type]
      const grassSpriteX = Math.floor(Math.random() * (TERRAIN_TYPES.GRASS.spriteRange.x[1] - TERRAIN_TYPES.GRASS.spriteRange.x[0] + 1)) + TERRAIN_TYPES.GRASS.spriteRange.x[0]
      const grassSpriteY = Math.floor(Math.random() * (TERRAIN_TYPES.GRASS.spriteRange.y[1] - TERRAIN_TYPES.GRASS.spriteRange.y[0] + 1)) + TERRAIN_TYPES.GRASS.spriteRange.y[0]
      let spriteX, spriteY
      switch (gameState.map[x][y].type) {
        case TERRAIN_TYPES.GRASS.type:
          tileSprite.back = sprites[`tile_${grassSpriteX}_${grassSpriteY}`]
          break
        case TERRAIN_TYPES.TREE.type:
          spriteX = Math.floor(Math.random() * 
              (terrainType.spriteRange.x[1] - terrainType.spriteRange.x[0] + 1)) + 
              terrainType.spriteRange.x[0]
          spriteY = Math.floor(Math.random() * 
              (terrainType.spriteRange.y[1] - terrainType.spriteRange.y[0] + 1)) + 
              terrainType.spriteRange.y[0]
          tileSprite.sprite = sprites[`tile_${spriteX}_${spriteY}`]
          tileSprite.back = sprites[`tile_${grassSpriteX}_${grassSpriteY}`]
          break
        case TERRAIN_TYPES.ROCK.type:
          spriteX = terrainType.spriteRange.x[0]
          spriteY = terrainType.spriteRange.y[0]
          tileSprite.sprite = sprites[`tile_${spriteX}_${spriteY}`]
          tileSprite.back = sprites[`tile_${grassSpriteX}_${grassSpriteY}`]
          break
        case TERRAIN_TYPES.GOLD.type:
          tileSprite.sprite = createGoldTexture()
          tileSprite.back = sprites[`tile_${grassSpriteX}_${grassSpriteY}`]
          gameState.goldTiles.push({ x, y })
          break

        case TERRAIN_TYPES.SAND.type:
          const { spriteX: sandSpriteX, spriteY: sandSpriteY } = getSandSpriteCoordinates(x, y, gameState.map, MAP_WIDTH, MAP_HEIGHT)
          tileSprite.back = sprites[`tile_${sandSpriteX}_${sandSpriteY}`]
          break
        case TERRAIN_TYPES.WATER.type:
          const { spriteX: waterSpriteX, spriteY: waterSpriteY } = getWaterSpriteCoordinates(x, y, gameState.map, MAP_WIDTH, MAP_HEIGHT)
          const waterFrames = getWaterAnimationFrames(waterSpriteX, waterSpriteY)
          tileSprite.waterFrames = waterFrames
          tileSprite.sprite = waterFrames[0] // Start with first frame
          break
        default:
          tileSprite.back = sprites[`tile_${grassSpriteX}_${grassSpriteY}`]
          break
      }
    }
  }
}

/**
 * Create the gold textures again after renderer recreation:
 * they are drawn by the renderer, and become invalid with it.
 */
const regenerateGoldTextures = () => {
  gameState.goldTiles.forEach(({ x, y }) => {
    tileSprites[x][y].sprite?.destroy(true)
    tileSprites[x][y].sprite = createGoldTexture()
  })
}

/** Show that a tree has no wood left */
const showDepletedTree = (x, y) => {
  const { spriteRange } = TERRAIN_TYPES.DEPLETED_TREE
  tileSprites[x][y].sprite = sprites[`tile_${spriteRange.x[0]}_${spriteRange.y[0]}`]

  if (CONSTANTS.BITMAP_RENDERING.ENABLED) regenerateTerrainRegion(x, y, 1, 1, app)
  drawBack()
}
