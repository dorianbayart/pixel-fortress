export { ParticleEffect, createParticleEmitter, initParticleSystem, updateAllParticles }

'use strict'

import { getCanvasDimensions, getTileSize } from 'dimensions'
import * as PIXI from 'pixijs'
import { containers } from 'renderer'
import gameState from 'state'
import { isPositionVisible } from 'visibility'

// Predefined particle effects
const ParticleEffect = {
  WOOD_HARVEST: 'wood_harvest',
  STONE_MINE: 'stone_mine',
  WATER_COLLECT: 'water_collect',
  GOLD_SPARKLE: 'gold_sparkle',
  BUILDING_PLACE: 'building_place',
  UNIT_ATTACK: 'unit_attack',
  UNIT_DEATH: 'unit_death',
  UI_BUTTON_CLICK: 'ui_button_click',
  FIREBALL_IMPACT: 'fireball_impact',
  ARROW_IMPACT: 'arrow_impact',
  FIREBALL_TRAIL: 'fireball_trail',
  SNOWBALL_TRAIL: 'snowball_trail',
  SNOWBALL_IMPACT: 'snowball_impact',
  WALK_GRASS: 'walk_grass',
  WALK_SAND: 'walk_sand',
  WALK_WATER: 'walk_water',
  WALK_TREE: 'walk_tree',
  ARROW_TRAIL: 'arrow_trail',
  CAMPFIRE_SMOKE: 'campfire_smoke',
  BUILDING_SMOKE: 'building_smoke',
  BUILDING_FIRE: 'building_fire',
  BUILDING_COLLAPSE: 'building_collapse',
  EMBERS: 'embers',
  FALLING_LEAF: 'falling_leaf',
  FIREFLY: 'firefly',
  RIPPLE: 'ripple',
  LEVEL_UP: 'level_up'
}

const STEP_MS = 16 // The speeds below are per step of this length

const squares = (...sizes) => sizes.map(size => [size, size])

/**
 * What each effect is made of: one or several groups of particles. [min, max] is a random value between the two.
 * - count: number of particles
 * - sizes: [width, height] in pixels, one of them at random
 * - colors: one of them at random
 * - box: how far from the center they start at most, horizontally and vertically (tiles)
 * - ring: how far from the center they start, in any direction (tiles)
 * - speed: away from the center, in the same direction as `ring`
 * - vx, vy: added to this speed; up is negative
 * - gravity: added to vy at each step; they rise if it is negative
 * - spin: how much they turn at each step, at most, one way or the other (radians)
 * - decay: how much they fade at each step, from 1 to 0
 * - isBright: they shine, even at night
 * - blinks: they appear and disappear gradually, instead of only fading
 * - flutter: how far they swing from side to side (pixels)
 * - isRing: circles that grow on the water, instead of squares
 */
const EFFECTS = {
  [ParticleEffect.WOOD_HARVEST]: [{
    count: [1, 2], sizes: squares(1), colors: [0x8B4513, 0xA0522D, 0xCD853F, 0xD2B48C],
    box: [0.25, 0.25], vx: [-0.5, 0.5], vy: [-1.7, -0.7], gravity: [0.05, 0.15], spin: 0.1, decay: [0.02, 0.04]
  }],
  [ParticleEffect.STONE_MINE]: [{
    count: [1, 2], sizes: squares(1), colors: [0x888888, 0xAAAAAA, 0x777777, 0x666666],
    box: [0.25, 0.25], vx: [-0.5, 0.5], vy: [-1.7, -0.7], gravity: [0.05, 0.15], spin: 0.1, decay: [0.02, 0.04]
  }],
  [ParticleEffect.WATER_COLLECT]: [{
    count: [1, 2], sizes: squares(1), colors: [0x0088FF, 0x0066CC, 0x00AAFF, 0x66CCFF],
    box: [0.25, 0.25], vx: [-0.4, 0.4], vy: [-1.3, -0.5], gravity: [0.04, 0.12], spin: 0.05, decay: [0.015, 0.03]
  }],
  [ParticleEffect.GOLD_SPARKLE]: [{
    isBright: true, count: [1, 2], sizes: squares(1), colors: [0xFFD700, 0xFFA500, 0xDAA520],
    box: [1 / 6, 1 / 6], vx: [-0.25, 0.25], vy: [-0.5, -0.2], gravity: [0.01, 0.01], spin: 0.05, decay: [0.01, 0.02]
  }],
  [ParticleEffect.BUILDING_PLACE]: [{ // Dust rising all around
    count: [15, 24], sizes: squares(2), colors: [0xFFD700, 0x228B22, 0xFFFFFF],
    ring: [0.5, 1], speed: [0.16, 0.32], vy: [-1.5, -0.5], gravity: [0.02, 0.04], spin: 0.05, decay: [0.01, 0.03]
  }],
  [ParticleEffect.UNIT_ATTACK]: [{
    count: [1, 1], sizes: [[2, 2], [3, 1]], colors: [0xFF0000, 0xFF4500, 0xFFD700],
    speed: [0, 0.8], gravity: [0.02, 0.02], spin: 0.05, decay: [0.03, 0.08]
  }],
  [ParticleEffect.UNIT_DEATH]: [{
    count: [20, 29], sizes: squares(1), colors: [0x8B0000, 0xB22222, 0xDC143C],
    speed: [0.02, 0.27], spin: 0.05, decay: [0.01, 0.03]
  }],
  [ParticleEffect.UI_BUTTON_CLICK]: [{
    count: [10, 17], sizes: [[2, 2], [1, 1], [3, 1]], colors: [0xFFD700, 0xFFFFFF, 0x87CEFA],
    speed: [0.5, 2.5], gravity: [-0.02, -0.02], spin: 0.1, decay: [0.03, 0.06]
  }],
  [ParticleEffect.FIREBALL_TRAIL]: [
    { // Bright core: it fades quickly, and so stays close to the head
      isBright: true, count: [3, 5], sizes: squares(2, 3, 4), colors: [0xFFFFFF, 0xFFFFEE, 0xFFFF88, 0xFFFF00, 0xFFDD00],
      ring: [0, 0.15], vx: [-0.02, 0.02], vy: [-0.08, -0.02], gravity: [-0.002, -0.002], spin: 0.04, decay: [0.04, 0.08]
    },
    { // Flames around it
      isBright: true, count: [5, 9], sizes: squares(1, 2, 3), colors: [0xFF9900, 0xFF8800, 0xFF6600, 0xFF4400, 0xFF2200, 0xCC2200],
      ring: [0, 0.4], vx: [-0.03, 0.03], vy: [-0.14, -0.04], gravity: [-0.003, -0.003], spin: 0.05, decay: [0.018, 0.04]
    }
  ],
  [ParticleEffect.FIREBALL_IMPACT]: [{ // From white, rare, to the dark red of the embers
    isBright: true, count: [75, 99], sizes: squares(1, 2, 3),
    colors: [
      0xFFFFFF, 0xFFFFFF, 0xFFFF88, 0xFFFF00, 0xFFEE00, 0xFF9900, 0xFF8800, 0xFF6600,
      0xFF4400, 0xFF3300, 0xFF2200, 0xFF1100, 0xCC2200, 0xAA1100
    ],
    box: [0.2, 0.2], speed: [0.05, 0.15], vy: [-0.23, -0.08], gravity: [-0.005, 0.007], spin: 0.075, decay: [0.008, 0.026]
  }],
  [ParticleEffect.SNOWBALL_TRAIL]: [
    { // Icy core
      count: [3, 5], sizes: squares(2, 3, 4), colors: [0xFFFFFF, 0xFFFFFF, 0xEEF8FF, 0xDDF0FF, 0xCCEEFF],
      ring: [0, 0.15], vx: [-0.015, 0.015], vy: [-0.04, -0.01], gravity: [0.003, 0.003], spin: 0.03, decay: [0.05, 0.09]
    },
    { // Snow dust, drifting down
      count: [3, 6], sizes: squares(1, 2), colors: [0xFFFFFF, 0xEEF8FF, 0xDDEEFF, 0xBBDDFF],
      ring: [0, 0.45], vx: [-0.04, 0.04], vy: [0.01, 0.06], gravity: [0.004, 0.004], spin: 0.06, decay: [0.025, 0.05]
    }
  ],
  [ParticleEffect.SNOWBALL_IMPACT]: [{ // Mostly white snow, with a few pieces of blue ice
    count: [50, 74], sizes: squares(1, 2, 3),
    colors: [0xFFFFFF, 0xFFFFFF, 0xFFFFFF, 0xEEF8FF, 0xDDF0FF, 0xCCEEFF, 0xAADDFF, 0x88CCFF, 0x66BBFF],
    box: [0.2, 0.2], speed: [0.04, 0.16], vy: [-0.14, -0.04], gravity: [0.006, 0.014], spin: 0.1, decay: [0.01, 0.028]
  }],
  [ParticleEffect.ARROW_TRAIL]: [{ // Bits of feather and wood
    count: [1, 2], sizes: squares(1), colors: [0xDDCCAA, 0xCCBB99, 0xEEDDCC, 0x997755, 0x886644],
    ring: [0, 0.2], vx: [-0.015, 0.015], vy: [-0.015, 0.015], gravity: [0.002, 0.002], spin: 0.04, decay: [0.06, 0.1]
  }],
  [ParticleEffect.ARROW_IMPACT]: [{ // Sparks and splinters
    count: [5, 9], sizes: squares(1, 2), colors: [0xFFFFFF, 0xFFEE88, 0xFFCC00, 0x8B4513, 0xA0522D, 0xCD853F],
    speed: [0.05, 0.2], vy: [-0.15, -0.05], gravity: [0.008, 0.016], spin: 0.075, decay: [0.02, 0.04]
  }],
  [ParticleEffect.WALK_GRASS]: [{
    count: [2, 3], sizes: squares(1, 2), colors: [0x88CC44, 0xAABB66, 0xCCDD88, 0x99BB55, 0xBBCC77],
    ring: [0, 0.3], vx: [-0.02, 0.02], vy: [-0.06, -0.02], gravity: [0.003, 0.003], spin: 0.05, decay: [0.04, 0.08]
  }],
  [ParticleEffect.WALK_SAND]: [{
    count: [2, 3], sizes: squares(1, 2), colors: [0xDDCC88, 0xCCBB77, 0xEEDD99, 0xD4B860, 0xC8A84B],
    box: [0.2, 0.1], vx: [-0.04, 0.04], vy: [-0.03, -0.01], gravity: [0.002, 0.002], spin: 0.03, decay: [0.025, 0.05]
  }],
  [ParticleEffect.WALK_WATER]: [{
    count: [3, 5], sizes: squares(1, 2), colors: [0xFFFFFF, 0xCCEEFF, 0xAADDFF, 0x88CCFF, 0x66BBFF],
    ring: [0, 0.25], vx: [-0.03, 0.03], vy: [-0.13, -0.05], gravity: [0.007, 0.007], spin: 0.06, decay: [0.03, 0.06]
  }],
  [ParticleEffect.WALK_TREE]: [{
    count: [2, 3], sizes: squares(1, 2), colors: [0x558844, 0x66AA55, 0x447733, 0xAA7744, 0x886633],
    ring: [0, 0.3], vx: [-0.03, 0.03], vy: [-0.08, -0.03], gravity: [0.004, 0.004], spin: 0.075, decay: [0.03, 0.06]
  }],
  [ParticleEffect.CAMPFIRE_SMOKE]: [{ // Rises for 2 or 3 seconds, pushed a little by the wind
    count: [1, 1], sizes: squares(1, 2), colors: [0xB8B8B0, 0xA0A098, 0x888880],
    box: [0.08, 0], vx: [0, 0.04], vy: [-0.12, -0.07], spin: 0.01, decay: [0.0055, 0.009]
  }],
  [ParticleEffect.BUILDING_SMOKE]: [{ // A column of smoke, pushed by the same wind
    count: [1, 1], sizes: squares(2, 3, 4), colors: [0x77776F, 0x66665F, 0x55554F],
    box: [0.1, 0.05], vx: [0.02, 0.07], vy: [-0.2, -0.13], spin: 0.01, decay: [0.006, 0.01]
  }],
  [ParticleEffect.BUILDING_FIRE]: [
    { // Black smoke, behind
      count: [0, 1], sizes: squares(2, 3), colors: [0x4A4A45, 0x3A3A36],
      box: [0.1, 0.05], vx: [0.02, 0.07], vy: [-0.26, -0.18], spin: 0.01, decay: [0.009, 0.014]
    },
    { // Tongues of flame, rising
      isBright: true, count: [2, 3], sizes: squares(2, 3), colors: [0xFF9900, 0xFF7700, 0xFF5500, 0xEE3300],
      box: [0.13, 0.04], vx: [-0.02, 0.02], vy: [-0.2, -0.1], spin: 0.02, decay: [0.025, 0.045]
    },
    { // Bright heart, at their base
      isBright: true, count: [1, 2], sizes: squares(2), colors: [0xFFF3A0, 0xFFDD33, 0xFFCC00],
      box: [0.09, 0.03], vx: [-0.01, 0.01], vy: [-0.1, -0.04], spin: 0.02, decay: [0.04, 0.07]
    }
  ],
  [ParticleEffect.BUILDING_COLLAPSE]: [
    { // Cloud of dust, spreading on the ground
      count: [34, 46], sizes: squares(3, 4, 5), colors: [0xB5AC94, 0x9C947E, 0x857E6B, 0xC9C1AA],
      box: [0.4, 0.2], speed: [0.05, 0.42], vx: [0, 0.05], vy: [-0.12, 0.02], spin: 0.02, decay: [0.009, 0.018]
    },
    { // Stones and planks, thrown in the air
      count: [22, 30], sizes: [[2, 2], [3, 1], [1, 1], [3, 2]], colors: [0x6A4A26, 0x8F6A35, 0x77766A, 0xA5A493, 0x4A4942],
      box: [0.3, 0.2], vx: [-0.7, 0.7], vy: [-1.9, -0.7], gravity: [0.05, 0.08], spin: 0.2, decay: [0.014, 0.022]
    },
    {
      isBright: true, count: [10, 16], sizes: squares(1), colors: [0xFFDD55, 0xFF9900, 0xFF5500],
      box: [0.4, 0.3], vx: [-0.15, 0.3], vy: [-0.7, -0.2], spin: 0.05, decay: [0.008, 0.016]
    }
  ],
  [ParticleEffect.EMBERS]: [{ // Carried away by the wind
    isBright: true, count: [1, 1], sizes: squares(1), colors: [0xFFCC44, 0xFF8822, 0xFF5511], flutter: 2,
    box: [0.2, 0.1], vx: [0.05, 0.2], vy: [-0.4, -0.2], spin: 0.05, decay: [0.008, 0.014]
  }],
  [ParticleEffect.FALLING_LEAF]: [{
    count: [1, 2], sizes: [[2, 1], [1, 1], [1, 2]], colors: [0x8AAB3F, 0xB4CE45, 0xC9A93A, 0x688F40], flutter: 3,
    box: [0.35, 0.2], vx: [0.18, 0.42], vy: [0.04, 0.14], spin: 0.08, decay: [0.0052, 0.008]
  }],
  [ParticleEffect.FIREFLY]: [{
    isBright: true, blinks: true, count: [1, 1], sizes: squares(1), colors: [0xE8FF8A, 0xD0FF60], flutter: 5,
    box: [0.7, 0.5], vx: [-0.06, 0.06], vy: [-0.05, 0.03], spin: 0, decay: [0.0052, 0.0075]
  }],
  [ParticleEffect.RIPPLE]: [{
    isRing: true, count: [1, 1], sizes: [[17, 9]], colors: [0xBFF2FA],
    spin: 0, decay: [0.016, 0.02]
  }],
  [ParticleEffect.LEVEL_UP]: [{ // A golden column
    isBright: true, count: [14, 18], sizes: [[1, 2], [1, 1], [1, 3]], colors: [0xFFF6B0, 0xFFDD44, 0xFFC400],
    box: [0.4, 0.35], vy: [-0.6, -0.25], spin: 0, decay: [0.014, 0.026]
  }]
}

/** A flat circle, wider than high like everything lying on the ground */
let ringTexture = null
function getRingTexture() {
  if (!ringTexture) {
    const width = 34, height = 18
    const resource = new Uint8Array(width * height * 4)
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const distance = Math.sqrt(((x + 0.5) / width * 2 - 1) ** 2 + ((y + 0.5) / height * 2 - 1) ** 2)
        if (Math.abs(distance - 0.9) < 0.08) resource.fill(255, (y * width + x) * 4, (y * width + x) * 4 + 4)
      }
    }
    ringTexture = new PIXI.Texture({ source: new PIXI.BufferImageSource({ resource, width, height, format: 'rgba8unorm', scaleMode: 'nearest' }) })
  }
  return ringTexture
}

const activeEmitters = new Set()

/** Remove all the particles: new game, or new renderer */
function initParticleSystem() {
  for (const { particles } of activeEmitters) particles.forEach(({ sprite }) => sprite.destroy())
  activeEmitters.clear()
  containers.particles?.removeChildren()
}

/** A random value of a range, 0 without a range */
const pick = ([min, max] = [0, 0]) => min + Math.random() * (max - min)
const pickOne = (values) => values[Math.floor(Math.random() * values.length)]

/**
 * Start an effect
 * @param {string} effectType - One of ParticleEffect
 * @param {Object} options
 * @param {number} options.x - Position in the world, or on the screen for UI_BUTTON_CLICK (pixels)
 * @param {number} options.y
 * @param {number} options.duration - After this time, the particles still there are removed (ms)
 * @returns {Object|null} The emitter, null if the fog of war hides it
 */
function createParticleEmitter(effectType, { x, y, duration = 500 }) {
  const isOnScreen = effectType === ParticleEffect.UI_BUTTON_CLICK
  const tileSize = getTileSize()
  if (!isOnScreen && !isPositionVisible(Math.floor(x / tileSize), Math.floor(y / tileSize))) return null

  const emitter = { isOnScreen, age: 0, duration, particles: [] }
  for (const group of EFFECTS[effectType]) {
    const [min, max] = group.count
    const count = min + Math.floor(Math.random() * (max - min + 1))
    for (let i = 0; i < count; i++) emitter.particles.push(createParticle(group, x, y, isOnScreen))
  }
  activeEmitters.add(emitter)
  return emitter
}

function createParticle({ sizes, colors, box = [0, 0], ring, speed, vx, vy, gravity, spin, decay, isBright, blinks, flutter = 0, isRing }, x, y, isOnScreen) {
  const [width, height] = pickOne(sizes)
  // One white pixel for all of them: PixiJS draws them all together
  const sprite = new PIXI.Sprite(isRing ? getRingTexture() : PIXI.Texture.WHITE)
  sprite.tint = pickOne(colors)
  sprite.anchor.set(0.5)
  const container = isOnScreen ? containers.ui : isRing ? containers.ground : isBright ? containers.glow : containers.particles
  container.addChild(sprite)

  const tileSize = getTileSize()
  const angle = Math.random() * Math.PI * 2
  const distance = pick(ring) * tileSize
  const ownSpeed = pick(speed)
  return {
    sprite,
    width,
    height,
    x: x + pick([-box[0], box[0]]) * tileSize + Math.cos(angle) * distance,
    y: y + pick([-box[1], box[1]]) * tileSize + Math.sin(angle) * distance,
    vx: pick(vx) + Math.cos(angle) * ownSpeed,
    vy: pick(vy) + Math.sin(angle) * ownSpeed,
    gravity: pick(gravity),
    rotation: isRing ? 0 : angle,
    blinks: !!blinks,
    flutter: flutter * (0.5 + Math.random() / 2),
    isRing: !!isRing,
    spin: pick([-spin, spin]),
    life: 1,
    decay: pick(decay)
  }
}

/**
 * Move the particles. They follow the same path whatever the number of images per second.
 * @param {number} delay - Time elapsed since the last update (ms)
 */
function updateAllParticles(delay) {
  // Skip if game is paused
  if (gameState.gameStatus !== 'playing' && gameState.gameStatus !== 'menu') return

  const steps = delay / STEP_MS
  const viewTransform = gameState.UI?.mouse?.getViewTransform()
  const { width: canvasWidth, height: canvasHeight } = getCanvasDimensions()

  for (const emitter of activeEmitters) {
    emitter.age += delay
    const isOver = emitter.age >= emitter.duration

    emitter.particles = emitter.particles.filter(particle => {
      const { sprite } = particle
      particle.life -= particle.decay * steps
      if (isOver || particle.life <= 0) {
        sprite.destroy() // Also removes it from its container
        return false
      }

      particle.x += particle.vx * steps
      particle.y += (particle.vy + particle.gravity * steps / 2) * steps
      particle.vy += particle.gravity * steps
      particle.rotation += particle.spin * steps

      if (viewTransform && !emitter.isOnScreen) {
        const screenX = (particle.x - viewTransform.x) * viewTransform.scale
        const screenY = (particle.y - viewTransform.y) * viewTransform.scale
        sprite.visible = screenX >= -2 && screenX <= canvasWidth + 2 && screenY >= -2 && screenY <= canvasHeight + 2
        if (!sprite.visible) return true
      }

      const { life, flutter, isRing } = particle
      sprite.position.set(particle.x + (flutter && flutter * Math.sin(life * 14 + particle.decay * 5000)), particle.y)
      sprite.rotation = particle.rotation
      sprite.alpha = particle.blinks ? Math.sin(life * Math.PI) ** 2 : isRing ? life * 0.6 : life
      const scale = isRing ? 1.25 - life : 0.5 + life * 0.5 // A ring grows, a square shrinks
      sprite.scale.set(particle.width * scale / sprite.texture.width, particle.height * scale / sprite.texture.height)
      return true
    })
    if (isOver) activeEmitters.delete(emitter)
  }

  // Follow the camera
  if (viewTransform) {
    const { x, y, scale } = viewTransform
    containers.particles.scale.set(scale, scale)
    containers.particles.position.set(-x * scale, -y * scale)
  }
}
