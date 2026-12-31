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
 * Tests of the game that runs behind the menu, without a display
 */

import { readFileSync } from 'node:fs'
import { CAMP, FIRE, MARKET, PARADE, createDemoGame, getBattle, runDemoTick } from 'demoGame'
import { getMapDimensions, getTileSize, setMapDimensions } from 'dimensions'
import gameState from 'state'
import { TICKS_PER_SECOND } from 'tick'
import { test, assertDeepEqual, assertEqual } from './testRunner.mjs'

const map = JSON.parse(readFileSync(new URL('../maps/menu_scene.json', import.meta.url), 'utf8'))

/** Run the game behind the menu, then put everything back */
async function play(run) {
  const { gameStatus, map: previousMap, customMapId, customMapData, chosenSettings, events: { listeners } } = gameState
  const { width, height } = getMapDimensions()
  gameState.clearHumanPlayer()
  gameState.clearAiPlayers()
  gameState.gameStatus = 'menu'
  gameState.customMapId = 'custom_4698963'
  gameState.updateSettings({ mapSize: 'small', mapSeed: 12, difficulty: 'hard', aiCount: 3, fogOfWar: true, playerHue: 20 })
  gameState.events.listeners = {}
  try {
    assertEqual(await createDemoGame(map), true, 'Created:')
    await run()
  } finally {
    gameState.stopDemo()
    gameState.clearHumanPlayer()
    gameState.clearAiPlayers()
    gameState.updateSettings(chosenSettings)
    Object.assign(gameState, { map: previousMap, customMapId, customMapData })
    setMapDimensions(width, height)
    gameState.events.listeners = listeners
    gameState.gameStatus = gameStatus
  }
}

test('Behind the menu, the battle goes on around the ford and nobody wins', async () => {
  await play(async () => {
    const statuses = []
    gameState.events.on('game-status-changed', status => statuses.push(status))
    const chosen = JSON.stringify([gameState.chosenSettings, gameState.customMapId])
    const buildings = gameState.players.map(player => player.getBuildings().length)
    assertDeepEqual(gameState.players.map(({ id }) => id), ['human', 'ai_1'], 'Players:')
    assertEqual(buildings[0] + buildings[1], map.buildings.length + map.startingPositions.length, 'Buildings of the map:')

    for (let second = 1; second <= 90; second++) {
      for (let i = 0; i < TICKS_PER_SECOND; i++) assertEqual(await runDemoTick(), true, `Still running after ${second} s:`)
      const { x, y } = getBattle()
      assertEqual(Math.abs(x - 62.5) < 12 && Math.abs(y - 37.5) < 9, true, `Around the ford after ${second} s, not at [${x.toFixed(1)}, ${y.toFixed(1)}]:`)
    }

    assertDeepEqual(gameState.players.map(player => player.getBuildings().length), buildings, 'Buildings still standing:')
    assertEqual(gameState.players.every(player => player.getUnits().length > 20), true, 'Both sides still have an army:')
    assertDeepEqual([gameState.gameStatus, ...statuses], ['menu'], 'For the statistics and the music, nobody plays:')
    assertEqual(JSON.stringify([gameState.chosenSettings, gameState.customMapId]), chosen, 'What the player had chosen:')
  })
})

test('Behind the menu, each button has something to show', async () => {
  await play(async () => {
    for (let i = 0; i < 20 * TICKS_PER_SECOND; i++) await runDemoTick()
    const size = getTileSize()
    for (const [name, { x, y }, count] of [['the troop', PARADE, 11], ['the market', MARKET, 5], ['the camp by the lake', CAMP, 6], ['the campfire', FIRE, 5]]) {
      const units = gameState.humanPlayer.getUnits().filter(unit => Math.abs(unit.x / size - x) < 8 && Math.abs(unit.y / size - y) < 6)
      assertEqual(units.length >= count, true, `At ${name}, ${units.length} units, at least ${count}:`)
    }
  })
})

test('A real game can start while the one behind the menu runs', async () => {
  await play(async () => {
    const tick = runDemoTick()
    gameState.stopDemo()
    assertEqual(await tick, false, 'The tick gives up:')
    assertDeepEqual([gameState.isRunning, gameState.settings.aiCount], [false, 3], 'The settings are those of the player again:')
  })
})
