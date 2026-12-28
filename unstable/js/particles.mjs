export { createParticleEmitter, ParticleEffect, updateAllParticles, drawParticles }

'use strict'

import { getCanvasDimensions, getTileSize } from 'dimensions'
import * as PIXI from 'pixijs'
import { app, containers } from 'renderer'
import gameState from 'state'
import { isPositionVisible } from 'visibility'

// Cache for particle textures to avoid re-creating them
const particleTextureCache = {}

// Track active particle emitters
const activeEmitters = new Set()
const particleContainer = new PIXI.ParticleContainer(1000, {
  scale: true,
  position: true,
  rotation: true,
  alpha: true
})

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
  ARROW_TRAIL: 'arrow_trail'
}


export function cleanupParticleSystem() {
  activeEmitters?.forEach(emitter => {
    emitter.particles?.forEach(particle => {
      if (particle.sprite?.parent) {
        particle.sprite.parent.removeChild(particle.sprite)
      }
      if (particle.sprite?.destroy) {
        particle.sprite.destroy()  // Sprite only, not cached texture
      }
    })
    emitter.particles = []
  })
  activeEmitters.clear()

  containers.particles?.removeChildren()

  // CRITICAL: Clear texture cache on renderer recreation
  // Textures become invalid when renderer is destroyed
  for (const cacheKey in particleTextureCache) {
    const texture = particleTextureCache[cacheKey]
    if (texture && texture.destroy) {
      texture.destroy(true)
    }
  }
  for (const key in particleTextureCache) {
    delete particleTextureCache[key]
  }
}

/**
 * Initialize particle system
 */
export function initParticleSystem() {
  // Clear any existing particles
  cleanupParticleSystem()
  
  // Ensure the container is empty, but don't re-create it or add it to stage
  if (containers.particles) {
    containers.particles.removeChildren()
  }
}

/**
 * Create a new particle emitter
 * @param {string} effectType - Type of particle effect
 * @param {Object} options - Custom options for this emitter
 * @param {number} options.x - X position in world coordinates
 * @param {number} options.y - Y position in world coordinates
 * @param {number} options.duration - How long the emitter should last (ms)
 * @param {Object} options.customProps - Custom properties for specific effects
 * @returns {Object} The created emitter
 */
function createParticleEmitter(effectType, options = {}) {
  // For UI particles, always create them regardless of fog of war
  if (effectType !== ParticleEffect.UI_BUTTON_CLICK) {
    // If fog of war is enabled and the position is not visible, do not create particles
    if (gameState.settings.fogOfWar) {
      const tileSize = getTileSize()
      const tileX = Math.floor(options.x / tileSize)
      const tileY = Math.floor(options.y / tileSize)
      if (!isPositionVisible(tileX, tileY)) {
        return null // Do not create emitter if not visible
      }
    }
  }

  const SPRITE_SIZE = getTileSize()
  const emitter = {
    id: Math.random().toString(36).substring(2, 9),
    effectType,
    x: options.x || 0,
    y: options.y || 0,
    particles: [],
    active: true,
    age: 0,
    duration: options.duration || 500,
    customProps: options.customProps || {}
  }
  
  // Create particles based on effect type
  switch (effectType) {
    case ParticleEffect.WOOD_HARVEST:
      createWoodHarvestParticles(emitter)
      break
    case ParticleEffect.STONE_MINE:
      createStoneMineParticles(emitter)
      break
    case ParticleEffect.WATER_COLLECT:
      createWaterCollectParticles(emitter)
      break
    case ParticleEffect.GOLD_SPARKLE:
      createGoldSparkleParticles(emitter)
      break
    case ParticleEffect.BUILDING_PLACE:
      createBuildingPlaceParticles(emitter)
      break
    case ParticleEffect.UNIT_ATTACK:
      createAttackParticles(emitter)
      break
    case ParticleEffect.UNIT_DEATH:
      createDeathParticles(emitter)
      break
    case ParticleEffect.UI_BUTTON_CLICK: // Add this new case
      createButtonClickParticles(emitter)
      break
    case ParticleEffect.FIREBALL_IMPACT:
      createFireballImpactParticles(emitter)
      break
    case ParticleEffect.ARROW_IMPACT:
      createArrowImpactParticles(emitter)
      break
    case ParticleEffect.FIREBALL_TRAIL:
      createFireballTrailParticles(emitter)
      break
    case ParticleEffect.SNOWBALL_TRAIL:
      createSnowballTrailParticles(emitter)
      break
    case ParticleEffect.SNOWBALL_IMPACT:
      createSnowballImpactParticles(emitter)
      break
    case ParticleEffect.WALK_GRASS:
      createWalkGrassParticles(emitter)
      break
    case ParticleEffect.WALK_SAND:
      createWalkSandParticles(emitter)
      break
    case ParticleEffect.WALK_WATER:
      createWalkWaterParticles(emitter)
      break
    case ParticleEffect.WALK_TREE:
      createWalkTreeParticles(emitter)
      break
    case ParticleEffect.ARROW_TRAIL:
      createArrowTrailParticles(emitter)
      break
  }
  
  // Add to active emitters
  activeEmitters.add(emitter)
  
  return emitter
}

/**
 * Create wood harvesting particles
 * @param {Object} emitter - The emitter to add particles to
 */
function createWoodHarvestParticles(emitter) {
  const SPRITE_SIZE = getTileSize()
  const particleCount = 1 + Math.random() * 2 | 0
  
  // Use earth/brown tones for wood chunks
  const colors = [0x8B4513, 0xA0522D, 0xCD853F, 0xD2B48C]
  
  for (let i = 0; i < particleCount; i++) {
    const size = (1 + Math.random() * 1) | 0 // Pixel size from 1-2px
    const color = colors[Math.floor(Math.random() * colors.length)]
    const cacheKey = `rect_${size}_${color}`

    let texture = particleTextureCache[cacheKey]
    if (!texture) {
      // Create a small colored square for each particle
      const graphics = new PIXI.Graphics()
          .rect(0, 0, size, size)
          .fill({ color: color })
      
      // Convert to texture and cache it
      texture = app.renderer.generateTexture(graphics)
      particleTextureCache[cacheKey] = texture
      graphics.destroy()
    }
    
    // Create sprite from texture
    const sprite = new PIXI.Sprite(texture)
    sprite.anchor.set(0.5)
    
    // Initial position with slight randomization
    const offsetX = (Math.random() - 0.5) * SPRITE_SIZE / 2
    const offsetY = (Math.random() - 0.5) * SPRITE_SIZE / 2
    
    // Add to container
    containers.particles.addChild(sprite)
    
    // Particle properties
    const particle = {
      sprite,
      x: emitter.x + offsetX,
      y: emitter.y + offsetY,
      vx: (Math.random() - 0.5),
      vy: -0.7 - Math.random(),
      gravity: 0.05 + Math.random() * 0.1,
      rotation: Math.random() * Math.PI * 2,
      rotationSpeed: (Math.random() - 0.5) * 0.2,
      life: 1,
      decay: 0.02 + Math.random() * 0.02
    }
    
    emitter.particles.push(particle)
  }
}

/**
 * Create stone mining particles
 * @param {Object} emitter - The emitter to add particles to
 */
function createStoneMineParticles(emitter) {
    const SPRITE_SIZE = getTileSize()
    const particleCount = 1 + Math.random() * 2 | 0

    // Use gray/rock tones for stone chunks
    const colors = [0x888888, 0xAAAAAA, 0x777777, 0x666666]

    for (let i = 0; i < particleCount; i++) {
        const size = (1 + Math.random() * 1) | 0 // Pixel size from 1-2px
        const color = colors[Math.floor(Math.random() * colors.length)]
        const cacheKey = `rect_${size}_${color}`

        let texture = particleTextureCache[cacheKey]
        if (!texture) {
            // Create a small colored square for each particle
            const graphics = new PIXI.Graphics()
                .rect(0, 0, size, size)
                .fill({ color: color })
            
            // Convert to texture and cache it
            texture = app.renderer.generateTexture(graphics)
            particleTextureCache[cacheKey] = texture
            graphics.destroy()
        }
        
        // Create sprite from texture
        const sprite = new PIXI.Sprite(texture)
        sprite.anchor.set(0.5)
        
        // Initial position with slight randomization
        const offsetX = (Math.random() - 0.5) * SPRITE_SIZE / 2
        const offsetY = (Math.random() - 0.5) * SPRITE_SIZE / 2
        
        // Add to container
        containers.particles.addChild(sprite)
        
        // Particle properties
        const particle = {
        sprite,
        x: emitter.x + offsetX,
        y: emitter.y + offsetY,
        vx: (Math.random() - 0.5),
        vy: -0.7 - Math.random(),
        gravity: 0.05 + Math.random() * 0.1,
        rotation: Math.random() * Math.PI * 2,
        rotationSpeed: (Math.random() - 0.5) * 0.2,
        life: 1,
        decay: 0.02 + Math.random() * 0.02
        }
        
        emitter.particles.push(particle)
    }
}

/**
 * Create water collection particles
 * @param {Object} emitter - The emitter to add particles to
 */
function createWaterCollectParticles(emitter) {
    const SPRITE_SIZE = getTileSize()
    const particleCount = 1 + Math.random() * 2 | 0

    // Use blue/water tones for water droplets
    const colors = [0x0088FF, 0x0066CC, 0x00AAFF, 0x66CCFF]

    for (let i = 0; i < particleCount; i++) {
        const size = (1 + Math.random() * 1) | 0 // Pixel size from 1-2px
        const color = colors[Math.floor(Math.random() * colors.length)]
        const cacheKey = `rect_${size}_${color}`

        let texture = particleTextureCache[cacheKey]
        if (!texture) {
            // Create a small colored square for each particle
            const graphics = new PIXI.Graphics()
                .rect(0, 0, size, size)
                .fill({ color: color })
            
            // Convert to texture and cache it
            texture = app.renderer.generateTexture(graphics)
            particleTextureCache[cacheKey] = texture
            graphics.destroy()
        }
        
        // Create sprite from texture
        const sprite = new PIXI.Sprite(texture)
        sprite.anchor.set(0.5)
        
        // Initial position with slight randomization
        const offsetX = (Math.random() - 0.5) * SPRITE_SIZE / 2
        const offsetY = (Math.random() - 0.5) * SPRITE_SIZE / 2
        
        // Add to container
        containers.particles.addChild(sprite)
        
        // Particle properties - make water particles move differently
        const particle = {
        sprite,
        x: emitter.x + offsetX,
        y: emitter.y + offsetY,
        vx: (Math.random() - 0.5) * 0.8, // Slower horizontal movement
        vy: -0.5 - Math.random() * 0.8,  // Slower vertical movement
        gravity: 0.04 + Math.random() * 0.08, // Slightly less gravity
        rotation: Math.random() * Math.PI * 2,
        rotationSpeed: (Math.random() - 0.5) * 0.1, // Less rotation
        life: 1,
        decay: 0.015 + Math.random() * 0.015 // Slower decay for water drops
        }
        
        emitter.particles.push(particle)
    }
}

/**
 * Create gold collection particles
 * @param {Object} emitter - The emitter to add particles to
 */
function createGoldSparkleParticles(emitter) {
  const SPRITE_SIZE = getTileSize()
  const particleCount = 1 + Math.random() * 2 | 0
  
  // Gold colors
  const colors = [0xFFD700, 0xFFA500, 0xDAA520]
  
  for (let i = 0; i < particleCount; i++) {
    const size = (1 + Math.random() * 1) | 0
    const color = colors[Math.floor(Math.random() * colors.length)]
    const cacheKey = `rect_${size}_${color}`

    let texture = particleTextureCache[cacheKey]
    if (!texture) {
      // Create a small gold particle
      const graphics = new PIXI.Graphics()
          .rect(0, 0, size, size)
          .fill({ color: color })
      
      // Convert to texture and cache it
      texture = app.renderer.generateTexture(graphics)
      particleTextureCache[cacheKey] = texture
      graphics.destroy()
    }
    
    // Create sprite from texture
    const sprite = new PIXI.Sprite(texture)
    sprite.anchor.set(0.5)
    
    // Initial position with slight randomization
    const offsetX = (Math.random() - 0.5) * SPRITE_SIZE / 3
    const offsetY = (Math.random() - 0.5) * SPRITE_SIZE / 3
    
    // Add to container
    containers.particles.addChild(sprite)
    
    // Particle properties - rising gold sparkles
    const particle = {
      sprite,
      x: emitter.x + offsetX,
      y: emitter.y + offsetY,
      vx: (Math.random() - 0.5) * 0.5,
      vy: -0.2 - Math.random() * 0.3, // Slower upward movement
      gravity: 0.01, // Very light gravity
      rotation: Math.random() * Math.PI * 2,
      rotationSpeed: (Math.random() - 0.5) * 0.1,
      life: 1,
      decay: 0.01 + Math.random() * 0.01 // Slower decay for longer-lasting particles
    }
    
    emitter.particles.push(particle)
  }
}

/**
 * Create building placement particles
 * @param {Object} emitter - The emitter to add particles to
 */
function createBuildingPlaceParticles(emitter) {
  const SPRITE_SIZE = getTileSize()
  const particleCount = 15 + Math.random() * 10 | 0
  
  // Use green/gold/white for building placement effect
  const colors = [0xFFD700, 0x228B22, 0xFFFFFF]
  
  for (let i = 0; i < particleCount; i++) {
    const size = 2
    const color = colors[Math.floor(Math.random() * colors.length)]
    const cacheKey = `rect_${size}_${color}`

    let texture = particleTextureCache[cacheKey]
    if (!texture) {
      // Create a small colored pixel for each particle
      const graphics = new PIXI.Graphics()
          .rect(0, 0, size, size) // 2x2 pixel
          .fill({ color: color })
      
      // Convert to texture and cache it
      texture = app.renderer.generateTexture(graphics)
      particleTextureCache[cacheKey] = texture
      graphics.destroy()
    }
    
    // Create sprite from texture
    const sprite = new PIXI.Sprite(texture)
    sprite.anchor.set(0.5)
    
    // Initial position (circle around building center)
    const angle = Math.random() * Math.PI * 2
    const distance = SPRITE_SIZE * (0.5 + Math.random() * 0.5)
    const offsetX = Math.cos(angle) * distance
    const offsetY = Math.sin(angle) * distance
    
    // Add to container
    containers.particles.addChild(sprite)
    
    // Particle properties - rising dust effect
    const particle = {
      sprite,
      x: emitter.x + offsetX,
      y: emitter.y + offsetY,
      vx: offsetX * 0.02,
      vy: offsetY * 0.02 - 0.5 - Math.random(),
      gravity: 0.02 + Math.random() * 0.02,
      rotation: Math.random() * Math.PI * 2,
      rotationSpeed: (Math.random() - 0.5) * 0.1,
      life: 1,
      decay: 0.01 + Math.random() * 0.02
    }
    
    emitter.particles.push(particle)
  }
}

/**
 * Create attack particles
 * @param {Object} emitter - The emitter to add particles to
 */
function createAttackParticles(emitter) {
  const SPRITE_SIZE = getTileSize()
  const particleCount = 1 + Math.random() * 1 | 0
  
  // Use red/orange/yellow for attack sparks
  const colors = [0xFF0000, 0xFF4500, 0xFFD700]
  
  for (let i = 0; i < particleCount; i++) {
    const color = colors[Math.floor(Math.random() * colors.length)]
    const shape = Math.random() > 0.5 ? 'rect_2_2' : 'rect_3_1'
    const cacheKey = `${shape}_${color}`

    let texture = particleTextureCache[cacheKey]
    if (!texture) {
      // Create a small colored spark for each particle
      const graphics = new PIXI.Graphics()
      
      // Create different spark shapes
      if (shape === 'rect_2_2') {
        graphics.rect(0, 0, 2, 2)
      } else {
        graphics.rect(0, 0, 3, 1)
      }

      graphics.fill({ color: color })
      
      // Convert to texture and cache it
      texture = app.renderer.generateTexture(graphics)
      particleTextureCache[cacheKey] = texture
      graphics.destroy()
    }
    
    // Create sprite from texture
    const sprite = new PIXI.Sprite(texture)
    sprite.anchor.set(0.5)
    
    // Direction toward target if provided
    let dirX = Math.random() - 0.5
    let dirY = Math.random() - 0.5
    
    if (emitter.customProps.targetX !== undefined && emitter.customProps.targetY !== undefined) {
      dirX = emitter.customProps.targetX - emitter.x
      dirY = emitter.customProps.targetY - emitter.y
      const length = Math.sqrt(dirX * dirX + dirY * dirY)
      if (length > 0) {
        dirX /= length
        dirY /= length
      }
    }
    
    // Add to container
    containers.particles.addChild(sprite)
    
    // Particle properties - impact sparks
    const particle = {
      sprite,
      x: emitter.x,
      y: emitter.y,
      vx: dirX * (0 + Math.random() * 2),
      vy: dirY * (0 + Math.random() * 2),
      gravity: 0.02, // + Math.random() * 0.02,
      rotation: Math.atan2(dirY, dirX),
      rotationSpeed: (Math.random() - 0.5) * 0.1,
      life: 1,
      decay: 0.03 + Math.random() * 0.05
    }
    
    emitter.particles.push(particle)
  }
}

/**
 * Create death particles
 * @param {Object} emitter - The emitter to add particles to
 */
function createDeathParticles(emitter) {
  const SPRITE_SIZE = getTileSize()
  const particleCount = 20 + Math.random() * 10 | 0
  
  // Use red/darker red for blood effect
  const colors = [0x8B0000, 0xB22222, 0xDC143C]
  
  for (let i = 0; i < particleCount; i++) {
    const size = 1 + Math.random() | 0 // Small square
    const color = colors[Math.floor(Math.random() * colors.length)]
    const cacheKey = `rect_${size}_${color}`

    let texture = particleTextureCache[cacheKey]
    if (!texture) {
      // Create a small colored splash for each particle
      const graphics = new PIXI.Graphics()
          .rect(0, 0, size, size)
          .fill({ color: color })
      
      // Convert to texture and cache it
      texture = app.renderer.generateTexture(graphics)
      particleTextureCache[cacheKey] = texture
      graphics.destroy()
    }
    
    // Create sprite from texture
    const sprite = new PIXI.Sprite(texture)
    sprite.anchor.set(0.5)
    
    // Explosion effect radiating outward
    const angle = Math.random() * Math.PI * 2
    const speed = 0.02 + Math.random() / 4
    
    // Add to container
    containers.particles.addChild(sprite)
    
    // Particle properties - blood splatter
    const particle = {
      sprite,
      x: emitter.x,
      y: emitter.y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      gravity: 0, // 0.1 + Math.random() * 0.1,
      rotation: angle, // Math.random() * Math.PI * 2,
      rotationSpeed: (Math.random() - 0.5) * 0.1,
      life: 1,
      decay: 0.01 + Math.random() * 0.02
    }
    
    emitter.particles.push(particle)
  }
}

/**
 * Create button click sparkle particles
 * @param {Object} emitter - The emitter to add particles to
 */
function createButtonClickParticles(emitter) {
    const particleCount = 10 + Math.random() * 8 | 0
    
    // Use gold, white, and light blue colors for a magical sparkle effect
    const colors = [0xFFD700, 0xFFFFFF, 0x87CEFA]
    
    for (let i = 0; i < particleCount; i++) {
      const color = colors[Math.floor(Math.random() * colors.length)]
      let shape, size
      const rand = Math.random()
      if (rand > 0.7) {
        shape = 'rect'; size = 2
      } else if (rand > 0.4) {
        shape = 'rect'; size = 1
      } else {
        shape = 'line'; size = 3
      }
      const cacheKey = `${shape}_${size}_${color}`

      let texture = particleTextureCache[cacheKey]
      if (!texture) {
        // Create a small sparkle for each particle
        const graphics = new PIXI.Graphics()
        
        if (shape === 'rect') {
          graphics.rect(0, 0, size, size)
        } else {
          graphics.rect(0, 0, size, 1)
        }
        
        graphics.fill({ color: color })
        
        // Convert to texture and cache it
        texture = app.renderer.generateTexture(graphics)
        particleTextureCache[cacheKey] = texture
        graphics.destroy()
      }
      
      // Create sprite from texture
      const sprite = new PIXI.Sprite(texture)
      sprite.anchor.set(0.5)
      
      // Explosion effect radiating outward
      const angle = Math.random() * Math.PI * 2
      const speed = 0.5 + Math.random() * 2
      
      // Add to container - for UI elements, add to UI container to ensure they stay on top
      containers.ui.addChild(sprite)
      
      // Particle properties - faster decay for UI elements
      const particle = {
        sprite,
        x: emitter.x,
        y: emitter.y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        gravity: -0.02, // Slightly float upward for UI elements
        rotation: Math.random() * Math.PI * 2,
        rotationSpeed: (Math.random() - 0.5) * 0.2,
        life: 1,
        decay: 0.03 + Math.random() * 0.03, // Faster decay
        uiParticle: true // Flag for special handling
      }
      
      emitter.particles.push(particle)
    }
  }

/**
 * Create fireball trail particles — a dense fire ball made of particles
 * Combines a bright hot core with an outer fire cloud to form a visible fireball.
 * @param {Object} emitter - The emitter to add particles to
 */
function createFireballTrailParticles(emitter) {
  const SPRITE_SIZE = getTileSize()

  // Hot core — bright, tight cluster, fades quickly (gives the glowing ball shape)
  const coreCount = 3 + Math.random() * 3 | 0
  const coreColors = [0xFFFFFF, 0xFFFFEE, 0xFFFF88, 0xFFFF00, 0xFFDD00]

  for (let i = 0; i < coreCount; i++) {
    const size = 2 + (Math.random() * 3) | 0
    const color = coreColors[Math.floor(Math.random() * coreColors.length)]
    const cacheKey = `rect_${size}_${color}`

    let texture = particleTextureCache[cacheKey]
    if (!texture) {
      const graphics = new PIXI.Graphics().rect(0, 0, size, size).fill({ color })
      texture = app.renderer.generateTexture(graphics)
      particleTextureCache[cacheKey] = texture
      graphics.destroy()
    }

    const sprite = new PIXI.Sprite(texture)
    sprite.anchor.set(0.5)
    containers.particles.addChild(sprite)

    const angle = Math.random() * Math.PI * 2
    const scatter = Math.random() * SPRITE_SIZE * 0.15 // tight cluster

    const particle = {
      sprite,
      x: emitter.x + Math.cos(angle) * scatter,
      y: emitter.y + Math.sin(angle) * scatter,
      vx: (Math.random() - 0.5) * 0.04,
      vy: -0.02 - Math.random() * 0.06,
      gravity: -0.002,
      rotation: Math.random() * Math.PI * 2,
      rotationSpeed: (Math.random() - 0.5) * 0.08,
      life: 1,
      decay: 0.04 + Math.random() * 0.04 // fast decay = stays near the head
    }

    emitter.particles.push(particle)
  }

  // Outer fire cloud — orange/red, wider scatter, slower decay (forms the fire aura)
  const outerCount = 5 + Math.random() * 5 | 0
  const outerColors = [
    0xFF9900, 0xFF8800, 0xFF6600,
    0xFF4400, 0xFF2200, 0xCC2200,
  ]

  for (let i = 0; i < outerCount; i++) {
    const size = 1 + (Math.random() * 3) | 0
    const color = outerColors[Math.floor(Math.random() * outerColors.length)]
    const cacheKey = `rect_${size}_${color}`

    let texture = particleTextureCache[cacheKey]
    if (!texture) {
      const graphics = new PIXI.Graphics().rect(0, 0, size, size).fill({ color })
      texture = app.renderer.generateTexture(graphics)
      particleTextureCache[cacheKey] = texture
      graphics.destroy()
    }

    const sprite = new PIXI.Sprite(texture)
    sprite.anchor.set(0.5)
    containers.particles.addChild(sprite)

    const angle = Math.random() * Math.PI * 2
    const scatter = Math.random() * SPRITE_SIZE * 0.4 // wider spread for fire aura

    const particle = {
      sprite,
      x: emitter.x + Math.cos(angle) * scatter,
      y: emitter.y + Math.sin(angle) * scatter,
      vx: (Math.random() - 0.5) * 0.06,
      vy: -0.04 - Math.random() * 0.1,
      gravity: -0.003,
      rotation: Math.random() * Math.PI * 2,
      rotationSpeed: (Math.random() - 0.5) * 0.1,
      life: 1,
      decay: 0.018 + Math.random() * 0.022
    }

    emitter.particles.push(particle)
  }
}

/**
 * Create arrow impact particles — small burst of sparks and wood chips
 * @param {Object} emitter - The emitter to add particles to
 */
function createArrowImpactParticles(emitter) {
  const particleCount = 5 + Math.random() * 5 | 0

  // White/yellow sparks + brown wood splinters
  const colorPool = [
    0xFFFFFF, 0xFFEE88, 0xFFCC00,  // sparks
    0x8B4513, 0xA0522D, 0xCD853F,  // wood
  ]

  for (let i = 0; i < particleCount; i++) {
    const size = 1 + (Math.random() * 2) | 0
    const color = colorPool[Math.floor(Math.random() * colorPool.length)]
    const cacheKey = `rect_${size}_${color}`

    let texture = particleTextureCache[cacheKey]
    if (!texture) {
      const graphics = new PIXI.Graphics()
        .rect(0, 0, size, size)
        .fill({ color })
      texture = app.renderer.generateTexture(graphics)
      particleTextureCache[cacheKey] = texture
      graphics.destroy()
    }

    const sprite = new PIXI.Sprite(texture)
    sprite.anchor.set(0.5)
    containers.particles.addChild(sprite)

    const angle = Math.random() * Math.PI * 2
    const speed = 0.05 + Math.random() * 0.15

    const particle = {
      sprite,
      x: emitter.x,
      y: emitter.y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 0.05 - Math.random() * 0.1,
      gravity: 0.008 + Math.random() * 0.008,
      rotation: Math.random() * Math.PI * 2,
      rotationSpeed: (Math.random() - 0.5) * 0.15,
      life: 1,
      decay: 0.02 + Math.random() * 0.02
    }

    emitter.particles.push(particle)
  }
}

/**
 * Create fireball impact explosion particles — fire burst with rising embers
 * @param {Object} emitter - The emitter to add particles to
 */
function createFireballImpactParticles(emitter) {
  const SPRITE_SIZE = getTileSize()
  const particleCount = 75 + Math.random() * 25 | 0

  // Fire color palette weighted toward orange/red, with bright white/yellow core
  const colorPool = [
    0xFFFFFF, 0xFFFFFF,                         // white core (rare)
    0xFFFF88, 0xFFFF00, 0xFFEE00,               // bright yellow
    0xFF9900, 0xFF8800, 0xFF6600,               // orange
    0xFF4400, 0xFF3300, 0xFF2200, 0xFF1100,     // red-orange / red
    0xCC2200, 0xAA1100,                         // dark red embers
  ]

  for (let i = 0; i < particleCount; i++) {
    const size = 1 + (Math.random() * 3) | 0
    const color = colorPool[Math.floor(Math.random() * colorPool.length)]
    const cacheKey = `rect_${size}_${color}`

    let texture = particleTextureCache[cacheKey]
    if (!texture) {
      const graphics = new PIXI.Graphics()
        .rect(0, 0, size, size)
        .fill({ color })
      texture = app.renderer.generateTexture(graphics)
      particleTextureCache[cacheKey] = texture
      graphics.destroy()
    }

    const sprite = new PIXI.Sprite(texture)
    sprite.anchor.set(0.5)
    containers.particles.addChild(sprite)

    const angle = Math.random() * Math.PI * 2
    const radialSpeed = 0.05 + Math.random() * 0.1
    const upwardBias = 0.08 + Math.random() * 0.15

    const particle = {
      sprite,
      x: emitter.x + (Math.random() - 0.5) * SPRITE_SIZE * 0.4,
      y: emitter.y + (Math.random() - 0.5) * SPRITE_SIZE * 0.4,
      vx: Math.cos(angle) * radialSpeed,
      vy: Math.sin(angle) * radialSpeed - upwardBias,
      gravity: -0.005 + Math.random() * 0.012,  // embers rise or fall
      rotation: Math.random() * Math.PI * 2,
      rotationSpeed: (Math.random() - 0.5) * 0.15,
      life: 1,
      decay: 0.008 + Math.random() * 0.018
    }

    emitter.particles.push(particle)
  }
}

/**
 * Create snowball trail particles — compact white/icy ball with a light snow dust trail
 * @param {Object} emitter - The emitter to add particles to
 */
function createSnowballTrailParticles(emitter) {
  const SPRITE_SIZE = getTileSize()

  // Icy core — white/light-blue, tight cluster
  const coreCount = 3 + Math.random() * 3 | 0
  const coreColors = [0xFFFFFF, 0xFFFFFF, 0xEEF8FF, 0xDDF0FF, 0xCCEEFF]

  for (let i = 0; i < coreCount; i++) {
    const size = 2 + (Math.random() * 3) | 0
    const color = coreColors[Math.floor(Math.random() * coreColors.length)]
    const cacheKey = `rect_${size}_${color}`

    let texture = particleTextureCache[cacheKey]
    if (!texture) {
      const graphics = new PIXI.Graphics().rect(0, 0, size, size).fill({ color })
      texture = app.renderer.generateTexture(graphics)
      particleTextureCache[cacheKey] = texture
      graphics.destroy()
    }

    const sprite = new PIXI.Sprite(texture)
    sprite.anchor.set(0.5)
    containers.particles.addChild(sprite)

    const angle = Math.random() * Math.PI * 2
    const scatter = Math.random() * SPRITE_SIZE * 0.15

    const particle = {
      sprite,
      x: emitter.x + Math.cos(angle) * scatter,
      y: emitter.y + Math.sin(angle) * scatter,
      vx: (Math.random() - 0.5) * 0.03,
      vy: -0.01 - Math.random() * 0.03,
      gravity: 0.003,   // falls slightly (snow is heavy)
      rotation: Math.random() * Math.PI * 2,
      rotationSpeed: (Math.random() - 0.5) * 0.06,
      life: 1,
      decay: 0.05 + Math.random() * 0.04
    }

    emitter.particles.push(particle)
  }

  // Snow dust — wider scatter, fades quickly
  const dustCount = 3 + Math.random() * 4 | 0
  const dustColors = [0xFFFFFF, 0xEEF8FF, 0xDDEEFF, 0xBBDDFF]

  for (let i = 0; i < dustCount; i++) {
    const size = 1 + (Math.random() * 2) | 0
    const color = dustColors[Math.floor(Math.random() * dustColors.length)]
    const cacheKey = `rect_${size}_${color}`

    let texture = particleTextureCache[cacheKey]
    if (!texture) {
      const graphics = new PIXI.Graphics().rect(0, 0, size, size).fill({ color })
      texture = app.renderer.generateTexture(graphics)
      particleTextureCache[cacheKey] = texture
      graphics.destroy()
    }

    const sprite = new PIXI.Sprite(texture)
    sprite.anchor.set(0.5)
    containers.particles.addChild(sprite)

    const angle = Math.random() * Math.PI * 2
    const scatter = Math.random() * SPRITE_SIZE * 0.45

    const particle = {
      sprite,
      x: emitter.x + Math.cos(angle) * scatter,
      y: emitter.y + Math.sin(angle) * scatter,
      vx: (Math.random() - 0.5) * 0.08,
      vy: 0.01 + Math.random() * 0.05, // drifts downward
      gravity: 0.004,
      rotation: Math.random() * Math.PI * 2,
      rotationSpeed: (Math.random() - 0.5) * 0.12,
      life: 1,
      decay: 0.025 + Math.random() * 0.025
    }

    emitter.particles.push(particle)
  }
}

/**
 * Create snowball impact particles — burst of snow chunks and ice crystals
 * @param {Object} emitter - The emitter to add particles to
 */
function createSnowballImpactParticles(emitter) {
  const SPRITE_SIZE = getTileSize()
  const particleCount = 50 + Math.random() * 25 | 0

  const colorPool = [
    0xFFFFFF, 0xFFFFFF, 0xFFFFFF,     // pure white snow (dominant)
    0xEEF8FF, 0xDDF0FF, 0xCCEEFF,     // pale blue-white ice
    0xAADDFF, 0x88CCFF,               // light blue ice shards
    0x66BBFF,                          // blue ice (rare)
  ]

  for (let i = 0; i < particleCount; i++) {
    const size = 1 + (Math.random() * 3) | 0
    const color = colorPool[Math.floor(Math.random() * colorPool.length)]
    const cacheKey = `rect_${size}_${color}`

    let texture = particleTextureCache[cacheKey]
    if (!texture) {
      const graphics = new PIXI.Graphics().rect(0, 0, size, size).fill({ color })
      texture = app.renderer.generateTexture(graphics)
      particleTextureCache[cacheKey] = texture
      graphics.destroy()
    }

    const sprite = new PIXI.Sprite(texture)
    sprite.anchor.set(0.5)
    containers.particles.addChild(sprite)

    const angle = Math.random() * Math.PI * 2
    const radialSpeed = 0.04 + Math.random() * 0.12
    const upwardBias = 0.04 + Math.random() * 0.1

    const particle = {
      sprite,
      x: emitter.x + (Math.random() - 0.5) * SPRITE_SIZE * 0.4,
      y: emitter.y + (Math.random() - 0.5) * SPRITE_SIZE * 0.4,
      vx: Math.cos(angle) * radialSpeed,
      vy: Math.sin(angle) * radialSpeed - upwardBias,
      gravity: 0.006 + Math.random() * 0.008,  // snow falls back down
      rotation: Math.random() * Math.PI * 2,
      rotationSpeed: (Math.random() - 0.5) * 0.2,
      life: 1,
      decay: 0.010 + Math.random() * 0.018
    }

    emitter.particles.push(particle)
  }
}

/**
 * Create arrow trail particles — 1-2 tiny feather wisps and wood chips, very subtle
 * @param {Object} emitter - The emitter to add particles to
 */
function createArrowTrailParticles(emitter) {
  const SPRITE_SIZE = getTileSize()
  const particleCount = 1 + Math.random() * 2 | 0
  // Light gray feather wisps and brown shaft splinters
  const colors = [0xDDCCAA, 0xCCBB99, 0xEEDDCC, 0x997755, 0x886644]

  for (let i = 0; i < particleCount; i++) {
    const size = 1
    const color = colors[Math.floor(Math.random() * colors.length)]
    const cacheKey = `rect_${size}_${color}`

    let texture = particleTextureCache[cacheKey]
    if (!texture) {
      const graphics = new PIXI.Graphics().rect(0, 0, size, size).fill({ color })
      texture = app.renderer.generateTexture(graphics)
      particleTextureCache[cacheKey] = texture
      graphics.destroy()
    }

    const sprite = new PIXI.Sprite(texture)
    sprite.anchor.set(0.5)
    containers.particles.addChild(sprite)

    const angle = Math.random() * Math.PI * 2
    const scatter = Math.random() * SPRITE_SIZE * 0.2

    const particle = {
      sprite,
      x: emitter.x + Math.cos(angle) * scatter,
      y: emitter.y + Math.sin(angle) * scatter,
      vx: (Math.random() - 0.5) * 0.03,
      vy: (Math.random() - 0.5) * 0.03,
      gravity: 0.002,
      rotation: Math.random() * Math.PI * 2,
      rotationSpeed: (Math.random() - 0.5) * 0.08,
      life: 1,
      decay: 0.06 + Math.random() * 0.04  // fast fade — trail stays tight
    }

    emitter.particles.push(particle)
  }
}

/**
 * Create walk-on-grass particles — tiny green/tan dust puffs at unit feet
 * @param {Object} emitter - The emitter to add particles to
 */
function createWalkGrassParticles(emitter) {
  const SPRITE_SIZE = getTileSize()
  const particleCount = 2 + Math.random() * 2 | 0
  const colors = [0x88CC44, 0xAABB66, 0xCCDD88, 0x99BB55, 0xBBCC77]

  for (let i = 0; i < particleCount; i++) {
    const size = 1 + (Math.random() * 2) | 0
    const color = colors[Math.floor(Math.random() * colors.length)]
    const cacheKey = `rect_${size}_${color}`

    let texture = particleTextureCache[cacheKey]
    if (!texture) {
      const graphics = new PIXI.Graphics().rect(0, 0, size, size).fill({ color })
      texture = app.renderer.generateTexture(graphics)
      particleTextureCache[cacheKey] = texture
      graphics.destroy()
    }

    const sprite = new PIXI.Sprite(texture)
    sprite.anchor.set(0.5)
    containers.particles.addChild(sprite)

    const angle = Math.random() * Math.PI * 2
    const scatter = Math.random() * SPRITE_SIZE * 0.3

    const particle = {
      sprite,
      x: emitter.x + Math.cos(angle) * scatter,
      y: emitter.y + Math.sin(angle) * scatter,
      vx: (Math.random() - 0.5) * 0.04,
      vy: -0.02 - Math.random() * 0.04,
      gravity: 0.003,
      rotation: Math.random() * Math.PI * 2,
      rotationSpeed: (Math.random() - 0.5) * 0.1,
      life: 1,
      decay: 0.04 + Math.random() * 0.04
    }

    emitter.particles.push(particle)
  }
}

/**
 * Create walk-on-sand particles — beige/tan dust motes drifting sideways
 * @param {Object} emitter - The emitter to add particles to
 */
function createWalkSandParticles(emitter) {
  const SPRITE_SIZE = getTileSize()
  const particleCount = 2 + Math.random() * 2 | 0
  const colors = [0xDDCC88, 0xCCBB77, 0xEEDD99, 0xD4B860, 0xC8A84B]

  for (let i = 0; i < particleCount; i++) {
    const size = 1 + (Math.random() * 2) | 0
    const color = colors[Math.floor(Math.random() * colors.length)]
    const cacheKey = `rect_${size}_${color}`

    let texture = particleTextureCache[cacheKey]
    if (!texture) {
      const graphics = new PIXI.Graphics().rect(0, 0, size, size).fill({ color })
      texture = app.renderer.generateTexture(graphics)
      particleTextureCache[cacheKey] = texture
      graphics.destroy()
    }

    const sprite = new PIXI.Sprite(texture)
    sprite.anchor.set(0.5)
    containers.particles.addChild(sprite)

    const particle = {
      sprite,
      x: emitter.x + (Math.random() - 0.5) * SPRITE_SIZE * 0.4,
      y: emitter.y + (Math.random() - 0.5) * SPRITE_SIZE * 0.2,
      vx: (Math.random() - 0.5) * 0.08,
      vy: -0.01 - Math.random() * 0.02,
      gravity: 0.002,
      rotation: Math.random() * Math.PI * 2,
      rotationSpeed: (Math.random() - 0.5) * 0.06,
      life: 1,
      decay: 0.025 + Math.random() * 0.025
    }

    emitter.particles.push(particle)
  }
}

/**
 * Create walk-on-water particles — small blue/white droplets that burst up and fall back
 * @param {Object} emitter - The emitter to add particles to
 */
function createWalkWaterParticles(emitter) {
  const SPRITE_SIZE = getTileSize()
  const particleCount = 3 + Math.random() * 3 | 0
  const colors = [0xFFFFFF, 0xCCEEFF, 0xAADDFF, 0x88CCFF, 0x66BBFF]

  for (let i = 0; i < particleCount; i++) {
    const size = 1 + (Math.random() * 2) | 0
    const color = colors[Math.floor(Math.random() * colors.length)]
    const cacheKey = `rect_${size}_${color}`

    let texture = particleTextureCache[cacheKey]
    if (!texture) {
      const graphics = new PIXI.Graphics().rect(0, 0, size, size).fill({ color })
      texture = app.renderer.generateTexture(graphics)
      particleTextureCache[cacheKey] = texture
      graphics.destroy()
    }

    const sprite = new PIXI.Sprite(texture)
    sprite.anchor.set(0.5)
    containers.particles.addChild(sprite)

    const angle = Math.random() * Math.PI * 2
    const scatter = Math.random() * SPRITE_SIZE * 0.25

    const particle = {
      sprite,
      x: emitter.x + Math.cos(angle) * scatter,
      y: emitter.y + Math.sin(angle) * scatter,
      vx: (Math.random() - 0.5) * 0.06,
      vy: -0.05 - Math.random() * 0.08,  // burst upward
      gravity: 0.007,                     // falls back quickly
      rotation: Math.random() * Math.PI * 2,
      rotationSpeed: (Math.random() - 0.5) * 0.12,
      life: 1,
      decay: 0.03 + Math.random() * 0.03
    }

    emitter.particles.push(particle)
  }
}

/**
 * Create walk-on-tree particles — green leaf bits and brown bark chips
 * @param {Object} emitter - The emitter to add particles to
 */
function createWalkTreeParticles(emitter) {
  const SPRITE_SIZE = getTileSize()
  const particleCount = 2 + Math.random() * 2 | 0
  const colors = [0x558844, 0x66AA55, 0x447733, 0xAA7744, 0x886633]

  for (let i = 0; i < particleCount; i++) {
    const size = 1 + (Math.random() * 2) | 0
    const color = colors[Math.floor(Math.random() * colors.length)]
    const cacheKey = `rect_${size}_${color}`

    let texture = particleTextureCache[cacheKey]
    if (!texture) {
      const graphics = new PIXI.Graphics().rect(0, 0, size, size).fill({ color })
      texture = app.renderer.generateTexture(graphics)
      particleTextureCache[cacheKey] = texture
      graphics.destroy()
    }

    const sprite = new PIXI.Sprite(texture)
    sprite.anchor.set(0.5)
    containers.particles.addChild(sprite)

    const angle = Math.random() * Math.PI * 2
    const scatter = Math.random() * SPRITE_SIZE * 0.3

    const particle = {
      sprite,
      x: emitter.x + Math.cos(angle) * scatter,
      y: emitter.y + Math.sin(angle) * scatter,
      vx: (Math.random() - 0.5) * 0.06,
      vy: -0.03 - Math.random() * 0.05,
      gravity: 0.004,
      rotation: Math.random() * Math.PI * 2,
      rotationSpeed: (Math.random() - 0.5) * 0.15,
      life: 1,
      decay: 0.03 + Math.random() * 0.03
    }

    emitter.particles.push(particle)
  }
}

/**
 * Update all particle emitters
 * @param {number} delay - Time elapsed since last update (ms)
 */
async function updateAllParticles(delay) {
  // Skip if game is paused
  if (gameState.gameStatus !== 'playing' && gameState.gameStatus !== 'menu') return
  
  // Get view transform and dimensions for culling
  const viewTransform = gameState.UI?.mouse?.getViewTransform()
  const { width: canvasWidth, height: canvasHeight } = getCanvasDimensions()
  
  // Update each emitter
  for (const emitter of activeEmitters) {
    // Update emitter age
    emitter.age += delay
    
    // Check if emitter should be removed
    if (emitter.age >= emitter.duration) {
      // Clean up remaining particles
      for (const particle of emitter.particles) {
        if (particle.sprite?.parent) {
          particle.sprite.parent.removeChild(particle.sprite)
        }
        if (particle.sprite?.destroy) {
          // Only destroy the sprite, not the cached texture
          particle.sprite.destroy()
        }
      }
      activeEmitters.delete(emitter)
      continue
    }
    
    // Update particles for this emitter
    for (let i = emitter.particles.length - 1; i >= 0; i--) {
      const particle = emitter.particles[i]
      
      // Update position
      particle.x += particle.vx
      particle.y += particle.vy
      
      // Apply gravity
      particle.vy += particle.gravity
      
      // Update rotation
      particle.rotation += particle.rotationSpeed
      
      // Update life
      particle.life -= particle.decay * (delay / 16)
      
      // Remove if dead
      if (particle.life <= 0) {
        if (particle.sprite.parent) {
          particle.sprite.parent.removeChild(particle.sprite)
        }
        // Only destroy the sprite, not the cached texture
        particle.sprite.destroy()
        emitter.particles.splice(i, 1)
        continue
      }

      // Culling logic
      if (viewTransform && !particle.uiParticle) {
        const screenX = (particle.x - viewTransform.x) * viewTransform.scale
        const screenY = (particle.y - viewTransform.y) * viewTransform.scale
        
        // Check if particle is outside the viewport (with a small buffer)
        if (screenX < -2 || screenX > canvasWidth + 2 || screenY < -2 || screenY > canvasHeight + 2) {
          particle.sprite.visible = false
          continue // Skip rendering updates for offscreen particles
        }
      }
      
      // Ensure particle is visible if it's onscreen
      particle.sprite.visible = true
      
      // Update sprite
      particle.sprite.position.set(particle.x, particle.y)
      particle.sprite.rotation = particle.rotation
      particle.sprite.alpha = particle.life
      
      // Apply scaling effect
      const scale = 0.5 + particle.life * 0.5
      particle.sprite.scale.set(scale, scale)
    }
  }
  
  // Apply transform to container
  if (viewTransform) {
    containers.particles.scale.set(viewTransform.scale, viewTransform.scale)
    containers.particles.position.set(
      -viewTransform.x * viewTransform.scale,
      -viewTransform.y * viewTransform.scale
    )
  }
}

/**
 * Draw all particles
 * This function doesn't do much since particles are auto-drawn by Pixi.js
 * It's here for completeness and potential future optimizations
 */
function drawParticles() {
  // Particles are automatically drawn by Pixi, nothing needed here
}