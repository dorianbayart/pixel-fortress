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

export { initEffects, updateEffects }

'use strict'

import { initAttackAlerts } from 'attackAlerts'
import { playBuildingSound } from 'audio'
import { getTileSize } from 'dimensions'
import { loadGameSounds, playSoundAt } from 'gameSounds'
import { ParticleEffect, createParticleEmitter } from 'particles'
import { getProjectiles } from 'projectile'
import { addRemains, clearRemains } from 'remains'
import { getGameTime } from 'simulation'
import gameState from 'state'
import { showDepletedTree } from 'terrainSprites'
import { TICK_MS } from 'tick'
import { isPositionVisible } from 'visibility'

/**
 * Particles and sounds of what happens in the simulation. The simulation knows nothing of them:
 * it emits events, or this module looks at its state after each tick.
 */

const GATHERING_EFFECTS = {
  wood: ParticleEffect.WOOD_HARVEST,
  stone: ParticleEffect.STONE_MINE,
  water: ParticleEffect.WATER_COLLECT,
  gold: ParticleEffect.GOLD_SPARKLE
}

const GATHERING_SOUNDS = { wood: 'chop', stone: 'mine', gold: 'mine' }

const PROJECTILE_EFFECTS = {
  arrow: { sound: 'arrow', impact: ParticleEffect.ARROW_IMPACT, impactDuration: 600, trail: ParticleEffect.ARROW_TRAIL, trailDuration: 300, trailInterval: 50, isExtra: true },
  fireball: { sound: 'fireball', impact: ParticleEffect.FIREBALL_IMPACT, impactDuration: 1500, trail: ParticleEffect.FIREBALL_TRAIL, trailDuration: 800, trailInterval: 20 },
  snowball: { impact: ParticleEffect.SNOWBALL_IMPACT, impactDuration: 1000, trail: ParticleEffect.SNOWBALL_TRAIL, trailDuration: 600, trailInterval: 25 }
}

const WALK_EFFECTS = {
  GRASS: ParticleEffect.WALK_GRASS,
  SAND: ParticleEffect.WALK_SAND,
  WATER: ParticleEffect.WALK_WATER,
  TREE: ParticleEffect.WALK_TREE,
  DEPLETED_TREE: ParticleEffect.WALK_TREE
}
const WALK_INTERVAL = 250 // Time of game between two particle bursts of a walking unit (ms)
const SMOKE_INTERVAL = 350 // Same for the smoke of a camp fire

const timers = new WeakMap() // Unit, building or projectile → time since its last particle burst (ms)
const shot = new WeakSet() // Projectiles whose sound has been played

/** Follow the events of the simulation. Call once, when the page loads. */
function initEffects() {
  const on = (event, callback) => gameState.events.on(event, callback)

  initAttackAlerts()
  on('game-status-changed', (status) => {
    if (status === 'playing') loadGameSounds()
    if (status === 'initialize') clearRemains()
  })

  on('unit-died', ({ unit }) => {
    emitOn(unit, ParticleEffect.UNIT_DEATH, 1000)
    addRemains(unit)
  })
  on('target-hit', ({ target, continuous }) => {
    if (continuous && Math.random() >= 0.36) return // Hit at each tick: 36% of them are enough
    emitOn(target, ParticleEffect.UNIT_ATTACK, 500)
    if (!continuous) playSoundOn(target, 'melee')
  })
  on('projectile-hit', ({ projectile: { kind, x, y } }) => {
    createParticleEmitter(PROJECTILE_EFFECTS[kind].impact, { x, y, duration: PROJECTILE_EFFECTS[kind].impactDuration })
  })
  on('worker-gathering', ({ resource, x, y }) => {
    if (GATHERING_SOUNDS[resource]) playSoundOnTile(x, y, GATHERING_SOUNDS[resource])
    if (Math.random() < 0.28) emitOnTile(x, y, GATHERING_EFFECTS[resource], 800) // Occasionally, not every tick
  })
  on('tree-depleted', ({ x, y }) => showDepletedTree(x, y))

  on('building-built', ({ building, player }) => {
    emitOn(building, ParticleEffect.BUILDING_PLACE, 1500)
    if (player === gameState.humanPlayer || isPositionVisible(building.x, building.y)) playBuildingSound()
  })
  for (const event of ['building-upgraded', 'building-specialized', 'tower-specialized']) {
    on(event, ({ building, player }) => {
      emitOn(building, ParticleEffect.BUILDING_PLACE, 1500)
      if (player === gameState.humanPlayer) playBuildingSound()
    })
  }
  on('building-destroyed', ({ building }) => {
    emitOn(building, ParticleEffect.UNIT_DEATH, 1000)
    playSoundOn(building, 'collapse')
  })
}

/** Particles of what lasts: units walking, projectiles in flight. Call after each tick. */
function updateEffects() {
  const { extraParticles } = gameState.settings

  for (const projectile of getProjectiles()) {
    const { sound, trail, trailDuration, trailInterval, isExtra } = PROJECTILE_EFFECTS[projectile.kind]
    if (sound && !shot.has(projectile)) {
      shot.add(projectile)
      playSoundOnTile(Math.floor(projectile.x / getTileSize()), Math.floor(projectile.y / getTileSize()), sound)
    }
    if (isExtra && !extraParticles) continue
    for (let bursts = countBursts(projectile, trailInterval); bursts > 0; bursts--) {
      createParticleEmitter(trail, { x: projectile.x, y: projectile.y, duration: trailDuration })
    }
  }

  if (!extraParticles) return
  const time = getGameTime()
  const SPRITE_SIZE = getTileSize()
  for (const player of gameState.players) {
    for (const unit of player.getUnits()) {
      if (unit.animation !== 'walk' || unit.lastMoveUpdate !== time || !countBursts(unit, WALK_INTERVAL)) continue
      const tile = gameState.map[Math.round(unit.x / SPRITE_SIZE)]?.[Math.round(unit.y / SPRITE_SIZE)]
      const effect = WALK_EFFECTS[tile?.type]
      if (effect) createParticleEmitter(effect, { x: unit.x + SPRITE_SIZE / 2, y: unit.y + SPRITE_SIZE * 0.9, duration: 400 })
    }
    for (const building of player.getBuildings()) {
      if (!building.isInitialTent || !countBursts(building, SMOKE_INTERVAL)) continue
      createParticleEmitter(ParticleEffect.CAMPFIRE_SMOKE, { x: (building.x + 0.75) * SPRITE_SIZE, y: (building.y + 0.5) * SPRITE_SIZE, duration: 3500 })
    }
  }
}

/** Add a tick to the timer of a unit, building or projectile, and tell how many particle bursts are due */
function countBursts(entity, interval) {
  const time = (timers.get(entity) ?? 0) + TICK_MS
  timers.set(entity, time % interval)
  return Math.floor(time / interval)
}

/** Particles at the center of a unit or building */
function emitOn(entity, effect, duration) {
  if (!entity.currentNode) return emitOnTile(entity.x, entity.y, effect, duration) // Building
  const SPRITE_SIZE = getTileSize()
  createParticleEmitter(effect, { x: entity.x + SPRITE_SIZE / 2, y: entity.y + SPRITE_SIZE / 2, duration })
}

/** Particles at the center of a tile */
function emitOnTile(x, y, effect, duration) {
  const SPRITE_SIZE = getTileSize()
  createParticleEmitter(effect, { x: x * SPRITE_SIZE + SPRITE_SIZE / 2, y: y * SPRITE_SIZE + SPRITE_SIZE / 2, duration })
}

/** Sound of a unit or building */
function playSoundOn(entity, name) {
  if (!entity.currentNode) return playSoundOnTile(entity.x, entity.y, name) // Building
  const SPRITE_SIZE = getTileSize()
  playSoundOnTile(Math.round(entity.x / SPRITE_SIZE), Math.round(entity.y / SPRITE_SIZE), name)
}

/** Sound of a tile, unless the fog of war hides it */
function playSoundOnTile(x, y, name) {
  if (!gameState.settings.fogOfWar || isPositionVisible(x, y)) playSoundAt(name, x, y)
}
