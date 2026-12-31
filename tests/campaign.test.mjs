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
 * Tests of the campaign: its real levels, played to the end, then what their files can ask for.
 */

import { existsSync, readFileSync } from 'node:fs'
import { test, assertEqual } from './testRunner.mjs'
import { playLevel, readLevel } from './campaignPlayer.mjs'
import { Building } from 'building'
import gameState from 'state'

const root = new URL('../', import.meta.url)
const { levels } = JSON.parse(readFileSync(new URL('campaigns/manifest.json', root), 'utf8'))

test('Each level of the campaign has its map and its texts', () => {
  const texts = JSON.parse(readFileSync(new URL('locales/en.json', root), 'utf8'))
  const hasText = (key) => typeof key.split('.').reduce((part, name) => part?.[name], texts) === 'string'
  for (const { id } of levels) {
    const level = readLevel(id)
    assertEqual(existsSync(new URL(`maps/${level.mapId}.json`, root)), true, `Map of ${id}:`)
    const asked = level.phases.flatMap(({ bannerText, goals, narratives }) =>
      [bannerText, ...goals.flatMap(({ title, description }) => [title, description]), ...narratives.map(({ message }) => message)])
    assertEqual(asked.filter(key => !hasText(key)).join(', '), '', `Texts missing in ${id}:`)
  }
})

for (const { id } of levels) {
  test(`The level ${id} can be won by doing only what it asks for`, async () => {
    const level = readLevel(id)
    const { status, seconds, phases } = await playLevel(level)
    assertEqual(status, 'win', `After ${seconds} seconds:`)
    assertEqual(Object.keys(phases).join(), level.phases.map(phase => phase.id).join(), 'Phases:')
  })
}

test('An enemy destroyed too early does not block the second level', async () => {
  const level = readLevel('02_tutorial')
  let isDestroyed = false
  const { status, seconds } = await playLevel(level, {
    onSecond: () => {
      if (isDestroyed) return
      isDestroyed = true
      const [enemy] = gameState.aiPlayers
      ;[...enemy.getUnits(), ...enemy.getBuildings()].forEach(entity => { entity.life = 0 })
    }
  })
  assertEqual(status, 'win', `After ${seconds} seconds:`)
})

test('The third level is lost without the units it teaches', async () => {
  const level = readLevel('03_counters')
  const { goals } = level.phases[2]
  goals.splice(goals.findIndex(({ id }) => id === 'arcana'), 1)
  const { status, seconds } = await playLevel(level)
  assertEqual(status, 'gameOver', `Without mages, after ${seconds} seconds:`)
})

// ── What a level can ask for ───────────────────────────────────

const never = { id: 'never', type: 'has_buildings', buildingKey: 'citadel', count: 1 }
const wave = (trigger, waveTag, unitClass, count = 1) => ({ action: 'send_wave', waveTag, units: [{ unitClass, count }], ...trigger })
const enemies = (unitClass) => gameState.aiPlayers[0].getUnits().filter(unit => unit.constructor.name === unitClass).length

/** Play a level made for a test, on the map of the second one, and look at it at each second */
const playTest = (phases, ai, maxSeconds, onSecond) =>
  playLevel({ id: 'test', mapId: 'campaigns/02_tutorial', phases, ai }, { isPassive: true, maxMinutes: maxSeconds / 60, onSecond })

test('Several waves can come at the same time', async () => {
  const start = { trigger: 'on_phase_start', phaseId: 'first' }
  const later = { trigger: 'on_time', seconds: 2 }
  await playTest([{ id: 'first', goals: [never] }], {
    script: [wave(start, 'a', 'Soldier'), wave(start, 'b', 'Archer'), wave(later, 'c', 'Mage'), wave(later, 'd', 'Knight')]
  }, 3)
  assertEqual(['Soldier', 'Archer', 'Mage', 'Knight'].map(enemies).join(), '1,1,1,1', 'Soldiers, archers, mages, knights:')
})

test('The time of a wave can be counted from the start of a phase', async () => {
  const seen = []
  const first = { id: 'first', goals: [{ id: 'soldier', type: 'has_units', unitClass: 'Soldier', count: 1 }] }
  const script = [wave({ trigger: 'on_time', seconds: 3, phaseId: 'second' }, 'a', 'Mage')]
  await playTest([first, { id: 'second', goals: [never] }], { script }, 9, seconds => {
    if (seconds === 4) gameState.humanPlayer.addSoldier(12, 60) // Ends the first phase
    seen.push(enemies('Mage'))
  })
  assertEqual(seen.indexOf(1) + 1, 7, 'Second of its arrival:')
})

test('A wave sent before the phase that asks to kill it counts', async () => {
  const first = { id: 'first', goals: [{ id: 'towers', type: 'has_buildings', buildingKey: 'tower', count: 3 }] } // Already there
  const second = { id: 'second', goals: [{ id: 'kill', type: 'kill_units', waveTag: 'a' }] }
  const script = [wave({ trigger: 'on_phase_complete', phaseId: 'first' }, 'a', 'Soldier', 2)]
  const { status, seconds } = await playTest([first, second], { script }, 5, seconds => {
    const soldiers = gameState.aiPlayers[0].getUnits().filter(unit => unit.constructor.name === 'Soldier')
    if (seconds <= 2) soldiers[0].life = 0
  })
  assertEqual([status, seconds].join(), 'win,2', 'Won with the second soldier:')
})

test('The AI plays from the start when the level says so', async () => {
  const count = { true: 0, false: 0 }
  for (const enabled of [true, false]) {
    await playTest([{ id: 'first', goals: [never] }], { enabled }, 60)
    count[enabled] = gameState.aiPlayers[0].getBuildings().length
  }
  assertEqual(count.false, 3, 'Buildings of the map only:')
  assertEqual(count.true > 3, true, 'It should have built something.')
})

test('A combat building goes on training without any enemy', async () => {
  await playTest([{ id: 'first', goals: [never] }], {}, 20, seconds => {
    const [enemy] = gameState.aiPlayers
    ;[...enemy.getUnits(), ...enemy.getBuildings()].forEach(entity => { entity.life = 0 })
    if (seconds === 1) gameState.humanPlayer.addBuilding(12, 60, Building.TYPES.BARRACKS)
  })
  assertEqual(gameState.humanPlayer.getUnits().some(unit => unit.constructor.name === 'Soldier'), true, 'A soldier:')
})
