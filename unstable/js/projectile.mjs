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

export { FireballProjectile, Projectile, SnowballProjectile, getProjectiles, resetProjectiles, updateProjectiles }

'use strict'

import { getTileSize } from 'dimensions'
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
   * @param {Player} owner - Player who fired it
   * @param {number} speed - Travel speed in pixels per second
   */
  constructor(x, y, target, damage, owner, speed = getTileSize() * 6) {
    this.x = x
    this.y = y
    this.target = target
    this.damage = damage
    this.owner = owner
    this.shooter = null // Unit that fired it, if any: it gains experience from what it kills
    this.speed = speed
    this.alive = true
    this.kind = 'arrow' // 'arrow', 'fireball' or 'snowball': how it is displayed, and what resists it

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
      if (this.target.life > 0) {
        this.target.life -= this.damage * (this.target.damageFactors?.[this.kind] ?? 1)
        this.target.lastHitBy = this.owner
        if (this.target.life <= 0) this.shooter?.creditKill()
      }
      this.alive = false
      gameState.events.emit('projectile-hit', { projectile: this })
      return
    }

    const moveDistance = this.speed * delay / 1000
    const ratio = Math.min(moveDistance / dist, 1)
    this.x += dx * ratio
    this.y += dy * ratio
  }
}

/** Fireball fired by a Mage. Slower than an arrow. */
class FireballProjectile extends Projectile {
  constructor(x, y, target, damage, owner) {
    super(x, y, target, damage, owner, getTileSize() * 3)
    this.kind = 'fireball'
  }
}

/** Snowball. Slower than an arrow. */
class SnowballProjectile extends Projectile {
  constructor(x, y, target, damage, owner) {
    super(x, y, target, damage, owner, getTileSize() * 4)
    this.kind = 'snowball'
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

/** The projectiles in flight */
function getProjectiles() {
  return activeProjectiles
}

/** Remove all projectiles. Call when starting a new game. */
function resetProjectiles() {
  activeProjectiles.clear()
}
