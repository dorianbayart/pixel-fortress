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
 * Tests of what tells the player how the game goes: sounds, attack alerts, stats of the summary.
 */

import { existsSync, readFileSync } from 'node:fs'
import { getAttackAlerts, initAttackAlerts } from 'attackAlerts'
import { Building } from 'building'
import { getTileSize } from 'dimensions'
import { GAME_SOUNDS } from 'gameSounds'
import { Player, PlayerType } from 'players'
import { getLevelStats, initLevelStats } from 'playerStats'
import { nextTick, resetSimulation } from 'simulation'
import gameState from 'state'
import { TICK_MS } from 'tick'
import { test, assertDeepEqual, assertEqual } from './testRunner.mjs'

const root = new URL('../', import.meta.url)

const newGame = () => {
  gameState.gameStatus = 'initialize' // Forgets the attacks of the previous test
  gameState.gameStatus = 'menu'
  gameState.updateSettings({ gameMode: 'classic' })
  gameState.clearHumanPlayer()
  gameState.clearAiPlayers()
  gameState.map = Array.from({ length: 60 }, () => Array.from({ length: 60 }, () => ({ type: 'GRASS', weight: 1 })))
  resetSimulation()
  return { human: new Player(PlayerType.HUMAN), ai: new Player(PlayerType.AI) }
}
const wait = (duration) => { for (let time = 0; time < duration; time += TICK_MS) nextTick() }
const hit = (target) => gameState.events.emit('target-hit', { target })
const places = () => getAttackAlerts().map(({ x, y }) => `${x},${y}`).join(' ')

initAttackAlerts()

test('Every sound of the game exists, and can be played offline', () => {
  const serviceWorker = readFileSync(new URL('sw.js', root), 'utf8')
  const files = [...new Set(Object.values(GAME_SOUNDS).flatMap(sound => sound.files))]
  assertEqual(files.filter(file => !existsSync(new URL(file, root))).join(', '), '', 'Not found:')
  assertEqual(files.filter(file => !serviceWorker.includes(`'${file}'`)).join(', '), '', 'Not cached by sw.js:')
})

test('The attack of a building or a worker of the player is shown, then forgotten', () => {
  const { human, ai } = newGame()
  const tent = Building.create(Building.TYPES.TENT, 10, 10, human.color, human)
  const worker = human.addWorker(40, 40)
  const at = (unit) => `${Math.round(unit.x / getTileSize())},${Math.round(unit.y / getTileSize())}`

  hit(human.addSoldier(30, 10))
  hit(Building.create(Building.TYPES.TENT, 50, 10, ai.color, ai))
  assertEqual(places(), '', 'Neither the soldiers of the player, nor the enemies:')

  hit(tent)
  gameState.events.emit('projectile-hit', { projectile: { target: worker } })
  assertEqual(places(), `10,10 ${at(worker)}`, 'A building and a worker:')

  wait(3000)
  hit(tent)
  wait(3000)
  assertEqual(places(), '10,10', 'Only the one that goes on:')
  wait(3000)
  assertEqual(places(), '', 'When it is over:')
})

test('Hits close to each other are a single attack', () => {
  const { human } = newGame()
  hit(Building.create(Building.TYPES.TENT, 10, 10, human.color, human))
  wait(1000)
  hit(Building.create(Building.TYPES.TENT, 14, 12, human.color, human))
  assertEqual(places(), '14,12', 'It follows the last hit:')
  assertEqual(getAttackAlerts()[0].age >= 1000, true, 'It is not a new attack:')

  gameState.gameStatus = 'initialize'
  assertEqual(places(), '', 'In the next game:')
})

test('The summary counts what the player lost and destroyed', () => {
  const { human, ai } = newGame()
  initLevelStats(3600)
  const kill = (unit, owner, by) => gameState.events.emit('unit-killed', { unit: Object.assign(unit, { lastHitBy: by }), owner })
  const destroy = (owner, by) => {
    const building = Building.create(Building.TYPES.TENT, 5, 5, owner.color, owner)
    gameState.events.emit('building-destroyed', { building: Object.assign(building, { lastHitBy: by }), owner })
  }

  kill(human.addSoldier(1, 1), human, ai)
  kill(human.addWorker(1, 1), human, undefined) // It got a job
  kill(ai.addSoldier(1, 1), ai, human)
  destroy(human, ai)
  destroy(ai, human)
  destroy(ai, human)
  destroy(ai, ai) // Another AI

  const { unitsLost, unitsKilled, buildingsLost, buildingsDestroyed } = getLevelStats()
  assertDeepEqual({ unitsLost, unitsKilled, buildingsLost, buildingsDestroyed }, { unitsLost: 1, unitsKilled: { Soldier: 1 }, buildingsLost: 1, buildingsDestroyed: 2 }, 'Stats:')
})
