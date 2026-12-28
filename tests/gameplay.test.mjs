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
 * Tests that play the real game without a display: map, players, units, AI.
 */

import { test, assertEqual, assertClose } from './testRunner.mjs'
import { requestAction } from 'actions'
import { Building } from 'building'
import CONSTANTS from 'constants'
import { initMapDimensions } from 'dimensions'
import { initFogOfWar } from 'fogOfWar'
import { initGame, tick } from 'game'
import { searchPath, updateMapInWorker } from 'pathfinding'
import { getTick } from 'simulation'
import gameState from 'state'
import { TICKS_PER_SECOND } from 'tick'
import { GoldMiner, QuarryMiner, Soldier } from 'unit'

/** Start a skirmish without a display. */
async function startGame({ seed = 734, difficulty = 'hard', gameMode = 'classic', fogOfWar = false } = {}) {
  gameState.gameStatus = 'initialize'
  gameState.clearHumanPlayer()
  gameState.clearAiPlayers()
  gameState.customMapId = null
  gameState.updateSettings({ mapSize: 'small', difficulty, gameMode, fogOfWar, extraParticles: false })
  gameState.mapSeed = seed
  initMapDimensions()
  assertEqual(await initGame(), true, `Map ${seed} should be valid.`)
  if (fogOfWar) initFogOfWar()
  gameState.gameStatus = 'playing'
  return { human: gameState.humanPlayer, ai: gameState.aiPlayers[0] }
}

/** Let the AI take `count` decisions, without waiting for its cooldown. */
async function letAiDecide(ai, count = 1) {
  for (let i = 0; i < count; i++) {
    ai.aiBuildingTimer = ai.aiBuildingCooldown
    do await tick()
    while (ai.isDeciding)
  }
}

const giveResources = (player, amount = 500) => player.updateResources({ wood: amount, stone: amount, water: amount, gold: amount, money: amount })
const countOf = (player, type) => player.getBuildings().filter(building => building.type === type).length

// ── Simulation ─────────────────────────────────────────────────

test('One minute of game runs tick by tick without a display', async () => {
  const { human, ai } = await startGame()
  let gameTime = 0
  const update = human.update
  human.update = function (delay) {
    gameTime += delay
    return update.call(this, delay)
  }
  for (let i = 0; i < 60 * TICKS_PER_SECOND; i++) {
    assertEqual(await tick(), true, `The game should go on at tick ${i}.`)
  }
  assertClose(gameTime, 60000, 0.001, 'Every tick should last the same time.')
  assertEqual(human.getUnits().length > 0, true, 'The human tent should have trained a peon.')
  assertEqual(ai.getBuildings().length > 1, true, 'The AI should have built something.')
})

test('A unit walks during the whole tick and remembers where it was', async () => {
  const { human } = await startGame()
  const tent = human.getTents()[0]
  const soldier = human.addSoldier(tent.x, tent.y - 1)
  let given = 0
  let walked = 0
  const { updateMovement, move } = soldier
  soldier.updateMovement = function (delay, time) { given += delay; return updateMovement.call(this, delay, time) }
  soldier.move = function (delay) { walked += delay; return move.call(this, delay) }

  for (let i = 0; i < 5 * TICKS_PER_SECOND; i++) {
    const before = { x: soldier.x, y: soldier.y }
    await tick()
    assertEqual(soldier.previousX, before.x, 'previousX:')
    assertEqual(soldier.previousY, before.y, 'previousY:')
  }
  assertEqual(given > 0, true, 'The soldier should have walked.')
  assertClose(walked, given, 0.001, 'No walking time should be lost.')
})

test('Losing the last tent stops the simulation', async () => {
  const { human } = await startGame()
  human.getTents().forEach(tent => { tent.life = 0 })
  assertEqual(await tick(), false, 'The tick should report the end of the game.')
})

// ── Reproducibility ────────────────────────────────────────────

/** Everything that matters in a game, as text. */
function describeGame() {
  const describePlayer = (player) => ({
    resources: player.getResources(),
    buildings: player.getBuildings().map(({ type, x, y, level, life, productionTimer }) => [type.key ?? type.name, x, y, level, life, productionTimer]),
    units: player.getUnits().map(({ spriteName, x, y, life, task, resources, path }) => [spriteName, x, y, life, task, resources, path?.length])
  })
  return JSON.stringify([gameState.humanPlayer, ...gameState.aiPlayers].map(describePlayer))
}

/** Play the same game: same map, same actions at the same ticks. Returns its state every second. */
async function playScript({ seconds, seed, betweenTicks }) {
  const { human, ai } = await startGame({ seed, fogOfWar: true })
  const tent = human.getTents()[0]
  const free = []
  for (let x = tent.x - 6; x <= tent.x + 6; x++) {
    for (let y = tent.y - 8; y < tent.y; y += 2) {
      if (gameState.map[x]?.[y]?.type === 'GRASS') free.push({ x, y })
    }
  }
  const script = {
    30: () => giveResources(human),
    31: () => requestAction({ type: 'build', ...free[0], building: 'LUMBERJACK' }),
    90: () => requestAction({ type: 'build', ...free[5], building: 'TENT' }),
    150: () => requestAction({ type: 'specialize', ...free[5], into: 'BARRACKS' }),
    200: () => requestAction({ type: 'build', ...free.at(-1), building: 'MARKET' }),
    230: () => requestAction({ type: 'sell', ...free.at(-1), resource: 'water' }),
    300: () => requestAction({ type: 'upgrade', x: tent.x, y: tent.y }),
    400: () => giveResources(ai)
  }
  const states = []
  for (let i = 1; i <= seconds * TICKS_PER_SECOND; i++) {
    script[getTick()]?.()
    await betweenTicks?.()
    if (!await tick()) break
    if (i % TICKS_PER_SECOND === 0) states.push(describeGame())
  }
  assertEqual(countOf(human, Building.TYPES.BARRACKS) + countOf(human, Building.TYPES.MARKET), 2, 'The script should have been played.')
  return states
}

for (const seed of [734, 1360]) {
  test(`Same map, same actions, same game, however slow the workers and the display are (seed ${seed})`, async () => {
    const seconds = 110 // Long enough for the armies to fight
    const reference = await playScript({ seed, seconds })

    // Workers answering late and in any order, frames at irregular times
    const answer = Worker.prototype.answer
    Worker.prototype.answer = (callback) => Math.random() < 0.3 ? setTimeout(callback, Math.random() * 3) : setImmediate(callback)
    const pause = () => Math.random() < 0.05 ? new Promise(resolve => setTimeout(resolve, 1)) : undefined
    const replay = await playScript({ seed, seconds, betweenTicks: pause })
    Worker.prototype.answer = answer

    const difference = reference.findIndex((state, index) => state !== replay[index])
    assertEqual(difference, -1, `The games should never differ. First different second (from 0):`)
    assertEqual(replay.length, reference.length, 'The games should last as long.')
  })
}

test('A path is searched on the map as it was when requested, even if the workers are busy', async () => {
  const { human } = await startGame()
  const tent = human.getTents()[0]
  const goals = []
  for (let x = tent.x - 8; x <= tent.x + 8; x++) {
    for (let y = tent.y - 8; y <= tent.y + 8; y++) {
      if (gameState.map[x]?.[y]) goals.push({ x, y })
    }
  }
  assertEqual(goals.length > 60, true, 'There should be far more requests than the workers accept at once.')
  const searchAll = () => Promise.all(goals.map(({ x, y }) => searchPath(tent.x, tent.y, x, y)))

  let paths = searchAll()
  await tick()
  const expected = JSON.stringify(await paths)

  paths = searchAll()
  const weights = gameState.map.map(column => column.map(tile => tile.weight))
  gameState.map.forEach(column => column.forEach(tile => { tile.weight = CONSTANTS.TERRAIN.TYPES.ROCK.weight }))
  updateMapInWorker()
  gameState.map.forEach((column, x) => column.forEach((tile, y) => { tile.weight = weights[x][y] }))
  await tick()
  assertEqual(JSON.stringify(await paths) === expected, true, 'The paths should not change because of a later map.')
})

test('An action that is no longer possible does nothing', async () => {
  const { human, ai } = await startGame()
  const aiTent = ai.getTents()[0]
  const before = JSON.stringify(human.getResources())
  requestAction({ type: 'build', x: aiTent.x, y: aiTent.y, building: 'TENT' }) // Already taken
  requestAction({ type: 'upgrade', x: aiTent.x, y: aiTent.y }) // Not ours
  requestAction({ type: 'sell', x: 0, y: 0, resource: 'wood' }) // Nothing there
  await tick()
  assertEqual(human.getBuildings().length, 1, 'Nothing should be built.')
  assertEqual(aiTent.level, 1, 'The tent of the AI should not be upgraded.')
  assertEqual(JSON.stringify(human.getResources()), before, 'Nothing should be paid.')
})

// ── AI ─────────────────────────────────────────────────────────

// The best spot for its first building is on row 0 on these maps
for (const seed of [574, 830]) {
  test(`The AI builds even when the best spot is on the edge of the map (seed ${seed})`, async () => {
    const { ai } = await startGame({ seed })
    await letAiDecide(ai)
    assertEqual(countOf(ai, Building.TYPES.LUMBERJACK), 1, 'The AI should have its first Wood Hut.')
  })
}

test('The AI skips a building that has no valid spot', async () => {
  const { ai } = await startGame()
  giveResources(ai)
  ai.goldTiles = []
  ai.rockTiles = []
  await letAiDecide(ai, 12)
  assertEqual(countOf(ai, Building.TYPES.QUARRY), 0, 'No rock, no Quarry.')
  assertEqual(countOf(ai, Building.TYPES.WELL) > 0, true, 'Without rock, the AI should go on with a Well.')
  assertEqual(countOf(ai, Building.TYPES.MARKET) > 0, true, 'Without gold, the AI should go on with a Market.')
})

test('The easy AI goes past 3 gold mines when the map has enough gold', async () => {
  const { ai } = await startGame({ difficulty: 'easy' })
  giveResources(ai, 100000)
  ai.goldTiles = Array.from({ length: 40 }, (_, i) => ({ x: i, y: 0 }))
  // Every spot is valid, and everything it wants before that gold mine is built
  ai.findBuildingPlacement = async () => ({ x: 1, y: 1 })
  const built = { LUMBERJACK: 8, QUARRY: 7, WELL: 6, GOLD_MINE: 3, MARKET: 4, BARRACKS: 8 }
  ai.buildings = Object.entries(built).flatMap(([type, count]) => Array.from({ length: count }, () => ({ type: Building.TYPES[type], life: 1, destroy() {} })))
  const decision = await ai.decideNextBuildingType()
  assertEqual(decision?.type.key, 'goldMine', 'The easy AI should want a fourth Gold Mine.')
})

// ── Units and buildings ────────────────────────────────────────

test('Levelling up a wounded unit raises its maximum health', async () => {
  const { human } = await startGame()
  const soldier = new Soldier(10, 10, human)
  soldier.life = 5
  soldier.levelUp()
  assertClose(soldier.maxLife, 12 * 1.1, 1e-9, 'Maximum health should grow by 10%.')
  assertClose(soldier.life, 5 * 1.1, 1e-9, 'Current health should grow by 10%.')
})

for (const [typeName, Miner] of [['QUARRY', QuarryMiner], ['GOLD_MINE', GoldMiner]]) {
  test(`Upgrading speeds up mining (${typeName})`, async () => {
    const { human } = await startGame()
    const building = human.addBuilding(20, 20, Building.TYPES[typeName])
    const miner = new Miner(20, 20, human)
    miner.assignedBuilding = building
    miner.goal = building

    const minedInOneSecond = () => {
      miner.resources = 0
      miner.mine(1000)
      return miner.resources
    }

    assertClose(minedInOneSecond(), 0.2, 1e-9, 'Level 1 should mine 0.2 per second.')
    await building.applyUpgrade()
    assertClose(minedInOneSecond(), 0.2 / 0.9, 1e-9, 'Level 2 should take 10% less time.')
  })
}
