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

import { readFileSync } from 'node:fs'
import { test, assertEqual, assertClose } from './testRunner.mjs'
import { requestAction } from 'actions'
import { Building } from 'building'
import { initCampaign, resetCampaign } from 'campaign'
import CONSTANTS from 'constants'
import { initMapDimensions } from 'dimensions'
import { initGame, tick } from 'game'
import { searchPath, updateMapInWorker } from 'pathfinding'
import { getLevelStats, initLevelStats } from 'playerStats'
import { FireballProjectile, Projectile, SnowballProjectile } from 'projectile'
import { getTick } from 'simulation'
import gameState from 'state'
import { TICKS_PER_SECOND } from 'tick'
import { GoldMiner, QuarryMiner, Soldier } from 'unit'

/** Start a skirmish without a display. */
async function startGame({ seed = 734, difficulty = 'hard', gameMode = 'classic', fogOfWar = false, aiCount = 1, customMapId = null } = {}) {
  gameState.gameStatus = 'initialize'
  gameState.clearHumanPlayer()
  gameState.clearAiPlayers()
  gameState.customMapId = customMapId
  gameState.updateSettings({ mapSize: 'small', difficulty, gameMode, fogOfWar, aiCount, extraParticles: false })
  gameState.mapSeed = seed
  initMapDimensions()
  assertEqual(await initGame(), true, `Map ${seed} should be valid.`)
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
  assertEqual(gameState.gameStatus, 'gameOver', 'Status:')
})

test('Destroying the last tent of the AI wins the game', async () => {
  const { ai } = await startGame()
  ai.getTents().forEach(tent => { tent.life = 0 })
  assertEqual(await tick(), false, 'The tick should report the end of the game.')
  assertEqual(gameState.gameStatus, 'win', 'Status:')
})

test('A campaign level is played to the end without a display', async () => {
  const { human } = await startGame({ gameMode: 'campaign' })
  const phases = []
  gameState.events.on('campaign-phase-changed', ({ phase }) => phases.push(phase.id))
  const goal = (count) => ({ id: `goal${count}`, type: 'has_buildings', buildingKey: 'lumberjack', count })
  initCampaign({ id: 'test', phases: [{ id: 'first', goals: [goal(1)] }, { id: 'second', goals: [goal(2)] }] })

  const build = (x) => human.addBuilding(x, 20, Building.TYPES.LUMBERJACK)
  build(20)
  await tick()
  assertEqual(phases.join(' '), 'first second', 'Phases after the first goal:')
  assertEqual(gameState.gameStatus, 'playing', 'Status after the first goal:')
  build(22)
  await tick()
  assertEqual(gameState.gameStatus, 'win', 'Status after the last goal:')
  resetCampaign()
})

// ── Several AIs ────────────────────────────────────────────────

test('Every player is the enemy of all the others', async () => {
  await startGame({ aiCount: 3 })
  const { players } = gameState
  assertEqual(players.map(({ id }) => id).join(' '), 'human ai_1 ai_2 ai_3', 'Players:')
  assertEqual(new Set(players.map(({ color }) => color)).size, 4, 'Different colours:')
  for (const player of players) {
    const enemies = player.getEnemies().map(({ owner }) => owner.id).join(' ')
    assertEqual(enemies, players.filter(other => other !== player).map(({ id }) => id).join(' '), `Enemies of ${player.id}:`)
  }
})

test('A player without a tent is eliminated, and the last one standing wins', async () => {
  const { ai } = await startGame({ aiCount: 3 })
  const events = listen('player-eliminated')
  const others = gameState.aiPlayers.slice(1)
  ai.addSoldier(20, 20)
  const barracks = ai.addBuilding(22, 22, Building.TYPES.BARRACKS)
  barracks.productionTimer = barracks.productionCooldown - 40 // About to train a soldier
  ai.getTents().forEach(tent => { tent.life = 0 })

  for (let i = 0; i < 2 * TICKS_PER_SECOND; i++) assertEqual(await tick(), true, 'The game should go on.')
  assertEqual(events.map(({ player }) => player.id).join(' '), 'ai_1', 'Eliminated players:')
  assertEqual(ai.getUnits().length + ai.getBuildings().length, 0, 'What is left of it:')
  assertEqual(gameState.map[22][22].building, undefined, 'Building left on the map:')

  others.flatMap(player => player.getTents()).forEach(tent => { tent.life = 0 })
  assertEqual(await tick(), false, 'The game should be over.')
  assertEqual(gameState.gameStatus, 'win', 'Status:')
})

test('Each AI builds around its own tent, wherever it is', async () => {
  await startGame({ aiCount: 3 })
  for (const ai of gameState.aiPlayers) {
    await letAiDecide(ai)
    const [tent, building] = ai.getBuildings()
    assertEqual(Boolean(building), true, `${ai.id} should have built something.`)
    assertEqual(Math.hypot(building.x - tent.x, building.y - tent.y) < 5, true, `${ai.id} should build near its tent.`)
  }
})

test('Only the units killed by the human player count as such', async () => {
  const { human, ai } = await startGame({ aiCount: 2 })
  const [, other] = gameState.aiPlayers
  initLevelStats(3600)
  const kill = (killer) => {
    const victim = ai.addSoldier(20, 20)
    victim.life = 1
    new Projectile(victim.x, victim.y, victim, 5, killer)
  }
  kill(human)
  kill(other)
  for (let i = 0; i < 5; i++) await tick()
  assertEqual(getLevelStats().unitsKilled.Soldier, 1, 'Soldiers killed by the human player:')
})

test('An action applies to the player it names', async () => {
  const { human, ai } = await startGame()
  giveResources(ai)
  requestAction({ type: 'build', player: 'ai_1', x: 20, y: 20, building: 'MARKET' })
  await tick()
  assertEqual(countOf(ai, Building.TYPES.MARKET), 1, 'Markets of the AI:')
  assertEqual(countOf(human, Building.TYPES.MARKET), 0, 'Markets of the human player:')
})

/** Start a game on a predefined map, whose files are read from the disk. */
async function startPredefinedMap(customMapId, options) {
  const { fetch } = globalThis
  globalThis.fetch = async (path) => ({ ok: true, json: async () => JSON.parse(readFileSync(path)) })
  try {
    return await startGame({ seed: null, customMapId, ...options })
  } finally {
    globalThis.fetch = fetch
  }
}

test('A predefined map made of a seed starts the map shown in the menu', async () => {
  const { predefined_maps: maps } = JSON.parse(readFileSync('./maps/seeds.json'))
  for (const { id, seed, size } of maps.filter(map => map.type === 'seed')) {
    await startPredefinedMap(id)
    const { width, height } = CONSTANTS.MAP_SIZES.getById(size)
    assertEqual(gameState.mapSeed, seed, `Seed of ${id}:`)
    assertEqual(`${gameState.map.length}x${gameState.map[0].length}`, `${width}x${height}`, `Size of ${id}:`)
    assertEqual(gameState.settings.mapSize, size, `Size shown for ${id}:`)
    assertEqual(gameState.players.every(player => player.getTents().length === 1), true, `Everyone should have a tent on ${id}.`)
  }
})

test('A custom map only takes as many AIs as it has starting positions', async () => {
  await startPredefinedMap('custom_4698963', { aiCount: 3 })
  assertEqual(gameState.players.map(player => `${player.id}:${player.getTents().length}`).join(' '), 'human:1 ai_1:1', 'Players and tents:')
})

// ── What the display is told ───────────────────────────────────

/** Events of the simulation of the given types, as they come */
function listen(...types) {
  const events = []
  types.forEach(type => gameState.events.on(type, (data) => events.push({ type, ...data })))
  return events
}

test('When its target dies, an army does not go for the dead enemy again', async () => {
  const { human, ai } = await startGame({ fogOfWar: true })
  const tent = human.getTents()[0]
  const army = Array.from({ length: 20 }, () => human.addSoldier(tent.x, tent.y - 1))
  const target = ai.addSoldier(tent.x, tent.y - 4)
  Object.assign(target, { life: 1e6, maxLife: 1e6, speed: 0, attack: 0 })
  for (let i = 0; i < TICKS_PER_SECOND; i++) await tick()
  assertEqual(army.every(soldier => soldier.goal === target), true, 'Everyone should go for the only visible enemy.')

  // The list of visible enemies still holds it for a while
  human.getVisibleEnemies()
  target.life = 0
  let explorations = 0
  for (const soldier of army) {
    const { findPathToUnexploredTile } = soldier
    soldier.findPathToUnexploredTile = function () { explorations++; return findPathToUnexploredTile.call(this) }
  }
  for (let i = 0; i < TICKS_PER_SECOND * 1.5; i++) {
    await tick()
    assertEqual(army.some(soldier => soldier.goal === target && i > 0), false, `Nobody should go for the dead enemy (tick ${i}).`)
  }
  assertEqual(army.every(soldier => soldier.goal), true, 'Everyone should be exploring.')
  assertEqual(explorations, army.length, 'Searches for a place to explore, one per soldier:')
})

test('When its target dies, a big army searches another one in turn', async () => {
  const { human, ai } = await startGame()
  ai.getTents().forEach(tent => { tent.life = 1e6 })
  const tent = human.getTents()[0]
  const army = Array.from({ length: 100 }, () => human.addSoldier(tent.x, tent.y - 1))
  const target = ai.addSoldier(tent.x, tent.y - 5)
  Object.assign(target, { life: 1e6, maxLife: 1e6, speed: 0, attack: 0 })
  for (let i = 0; i < 12; i++) await tick()
  assertEqual(army.every(soldier => soldier.goal === target), true, 'Everyone should go for the nearest enemy.')

  target.life = 0
  let searching = 0
  for (let i = 0; i < 12; i++) {
    await tick()
    const nowSearching = army.filter(soldier => soldier.goal && soldier.goal !== target).length
    assertEqual(nowSearching - searching <= 25, true, `Only some of them should search at tick ${i} (${nowSearching - searching}).`)
    searching = nowSearching
  }
  assertEqual(searching, army.length, 'Everyone should have found another target:')
})

test('Projectiles tell what they hit', async () => {
  const { human } = await startGame()
  const events = listen('projectile-hit')
  const target = human.getTents()[0]
  const life = target.life
  for (const Kind of [Projectile, SnowballProjectile, FireballProjectile]) new Kind((target.x - 2) * 16, target.y * 16, target, 5)
  for (let i = 0; i < 2 * TICKS_PER_SECOND; i++) await tick()
  assertEqual(events.map(({ projectile }) => projectile.kind).join(' '), 'arrow snowball fireball', 'Hits, the fastest first:')
  assertEqual(target.life, life - 15, 'Life of the target:')
})

test('The display is told of deaths, gathering and refused actions', async () => {
  const { human, ai } = await startGame()
  const events = listen('unit-died', 'building-destroyed', 'worker-gathering', 'tower-specialized', 'action-refused', 'selling-resource-changed')
  const seen = (type) => events.filter(event => event.type === type)

  const soldier = human.addSoldier(20, 20)
  soldier.life = 0
  const building = ai.addBuilding(22, 22, Building.TYPES.LUMBERJACK)
  building.life = 0
  const market = human.addBuilding(24, 20, Building.TYPES.MARKET)
  const tent = human.getTents()[0]
  human.addBuilding(tent.x, tent.y - 3, Building.TYPES.LUMBERJACK)
  requestAction({ type: 'sell', x: market.x, y: market.y, resource: 'water' })
  human.updateResources({ wood: 0, stone: 0, water: 0, gold: 0, money: 0 })
  requestAction({ type: 'upgrade', x: market.x, y: market.y })
  await tick()
  assertEqual(seen('unit-died').some(({ unit }) => unit === soldier), true, 'Death of the soldier:')
  assertEqual(seen('building-destroyed').some(event => event.building === building), true, 'Destruction of the building:')
  assertEqual(seen('selling-resource-changed')[0]?.building, market, 'Market:')
  assertEqual(seen('action-refused').map(({ reason, player }) => `${reason} ${player === human}`).join(), 'cannotAffordUpgrade true', 'Refusals:')

  for (let i = 0; i < 60 * TICKS_PER_SECOND && !seen('worker-gathering').length; i++) await tick()
  assertEqual(seen('worker-gathering')[0]?.resource, 'wood', 'First resource gathered:')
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

for (const { seed, aiCount } of [{ seed: 734, aiCount: 1 }, { seed: 1360, aiCount: 3 }]) {
  test(`Same map, same actions, same game, however slow the workers and the display are (seed ${seed}, ${aiCount} AI)`, async () => {
    const seconds = 110 // Long enough for the armies to fight
    const reference = await playScript({ seed, aiCount, seconds })

    // Workers answering late and in any order, frames at irregular times
    const answer = Worker.prototype.answer
    Worker.prototype.answer = (callback) => Math.random() < 0.3 ? setTimeout(callback, Math.random() * 3) : setImmediate(callback)
    const pause = () => Math.random() < 0.05 ? new Promise(resolve => setTimeout(resolve, 1)) : undefined
    const replay = await playScript({ seed, aiCount, seconds, betweenTicks: pause })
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
