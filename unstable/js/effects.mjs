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

export { clearEffects, getBuildingEffect, initEffects, updateEffects }

'use strict'

import { initAttackAlerts } from 'attackAlerts'
import { playBuildingSound } from 'audio'
import { clearChestSprites, initChestSprites } from 'chestSprites'
import { getDaylight } from 'daylight'
import { getTileSize } from 'dimensions'
import { loadGameSounds, playSoundAt } from 'gameSounds'
import { MarkType, addMark, clearMarks, followSteps } from 'groundMarks'
import { clearLastSeen, onTreeDepleted } from 'lastSeen'
import { addFlash, clearFlashes } from 'lighting'
import { ParticleEffect, createParticleEmitter } from 'particles'
import { getProjectiles } from 'projectile'
import { addRemains, clearRemains } from 'remains'
import { viewport, worldObjectSpriteMap } from 'renderer'
import { getGameTime } from 'simulation'
import gameState from 'state'
import { TICK_MS } from 'tick'
import { flashUnit } from 'unitSprites'
import { isPositionVisible } from 'visibility'
import { isGusty } from 'wind'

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

// What comes out of a building, from several `spots` of it (in tiles)
const CAMPFIRE = { effect: ParticleEffect.CAMPFIRE_SMOKE, interval: 350, duration: 3500, spots: [[0.75, 0.5]] }
const SMOKE = { effect: ParticleEffect.BUILDING_SMOKE, interval: 170, duration: 3000, spots: [[0.55, 0.25]] }
const FIRE = { effect: ParticleEffect.BUILDING_FIRE, interval: 140, duration: 2000 }
const FIRE_SPOTS = [[0.7, 0.4], [0.28, 0.6], [0.5, 0.78]]

const timers = new WeakMap() // Unit, building or projectile → time since its last particle burst (ms)
const levels = new WeakMap() // Unit → its level at the previous tick
const shot = new WeakSet() // Projectiles whose sound has been played

/** Forget what the previous game has left on the ground */
function clearEffects() {
  clearRemains()
  clearLastSeen()
  clearChestSprites()
  clearMarks()
  clearFlashes()
}

/** Follow the events of the simulation. Call once, when the page loads. */
function initEffects() {
  const on = (event, callback) => gameState.events.on(event, callback)

  initAttackAlerts()
  initChestSprites()
  on('game-status-changed', (status) => {
    if (status === 'playing') loadGameSounds()
    if (status === 'initialize') clearEffects()
  })

  on('unit-died', ({ unit }) => {
    emitOn(unit, ParticleEffect.UNIT_DEATH, 1000)
    addRemains(unit)
  })
  on('target-hit', ({ target, continuous }) => {
    if (target.currentNode) flashUnit(target)
    if (continuous && Math.random() >= 0.36) return // Hit at each tick: 36% of them are enough
    emitOn(target, ParticleEffect.UNIT_ATTACK, 500)
    if (!continuous) playSoundOn(target, 'melee')
  })
  on('projectile-hit', ({ projectile: { kind, x, y, target } }) => {
    if (target.currentNode) flashUnit(target)
    createParticleEmitter(PROJECTILE_EFFECTS[kind].impact, { x, y, duration: PROJECTILE_EFFECTS[kind].impactDuration })
    leaveImpact(kind, x, y, target)
  })
  on('worker-gathering', ({ resource, x, y }) => {
    if (GATHERING_SOUNDS[resource]) playSoundOnTile(x, y, GATHERING_SOUNDS[resource])
    if (Math.random() < 0.28) emitOnTile(x, y, GATHERING_EFFECTS[resource], 800) // Occasionally, not every tick
  })
  on('tree-depleted', onTreeDepleted)
  on('building-repairing', ({ building }) => {
    playSoundOn(building, 'repair')
    if (Math.random() < 0.28) emitOn(building, ParticleEffect.WOOD_HARVEST, 800)
  })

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
  for (const event of ['research-finished', 'load-improved']) {
    on(event, ({ building, player }) => {
      if (isPositionVisible(building.x, building.y)) emitOn(building, ParticleEffect.LEVEL_UP, 1200)
      if (player === gameState.humanPlayer) playBuildingSound()
    })
  }
  on('chest-opened', ({ chest: { x, y } }) => {
    if (!isPositionVisible(x, y)) return
    emitOnTile(x, y, ParticleEffect.GOLD_SPARKLE, 1500)
    playSoundOnTile(x, y, 'chest')
  })
  on('building-destroyed', ({ building }) => {
    emitOn(building, ParticleEffect.BUILDING_COLLAPSE, 2500)
    const SPRITE_SIZE = getTileSize()
    for (const { x, y } of [building, building.extraTile].filter(Boolean)) {
      const place = { x: (x + 0.5) * SPRITE_SIZE, y: (y + 0.6) * SPRITE_SIZE }
      addMark(MarkType.BURN, place)
      addMark(MarkType.RUBBLE, place)
    }
    playSoundOn(building, 'collapse')
  })
}

/** What a projectile leaves around the place it hits */
function leaveImpact(kind, x, y, target) {
  const SPRITE_SIZE = getTileSize()
  if (kind === 'arrow') { // Some of them end in the ground
    if (Math.random() >= 0.35) return
    const isUnit = !!target.currentNode
    addMark(MarkType.ARROW, {
      x: x + (Math.random() - 0.5) * SPRITE_SIZE, y: (isUnit ? y + 6 : (target.y + 1) * SPRITE_SIZE + 2) + Math.random() * 4,
      rotation: Math.PI / 2 + (Math.random() - 0.5) * 0.9
    })
    return
  }
  const tile = gameState.map[Math.floor(x / SPRITE_SIZE)]?.[Math.floor(y / SPRITE_SIZE)]
  if (kind === 'fireball' && isPositionVisible(Math.floor(x / SPRITE_SIZE), Math.floor(y / SPRITE_SIZE))) {
    addFlash({ x, y, color: 0xFFA040, radius: 3.5, halo: 0.26, duration: 400 })
  }
  if (tile?.type === 'WATER') return
  addMark(kind === 'fireball' ? MarkType.BURN : MarkType.SNOW, { x: x + Math.random() * 4 - 2, y: y + 5 })
}

/** Leaves torn off by the gusts, and fireflies at night, around the trees on the screen */
function animateForest() {
  const SPRITE_SIZE = getTileSize()
  const { night } = getDaylight(getGameTime())
  const isIn = (x, y) => x >= viewport.startX && x < viewport.endX && y >= viewport.startY && y < viewport.endY
  // Each tree has the same chance, whatever their number
  for (const sprite of worldObjectSpriteMap.values()) {
    if (Math.random() > 0.004 || !sprite.visible || !sprite._treeTexture) continue
    const { _tileX: x, _tileY: y } = sprite
    if (!isIn(x, y)) continue
    if (isGusty(x, y)) emitOnTile(x, y, ParticleEffect.FALLING_LEAF, 4000)
    else if (night > 0.5) createParticleEmitter(ParticleEffect.FIREFLY, { x: (x + 0.5) * SPRITE_SIZE, y: (y + 1) * SPRITE_SIZE, duration: 6000 })
  }
}

/** Particles of what lasts: units walking, projectiles in flight, damaged buildings. Call after each tick. */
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

  const SPRITE_SIZE = getTileSize()
  for (const player of gameState.players) {
    for (const building of player.getBuildings()) {
      const shown = getBuildingEffect(building)
      if (!shown || !countBursts(building, shown.interval)) continue
      for (const [x, y] of shown.spots) {
        const place = { x: (building.x + x) * SPRITE_SIZE, y: (building.y + y) * SPRITE_SIZE }
        createParticleEmitter(shown.effect, { ...place, duration: shown.duration })
        if (extraParticles && shown.effect === ParticleEffect.BUILDING_FIRE && Math.random() < 0.25) {
          createParticleEmitter(ParticleEffect.EMBERS, { ...place, duration: 2500 })
        }
      }
    }
  }

  if (!extraParticles) return
  animateForest()
  const time = getGameTime()
  for (const player of gameState.players) {
    for (const unit of player.getUnits()) {
      if (unit.level > (levels.get(unit) ?? unit.level)) emitOn(unit, ParticleEffect.LEVEL_UP, 1200)
      levels.set(unit, unit.level)
      if (unit.animation !== 'walk' || unit.lastMoveUpdate !== time) continue
      followSteps(unit)
      if (!countBursts(unit, WALK_INTERVAL)) continue
      const tile = gameState.map[Math.round(unit.x / SPRITE_SIZE)]?.[Math.round(unit.y / SPRITE_SIZE)]
      const effect = WALK_EFFECTS[tile?.type]
      if (effect) createParticleEmitter(effect, { x: unit.x + SPRITE_SIZE / 2, y: unit.y + SPRITE_SIZE * 0.9, duration: 400 })
      if (tile?.type === 'WATER') createParticleEmitter(ParticleEffect.RIPPLE, { x: unit.x + SPRITE_SIZE / 2, y: unit.y + SPRITE_SIZE * 0.8, duration: 1200 })
    }
  }
}

/** Smoke or flames of a building: smoke first, then a fire that spreads as it loses its life */
function getBuildingEffect({ life, maxLife, isInitialTent }) {
  const health = life / maxLife
  const fires = health < 1 / 3 ? 3 : health <= 1 / 2 ? 2 : health <= 2 / 3 ? 1 : 0
  if (fires) return { ...FIRE, spots: FIRE_SPOTS.slice(0, fires) }
  if (health <= 3 / 4) return SMOKE
  return isInitialTent && gameState.settings.extraParticles ? CAMPFIRE : null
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
