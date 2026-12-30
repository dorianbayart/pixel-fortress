/* Pixel Fortress - Terrain Bitmap Rendering System
 * Copyright (C) 2024-2025 Dorian Bayart
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
 * GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License
 * along with this program. If not, see <https://www.gnu.org/licenses/>.
 */

'use strict'

import * as PIXI from 'pixijs'
import CONSTANTS from 'constants'
import gameState from 'state'
import { getMapDimensions, getTileSize } from 'dimensions'
import { getGameTime } from 'simulation'
import { getTileSprites } from 'terrainSprites'
import { WEAR_CELL, clearWear, getWearTexture } from 'wear'

const TERRAIN_TYPES = CONSTANTS.TERRAIN.TYPES
const GOLD_TINT = 0xFFEA7D

/**
 * The terrain is one image of the whole map, with the first frame of the water. For the 3 other frames, only
 * the chunks of the map with some water are stored, side by side in one image per frame.
 */

const WATER_FRAMES = 4
const CHUNK_TILES = 4 // Side of a chunk, in tiles. With 16, it takes as much memory as 4 images of the whole map

let terrainMesh = null // Displays the terrain
let terrainTextures = [] // The image of the map, those of the chunks for the frames 1 to 3, and the slots

let currentDisplayFrame = 0

// Same position as a sprite of the size of the map: its corners are rounded to the pixels of the screen
const VERTEX_SHADER = `#version 300 es
in vec2 aPosition;
in vec2 aUV;
out vec2 vUV;

uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
uniform vec2 uResolution;

void main() {
  vec2 position = (uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix * vec3(aPosition, 1.0)).xy;
  position = floor((position * 0.5 + 0.5) * uResolution + 0.5) / uResolution * 2.0 - 1.0;
  gl_Position = vec4(position, 0.0, 1.0);
  vUV = aUV;
}`

// Chooses the pixel of the map first, then the image to read it from. Two images drawn one over the other
// would not always choose the same pixel, and the ground would shake with the water
const FRAGMENT_SHADER = `#version 300 es
precision highp float;
precision highp int;

in vec2 vUV;
out vec4 finalColor;

uniform sampler2D uTerrain;
uniform sampler2D uWater;
uniform sampler2D uSlots;
uniform sampler2D uWear;
uniform float uWaterFrame;
uniform float uTime;
uniform float uGlints;

const int CHUNK_SIZE = ${CHUNK_TILES * getTileSize()};
const int WEAR_CELL = ${WEAR_CELL};

// A number from 0 to 1 for each pixel, always the same
float random(ivec2 pixel, float seed) {
  vec3 p = fract(vec3(pixel.xyx) * vec3(0.1031, 0.1030, 0.0973) + seed);
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}

vec3 readTerrain(ivec2 pixel) {
  if (uWaterFrame > 0.5) {
    ivec2 slot = ivec2(texelFetch(uSlots, pixel / CHUNK_SIZE, 0).rg * 255.0 + 0.5);
    if (slot.x > 0) return texelFetch(uWater, ivec2(slot.x - 1, slot.y) * CHUNK_SIZE + pixel % CHUNK_SIZE, 0).rgb;
  }
  return texelFetch(uTerrain, pixel, 0).rgb;
}

void main() {
  ivec2 mapSize = textureSize(uTerrain, 0);
  ivec2 pixel = clamp(ivec2(floor(vUV * vec2(mapSize))), ivec2(0), mapSize - 1);

  vec3 color = readTerrain(pixel);

  // Glints: short lines that appear here and there on the water, each at its own time
  if (color.b > color.r + 0.3) {
    ivec2 line = ivec2((pixel.x + (pixel.y * 7) % 5) / 5, pixel.y);
    float moment = fract(random(line, 0.37) + uTime * (0.05 + 0.05 * random(line, 0.71)));
    if (random(line, 0.13) > 0.93 && moment < 0.09) {
      float place = abs(float((pixel.x + (pixel.y * 7) % 5) % 5) - 2.0);
      if (place <= 2.0 * sin(moment / 0.09 * 3.14159)) color = mix(color, vec3(0.75, 0.97, 1.0), 0.55 * uGlints);
    }
  }

  // Worn grass: yellow at first, then a path of earth, with an uneven edge
  float wear = texelFetch(uWear, pixel / WEAR_CELL, 0).r;
  if (wear > 0.0 && color.g > color.r + 0.05) {
    float edge = random(pixel, 0.5);
    if (wear > 0.42 + 0.3 * edge) color = edge > 0.85 ? vec3(0.718, 0.635, 0.282) : vec3(0.769, 0.698, 0.325);
    else if (wear > 0.14 + 0.3 * edge) color = mix(color, vec3(0.659, 0.671, 0.290), 0.75);
  }
  finalColor = vec4(color, 1.0);
}`

/**
 * Add the sprites of a tile to a container
 * @param {PIXI.Container} container
 * @param {Object} tile - Tile of the map
 * @param {number} x - Position of the tile on the map
 * @param {number} y
 * @param {number} waterFrame - Animation frame of the water (0-3)
 */
function addTile(container, tile, x, y, waterFrame) {
  const TILE_SIZE = getTileSize()
  const tileType = tile.originalType ?? tile.type // Under a building, the terrain
  const { back, sprite: terrain, waterFrames } = getTileSprites(x, y)

  const addSprite = (texture) => {
    const sprite = container.addChild(new PIXI.Sprite(texture))
    sprite.position.set(x * TILE_SIZE, y * TILE_SIZE)
    return sprite
  }

  if (back) addSprite(back) // Grass or sand

  // Skip living trees and stumps - they render in world objects layer, as they change during the game
  if (tileType === TERRAIN_TYPES.DEPLETED_TREE.type || (tileType === TERRAIN_TYPES.TREE.type && tile.resource > 0)) return

  const texture = tileType === TERRAIN_TYPES.WATER.type && waterFrames ? waterFrames[waterFrame] : terrain // Water, gold, rocks
  if (!texture) return
  const sprite = addSprite(texture)
  if (tileType === TERRAIN_TYPES.GOLD.type) sprite.tint = GOLD_TINT
}

/**
 * "Bake" a container into an image, then destroy it
 * @returns {PIXI.Texture}
 */
function bake(app, container, width, height) {
  // The resolution of the display would only make it heavier
  const canvas = app.renderer.extract.canvas({ target: container, frame: new PIXI.Rectangle(0, 0, width, height), resolution: 1 })
  container.destroy({ children: true }) // Not the textures

  // Use regular Texture (not RenderTexture): it is still there if the browser loses the graphics card for a while
  const texture = PIXI.Texture.from(canvas)
  texture.source.scaleMode = PIXI.SCALE_MODES.NEAREST
  return texture
}

/** List the chunks of the map with some water, by the position of their first tile */
function findWaterChunks(map) {
  const { width, height } = getMapDimensions()
  const chunks = new Map()
  for (let x = 0; x < width; x++) {
    for (let y = 0; y < height; y++) {
      if ((map[x][y].originalType ?? map[x][y].type) !== TERRAIN_TYPES.WATER.type) continue
      const startX = x - x % CHUNK_TILES
      const startY = y - y % CHUNK_TILES
      chunks.set(startY * width + startX, { startX, startY })
    }
  }
  return [...chunks.values()]
}

/**
 * Draw the chunks side by side, for a frame of the animation of the water
 * @returns {PIXI.Texture}
 */
function bakeChunks(map, app, chunks, columns, waterFrame) {
  const { width: MAP_WIDTH, height: MAP_HEIGHT } = getMapDimensions()
  const TILE_SIZE = getTileSize()
  const CHUNK_SIZE = CHUNK_TILES * TILE_SIZE

  const image = new PIXI.Container()
  chunks.forEach(({ startX, startY }, index) => {
    const chunk = image.addChild(new PIXI.Container())
    chunk.position.set(
      (index % columns) * CHUNK_SIZE - startX * TILE_SIZE,
      Math.floor(index / columns) * CHUNK_SIZE - startY * TILE_SIZE
    )
    for (let x = startX; x < Math.min(startX + CHUNK_TILES, MAP_WIDTH); x++) {
      for (let y = startY; y < Math.min(startY + CHUNK_TILES, MAP_HEIGHT); y++) addTile(chunk, map[x][y], x, y, waterFrame)
    }
  })
  return bake(app, image, columns * CHUNK_SIZE, Math.ceil(chunks.length / columns) * CHUNK_SIZE)
}

/**
 * Tell where each chunk of the map is in the images of the chunks, as an image of one pixel per chunk:
 * its column + 1 in red (0 if it has no water), its row in green
 * @returns {PIXI.Texture}
 */
function createSlots(chunks, columns) {
  const { width: MAP_WIDTH, height: MAP_HEIGHT } = getMapDimensions()
  const width = Math.ceil(MAP_WIDTH / CHUNK_TILES)
  const height = Math.ceil(MAP_HEIGHT / CHUNK_TILES)
  const resource = new Uint8Array(width * height * 4)
  for (let i = 3; i < resource.length; i += 4) resource[i] = 255
  chunks.forEach(({ startX, startY }, index) => {
    resource.set([index % columns + 1, Math.floor(index / columns)], (startY / CHUNK_TILES * width + startX / CHUNK_TILES) * 4)
  })
  return new PIXI.Texture({
    source: new PIXI.BufferImageSource({ resource, width, height, format: 'rgba8unorm', scaleMode: 'nearest' })
  })
}

/**
 * Generate terrain bitmaps for the entire map: they pre-render all static terrain
 *
 * @param {Array} map - The game map array
 * @param {PIXI.Application} app - The PixiJS application
 * @param {Object} containers - The rendering containers
 * @returns {Promise<boolean>} True if successful, false if fallback needed
 */
async function generateTerrainBitmaps(map, app, containers) {
  if (!map || !app?.renderer) {
    console.error('Cannot generate terrain bitmaps: map or renderer not available')
    return false
  }

  const gl = app.renderer.gl
  if (!gl) {
    console.error('WebGL context not available - cannot generate terrain bitmaps')
    return false
  }
  if (app.renderer.context.webGLVersion < 2) {
    console.warn('WebGL 2 not available - the terrain is drawn tile by tile')
    return false
  }

  const { width: MAP_WIDTH, height: MAP_HEIGHT } = getMapDimensions()
  const TILE_SIZE = getTileSize()

  const bitmapWidth = MAP_WIDTH * TILE_SIZE
  const bitmapHeight = MAP_HEIGHT * TILE_SIZE

  console.log(`Generating terrain bitmaps: ${bitmapWidth}x${bitmapHeight} (${MAP_WIDTH}x${MAP_HEIGHT} tiles)`)

  const maxTextureSize = gl.getParameter(gl.MAX_TEXTURE_SIZE)
  console.log(`  Max texture size: ${maxTextureSize}x${maxTextureSize}`)

  if (bitmapWidth > maxTextureSize || bitmapHeight > maxTextureSize) {
    console.error(`Map size ${bitmapWidth}x${bitmapHeight} exceeds max texture size ${maxTextureSize}`)
    return false
  }

  if (performance.memory) {
    const usedMB = (performance.memory.usedJSHeapSize / (1024 * 1024)).toFixed(0)
    const limitMB = (performance.memory.jsHeapSizeLimit / (1024 * 1024)).toFixed(0)
    const percent = ((performance.memory.usedJSHeapSize / performance.memory.jsHeapSizeLimit) * 100).toFixed(1)
    console.log(`  Memory: ${usedMB}MB / ${limitMB}MB (${percent}%)`)
  }

  clearTerrainBitmaps()

  const terrain = new PIXI.Container()
  for (let x = 0; x < MAP_WIDTH; x++) {
    for (let y = 0; y < MAP_HEIGHT; y++) addTile(terrain, map[x][y], x, y, 0)
  }
  const terrainTexture = bake(app, terrain, bitmapWidth, bitmapHeight)

  // As square as possible: never bigger than the image of the map
  const chunks = findWaterChunks(map)
  const columns = Math.ceil(Math.sqrt(chunks.length))
  const waterTextures = []
  for (let waterFrame = 1; waterFrame < WATER_FRAMES && chunks.length > 0; waterFrame++) {
    waterTextures.push(bakeChunks(map, app, chunks, columns, waterFrame))
  }
  const slotsTexture = createSlots(chunks, columns)
  terrainTextures = [terrainTexture, ...waterTextures, slotsTexture]

  terrainMesh = new PIXI.Mesh({
    geometry: new PIXI.MeshGeometry({
      positions: new Float32Array([0, 0, bitmapWidth, 0, bitmapWidth, bitmapHeight, 0, bitmapHeight]),
      uvs: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]),
      indices: new Uint32Array([0, 1, 2, 0, 2, 3])
    }),
    texture: terrainTexture,
    shader: PIXI.Shader.from({
      gl: { vertex: VERTEX_SHADER, fragment: FRAGMENT_SHADER },
      resources: {
        uTerrain: terrainTexture.source,
        uWater: (waterTextures[0] ?? terrainTexture).source,
        uSlots: slotsTexture.source,
        uWear: getWearTexture().source,
        water: { uWaterFrame: { value: 0, type: 'f32' }, uTime: { value: 0, type: 'f32' }, uGlints: { value: 1, type: 'f32' } }
      }
    })
  })
  containers.background.addChild(terrainMesh)
  currentDisplayFrame = 0

  const totalMemory = terrainTextures.reduce((total, { width, height }) => total + width * height * 4, 0) / (1024 * 1024)
  console.log(`✓ Terrain bitmaps generated: ${bitmapWidth}x${bitmapHeight}, and ${chunks.length} chunks with water`)
  console.log(`  Estimated memory usage: ${totalMemory.toFixed(1)} MB`)

  return true
}


/**
 * Update terrain bitmap display with current water animation frame
 * Very fast - just reads the water in another image
 *
 * @param {number} waterFrame - Current water animation frame (0-3)
 * @param {Object} containers - The rendering containers
 */
function updateTerrainBitmapDisplay(waterFrame, containers) {
  if (!terrainMesh) {
    return
  }

  // Re-add the terrain if it was removed (defensive)
  if (terrainMesh.parent !== containers?.background) {
    if (containers?.background) {
      containers.background.addChild(terrainMesh)
      console.warn('Terrain was detached - re-added to container')
    }
  }

  terrainMesh.shader.resources.water.uniforms.uTime = getGameTime() / 1000
  terrainMesh.shader.resources.water.uniforms.uGlints = gameState.settings.lightEffects ? 1 : 0

  if (waterFrame !== currentDisplayFrame) {
    const { resources } = terrainMesh.shader
    if (waterFrame > 0) resources.uWater = terrainTextures[terrainTextures.length > 2 ? waterFrame : 0].source
    resources.water.uniforms.uWaterFrame = waterFrame
    currentDisplayFrame = waterFrame
  }
}

/**
 * Clear all terrain bitmaps, and what displays them
 */
function clearTerrainBitmaps() {
  if (terrainMesh) {
    const { geometry, shader } = terrainMesh
    terrainMesh.destroy() // Also removes it from its container
    geometry.destroy(true)
    shader.destroy()
    terrainMesh = null
  }

  terrainTextures.forEach(texture => texture.destroy(true))
  terrainTextures = []
  currentDisplayFrame = 0
}

/**
 * Check if terrain bitmap system is enabled and ready
 * @returns {boolean}
 */
function isTerrainBitmapEnabled() {
  return terrainMesh !== null
}

export {
  generateTerrainBitmaps,
  updateTerrainBitmapDisplay,
  clearTerrainBitmaps,
  isTerrainBitmapEnabled
}
