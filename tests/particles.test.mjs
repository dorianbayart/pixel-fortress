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

/**
 * Tests for the particles
 */

import { test, assertClose, assertEqual } from './testRunner.mjs'
import 'gameLoop' // Same loading order as the game: the display modules import each other
import { getBuildingEffect } from 'effects'
import { ParticleEffect, createParticleEmitter, updateAllParticles } from 'particles'
import { containers } from 'renderer'
import gameState from 'state'

const DURATION = 1e6

/** Run with a place for the particles to be drawn, and the same random numbers each time */
function withParticles(run) {
  const { random } = Math
  const { gameStatus } = gameState
  const previous = { ...containers }
  containers.particles = containers.glow = containers.ground = containers.ui = globalThis.__anything // Drawn by PixiJS
  gameState.updateSettings({ fogOfWar: false })
  gameState._gameStatus = 'playing'
  try {
    run((seed) => { Math.random = () => (seed = seed * 16807 % 2147483647) / 2147483647 })
  } finally {
    Math.random = random
    gameState._gameStatus = gameStatus
    Object.assign(containers, previous)
  }
}

test('Particles follow the same path at any number of images per second', () => withParticles(setSeed => {
  const positionAfter = (ms, fps) => {
    setSeed(7)
    const { particles: [particle] } = createParticleEmitter(ParticleEffect.WOOD_HARVEST, { x: 100, y: 100, duration: DURATION })
    particle.decay = 0
    for (let i = 0; i < ms * fps / 1000; i++) updateAllParticles(1000 / fps)
    return { x: particle.x, y: particle.y }
  }
  const reference = positionAfter(500, 60)
  for (const fps of [30, 144]) {
    const { x, y } = positionAfter(500, fps)
    assertClose(x, reference.x, 0.01, `x at ${fps} FPS:`)
    assertClose(y, reference.y, 0.01, `y at ${fps} FPS:`)
  }
}))

test('Every effect makes particles, which fade away', () => withParticles(setSeed => {
  setSeed(7)
  for (const [name, effect] of Object.entries(ParticleEffect)) {
    const emitter = createParticleEmitter(effect, { x: 100, y: 100, duration: DURATION })
    assertEqual(emitter.particles.length > 0, true, `${name}, particles at the start:`)
    const values = emitter.particles.flatMap(({ sprite, ...numbers }) => Object.values(numbers))
    assertEqual(values.filter(value => typeof value !== 'boolean').every(Number.isFinite), true, `${name}, all its settings are numbers:`)
    for (let i = 0; i < 200; i++) updateAllParticles(16)
    assertEqual(emitter.particles.length, 0, `${name}, particles at the end:`)
  }
}))

test('A damaged building smokes, then its fire spreads', () => {
  const look = (life) => {
    const shown = getBuildingEffect({ life, maxLife: 120 })
    return shown?.effect === ParticleEffect.BUILDING_FIRE ? shown.spots.length : shown?.effect ?? 'nothing'
  }
  const looks = [120, 91, 90, 81, 80, 61, 60, 40, 39, 1].map(life => `${life}: ${look(life)}`).join(', ')
  assertEqual(looks, '120: nothing, 91: nothing, 90: building_smoke, 81: building_smoke, 80: 1, 61: 1, 60: 2, 40: 2, 39: 3, 1: 3', 'Life left, and number of fires:')
})
