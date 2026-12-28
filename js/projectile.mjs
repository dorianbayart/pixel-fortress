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

export { Projectile, FireballProjectile, SnowballProjectile, updateProjectiles, drawProjectiles, resetProjectiles }

'use strict'

import { getTileSize } from 'dimensions'
import { createParticleEmitter, ParticleEffect } from 'particles'
import * as PIXI from 'pixijs'
import { containers } from 'renderer'
import gameState from 'state'

const activeProjectiles = new Set()

/**
 * A projectile (arrow) fired by a Tower or ranged unit, flying toward a target.
 */
class Projectile {
  /**
   * @param {number} x - Start pixel X position
   * @param {number} y - Start pixel Y position
   * @param {Object} target - Enemy unit or building to fly toward
   * @param {number} damage - Damage dealt on hit
   * @param {number} speed - Travel speed in pixels per second
   */
  constructor(x, y, target, damage, speed = getTileSize() * 6) {
    this.x = x
    this.y = y
    this.target = target
    this.damage = damage
    this.speed = speed
    this.alive = true

    // Offset start position toward target so projectile spawns at the shooter's edge
    this.lastTargetPos = this.getTargetPixelPos()
    const dx = this.lastTargetPos.x - x
    const dy = this.lastTargetPos.y - y
    const dist = Math.sqrt(dx * dx + dy * dy)
    if (dist > 0) {
      const offset = getTileSize() * 0.7
      this.x = x + (dx / dist) * offset
      this.y = y + (dy / dist) * offset
    }

    // Position at the previous tick, to draw smooth movements
    this.previousX = this.x
    this.previousY = this.y

    // Draw the arrow shape once; only position/rotation change each frame
    this.graphics = new PIXI.Graphics()
    this.graphics.rect(-4, -1, 8, 2).fill({ color: 0x6D5226 })
    containers.particles?.addChild(this.graphics)

    this.trailTimer = 0
    this.trailInterval = 50 // ms between arrow trail bursts

    activeProjectiles.add(this)
  }

  /** Returns the target's current center position in pixels */
  getTargetPixelPos() {
    const SPRITE_SIZE = getTileSize()
    if (this.target.currentNode) {
      // Unit: x and y are pixel coords of the tile top-left; add half a tile to reach the center
      return {
        x: this.target.x + SPRITE_SIZE / 2,
        y: this.target.y + SPRITE_SIZE / 2
      }
    }
    // Building: x and y are in tile coordinates; convert to pixel center
    return {
      x: this.target.x * SPRITE_SIZE + SPRITE_SIZE / 2,
      y: this.target.y * SPRITE_SIZE + SPRITE_SIZE / 2
    }
  }

  /**
   * Advance projectile position, check for hit.
   * @param {number} delay - Time elapsed since last update (ms)
   */
  update(delay) {
    if (!this.alive) return

    // Keep tracking the target position while it's alive
    if (this.target.life > 0) {
      this.lastTargetPos = this.getTargetPixelPos()
    }

    const targetPos = this.lastTargetPos
    const dx = targetPos.x - this.x
    const dy = targetPos.y - this.y
    const dist = Math.sqrt(dx * dx + dy * dy)
    const hitRadius = getTileSize() * 0.6

    if (dist <= hitRadius) {
      if (this.target.life > 0) this.target.life -= this.damage
      createParticleEmitter(ParticleEffect.ARROW_IMPACT, { x: this.x, y: this.y, duration: 600 })
      this.destroy()
      return
    }

    const moveDistance = this.speed * delay / 1000
    const ratio = Math.min(moveDistance / dist, 1)
    this.x += dx * ratio
    this.y += dy * ratio

    // Subtle arrow trail, gated on extra particles setting
    if (gameState.settings.extraParticles) {
      this.trailTimer += delay
      while (this.trailTimer >= this.trailInterval) {
        this.trailTimer -= this.trailInterval
        createParticleEmitter(ParticleEffect.ARROW_TRAIL, { x: this.x, y: this.y, duration: 300 })
      }
    }
  }

  /**
   * Place the arrow on screen, pointing at its target.
   * @param {number} progress - Position of the frame between the last two ticks (0 to 1)
   */
  draw(progress) {
    if (!this.graphics) return // Fireballs and snowballs are made of particles only

    this.graphics.position.set(
      this.previousX + (this.x - this.previousX) * progress,
      this.previousY + (this.y - this.previousY) * progress
    )
    this.graphics.rotation = Math.atan2(this.lastTargetPos.y - this.y, this.lastTargetPos.x - this.x)
  }

  /** Remove this projectile from the stage and mark it dead */
  destroy() {
    this.alive = false
    if (this.graphics?.parent) {
      this.graphics.parent.removeChild(this.graphics)
    }
    this.graphics?.destroy()
    this.graphics = null
  }
}

/**
 * A pure-particle fireball projectile fired by a Mage unit.
 * No sprite — the fireball is entirely made of particles.
 */
class FireballProjectile extends Projectile {
  /**
   * @param {number} x - Start pixel X position
   * @param {number} y - Start pixel Y position
   * @param {Object} target - Enemy unit or building to fly toward
   * @param {number} damage - Damage dealt on hit
   */
  constructor(x, y, target, damage) {
    super(x, y, target, damage, getTileSize() * 3)

    // Remove the arrow graphics — fireball is pure particles
    if (this.graphics?.parent) {
      this.graphics.parent.removeChild(this.graphics)
    }
    this.graphics?.destroy()
    this.graphics = null

    this.trailTimer = 0
    this.trailInterval = 20 // ms between trail particle bursts (dense emission)
  }

  update(delay) {
    if (!this.alive) return

    // Keep tracking the target position while it's alive
    if (this.target.life > 0) {
      this.lastTargetPos = this.getTargetPixelPos()
    }

    const targetPos = this.lastTargetPos
    const dx = targetPos.x - this.x
    const dy = targetPos.y - this.y
    const dist = Math.sqrt(dx * dx + dy * dy)
    const hitRadius = getTileSize() * 0.6

    if (dist <= hitRadius) {
      if (this.target.life > 0) this.target.life -= this.damage
      createParticleEmitter(ParticleEffect.FIREBALL_IMPACT, { x: this.x, y: this.y, duration: 1500 })
      this.destroy()
      return
    }

    const moveDistance = this.speed * delay / 1000
    const ratio = Math.min(moveDistance / dist, 1)
    this.x += dx * ratio
    this.y += dy * ratio

    // Emit trail particles — dense enough to form a visible fireball
    this.trailTimer += delay
    while (this.trailTimer >= this.trailInterval) {
      this.trailTimer -= this.trailInterval
      createParticleEmitter(ParticleEffect.FIREBALL_TRAIL, { x: this.x, y: this.y, duration: 800 })
    }
  }

  destroy() {
    this.alive = false
  }
}

/**
 * A pure-particle snowball projectile.
 * Slower than an arrow, leaves a snow dust trail, and bursts into snow on impact.
 */
class SnowballProjectile extends Projectile {
  /**
   * @param {number} x - Start pixel X position
   * @param {number} y - Start pixel Y position
   * @param {Object} target - Enemy unit or building to fly toward
   * @param {number} damage - Damage dealt on hit
   */
  constructor(x, y, target, damage) {
    super(x, y, target, damage, getTileSize() * 4)

    // Remove the arrow graphics — snowball is pure particles
    if (this.graphics?.parent) {
      this.graphics.parent.removeChild(this.graphics)
    }
    this.graphics?.destroy()
    this.graphics = null

    this.trailTimer = 0
    this.trailInterval = 25 // ms between trail bursts
  }

  update(delay) {
    if (!this.alive) return

    if (this.target.life > 0) {
      this.lastTargetPos = this.getTargetPixelPos()
    }

    const targetPos = this.lastTargetPos
    const dx = targetPos.x - this.x
    const dy = targetPos.y - this.y
    const dist = Math.sqrt(dx * dx + dy * dy)
    const hitRadius = getTileSize() * 0.6

    if (dist <= hitRadius) {
      if (this.target.life > 0) this.target.life -= this.damage
      createParticleEmitter(ParticleEffect.SNOWBALL_IMPACT, { x: this.x, y: this.y, duration: 1000 })
      this.destroy()
      return
    }

    const moveDistance = this.speed * delay / 1000
    const ratio = Math.min(moveDistance / dist, 1)
    this.x += dx * ratio
    this.y += dy * ratio

    this.trailTimer += delay
    while (this.trailTimer >= this.trailInterval) {
      this.trailTimer -= this.trailInterval
      createParticleEmitter(ParticleEffect.SNOWBALL_TRAIL, { x: this.x, y: this.y, duration: 600 })
    }
  }

  destroy() {
    this.alive = false
  }
}

/**
 * Advance all active projectiles.
 * Call once per simulation tick.
 * @param {number} delay - Time elapsed since last update (ms)
 */
function updateProjectiles(delay) {
  for (const projectile of activeProjectiles) {
    projectile.previousX = projectile.x
    projectile.previousY = projectile.y
    projectile.update(delay)
    if (!projectile.alive) {
      activeProjectiles.delete(projectile)
    }
  }
}

/**
 * Draw all active projectiles.
 * Call once per frame.
 * @param {number} progress - Position of the frame between the last two ticks (0 to 1)
 */
function drawProjectiles(progress) {
  for (const projectile of activeProjectiles) {
    projectile.draw(progress)
  }
}

/**
 * Destroy all active projectiles.
 * Call when starting or resetting a game session.
 */
function resetProjectiles() {
  for (const projectile of activeProjectiles) {
    projectile.destroy()
  }
  activeProjectiles.clear()
}
