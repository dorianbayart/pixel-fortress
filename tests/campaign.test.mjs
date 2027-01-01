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
import { ARMIES, playLevel, readLevel } from './campaignPlayer.mjs'
import { Building } from 'building'
import { getChests } from 'chests'
import { getGoals } from 'objectives'
import { searchPathNow } from 'pathfinding'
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
    const { status, seconds, phases } = await playLevel(level, { extras: ARMIES[id] })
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
const playTest = (phases, ai, maxSeconds, onSecond, level = { mapId: 'campaigns/02_tutorial' }) =>
  playLevel({ id: 'test', phases, ai, ...level }, { isPassive: true, maxMinutes: maxSeconds / 60, onSecond })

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
  const { buildings } = JSON.parse(readFileSync(new URL('maps/campaigns/02_tutorial.json', root), 'utf8'))
  const onMap = buildings.filter(({ owner }) => owner === 'ai_1').length + 1 // And its Tent
  assertEqual(count.false, onMap, 'Buildings of the map only:')
  assertEqual(count.true > onMap, true, 'It should have built something.')
})

test('A combat building goes on training without any enemy', async () => {
  await playTest([{ id: 'first', goals: [never] }], {}, 20, seconds => {
    const [enemy] = gameState.aiPlayers
    ;[...enemy.getUnits(), ...enemy.getBuildings()].forEach(entity => { entity.life = 0 })
    if (seconds === 1) gameState.humanPlayer.addBuilding(12, 60, Building.TYPES.BARRACKS)
  })
  assertEqual(gameState.humanPlayer.getUnits().some(unit => unit.constructor.name === 'Soldier'), true, 'A soldier:')
})

/** Two enemies, on the map of the fifth level */
const twoEnemies = { mapId: 'campaigns/05_two_fronts', aiCount: 2 }
const destroy = (player) => [...player.getUnits(), ...player.getBuildings()].forEach(entity => { entity.life = 0 })

test('Each enemy sends its own waves, and one without a Tent loses everything', async () => {
  const script = [{ ...wave({ trigger: 'on_time', seconds: 2 }, 'east', 'Mage', 2), player: 'ai_2' }]
  const seen = []
  await playTest([{ id: 'first', goals: [never] }], { script, eliminates: true }, 6, seconds => {
    const [west, east] = gameState.aiPlayers
    seen.push([west, east].map(player => player.getUnits().filter(unit => unit.constructor.name === 'Mage').length).join('/'))
    if (seconds === 3) east.getTents().forEach(tent => { tent.life = 0 })
  }, twoEnemies)
  const [west, east] = gameState.aiPlayers
  assertEqual(seen[2], '0/2', 'Mages of the west and of the east:')
  assertEqual([west, east].map(player => player.isEliminated).join(), 'false,true', 'Eliminated:')
  assertEqual(east.getBuildings().length + east.getUnits().length, 0, 'What the east still has:')
})

test('Nobody waits for the wave of an eliminated enemy', async () => {
  const goals = [{ id: 'wave', type: 'kill_units', waveTag: 'east' }, { id: 'east', type: 'eliminate_player', player: 'ai_2' }]
  const script = [{ ...wave({ trigger: 'on_time', seconds: 50, phaseId: 'first' }, 'east', 'Mage'), player: 'ai_2' }]
  const { status, seconds } = await playTest([{ id: 'first', goals }], { script, eliminates: true }, 60, seconds => {
    if (seconds === 2) destroy(gameState.aiPlayers[1])
  }, twoEnemies)
  assertEqual(status, 'win', 'Status:')
  assertEqual(seconds < 6, true, `Won after ${seconds} seconds:`)
})

test('A tower turned into another one reaches its goal', async () => {
  const goals = [{ id: 'sniper', type: 'has_specialized', buildingKey: 'sniperTower', count: 1 }]
  const { status, seconds } = await playTest([{ id: 'first', goals }], {}, 5, seconds => {
    if (seconds !== 2) return
    gameState.humanPlayer.getTowers()[0].specialize(Building.TYPES.TOWER.BRANCHES.find(({ key }) => key === 'sniperTower'))
  })
  assertEqual([status, seconds].join(), 'win,2', 'Status and second:')
})

test('A goal can be to hold for some time', async () => {
  const phases = [{ id: 'first', goals: [{ id: 'dawn', type: 'survive', seconds: 4 }] }]
  const { status, seconds } = await playTest(phases, {}, 10)
  assertEqual(status, 'win', 'Status:')
  assertEqual(Math.abs(seconds - 4) <= 1, true, `Won after ${seconds} seconds:`)
})

test('A level chooses the hour, which never jumps from one phase to the next', async () => {
  const hours = []
  const phases = [
    { id: 'first', hours: [16, 20, 4], goals: [{ id: 'wait', type: 'survive', seconds: 8 }] },
    { id: 'second', hours: [25, 29, 100], goals: [never] }
  ]
  await playTest(phases, {}, 20, () => hours.push(gameState.campaignHour))
  assertEqual(hours[5], 20, 'It waits at the end of its hours:')
  const steps = hours.slice(1).map((hour, index) => hour - hours[index])
  assertEqual(steps.every(step => step >= 0 && step < 1.5), true, `Steps of a second, in hours: ${steps.map(step => step.toFixed(1))}:`)
  assertEqual(hours.at(-1) > 25, true, 'It is night:')
  assertEqual(gameState.campaignHour, null, 'Once the level is left:')
})

test('A wave can come from anywhere, and finds its way to the player', async () => {
  const level = { mapId: 'campaigns/06_until_dawn' }
  const from = { x: 58, y: 38 }
  const script = [{ ...wave({ trigger: 'on_phase_start', phaseId: 'first' }, 'a', 'Knight'), from }]
  const distances = []
  await playTest([{ id: 'first', goals: [never] }], { script }, 12, () => {
    const knight = gameState.aiPlayers[0].getUnits().find(unit => unit.constructor.name === 'Knight')
    const [tent] = gameState.humanPlayer.getTents()
    if (knight) distances.push(Math.hypot(knight.currentNode.x - tent.x, knight.currentNode.y - tent.y))
  }, level)
  assertEqual(distances[0] > 20, true, `Far from the player first (${distances[0]}):`)
  assertEqual(distances.at(-1) < distances[0] - 8, true, `Then nearer (${distances.at(-1)}):`)
})

test('The chests of a level are where it says, and nobody waits for those opened by the enemy', async () => {
  const chests = [{ x: 12, y: 60, contents: { gold: 9 } }, { x: 29, y: 3, contents: { wood: 1 } }]
  const phases = [{ id: 'first', goals: [{ id: 'chests', type: 'open_chests', count: 2 }] }]
  let gold, left
  const { status } = await playTest(phases, {}, 12, seconds => {
    const { humanPlayer, aiPlayers: [enemy] } = gameState
    if (seconds === 1) {
      left = getChests().length
      gold = humanPlayer.getResources().gold
      humanPlayer.addSoldier(12, 60)
    }
    if (seconds === 3) gold = humanPlayer.getResources().gold - gold
    if (seconds === 5) enemy.addSoldier(29, 3)
  }, { mapId: 'campaigns/02_tutorial', chests })
  assertEqual(left, 2, 'Chests at the start:')
  assertEqual(gold >= 9, true, `Gold of the first chest (${gold}):`)
  assertEqual(gameState.humanPlayer.openedChests, 1, 'Opened by the player:')
  assertEqual(status, 'win', 'Status:')
})

test('Each chest of a level can be reached', async () => {
  for (const { id } of levels) {
    const level = readLevel(id)
    if (!level.chests) continue
    await playLevel({ ...level, phases: [{ id: 'first', goals: [never] }], ai: {} }, { isPassive: true, maxMinutes: 1 / 60 })
    const [tent] = gameState.humanPlayer.getTents()
    for (const { x, y } of level.chests) assertEqual(!!searchPathNow(tent.x, tent.y, x, y), true, `${id}, chest on ${x}, ${y}:`)
  }
})

test('An enemy without a Tent has no more workers to kill, and the next phase knows that its Tent is gone', async () => {
  const phases = [
    { id: 'first', goals: [{ id: 'workers', type: 'kill_workers', count: 100 }] },
    { id: 'second', goals: [{ id: 'tent', type: 'kill_building', buildingKey: 'tent', targetPlayer: 'ai' }] }
  ]
  const { status, seconds } = await playTest(phases, {}, 10, seconds => {
    if (seconds === 2) gameState.aiPlayers[0].getTents().forEach(tent => { tent.life = 0 })
  })
  assertEqual(status, 'win', `After ${seconds} seconds:`)
})

test('Only the workers killed by the player count', async () => {
  const goals = [{ id: 'workers', type: 'kill_workers', count: 2 }]
  let progress
  const kill = (killer) => {
    const peon = gameState.aiPlayers[0].addWorker(12, 8)
    peon.lastHitBy = killer
    peon.life = 0
  }
  const { status } = await playTest([{ id: 'first', goals }], {}, 8, seconds => {
    if (seconds === 1) kill(null)
    if (seconds === 2) kill(gameState.humanPlayer)
    if (seconds === 4) { progress = getGoals()[0].progress; kill(gameState.humanPlayer) }
  })
  assertEqual(progress, 0.5, 'After one of its own:')
  assertEqual(status, 'win', 'After two:')
})

test('In a campaign, every worker brings its resources one by one, as in the other games', async () => {
  const brought = {}
  const stopListening = gameState.events.on('resource-gathered', ({ type, amount, player }) => {
    if (player === gameState.humanPlayer) (brought[type] ??= []).push(amount)
  })
  await playLevel(readLevel('02_tutorial'), { maxMinutes: 3 })
  stopListening()
  for (const type of ['wood', 'stone', 'water', 'gold']) {
    assertEqual([...new Set(brought[type].slice(1))].join(), '1', `After the ones given at the start, ${type}:`)
  }
})
