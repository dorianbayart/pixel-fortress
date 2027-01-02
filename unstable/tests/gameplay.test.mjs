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
import { test, assertDeepEqual, assertEqual, assertClose } from './testRunner.mjs'
import { requestAction } from 'actions'
import { Building } from 'building'
import { initCampaign, resetCampaign } from 'campaign'
import { getChests } from 'chests'
import CONSTANTS from 'constants'
import { initMapDimensions } from 'dimensions'
import { initGame, tick } from 'game'
import { getPredefinedMaps } from 'maps'
import { searchPath, searchPathNow, updateMapInWorker } from 'pathfinding'
import { getLevelStats, initLevelStats } from 'playerStats'
import { FireballProjectile, Projectile, SnowballProjectile, getProjectiles } from 'projectile'
import { getGameTime, getTick, nextTick } from 'simulation'
import gameState from 'state'
import { TICKS_PER_SECOND } from 'tick'
import { Archer, EliteWarrior, GoldMiner, HeavyInfantry, Knight, LumberjackWorker, Mage, Peon, PeonSoldier, QuarryMiner, Repairer, Soldier, WaterCarrier } from 'unit'
import { getExplorationPercent, isPositionExplored, updateVisibility } from 'visibility'

/** Start a skirmish without a display. The places are not drawn, unless `places` is null: they would change at each run. */
async function startGame({ seed = 734, difficulty = 'hard', gameMode = 'classic', fogOfWar = false, aiCount = 1, customMapId = null, places = [0, 1, 2, 3] } = {}) {
  gameState.gameStatus = 'initialize'
  gameState.clearHumanPlayer()
  gameState.clearAiPlayers()
  gameState.customMapId = customMapId
  gameState.updateSettings({ mapSize: 'small', difficulty, gameMode, fogOfWar, aiCount, extraParticles: false })
  gameState.mapSeed = seed
  gameState.startingPlaces = places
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

/** Let the time pass without running the game. */
function advanceGameTime(ms) {
  const end = getGameTime() + ms
  while (getGameTime() < end) nextTick()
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

/** Ground of a map with nothing on it, to place buildings anywhere */
const EMPTY_GROUND = {
  mapSize: { width: 80, height: 160 },
  terrain: Array.from({ length: 80 }, () => Array.from({ length: 160 }, () => 'GRASS')),
  startingPositions: [{ player: 'human', x: 16, y: 152 }, { player: 'ai_1', x: 16, y: 8 }]
}

/** Start a game on a predefined map, whose files are read from the disk. `changes` replaces some fields of its file. */
async function startPredefinedMap(customMapId, { changes, ...options } = {}) {
  const { fetch } = globalThis
  globalThis.fetch = async (path) => ({ ok: true, json: async () => ({ ...JSON.parse(readFileSync(path)), ...changes }) })
  try {
    return await startGame({ seed: null, customMapId, ...options })
  } finally {
    globalThis.fetch = fetch
  }
}

test('A predefined map made of a seed starts the map shown in the menu', async () => {
  await startPredefinedMap('twin_fords') // Loads the list of the maps
  const maps = await getPredefinedMaps()
  const seedMaps = [{ id: 'small_574', type: 'seed', seed: 574, size: 'small' }, { id: 'huge_734', type: 'seed', seed: 734, size: 'huge' }]
  maps.push(...seedMaps) // None of the maps of the game is made this way any more
  for (const { id, seed, size } of seedMaps) {
    await startPredefinedMap(id)
    const { width, height } = CONSTANTS.MAP_SIZES.getById(size)
    assertEqual(gameState.mapSeed, seed, `Seed of ${id}:`)
    assertEqual(`${gameState.map.length}x${gameState.map[0].length}`, `${width}x${height}`, `Size of ${id}:`)
    assertEqual(gameState.settings.mapSize, size, `Size shown for ${id}:`)
    assertEqual(gameState.players.every(player => player.getTents().length === 1), true, `Everyone should have a tent on ${id}.`)
  }
  maps.length -= seedMaps.length
})

test('A custom map only takes as many AIs as it has starting positions', async () => {
  await startPredefinedMap('twin_fords', { aiCount: 3 })
  assertEqual(gameState.players.map(player => `${player.id}:${player.getTents().length}`).join(' '), 'human:1 ai_1:1', 'Players and tents:')
})

test('The buildings placed in the map editor are in the game', async () => {
  const customMapId = 'twin_fords'
  await startPredefinedMap(customMapId, { changes: EMPTY_GROUND })
  const { resources } = gameState.humanPlayer
  const [tent] = gameState.humanPlayer.getTents()

  // All those of the palette of the editor, for each player
  const [palette] = readFileSync('./js/mapEditor.mjs', 'utf8').match(/const BUILDING_DEFS = \[[\s\S]*?\n\]/)
  const types = [...palette.matchAll(/type: '(\w+)'/g)].map(match => match[1])
  assertEqual(types.length > 10, true, 'The palette should be found.')
  const row = (owner, y) => types.map((type, index) => ({ type, owner, x: 20 + 2 * index, y }))
  const buildings = [...row('human', 140), ...row('ai_1', 20)]
  const { human, ai } = await startPredefinedMap(customMapId, { changes: { ...EMPTY_GROUND, buildings } })

  for (const player of [human, ai]) {
    const [first, ...others] = player.getBuildings()
    const isStable = ({ type }) => type === 'stable'
    const own = buildings.filter(({ owner }) => owner === player.id)
    const expected = [...own.filter(building => !isStable(building)), ...own.filter(isStable)] // The wide ones last
    assertEqual(first.isInitialTent, true, `First building of ${player.id}:`)
    assertDeepEqual(others.map(({ type, x, y }) => ({ type: type.key, owner: player.id, x, y })), expected, `Buildings of ${player.id}:`)
    assertEqual(others.every(({ x, y, owner }) => owner === player && gameState.map[x][y].building.owner === player), true, 'They should be on the map.')
    assertEqual(others.some(({ isInitialTent }) => isInitialTent), false, 'Only the first Tent should be the starting one.')
  }
  assertEqual(`${human.getTents()[0].x},${human.getTents()[0].y}`, `${tent.x},${tent.y}`, 'The base should not move:')
  assertDeepEqual(human.resources, resources, 'They should be free:')
  assertDeepEqual(human.getBuildingCost(Building.TYPES.LUMBERJACK), Building.TYPES.LUMBERJACK.costs, 'The next one should not cost more:')

  const sniper = human.getBuildings().find(({ type }) => type === Building.TYPES.SNIPER_TOWER)
  assertEqual(sniper.attackRange, 10 * 16, 'A specialized tower should have its own range:')

  for (let i = 0; i < 30 * TICKS_PER_SECOND; i++) assertEqual(await tick(), true, `The game should go on at tick ${i}.`)
  assertEqual(human.getUnits().some(unit => unit instanceof Soldier), true, 'The Barracks should train soldiers.')
  assertEqual(human.getUnits().some(unit => unit instanceof LumberjackWorker), true, 'The Wood Hut should have its worker.')
})

/** Where the first Tent of each player is */
const getStarts = () => gameState.players.map(player => player.getTents()[0]).map(({ x, y }) => `${x},${y}`)

test('In a skirmish, each player starts at a place drawn at random, the human player too', async () => {
  const { startingPositions } = JSON.parse(readFileSync('./maps/encircled.json'))
  const expected = startingPositions.map(({ x, y }) => `${x},${y}`).sort().join(' ')
  const { random } = Math
  let state = 1
  Math.random = () => (state = state * 48271 % 2147483647) / 2147483647 // The same draws at each run
  try {
    for (const aiCount of [1, 3]) {
      const seen = [new Set(), new Set()] // Starts of the human player and of the first AI
      for (let i = 0; i < 24; i++) {
        await startPredefinedMap('encircled', { aiCount, places: null })
        const starts = getStarts()
        assertEqual(new Set(starts).size, aiCount + 1, `Different places with ${aiCount} AI:`)
        seen.forEach((places, index) => places.add(starts[index]))
      }
      for (const places of seen) assertEqual([...places].sort().join(' '), expected, `Places seen with ${aiCount} AI:`)
    }

    const spots = new Set()
    for (let i = 0; i < 8; i++) {
      await startGame({ places: null })
      spots.add(getStarts()[0])
    }
    assertEqual(spots.size, 2, 'Starts of the human player on a generated map:')
  } finally {
    Math.random = random
  }
})

test('The same map started again keeps the places, and a campaign level never draws them', async () => {
  await startPredefinedMap('encircled', { aiCount: 3, places: null })
  const starts = getStarts().join(' ')
  await startPredefinedMap('encircled', { aiCount: 3, places: gameState.startingPlaces })
  assertEqual(getStarts().join(' '), starts, 'Same places:')

  const { startingPositions } = JSON.parse(readFileSync('./maps/encircled.json'))
  const { x, y } = startingPositions.find(({ player }) => player === 'human')
  try {
    await startPredefinedMap('encircled', { aiCount: 3, places: [3, 2, 1, 0], gameMode: 'campaign' })
    assertEqual(getStarts()[0], `${x},${y}`, 'Place given by the level:')
  } finally {
    gameState.updateSettings({ gameMode: 'classic' })
  }
})

test('The buildings of a map belong to whoever starts beside them', async () => {
  const buildings = [{ type: 'tower', owner: 'human', x: 20, y: 140 }, { type: 'well', owner: 'ai_1', x: 20, y: 20 }]
  const { human, ai } = await startPredefinedMap('twin_fords', { places: [1, 0], changes: { ...EMPTY_GROUND, buildings } })
  assertEqual(getStarts().join(' '), '16,8 16,152', 'Places:')
  assertEqual([human, ai].map(player => player.getBuildings().map(({ type }) => type.key).join()).join(' '), 'tent,well tent,tower', 'Buildings:')
})

test('A building of a map that cannot be placed is left out', async () => {
  const { human, ai } = await startPredefinedMap('twin_fords', { changes: { ...EMPTY_GROUND, buildings: [
    { type: 'tower', owner: 'ai_2', x: 40, y: 80 }, // Not in this game
    { type: 'castle', owner: 'human', x: 20, y: 140 },
    { type: 'tower', owner: 'human', x: 80, y: 10 }, // Outside the map
    { type: 'tower', owner: 'human', x: 10, y: -1 },
    { type: 'tower', owner: 'ai_1', x: 16, y: 152 }, // On the Tent of the human player
    { type: 'market', owner: 'human', x: 22, y: 140 },
    { type: 'tower', owner: 'human', x: 22, y: 140 }
  ] } })
  assertEqual(human.getBuildings().map(({ type }) => type.key).join(' '), 'tent market', 'Buildings of the human player:')
  assertEqual(ai.getBuildings().map(({ type }) => type.key).join(' '), 'tent', 'Buildings of the AI:')
  assertEqual(gameState.map[40][80].building, undefined, 'The place of the absent player should be free:')
})

test('In One Shot mode, the buildings of a map also have a single life point', async () => {
  const types = ['tower', 'bulletTower', 'citadel']
  const buildings = types.map((type, index) => ({ type, owner: 'human', x: 20 + 2 * index, y: 140 }))
  const { human } = await startPredefinedMap('twin_fords', { gameMode: 'one-shot', changes: { ...EMPTY_GROUND, buildings } })
  assertEqual(human.getBuildings().map(({ life }) => life).join(' '), '1 1 1 1', 'Life:')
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
    buildings: player.getBuildings().map(({ type, x, y, level, life, productionTimer, sellingTimer, buyingTimer }) => [type.key ?? type.name, x, y, level, life, productionTimer, sellingTimer, buyingTimer]),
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

test('A unit standing on a rock does not make it a way through', async () => {
  const { human } = await startGame()
  const tent = human.getTents()[0]
  const soldier = human.addSoldier(tent.x, tent.y - 1)
  const x = 30
  gameState.map.forEach(column => column.forEach(tile => { tile.weight = 1 }))
  gameState.map[x].forEach(tile => { tile.weight = CONSTANTS.TERRAIN.TYPES.ROCK.weight })
  soldier.currentNode = { x, y: 30 }
  soldier.nextNode = null
  updateMapInWorker()
  assertEqual(await searchPathNow(x - 2, 30, x + 2, 30), null, 'Nobody crosses a wall of rocks:')
})

test('The explored part of the map is counted without mistake, and completes its goal', async () => {
  const { human } = await startGame({ gameMode: 'campaign', fogOfWar: true })
  const tent = human.getTents()[0]
  const countTiles = () => {
    const tiles = gameState.map.flatMap((column, x) => column.map((_, y) => isPositionExplored(x, y, human)))
    return 100 * tiles.filter(Boolean).length / tiles.length
  }
  const start = countTiles()
  assertClose(getExplorationPercent(), start, 1e-9, 'At the start:')

  initCampaign({ id: 'test', phases: [{ id: 'explore', goals: [{ id: 'explore', type: 'explore_percent', percent: start + 5 }] }] })
  let updates = 0
  const stop = gameState.events.on('objectives-changed', () => updates++)
  const soldier = human.addSoldier(tent.x, tent.y - 1)
  for (let x = 5; x < 55 && gameState.gameStatus === 'playing'; x += 5) {
    soldier.x = soldier.y = x * 16
    updateVisibility(0, true)
    assertClose(getExplorationPercent(), countTiles(), 1e-9, `Soldier at ${x}:`)
  }
  stop()
  assertEqual(getExplorationPercent() >= start + 5, true, 'The soldier should have explored enough.')
  assertEqual(updates > 0 && updates <= 101, true, `The goals are not displayed again for each tile (${updates} times):`)
  await tick()
  assertEqual(gameState.gameStatus, 'win', 'Status:')
  resetCampaign()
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

/** What the AI needs to know about a building that is not a real one: here, one too expensive to upgrade */
const STAND_IN = { level: 1, life: 1, getUpgradeCosts: () => ({ wood: Infinity }), destroy() {}, hasRoomFor: () => true }

test('The AI skips a building that has no valid spot', async () => {
  const { ai } = await startGame()
  giveResources(ai)
  ai.goldTiles = []
  ai.rockTiles = []
  await letAiDecide(ai, 20)
  assertEqual(countOf(ai, Building.TYPES.QUARRY), 0, 'No rock, no Quarry.')
  assertEqual(countOf(ai, Building.TYPES.WELL) > 0, true, 'Without rock, the AI should go on with a Well.')
  assertEqual(countOf(ai, Building.TYPES.MARKET) > 0, true, 'Without gold, the AI should go on with a Market.')
})

test('The easy AI goes past 3 gold mines when the map has enough gold', async () => {
  const { ai } = await startGame({ difficulty: 'easy' })
  ai.updateResources({ wood: 100000, stone: 100000, water: 100000, gold: 20, money: 100000 }) // It only lacks gold
  ai.goldTiles = Array.from({ length: 40 }, (_, i) => ({ x: i, y: 0 }))
  // Every spot is valid, and everything it wants before that gold mine is built
  ai.findBuildingPlacement = async () => ({ x: 1, y: 1 })
  const built = { TENT: 5, LUMBERJACK: 8, QUARRY: 7, WELL: 6, GOLD_MINE: 3, MARKET: 4, BARRACKS: 8, BULLET_TOWER: 4 }
  ai.buildings = Object.entries(built).flatMap(([type, count]) => Array.from({ length: count }, () => ({ type: Building.TYPES[type], ...STAND_IN })))
  ai.research.tools = 2 // Its army is too small for more
  ai.loads = { wood: 2, stone: 2, water: 2, gold: 2 }
  const decision = await ai.decideNextBuildingType()
  assertEqual(decision?.type.key, 'goldMine', 'The easy AI should want a fourth Gold Mine.')
})

/** Give the AI the first buildings it wants, and a second Tent, without looking for a spot. */
function giveFirstBuildings(ai) {
  const types = Building.TYPES
  ai.findBuildingPlacement = async () => ({ x: 1, y: 1 })
  ai.rockTiles = ai.goldTiles = Array.from({ length: 40 }, (_, i) => ({ x: i, y: 0 }))
  const built = [types.LUMBERJACK, types.LUMBERJACK, types.LUMBERJACK, types.LUMBERJACK, types.QUARRY, types.QUARRY, types.WELL, types.GOLD_MINE]
  ai.buildings.push(...built.map(type => ({ type, ...STAND_IN })), { type: types.TENT, canSpecialize: true, ...STAND_IN })
}

test('The AI keeps what a Barracks costs', async () => {
  const { ai } = await startGame()
  giveFirstBuildings(ai)
  // Enough for a Wood Hut, but not without the wood of the Barracks
  ai.updateResources({ wood: 22, stone: 10, water: 10, gold: 4, money: 0 })
  assertEqual(await ai.decideNextBuildingType(), null, 'Decision of the AI:')
  ai.updateResources({ wood: 23, stone: 10, water: 10, gold: 4, money: 0 })
  assertEqual((await ai.decideNextBuildingType())?.type.key, 'lumberjack', 'It spends what is left:')
})

test('The AI gathers first what it lacks the most', async () => {
  const { ai } = await startGame()
  giveFirstBuildings(ai)
  ai.buildings.push(...Array.from({ length: 10 }, () => ({ type: Building.TYPES.LUMBERJACK, ...STAND_IN })))
  const wanted = async resources => {
    ai.updateResources({ wood: 500, stone: 200, water: 200, gold: 200, money: 0, ...resources })
    return (await ai.decideNextBuildingType())?.type.key
  }
  assertEqual(await wanted({ stone: 20 }), 'quarry', 'Without much stone:')
  assertEqual(await wanted({ water: 12 }), 'well', 'Without much water:')
  assertEqual(await wanted({ gold: 6 }), 'goldMine', 'Without much gold:')
  assertEqual(await wanted({ water: 12, gold: 30 }), 'well', 'With less water than gold:')
  assertEqual(await wanted({ water: 30, gold: 8 }), 'goldMine', 'With less gold than water:')
  assertEqual(await wanted({}), 'tent', 'With plenty of everything:')
})

test('After some time, the AI makes room for its army before it gathers more', async () => {
  const { ai } = await startGame()
  giveFirstBuildings(ai)
  giveResources(ai)
  assertEqual((await ai.decideNextBuildingType())?.type.key, 'lumberjack', 'At the beginning:')
  advanceGameTime(5 * 60000)
  assertEqual((await ai.decideNextBuildingType())?.type.key, 'tent', 'After 5 minutes:')
})

test('The AI goes on growing on a map without gold', async () => {
  const { ai } = await startGame()
  giveFirstBuildings(ai)
  ai.goldTiles = []
  ai.buildings = ai.buildings.filter(({ type }) => type !== Building.TYPES.GOLD_MINE)
  const count = type => ai.buildings.filter(building => building.type === type).length
  ai.updateResources({ wood: 5000, stone: 5000, water: 30, gold: 0, money: 0 }) // It also lacks water
  for (let i = 0; i < 40; i++) {
    const { type } = await ai.decideNextBuildingType()
    ai.buildings.push({ type, canSpecialize: type === Building.TYPES.TENT, ...STAND_IN })
  }
  assertEqual(count(Building.TYPES.MARKET), 0, 'Markets, which cost gold:')
  assertEqual(count(Building.TYPES.WELL) > 5, true, 'It should not wait for the gold of a Market.')
})

/** An AI with an army, one Tent and one Barracks to specialize, and enough resources. */
async function startWithArmy(difficulty = 'hard') {
  const game = await startGame({ difficulty, fogOfWar: true })
  const { ai } = game
  giveResources(ai)
  const make = type => ({ type: Building.TYPES[type], canSpecialize: ['TENT', 'BARRACKS'].includes(type), ...STAND_IN })
  ai.buildings.push(make('TENT'), make('BARRACKS'), make('MARKET'))
  return { ...game, make }
}

test('The AI wants better units than soldiers after some time', async () => {
  for (const [difficulty, minutes] of [['easy', 12], ['medium', 8], ['hard', 5]]) {
    const { ai } = await startWithArmy(difficulty)
    advanceGameTime(minutes * 60000 - 1000)
    assertEqual(ai.chooseSpecialization()?.typeName, 'BARRACKS', `${difficulty}, just before ${minutes} min:`)
    advanceGameTime(2000)
    assertEqual(['ARCHERY', 'ARCANA', 'ARMORY', 'CITADEL', 'STABLE'].includes(ai.chooseSpecialization()?.typeName), true, `${difficulty}, just after ${minutes} min:`)
  }
})

test('The AI trains a bit of every advanced unit', async () => {
  const { ai, make } = await startWithArmy()
  advanceGameTime(20 * 60000)
  const chosen = []
  for (let i = 0; i < 7; i++) {
    const { building, typeName } = ai.chooseSpecialization()
    chosen.push(typeName)
    ai.buildings[ai.buildings.indexOf(building)] = make(typeName)
    if (!ai.buildings.some(b => b.type === Building.TYPES.TENT && b.canSpecialize)) ai.buildings.push(make('TENT'))
  }
  // Only one Barracks to begin with: it makes two more to have the three units that come from it
  assertEqual(chosen.sort().join(), 'ARCANA,ARCHERY,ARMORY,BARRACKS,BARRACKS,CITADEL,STABLE', 'Its choices:')
})

test('The AI prefers the units it can soon pay for', async () => {
  const { ai, make } = await startWithArmy()
  advanceGameTime(20 * 60000)
  ai.buildings.push(make('ARCHERY'), make('STABLE'))
  ai.updateResources({ wood: 100, stone: 100, water: 100, gold: 10, money: 0 })
  assertEqual(ai.chooseSpecialization().typeName, 'ARCHERY', 'With 10 gold:')
  ai.updateResources({ wood: 100, stone: 100, water: 100, gold: 25, money: 0 })
  assertEqual(ai.chooseSpecialization().typeName, 'ARCANA', 'With 25 gold:')
})

test('The AI chooses its units according to the enemies it sees, never those in the fog of war', async () => {
  const answers = [[Mage, 'CITADEL'], [HeavyInfantry, 'ARCANA'], [Archer, 'ARMORY'], [EliteWarrior, 'ARCHERY'], [Knight, 'ARMORY']]
  for (const [EnemyUnit, answer] of answers) {
    const { human, ai } = await startWithArmy()
    advanceGameTime(20 * 60000)
    const withoutEnemy = ai.chooseSpecialization().typeName
    const [aiTent] = ai.getTents(), [humanTent] = human.getTents()
    const army = Array.from({ length: 5 }, () => new EnemyUnit(humanTent.x, humanTent.y, human))
    human.units.push(...army)

    const look = () => {
      advanceGameTime(1000)
      updateVisibility(0, true)
      ai.rememberEnemies()
    }
    look()
    assertEqual(ai.seenUnits.size, 0, `${EnemyUnit.name} in the fog, units it knows:`)
    assertEqual(ai.chooseSpecialization().typeName, withoutEnemy, `${EnemyUnit.name} in the fog, its choice:`)

    const moveTo = ({ x, y }) => army.forEach(unit => Object.assign(unit, { currentNode: { x, y }, x: x * 16, y: y * 16 }))
    moveTo(aiTent)
    look()
    assertEqual(ai.seenUnits.size, 5, `${EnemyUnit.name} next to its Tent, units it knows:`)
    assertEqual(ai.chooseSpecialization().typeName, answer, `${EnemyUnit.name} next to its Tent, its choice:`)

    moveTo(humanTent)
    look()
    assertEqual(ai.seenUnits.size, 5, 'It remembers them for a while:')
    advanceGameTime(121000)
    look()
    assertEqual(ai.seenUnits.size, 0, 'It forgets them in the end:')
  }
})

test('The easy AI does not adapt to the enemies it has seen', async () => {
  const { ai } = await startWithArmy('easy')
  advanceGameTime(20 * 60000)
  const before = ai.chooseSpecialization().typeName
  for (const name of ['mages', 'archers', 'heavyInfantry', 'eliteWarriors']) {
    ai.seenUnits = new Map([[1, { name, time: getGameTime() }]])
    assertEqual(ai.chooseSpecialization().typeName, before, `After seeing ${name}:`)
  }
})

/** Enemy soldiers around a tile, and the AI looks around */
function attack(human, ai, { x, y }, count) {
  const army = Array.from({ length: count }, () => new Soldier(x, y, human))
  human.units.push(...army)
  advanceGameTime(2000)
  updateVisibility(0, true)
  ai.rememberEnemies()
}

test('The AI builds a tower on the side its base is attacked from, not against a lone soldier', async () => {
  for (const side of [-1, 1]) {
    const { human, ai } = await startGame({ fogOfWar: true })
    const [tent] = ai.getTents()
    ai.buildings.push(...Array.from({ length: 2 }, () => ({ type: Building.TYPES.LUMBERJACK, x: 0, y: 0, ...STAND_IN })))
    ai.updateResources({ wood: 15, stone: 25, water: 0, gold: 0, money: 0 })
    // Only towers look for a real spot: the paths to the others would need the game to run
    ai.findBuildingPlacement = async type => type === Building.TYPES.TOWER ? ai.findTowerPlacement() : { x: 1, y: 1 }
    const front = { x: tent.x + 4 * side, y: tent.y }

    attack(human, ai, front, 1)
    assertEqual(ai.isThreatened(), false, 'Threatened by one soldier:')
    assertEqual((await ai.decideNextBuildingType())?.type.key === 'tower', false, 'A tower against one soldier:')

    attack(human, ai, front, 2)
    const { type, placement } = await ai.decideNextBuildingType()
    assertEqual(type.key, 'tower', 'Against three soldiers:')
    assertEqual(Math.sign(placement.x - tent.x), side, 'Side of the tower:')

    advanceGameTime(121000)
    assertEqual(ai.isThreatened(), false, 'Threatened two minutes later:')
  }
})

test('The AI does not know about an army in the fog of war near its base', async () => {
  const { human, ai } = await startGame({ fogOfWar: true })
  const [{ x, y }] = human.getTents()
  // One of its buildings is 5 tiles away from them, but only sees one tile around it
  const outpost = { type: Building.TYPES.LUMBERJACK, x: x + (x > 5 ? -5 : 5), y, visibilityRange: 16, ...STAND_IN }
  ai.buildings.push(outpost)
  attack(human, ai, { x, y }, 10)
  assertEqual(ai.lastThreat, null, 'Without seeing them:')
  outpost.visibilityRange = 8 * 16
  attack(human, ai, { x, y }, 1)
  assertEqual(ai.lastThreat !== null, true, 'Once it sees them:')
})

/** An AI with real base towers, on free tiles */
async function startWithTowers(count) {
  const game = await startGame()
  const { ai } = game
  giveResources(ai, 5000)
  for (let i = 0; i < count; i++) {
    const { x, y } = await ai.findBuildingPlacement(Building.TYPES.TOWER)
    ai.addBuilding(x, y, Building.TYPES.TOWER)
  }
  return { ...game, towers: ai.getTowers() }
}

test('The AI makes its towers evolve into different types, then levels them up', async () => {
  const { ai, towers } = await startWithTowers(3)
  assertEqual(towers.length, 3, 'Towers:')
  const improve = async () => {
    const improvement = ai.chooseTowerImprovement()
    ai.decideNextBuildingType = async () => ({ improvement })
    await ai.buildNextBuilding()
  }
  for (let i = 0; i < 3; i++) await improve()
  assertEqual(towers.map(({ type }) => type.key).sort().join(), 'bulletTower,rapidTower,sniperTower', 'Types:')
  for (let i = 0; i < 3; i++) await improve()
  assertEqual(towers.map(({ level }) => level).join(), '2,2,2', 'Levels:')
})

test('The AI shares its gold between its army and its towers', async () => {
  const { ai } = await startWithTowers(1)
  ai.findBuildingPlacement = async () => ({ x: 1, y: 1 })
  ai.rockTiles = ai.goldTiles = Array.from({ length: 40 }, (_, i) => ({ x: i, y: 0 }))
  const add = (type, count = 1) => ai.buildings.push(...Array.from({ length: count }, () => ({ type: Building.TYPES[type], canSpecialize: type === 'TENT', handleSpecialization: () => true, ...STAND_IN })))
  add('LUMBERJACK', 6), add('QUARRY', 3), add('WELL', 2), add('GOLD_MINE', 2), add('BARRACKS'), add('TENT')

  ai.updateResources({ wood: 500, stone: 500, water: 500, gold: 19, money: 0 })
  assertEqual(ai.decideSpecialization(), true, 'With one Barracks, its army comes first:')
  add('BARRACKS')
  assertEqual(ai.decideSpecialization(), false, 'With two, it saves for its tower:')
  assertEqual((await ai.decideNextBuildingType())?.improvement, undefined, 'Without enough gold:')
  ai.updateResources({ gold: 20 })
  assertEqual((await ai.decideNextBuildingType()).improvement?.branch.typeName, 'BULLET_TOWER', 'With enough gold:')
  ai.updateResources({ gold: 100 })
  assertEqual(ai.decideSpecialization(), true, 'With enough for both, its army does not wait:')

  // Without a gold mine, it would wait forever
  ai.buildings = ai.buildings.filter(({ type }) => type !== Building.TYPES.GOLD_MINE)
  ai.updateResources({ gold: 19 })
  assertEqual(ai.decideSpecialization(), true, 'Without a gold mine:')
})

test('The Markets of the AI sell what it has the most of, never gold', async () => {
  const { ai } = await startGame()
  const market = Building.create(Building.TYPES.MARKET, 1, 1, ai.color, ai)
  ai.buildings.push(market)
  ai.updateResources({ wood: 10, stone: 90, water: 20, gold: 500, money: 0 })
  ai.chooseWhatToSell()
  assertEqual(market.sellingResource, 'stone', 'Sold resource:')
})

/** Choose what a Market sells and buys, like the interface, then let it trade `times` times */
async function trade(market, { sell, buy }, times = 1) {
  const { x, y } = market
  if (sell !== undefined) requestAction({ type: 'sell', x, y, resource: sell })
  if (buy !== undefined) requestAction({ type: 'buy', x, y, resource: buy })
  await tick()
  for (let i = 0; i < times; i++) market.update(market.productionCooldown)
  const { wood, stone, gold, money } = market.owner.resources
  return { wood, stone, gold, money }
}

test('A Market sells one unit, then buys one, only with enough money', async () => {
  const { human } = await startGame()
  const market = human.addBuilding(24, 20, Building.TYPES.MARKET)
  human.updateResources({ wood: 10, stone: 0, water: 0, gold: 0, money: 0 })
  const events = listen('resource-gathered')
  assertDeepEqual(await trade(market, {}), { wood: 9, stone: 0, gold: 0, money: 1 }, 'A new Market only sells wood:')
  assertDeepEqual(await trade(market, { buy: 'gold' }), { wood: 8, stone: 0, gold: 0, money: 2 }, 'Not enough money yet:')
  assertDeepEqual(await trade(market, {}), { wood: 7, stone: 0, gold: 1, money: 0 }, 'The money it has just earned is enough:')
  assertDeepEqual(await trade(market, { buy: 'stone' }, 2), { wood: 5, stone: 1, gold: 1, money: 0 }, 'Another resource:')
  assertEqual(events.length, 0, 'What is bought does not count as gathered:')
})

test('A Market can stop selling, buying, or both', async () => {
  const { human } = await startGame()
  const market = human.addBuilding(24, 20, Building.TYPES.MARKET)
  human.updateResources({ wood: 10, stone: 0, water: 0, gold: 0, money: 10 })
  assertDeepEqual(await trade(market, { sell: null, buy: 'gold' }), { wood: 10, stone: 0, gold: 1, money: 7 }, 'Only buys:')
  assertDeepEqual(await trade(market, { buy: null }, 3), { wood: 10, stone: 0, gold: 1, money: 7 }, 'Neither:')
  assertEqual(market.progress, 0, 'Its progress bar:')
  assertDeepEqual(await trade(market, { sell: 'wood' }), { wood: 9, stone: 0, gold: 1, money: 8 }, 'Sells again:')
  await trade(market, { buy: 'wood' })
  assertEqual(`${market.sellingResource} ${market.buyingResource}`, 'null wood', 'It never sells what it buys:')
  await trade(market, { sell: 'wood' })
  assertEqual(`${market.sellingResource} ${market.buyingResource}`, 'wood null', 'Nor buys what it sells:')
})

test('A Market has one timer to sell and another to buy, which wait when the trade is not possible', async () => {
  const { human } = await startGame()
  const market = Building.create(Building.TYPES.MARKET, 1, 1, human.color, human) // Not on the map: only updated here
  const after = (seconds) => {
    market.update(seconds * 1000)
    const { wood, gold, money } = human.resources
    return `wood ${wood}, gold ${gold}, money ${money}, timers ${market.sellingTimer / 1000} ${market.buyingTimer / 1000}, bar ${market.progress.toFixed(1)}`
  }
  human.updateResources({ wood: 2, stone: 0, water: 0, gold: 0, money: 0 })
  assertEqual(after(9), 'wood 2, gold 0, money 0, timers 9 0, bar 0.6', 'Only the sale has started:')
  market.setBuyingResource('gold')
  assertEqual(after(6), 'wood 1, gold 0, money 1, timers 0 6, bar 0.0', 'The purchase starts when it is chosen:')
  assertEqual(after(12), 'wood 1, gold 0, money 1, timers 12 15, bar 0.8', 'Without enough money, the purchase stays ready:')
  human.addResource('money', 2)
  assertEqual(after(1), 'wood 1, gold 1, money 0, timers 13 1, bar 0.9', 'It is made as soon as the money comes:')
  assertEqual(after(2), 'wood 0, gold 1, money 1, timers 0 3, bar 0.0', 'The sale has kept its own pace:')
  after(14)
  assertEqual(after(14), 'wood 0, gold 1, money 1, timers 15 15, bar 1.0', 'Nothing left to sell:')
  market.setSellingResource(null)
  assertEqual(after(0), 'wood 0, gold 1, money 1, timers 0 15, bar 1.0', 'The bar follows the purchase when nothing is sold:')
  market.setBuyingResource('stone')
  human.addResource('money', 1)
  after(1)
  assertEqual(`${human.resources.stone} ${human.resources.money}`, '1 0', 'Another choice does not start the wait again:')
})

test('Buying the last missing unit completes the goal of a campaign', async () => {
  const { human } = await startGame({ gameMode: 'campaign' })
  const market = human.addBuilding(24, 20, Building.TYPES.MARKET)
  human.updateResources({ gold: 4, money: 3 })
  initCampaign({ id: 'test', phases: [{ id: 'first', goals: [{ id: 'gold', type: 'has_resources', resource: 'gold', amount: 5 }] }] })
  await trade(market, { sell: null, buy: 'gold' })
  await tick()
  assertEqual(gameState.gameStatus, 'win', 'Status:')
  resetCampaign()
})

test('Buying always costs more than what a new Market earns', async () => {
  const { human } = await startGame()
  const market = human.addBuilding(24, 20, Building.TYPES.MARKET)
  for (const resource of market.getValidSellingResources()) {
    assertEqual(market.type.buyingPrices[resource] > market.sellingPrice, true, `Price of ${resource}:`)
  }
})

test('The Markets of the AI buy what its next unit lacks, and keep the money this unit costs', async () => {
  const { ai } = await startGame()
  const bought = (typeName, resources, marketCount = 1) => {
    ai.buildings = Array.from({ length: marketCount }, (_, i) => Building.create(Building.TYPES.MARKET, i, 1, ai.color, ai))
    ai.chooseSpecialization = () => ({ typeName })
    ai.updateResources({ wood: 100, stone: 100, water: 100, gold: 0, money: 0, ...resources })
    ai.chooseWhatToBuy()
    return ai.buildings.map(({ buyingResource }) => buyingResource).join()
  }
  assertEqual(bought('ARCHERY', { money: 60 }), 'gold', 'For an Archery:')
  assertEqual(bought('ARCHERY', { gold: 9, stone: 7, money: 60 }, 3), 'gold,stone,stone', 'With three Markets:')
  assertEqual(bought('ARCHERY', { money: 5 }, 2), 'gold,', 'Money for one unit of gold:')
  assertEqual(bought('ARMORY', { money: 12 }), '', 'It keeps the 10 money of an Armory:')
  assertEqual(bought('ARMORY', { money: 13 }), 'gold', 'With more than that:')
  assertEqual(bought('ARCHERY', { gold: 10, money: 60 }), '', 'When it lacks nothing:')
})

test('The harder the AI, the sooner it wants a Market, and the more of them', async () => {
  const marketsWanted = async (difficulty, armySize, wood) => {
    const { ai } = await startGame({ difficulty })
    ai.updateResources({ wood, stone: 0, water: 0, gold: 0, money: 0 })
    const add = (type, count) => ai.buildings.push(...Array.from({ length: count }, () => ({ type: Building.TYPES[type], ...STAND_IN })))
    add('BARRACKS', armySize)
    assertEqual(ai.getUrgentMarketCost(), null, `${difficulty}, without a Gold Mine:`)
    add('GOLD_MINE', 1)
    let count = 0
    for (; count < 20 && ai.getUrgentMarketCost(); count++) add('MARKET', 1)
    return count
  }
  const wanted = { easy: [0, 0, 1, 1], medium: [0, 1, 1, 2], hard: [1, 1, 1, 5] }
  for (const [difficulty, counts] of Object.entries(wanted)) {
    for (const [i, [armySize, wood]] of [[1, 0], [2, 0], [3, 0], [3, 900]].entries()) {
      assertEqual(await marketsWanted(difficulty, armySize, wood), counts[i], `${difficulty}, ${armySize} combat buildings, ${wood} wood:`)
    }
  }
})

test('The level of an AI changes how fast it produces peons', async () => {
  const progressOf = async difficulty => {
    const { human, ai } = await startGame({ difficulty })
    for (let i = 0; i < TICKS_PER_SECOND; i++) await tick()
    return ai.getTents()[0].progress / human.getTents()[0].progress
  }
  assertClose(await progressOf('easy'), 0.75, 1e-9, 'Easy AI:')
  assertClose(await progressOf('medium'), 1, 1e-9, 'Medium AI:')
  assertClose(await progressOf('hard'), 1.3, 1e-9, 'Hard AI:')
})

// ── Units and buildings ────────────────────────────────────────

/** Two units on a line of free tiles, `gap` tiles apart, and nothing else to fight */
async function startDuel(Attacker, Target, gap) {
  const { human, ai } = await startGame()
  for (const { buildings } of [human, ai]) buildings[0].update = () => {}
  ai.aiBuildingCooldown = Infinity
  let spot = null
  for (let x = 20; x < 40 && !spot; x++) {
    for (let y = 20; y < 40 && !spot; y++) {
      if (Array.from({ length: gap + 1 }, (_, i) => gameState.map[x + i][y]).every(tile => tile.weight < 10)) spot = { x, y }
    }
  }
  const attacker = new Attacker(spot.x, spot.y, human)
  const target = new Target(spot.x + gap, spot.y, ai)
  for (const unit of [attacker, target]) unit.life = unit.maxLife = 1000
  human.units.push(attacker)
  ai.units.push(target)
  return { attacker, target }
}

test('Heavy infantry can strike an enemy on the next tile', async () => {
  const { attacker, target } = await startDuel(HeavyInfantry, Soldier, 1)
  target.update = () => {} // Stays where it is
  attacker.goal = target
  assertEqual(attacker.isAtGoal(), true, 'Within reach of its target:')
})

test('A soldier aims at an archer where it has stopped, not where it was going', async () => {
  const { attacker: soldier, target: archer } = await startDuel(Soldier, Archer, 4)
  for (const unit of [soldier, archer]) unit.update = () => {}
  await tick()
  const aimedTile = async animation => {
    Object.assign(archer, { animation, nextNode: { ...soldier.currentNode } }) // It was walking to the soldier
    const search = soldier.pathToNearestEnemy()
    await tick()
    const { x, y } = (await search).at(-1)
    return `${x},${y}`
  }
  assertEqual(await aimedTile('attack'), `${archer.currentNode.x},${archer.currentNode.y}`, 'Archer that shoots:')
  assertEqual(await aimedTile('walk'), `${soldier.currentNode.x},${soldier.currentNode.y}`, 'Archer that walks:')
})

test('Some units resist arrows or fireballs, others fear them', async () => {
  const { human, ai } = await startGame()
  const lifeLost = (ProjectileType, Target) => {
    const target = new Target(10, 10, ai)
    target.life = 100
    const projectile = new ProjectileType(target.x, target.y, target, 12, human)
    for (let i = 0; i < 100 && projectile.alive; i++) projectile.update(33)
    return 100 - target.life
  }
  assertClose(lifeLost(Projectile, HeavyInfantry), 6, 1e-9, 'Arrow on heavy infantry:')
  assertClose(lifeLost(FireballProjectile, HeavyInfantry), 24, 1e-9, 'Fireball on heavy infantry:')
  assertClose(lifeLost(Projectile, EliteWarrior), 12, 1e-9, 'Arrow on an elite warrior:')
  assertClose(lifeLost(FireballProjectile, EliteWarrior), 2.4, 1e-9, 'Fireball on an elite warrior:')
  assertClose(lifeLost(Projectile, Soldier), 12, 1e-9, 'Arrow on a soldier:')
  assertClose(lifeLost(FireballProjectile, Soldier), 12, 1e-9, 'Fireball on a soldier:')

  const { x, y } = ai.getTents()[0]
  const tent = ai.getTents()[0], before = tent.life
  const arrow = new Projectile(x * 16, y * 16, tent, 12, human)
  for (let i = 0; i < 100 && arrow.alive; i++) arrow.update(33)
  assertClose(before - tent.life, 12, 1e-9, 'Arrow on a building:')
})

test('The strong and weak points shown for each unit match each other', async () => {
  const buildingOf = { mages: 'ARCANA', archers: 'ARCHERY', heavyInfantry: 'ARMORY', eliteWarriors: 'CITADEL' }
  for (const [unit, typeName] of Object.entries(buildingOf)) {
    const { strongAgainst, weakAgainst } = Building.TYPES[typeName].matchup
    assertEqual(Building.TYPES[buildingOf[strongAgainst]].matchup.weakAgainst, unit, `${strongAgainst} should be weak against:`)
    assertEqual(Building.TYPES[buildingOf[weakAgainst]].matchup.strongAgainst, unit, `${weakAgainst} should be strong against:`)
  }
  // The knights are apart: they are good at something that no building trains
  const { strongAgainst, weakAgainst } = Building.TYPES.STABLE.matchup
  assertEqual(`${strongAgainst} ${weakAgainst}`, 'workers heavyInfantry', 'Strong and weak points of the knights:')
  for (const language of ['en', 'fr', 'de', 'es']) {
    const { ui, units } = JSON.parse(readFileSync(new URL(`../locales/${language}.json`, import.meta.url)))
    for (const text of [ui.strongAgainst, ui.weakAgainst]) assertEqual(text?.includes('{unit}'), true, `${language}: ${text}`)
    for (const unit of [...Object.keys(buildingOf), 'knights', 'workers']) assertEqual(Boolean(units[unit]), true, `${language}, name of ${unit}:`)
  }
})

// ── Stable and knights ─────────────────────────────────────────

/** A Barracks on a clear ground, far from the bases, and what is on its row */
async function startWithBarracks() {
  const game = await startGame()
  const { human } = game
  giveResources(human)
  for (let x = 28; x <= 32; x++) for (let y = 28; y <= 32; y++) gameState.map[x][y] = { ...gameState.map[x][y], type: 'GRASS', weight: 1, building: undefined, chest: undefined }
  const barracks = human.addBuilding(30, 30, Building.TYPES.BARRACKS)
  return { ...game, barracks, row: () => [29, 30, 31].map(x => gameState.map[x][30].building === barracks ? 'S' : '.').join('') }
}

test('A Stable takes the free tile on its right, or on its left, then gives them back', async () => {
  for (const [blocked, expected] of [[null, '.SS'], [31, 'SS.']]) {
    const { human, barracks, row } = await startWithBarracks()
    if (blocked) gameState.map[blocked][30].type = 'WATER'
    const ground = () => [29, 30, 31].map(x => { const { type, weight } = gameState.map[x][30]; return `${type?.key ?? type}:${weight}` }).join(' ')
    assertEqual(barracks.handleSpecialization('STABLE'), true, 'It should become a Stable.')
    assertEqual(row(), expected, `Its tiles, with ${blocked ?? 'nothing'} blocked:`)
    assertEqual(countOf(human, Building.TYPES.STABLE), 1, 'Stables of the player:')
    requestAction({ type: 'upgrade', x: barracks.extraTile.x, y: 30 })
    await tick()
    assertEqual(barracks.level, 2, 'Its second tile is also itself, level after an upgrade:')

    barracks.life = 0
    await tick()
    assertEqual(row(), '...', 'Its tiles once destroyed:')
    assertEqual(ground(), `GRASS:1 GRASS:1 ${blocked ? 'WATER' : 'GRASS'}:1`, 'The ground:')
  }
})

test('A Stable without room is refused, and costs nothing', async () => {
  const { human, ai, barracks } = await startWithBarracks()
  gameState.map[29][30].type = 'WATER'
  human.addBuilding(31, 30, Building.TYPES.TENT)
  const before = human.getResources()
  const reasons = []
  const listener = ({ reason }) => reasons.push(reason)
  gameState.events.on('action-refused', listener)
  assertEqual(barracks.handleSpecialization('STABLE'), false, 'There is no room.')
  gameState.events.off?.('action-refused', listener)
  assertEqual(reasons.join(), 'needsFreeTile', 'Reason told to the player:')
  assertEqual(barracks.type, Building.TYPES.BARRACKS, 'It is still a Barracks.')
  assertEqual(human.resources.wood, before.wood, 'Wood of the player:')

  // The AI looks elsewhere, instead of insisting
  giveResources(ai)
  ai.buildings.push(barracks)
  advanceGameTime(20 * 60000)
  for (const typeName of ['ARCHERY', 'ARCANA', 'ARMORY', 'CITADEL']) ai.buildings.push(...Array(9).fill({ type: Building.TYPES[typeName], ...STAND_IN }))
  ai.buildings = ai.buildings.filter(({ type }) => type !== Building.TYPES.TENT)
  assertEqual(ai.chooseSpecialization()?.typeName === 'STABLE', false, 'The AI should not choose it.')
  gameState.map[29][30].type = 'GRASS'
  assertEqual(ai.chooseSpecialization()?.typeName, 'STABLE', 'With room, the only one it does not have:')
})

test('A Stable on a map is left out without room, and the other buildings go first', async () => {
  const buildings = [{ type: 'stable', owner: 'human', x: 25, y: 140 }, { type: 'well', owner: 'human', x: 26, y: 140 },
    { type: 'stable', owner: 'human', x: 30, y: 140 }, { type: 'well', owner: 'human', x: 29, y: 140 }, { type: 'well', owner: 'human', x: 31, y: 140 }]
  const { human } = await startPredefinedMap('twin_fords', { changes: { ...EMPTY_GROUND, buildings } })
  const stables = human.getBuildings().filter(({ type }) => type === Building.TYPES.STABLE)
  assertEqual(stables.map(({ x, extraTile }) => `${x}+${extraTile.x}`).join(), '25+24', 'Stables:')
  assertEqual(countOf(human, Building.TYPES.WELL), 3, 'Wells:')
})

test('A Stable trains knights', async () => {
  const { human, barracks } = await startWithBarracks()
  barracks.handleSpecialization('STABLE')
  for (let i = 0; i < 20 * TICKS_PER_SECOND; i++) await tick()
  assertEqual(human.getUnits().filter(unit => unit instanceof Knight).length, 1, 'Knights after 20 s:')
})

test('A knight goes for the workers first, then for the others', async () => {
  const { human, ai } = await startWithBarracks()
  const freeze = (unit) => Object.assign(unit, { update() {} })
  const knight = human.addKnight(28, 28)
  const soldier = freeze(ai.addSoldier(30, 28))
  const worker = freeze(ai.addWorker(32, 32))
  assertEqual(knight.findNearbyEnemy(knight.currentNode, 10), worker, 'Around it:')
  assertEqual(new Soldier(28, 28, human).findNearbyEnemy(knight.currentNode, 10), soldier, 'A soldier takes the nearest:')
  for (let i = 0; i < 8 * TICKS_PER_SECOND && worker.life > 0; i++) await tick()
  assertEqual(worker.life <= 0, true, 'The worker should be dead.')
  assertEqual(soldier.life > 0, true, 'The soldier comes next.')
  for (let i = 0; i < 10 * TICKS_PER_SECOND && soldier.life > 0; i++) await tick()
  assertEqual(soldier.life <= 0, true, 'Then the soldier.')
})

test('A knight does not leave the battle for a worker far away', async () => {
  const { human, ai } = await startWithBarracks()
  const freeze = (unit) => Object.assign(unit, { update() {} })
  const knight = human.addKnight(28, 28)
  const soldier = freeze(ai.addSoldier(30, 28))
  const worker = freeze(ai.addWorker(28, 41))
  const workerLife = worker.life
  assertEqual(knight.findNearbyEnemy(knight.currentNode, 20), soldier, 'With a worker 13 tiles away:')
  worker.currentNode = { x: 28, y: 40 }
  assertEqual(knight.findNearbyEnemy(knight.currentNode, 20), worker, 'With a worker 12 tiles away:')
  worker.currentNode = { x: 28, y: 41 }
  for (let i = 0; i < 10 * TICKS_PER_SECOND && soldier.life > 0; i++) await tick()
  assertEqual(soldier.life <= 0, true, 'The soldier should be dead.')
  assertEqual(worker.life, workerLife, 'The worker has not been attacked:')
})

test('A knight who cannot reach a worker attacks the nearest of the others', async () => {
  const { human, ai } = await startWithBarracks()
  const freeze = (unit) => Object.assign(unit, { update() {} })
  const knight = human.addKnight(28, 28)
  const soldier = freeze(ai.addSoldier(28, 31))
  freeze(ai.addWorker(32, 32))
  for (const [x, y] of [[31, 31], [31, 32], [31, 33], [32, 31], [32, 33], [33, 31], [33, 32], [33, 33]]) {
    Object.assign(gameState.map[x][y], { type: 'WATER', weight: CONSTANTS.DIMENSIONS.MAX_WEIGHT })
  }
  updateMapInWorker()
  for (let i = 0; i < 10 * TICKS_PER_SECOND && soldier.life > 0; i++) await tick()
  assertEqual(soldier.life <= 0, true, 'The soldier should be dead.')
  assertEqual(knight.life > 0, true, 'The knight is alive.')
})

test('The starting Tent defends itself, the next ones do not', async () => {
  const { human, ai } = await startGame()
  const [tent] = human.getTents()
  const enemy = new PeonSoldier(tent.x + 1, tent.y, ai)
  enemy.update = () => {}
  enemy.life = 1000
  ai.units.push(enemy)
  for (let i = 0; i < 5 * TICKS_PER_SECOND; i++) await tick()
  assertEqual(enemy.life < 1000, true, 'The starting Tent should have shot it.')
  assertEqual(enemy.lastHitBy, human, 'It has been hit by:')

  const nextTent = human.addBuilding(tent.x + 2, tent.y, Building.TYPES.TENT)
  assertEqual(nextTent.attackDamage, undefined, 'Damage of the next Tent:')
})

for (const [resource, Worker, gather] of [['stone', QuarryMiner, 'mine'], ['water', WaterCarrier, 'collectWater'], ['gold', GoldMiner, 'mine']]) {
  test(`A worker brings back 1 unit at each trip, then 2 with a double load (${resource})`, async () => {
    const { human } = await startGame()
    const building = human.addBuilding(20, 20, Building.TYPES.QUARRY)
    const worker = new Worker(20, 20, human)
    worker.assignedBuilding = building
    const makeTrip = (onTheWay = () => {}) => {
      const before = human.resources[resource]
      worker.goal = building
      for (let i = 0; i < 6 * TICKS_PER_SECOND; i++) worker[gather](1000 / TICKS_PER_SECOND)
      onTheWay()
      worker.depositResources()
      return human.resources[resource] - before
    }
    assertEqual(makeTrip(), 1, `Units of ${resource}:`)
    const turnsBack = () => worker.resources < worker.maxResources
    assertEqual(makeTrip(() => {
      human.loads[resource] = 2
      assertEqual(turnsBack(), false, 'It finishes its trip when the double load is found:')
    }), 1, 'Units of this trip:')
    assertEqual(makeTrip(), 2, 'Units of the next one:')
  })
}

test('Every player starts with a bit of each resource', async () => {
  const { ai } = await startGame()
  const { wood, stone, water, gold } = ai.resources
  assertEqual([wood, stone, water, gold].join(), '15,8,8,5', 'Wood, stone, water and gold, once the Tent is paid:')
})

// ── Double load ────────────────────────────────────────────────

test('A Wood Hut finds how to carry 2 wood for the workers of all the huts', async () => {
  const human = await startInMeadow([[17, 20], [27, 20]])
  const [hut, other] = [[20, 20], [24, 20]].map(([x, y]) => human.addBuilding(x, y, Building.TYPES.LUMBERJACK))
  for (const building of [hut, other]) human.addLumberjackWorker(building.x, building.y + 1, building)
  giveResources(human)
  const brought = listen('resource-gathered')
  const { COSTS, DURATION } = CONSTANTS.LOADS
  requestAction({ type: 'improve-load', x: 20, y: 20 })
  requestAction({ type: 'improve-load', x: 24, y: 20 })
  await tick()
  assertEqual(hut.isImprovingLoad, true, 'Searched by the first hut:')
  assertEqual(other.isImprovingLoad, false, 'By the second one at the same time:')
  assertEqual(human.resources.stone, 500 - COSTS.wood.stone, 'Paid once:')

  const play = async (seconds) => { for (let i = 0; i < seconds * TICKS_PER_SECOND; i++) await tick() }
  const ofWood = () => brought.filter(({ type, player }) => type === 'wood' && player === human).map(({ amount }) => amount)
  await play(DURATION / 1000 - 1)
  assertEqual([...new Set(ofWood())].join(), '1', 'They go on working in the meantime, 1 wood at a time:')
  await play(2)
  assertEqual(JSON.stringify(human.loads), '{"wood":2,"stone":1,"water":1,"gold":1}', 'Loads:')
  assertEqual(gameState.aiPlayers.every(({ loads }) => loads.wood === 1), true, 'Nothing for the enemy:')
  await play(20) // The last trip with a single load
  brought.length = 0
  await play(40)
  assertEqual([...new Set(ofWood())].join(), '2', 'Then 2 wood at a time:')
  assertEqual(other.startLoadImprovement(), false, 'Once it is found:')
})

test('A double load is not found without its price, nor if its building is destroyed', async () => {
  const { human } = await startGame()
  human.updateResources({ wood: 500, stone: 0, water: 500 })
  const [well, quarry] = [human.addBuilding(20, 20, Building.TYPES.WELL), human.addBuilding(24, 20, Building.TYPES.QUARRY)]
  human.updateResources({ wood: 500, stone: 0, water: 500 })
  const refused = listen('action-refused')
  assertEqual(well.startLoadImprovement(), false, 'Without stone:')
  assertEqual(refused.length, 1, 'The player knows why:')
  assertEqual(human.getTents()[0].startLoadImprovement(), false, 'In a Tent:')

  assertEqual(quarry.startLoadImprovement(), true, 'With enough:')
  quarry.life = 0
  quarry.update(CONSTANTS.LOADS.DURATION)
  await tick()
  assertEqual(human.loads.stone, 1, 'Lost with its Quarry:')
  assertEqual(human.canImproveLoad('stone'), true, 'It can be searched again:')
})

test('The AI looks for a double load before a third worker, but not before its first combat building', async () => {
  const { ai } = await startGame()
  giveFirstBuildings(ai)
  const hut = Building.create(Building.TYPES.LUMBERJACK, 1, 1, ai.color, ai)
  giveResources(ai)
  assertEqual((await ai.decideNextBuildingType()).load, undefined, 'Without an army:')
  Building.create(Building.TYPES.BARRACKS, 3, 1, ai.color, ai)
  ai.buildings = ai.buildings.filter(building => building === hut || building.type !== Building.TYPES.LUMBERJACK)
  hut.maxWorkers = 2
  ai.getUrgentGoals = () => []
  const decision = await ai.decideNextBuildingType()
  assertEqual(decision.load, hut, 'With a Barracks:')
  ai.decideNextBuildingType = async () => decision
  await ai.buildNextBuilding()
  assertEqual(hut.isImprovingLoad, true, 'In progress:')
})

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
    miner.maxResources = 2 // Never full
    miner.assignedBuilding = building
    miner.goal = building

    const minedInOneSecond = () => {
      miner.resources = 0
      miner.mine(1000)
      return miner.resources
    }

    assertClose(minedInOneSecond(), 0.4, 1e-9, 'Level 1 should mine 0.4 per second.')
    await building.applyUpgrade()
    assertClose(minedInOneSecond(), 0.4 / 0.8, 1e-9, 'Level 2 should take 20% less time.')
  })
}

for (const [name, add] of [['soldier', 'addSoldier'], ['archer', 'addArcher'], ['mage', 'addMage']]) {
  test(`A unit gains experience from the enemies it kills (${name})`, async () => {
    const { human, ai } = await startGame()
    ;[human, ai].forEach(player => player.getTents().forEach(tent => { tent.attackCooldown = tent.productionCooldown = Infinity }))
    const { x, y } = human.getTents()[0]
    const unit = human[add](x, y - 1)
    const attack = unit.attack

    for (let kills = 1; kills <= 2; kills++) {
      const enemy = ai.addPeonSoldier(x + 1, y - 3)
      enemy.attack = 0
      for (let i = 0; i < 30 * TICKS_PER_SECOND && enemy.life > 0; i++) await tick()
      assertEqual(enemy.life <= 0, true, `Enemy ${kills} should be dead.`)
      for (let i = 0; i < 3; i++) await tick()
      assertEqual(unit.kills, kills, 'Kills, each one counted once:')
    }
    assertEqual(unit.level, 2, 'Level after 2 kills:')
    assertClose(unit.attack, attack * 1.2, 1e-9, 'Attack at level 2:')
  })
}

test('The arrow of a dead archer does not bring it back to life', async () => {
  const { human, ai } = await startGame({ gameMode: 'one-shot' })
  const archer = new Archer(10, 10, human)
  archer.goal = new Soldier(12, 10, ai)
  archer.experience = 5 // One kill away from the next level, which gives its life back in this mode
  archer.attackEnemy(archer.attackCooldown)
  archer.life = 0
  const { goal } = archer
  for (let i = 0; i < 2 * TICKS_PER_SECOND; i++) await tick()
  assertEqual(goal.life <= 0, true, 'The arrow should have hit.')
  assertEqual(archer.life, 0, 'Life of the archer:')
})

for (const [typeName, addWorker] of [['LUMBERJACK', 'addLumberjackWorker'], ['QUARRY', 'addQuarryMiner'], ['WELL', 'addWaterCarrier'], ['GOLD_MINE', 'addGoldMiner']]) {
  test(`The workers of a destroyed building are free again (${typeName})`, async () => {
    const { human, ai } = await startGame()
    ;[human, ai].forEach(player => player.getTents().forEach(tent => { tent.attackCooldown = tent.productionCooldown = Infinity }))
    ai.aiBuildingCooldown = Infinity
    const { x, y } = human.getTents()[0]
    const building = human.addBuilding(x + 3, y - 2, Building.TYPES[typeName])
    building.maxWorkers = 2
    const worker = human[addWorker](x + 3, y - 2, building)
    const called = human.addWorker(x - 1, y - 1)
    for (let i = 0; i < 5 && called.task !== 'assigned'; i++) await tick()
    assertEqual(called.task, 'assigned', 'The peon should be on its way.')

    building.life = 0
    await tick()
    assertEqual(human.units.includes(worker), false, 'The worker has no job any more:')
    assertEqual(human.units.filter(unit => unit instanceof Peon && unit.task === 'idle').length, 2, 'Both are peons without a job:')

    // Without another building, they fight, like any peon without a job
    for (let i = 0; i < TICKS_PER_SECOND; i++) await tick()
    assertEqual(human.units.map(unit => unit.constructor.name).join(' '), 'PeonSoldier PeonSoldier', 'A second later:')
  })
}

test('A free worker gets a job in another building', async () => {
  const { human, ai } = await startGame()
  ;[human, ai].forEach(player => player.getTents().forEach(tent => { tent.attackCooldown = tent.productionCooldown = Infinity }))
  const { x, y } = human.getTents()[0]
  const mine = human.addBuilding(x + 3, y - 2, Building.TYPES.GOLD_MINE)
  human.addGoldMiner(x + 3, y - 2, mine)
  const hut = human.addBuilding(x - 2, y - 2, Building.TYPES.LUMBERJACK)
  await tick()
  mine.life = 0
  for (let i = 0; i < 30 * TICKS_PER_SECOND && !human.units.some(unit => unit instanceof LumberjackWorker); i++) await tick()
  assertEqual(human.units.map(unit => unit.constructor.name).join(' '), 'LumberjackWorker', 'Units:')
  assertEqual(human.units[0].assignedBuilding, hut, 'Building:')
})

/** Start a game where nothing happens but what the test does, on a meadow around (20, 20) with these trees. */
async function startInMeadow(trees, wood = 30) {
  const { human, ai } = await startGame()
  ;[human, ai].forEach(player => player.getTents().forEach(tent => { tent.attackCooldown = tent.productionCooldown = Infinity }))
  ai.aiBuildingCooldown = Infinity
  for (let x = 5; x <= 35; x++) {
    for (let y = 5; y <= 35; y++) {
      if (!gameState.map[x][y].building) Object.assign(gameState.map[x][y], { type: 'GRASS', weight: CONSTANTS.TERRAIN.TYPES.GRASS.weight })
    }
  }
  for (const [x, y] of trees) Object.assign(gameState.map[x][y], { type: 'TREE', weight: CONSTANTS.TERRAIN.TYPES.TREE.weight, resource: wood })
  updateMapInWorker()
  return human
}

/** The tile where a unit is displayed */
const tileUnder = ({ x, y }) => ({ x: Math.round(x / CONSTANTS.DIMENSIONS.SPRITE_SIZE), y: Math.round(y / CONSTANTS.DIMENSIONS.SPRITE_SIZE) })

test('Each lumberjack cuts its own tree, from a free tile beside it', async () => {
  // Trees on two sides of the first hut, and a second hut close to the same trees
  const human = await startInMeadow([[20, 19], [21, 19], [21, 20], [21, 21], [22, 19], [22, 21], [23, 20]], 3)
  for (const [x, y] of [[20, 20], [22, 23]]) {
    const hut = human.addBuilding(x, y, Building.TYPES.LUMBERJACK)
    hut.maxWorkers = 2
    for (let i = 0; i < 2; i++) human.addLumberjackWorker(x, y, hut) // On the hut, where peons get their job
  }
  const wood = human.resources.wood
  const depleted = listen('tree-depleted')
  for (let i = 0; i < 60 * TICKS_PER_SECOND; i++) {
    await tick()
    const cutting = human.units.filter(unit => unit.workplace && unit.task === 'gathering' && unit.isAtGoal())
    for (const unit of cutting) {
      const { x, y } = tileUnder(unit)
      const { tree } = unit.workplace
      assertEqual(gameState.map[x][y].building, undefined, `On a building, tick ${i}:`)
      assertEqual(gameState.map[x][y].type === 'TREE', false, `On a tree, tick ${i}:`)
      assertEqual(Math.abs(tree.x - x) + Math.abs(tree.y - y), 1, `Distance to its tree, tick ${i}:`)
    }
    const trees = human.units.filter(unit => unit.workplace).map(({ workplace: { tree } }) => `${tree.x},${tree.y}`)
    if (depleted.length < 4) assertEqual(new Set(trees).size, trees.length, `Different trees, tick ${i}:`)
  }
  assertEqual(depleted.length, 7, 'Trees cut:')
  assertEqual(human.resources.wood - wood, 21 - human.units.reduce((sum, unit) => sum + Math.round(unit.resources), 0), 'Wood brought back:')
})

test('Lumberjacks share the last tree, each on its own tile, rather than crossing water', async () => {
  const human = await startInMeadow([[20, 17], [26, 20]])
  for (let y = 5; y <= 35; y++) Object.assign(gameState.map[24][y], { type: 'WATER', weight: CONSTANTS.TERRAIN.TYPES.WATER.weight })
  updateMapInWorker()
  const hut = human.addBuilding(20, 20, Building.TYPES.LUMBERJACK)
  hut.maxWorkers = 2
  const [first, second] = [0, 1].map(() => human.addLumberjackWorker(20, 21, hut))
  for (let i = 0; i < 10 * TICKS_PER_SECOND; i++) await tick()
  for (const { workplace } of [first, second]) assertEqual(`${workplace.tree.x},${workplace.tree.y}`, '20,17', 'Tree:')
  assertEqual(first.workplace.tile.x === second.workplace.tile.x && first.workplace.tile.y === second.workplace.tile.y, false, 'Same tile:')
})

test('A lumberjack enclosed by trees cuts its way out, then no longer works from its hut', async () => {
  const human = await startInMeadow([[20, 19], [20, 21], [19, 20], [21, 20]], 2)
  const hut = human.addBuilding(20, 20, Building.TYPES.LUMBERJACK)
  const worker = human.addLumberjackWorker(20, 20, hut)
  const depleted = listen('tree-depleted')
  const isOnHut = () => gameState.map[tileUnder(worker).x][tileUnder(worker).y].building === hut
  for (let i = 0; i < 120 * TICKS_PER_SECOND && depleted.length < 4; i++) {
    await tick()
    if (!worker.workplace || worker.task !== 'gathering' || !worker.isAtGoal()) continue
    assertEqual(isOnHut(), depleted.length === 0, `Works from its hut, ${depleted.length} trees cut:`)
  }
  assertEqual(depleted.length, 4, 'Trees cut:')
})

test('A lumberjack without a tree waits, and leaves a tile where something is built', async () => {
  const human = await startInMeadow([])
  const hut = human.addBuilding(20, 20, Building.TYPES.LUMBERJACK)
  const worker = human.addLumberjackWorker(20, 21, hut)
  for (let i = 0; i < 3 * TICKS_PER_SECOND; i++) await tick()
  assertEqual(worker.task, 'idle', 'Without a tree:')

  Object.assign(gameState.map[20][17], { type: 'TREE', weight: CONSTANTS.TERRAIN.TYPES.TREE.weight, resource: 30 })
  for (let i = 0; i < 10 * TICKS_PER_SECOND && !(worker.workplace && worker.isAtGoal()); i++) await tick()
  assertEqual(worker.workplace?.tree.y, 17, 'It has found the tree:')
  const { x, y } = worker.workplace.tile
  human.addBuilding(x, y, Building.TYPES.TENT)
  await tick()
  assertEqual(worker.workplace.tile.x === x && worker.workplace.tile.y === y, false, 'Still on the same tile:')
})

test('Each water carrier draws water from its own tile beside the well', async () => {
  const human = await startInMeadow([])
  human.addBuilding(20, 26, Building.TYPES.TENT).productionCooldown = Infinity
  const well = human.addBuilding(20, 20, Building.TYPES.WELL)
  well.maxWorkers = 3
  const carriers = [0, 1, 2].map(() => human.addWaterCarrier(20, 20, well)) // On the well, where peons get their job
  const water = human.resources.water
  let drawn = 0
  for (let i = 0; i < 60 * TICKS_PER_SECOND; i++) {
    await tick()
    const drawing = carriers.filter(unit => unit.task === 'collecting' && unit.isAtGoal())
    drawn += drawing.length
    const tiles = drawing.map(tileUnder)
    for (const { x, y } of tiles) assertEqual(Math.abs(well.x - x) + Math.abs(well.y - y), 1, `Distance to the well, tick ${i}:`)
    assertEqual(new Set(tiles.map(({ x, y }) => `${x},${y}`)).size, tiles.length, `Different tiles, tick ${i}:`)
    for (const unit of carriers) {
      const { x, y } = tileUnder(unit)
      if (i > 5 * TICKS_PER_SECOND) assertEqual(gameState.map[x][y].building, undefined, `On a building, tick ${i}:`)
    }
  }
  assertEqual(drawn > 0, true, 'Water has been drawn:')
  assertEqual(human.resources.water - water >= 12, true, 'Water brought back:')
})

test('A water carrier changes tiles when something is built on its own, and uses the well if there is no room', async () => {
  const human = await startInMeadow([])
  human.addBuilding(20, 26, Building.TYPES.TENT).productionCooldown = Infinity
  const well = human.addBuilding(20, 20, Building.TYPES.WELL)
  const carrier = human.addWaterCarrier(20, 23, well)
  const isDrawing = () => carrier.workplace && carrier.task === 'collecting' && carrier.isAtGoal()
  const draw = async () => {
    for (let i = 0; i < 60 * TICKS_PER_SECOND && !isDrawing(); i++) await tick()
    assertEqual(!!isDrawing(), true, 'It should draw water.')
    const { x, y } = tileUnder(carrier)
    return `${x},${y}`
  }
  const used = []
  for (let side = 0; side < 4; side++) {
    const tile = await draw()
    used.push(tile)
    human.addBuilding(...tile.split(',').map(Number), Building.TYPES.TOWER)
    await tick()
  }
  assertEqual(used[0], '20,21', 'The nearest tile first:')
  assertEqual([...used].sort().join(' '), '19,20 20,19 20,21 21,20', 'Then the others:')
  assertEqual(await draw(), '20,20', 'Without room around:')
})

for (const [typeName, addWorker, task] of [['LUMBERJACK', 'addLumberjackWorker', 'gathering'], ['WELL', 'addWaterCarrier', 'collecting']]) {
  test(`A worker stands at the nearest place from where it comes, but not against what is beside it (${typeName})`, async () => {
    // It works south of its tree or its well, on the tile (20, 22): the only free one beside it
    const work = typeName === 'LUMBERJACK' ? [[20, 21]] : []
    const standsAt = async (fromX, trees = []) => {
      const human = await startInMeadow([...work, ...trees], 1000)
      for (const [x, y] of [[19, 21], [21, 21], [20, 20]]) Object.assign(gameState.map[x][y], { type: 'ROCK', weight: CONSTANTS.TERRAIN.TYPES.ROCK.weight })
      const building = human.addBuilding(20, typeName === 'LUMBERJACK' ? 25 : 21, Building.TYPES[typeName])
      updateMapInWorker()
      const worker = human[addWorker](fromX, 24, building)
      for (let i = 0; i < 20 * TICKS_PER_SECOND && !(worker.task === task && worker.isAtGoal()); i++) await tick()
      assertEqual(worker.task === task && worker.isAtGoal(), true, 'It should be at work.')
      assertEqual(`${worker.workplace.tile.x},${worker.workplace.tile.y}`, '20,22', 'Tile:')
      return worker.x / CONSTANTS.DIMENSIONS.SPRITE_SIZE - 20
    }
    assertEqual(await standsAt(17) < -0.3, true, 'Coming from the left:')
    assertEqual(await standsAt(23) > 0.3, true, 'Coming from the right:')
    assertClose(await standsAt(20), 0, 0.1, 'Coming from the front:')
    assertEqual(await standsAt(23, [[21, 22]]) < 0.2, true, 'Coming from the right, with a tree there:')
  })
}

test('A unit that replaces another one does not jump nor turn around', async () => {
  for (const typeName of ['LUMBERJACK', 'QUARRY', 'WELL', 'GOLD_MINE']) {
    for (const [fromX, fromY] of [[14, 20], [25, 23], [18, 27]]) {
      const human = await startInMeadow([[20, 18]])
      const building = human.addBuilding(20, 20, Building.TYPES[typeName])
      human.addWorker(fromX, fromY)

      /** Play until the only unit of the player is replaced */
      const waitForReplacement = async (step) => {
        for (let i = 0; i < 30 * TICKS_PER_SECOND; i++) {
          const [{ ...before }] = human.units
          const [unit] = human.units
          await tick()
          if (human.units[0] === unit) continue
          const [after] = human.units
          const what = `${typeName} from ${fromX},${fromY}, ${step}, ${unit.constructor.name} to ${after.constructor.name}`
          assertEqual(`${after.previousX},${after.previousY}`, `${before.x},${before.y}`, `Place, ${what}:`)
          assertEqual(Math.abs(after.x - before.x) + Math.abs(after.y - before.y) < 2, true, `One step at most, ${what}:`)
          assertEqual(after.directionX === null, false, `Knows where it looks, ${what}:`)
          return
        }
        throw new Error(`Never replaced: ${typeName}, ${step}`)
      }

      await waitForReplacement('gets a job')
      for (let i = 0; i < 3.3 * TICKS_PER_SECOND; i++) await tick()
      building.life = 0
      await waitForReplacement('loses its building')
      await waitForReplacement('goes to war')
    }
  }
})

test('Nobody comes back from an eliminated player', async () => {
  const { human, ai } = await startGame()
  const other = ai.addBuilding(20, 20, Building.TYPES.GOLD_MINE)
  ai.addGoldMiner(20, 20, other)
  ai.eliminate()
  ai.update(33)
  assertEqual(ai.units.length, 0, 'Units left:')
  assertEqual(human.isEliminated ?? false, false, 'Human player eliminated:')
})

test('Nobody builds in an unknown place', async () => {
  const { human, ai } = await startGame({ fogOfWar: true })
  giveResources(human)
  giveResources(ai, 5000)
  const grass = gameState.map.flatMap((column, x) => column.map((tile, y) => ({ x, y, tile }))).filter(({ tile }) => tile.type === 'GRASS' && !tile.building)
  const unknown = grass.find(({ x, y }) => !isPositionExplored(x, y, human))
  const known = grass.find(({ x, y }) => isPositionExplored(x, y, human))
  for (const { x, y } of [unknown, known]) requestAction({ type: 'build', x, y, building: 'TENT' })
  await tick()
  assertEqual(unknown.tile.building, undefined, 'Human player, unknown tile:')
  assertEqual(known.tile.building?.owner, human, 'Human player, explored tile:')

  for (const typeName of ['LUMBERJACK', 'QUARRY', 'WELL', 'GOLD_MINE', 'TENT', 'MARKET']) {
    let placement
    ai.findBuildingPlacement(Building.TYPES[typeName]).then(found => { placement = found })
    for (let i = 0; i < 5 && placement === undefined; i++) await tick()
    if (placement) assertEqual(isPositionExplored(placement.x, placement.y, ai), true, `AI, ${typeName}:`)
  }
})

test('A wounded Tent stays wounded when it is specialized', async () => {
  const { human } = await startGame()
  const { x, y } = human.getTents()[0]
  const tent = human.addBuilding(x + 3, y - 2, Building.TYPES.TENT)
  const { maxLife } = tent
  tent.life = 90
  tent.specializeInPlace('BARRACKS')
  assertEqual(`${tent.life}/${tent.maxLife}`, `90/${maxLife}`, 'Life:')
})

test('A new Citadel has all its life, a wounded one only misses what it had lost', async () => {
  const { human } = await startGame()
  const { x, y } = human.getTents()[0]
  for (const lost of [0, 60]) {
    const building = human.addBuilding(x + 3 + lost / 20, y - 2, Building.TYPES.TENT)
    building.life -= lost
    for (const typeName of ['BARRACKS', 'CITADEL']) {
      building.specializeInPlace(typeName)
      assertEqual(building.maxLife - building.life, lost, `Life lost, ${typeName}:`)
    }
    assertEqual(building.maxLife, 250, 'Maximum life:')
  }
})

// ── Repairs ────────────────────────────────────────────────────

/** Play until something happens, at most `seconds` of game */
async function playUntil(isDone, seconds, what) {
  for (let i = 0; i < seconds * TICKS_PER_SECOND; i++) {
    if (isDone()) return
    await tick()
  }
  assertEqual(!!isDone(), true, `${what}, after ${seconds} s:`)
}
const stockOf = ({ resources: { wood, stone, water, gold, money } }) => [wood, stone, water, gold, money].join(' ')

test('A free peon repairs a damaged building from beside it, for a part of its price, then becomes a soldier', async () => {
  const human = await startInMeadow([])
  giveResources(human, 100)
  const citadel = human.addBuilding(20, 20, Building.TYPES.CITADEL)
  giveResources(human, 100)
  const events = listen('building-repairing')
  citadel.productionCooldown = Infinity
  citadel.life = citadel.maxLife / 2
  human.addWorker(20, 26)
  await playUntil(() => human.units[0] instanceof Repairer, 1, 'It should be sent')
  assertEqual(stockOf(human), '100 100 100 100 100', 'Nothing is paid before it works:')

  await playUntil(() => citadel.life > citadel.maxLife * 0.75, 40, 'It should repair')
  const { x, y } = tileUnder(human.units[0])
  assertEqual(`${x},${y}`, '20,21', 'Where it stands:')
  assertEqual(human.units[0].animation, 'lumberjack', 'What it does:')
  await playUntil(() => citadel.life === citadel.maxLife, 30, 'It should finish')
  assertEqual(stockOf(human), '90 100 90 88 95', 'Half of the price for a whole repair, so a quarter here (12.5 gold):')
  assertEqual(events.length > 0, true, 'The display is told of it:')
  await playUntil(() => human.units[0] instanceof PeonSoldier, 1, 'It should become a soldier')
  assertEqual(human.units.length, 1, 'Units:')
})

test('Several small repairs cost as much as a big one', async () => {
  const human = await startInMeadow([])
  const tower = human.addBuilding(20, 20, Building.TYPES.TOWER)
  giveResources(human, 100)
  for (let i = 0; i < 20; i++) {
    tower.life = tower.maxLife * 0.95
    while (tower.repair(1000 / TICKS_PER_SECOND));
    assertEqual(tower.life, tower.maxLife, 'Life:')
  }
  assertEqual(stockOf(human), '93 88 100 100 100', 'Half of 15 wood and 25 stone:')
})

test('A building that needs a worker comes before the repairs', async () => {
  const human = await startInMeadow([[20, 13]])
  giveResources(human, 100)
  const tower = human.addBuilding(20, 20, Building.TYPES.TOWER)
  human.addBuilding(20, 14, Building.TYPES.LUMBERJACK)
  tower.life = 100
  human.addWorker(20, 22)
  await playUntil(() => human.units[0] instanceof LumberjackWorker, 30, 'The first peon should cut wood')
  assertEqual(tower.life, 100, 'Life of the tower:')
  human.addWorker(20, 22)
  await playUntil(() => human.units.some(unit => unit instanceof Repairer), 1, 'The second one should repair')
})

test('Only one peon repairs each building, the most damaged one first', async () => {
  const human = await startInMeadow([])
  giveResources(human, 300)
  const [scratched, ruined] = [15, 25].map(x => human.addBuilding(x, 20, Building.TYPES.TOWER))
  scratched.life = 150
  ruined.life = 20
  const jobs = []
  for (let i = 0; i < 3; i++) {
    const peon = human.addWorker(20, 20)
    await playUntil(() => !human.units.includes(peon), 1, 'It should get a job')
    const unit = human.units.at(-1)
    jobs.push(unit.assignedBuilding === ruined ? 'ruined' : unit.assignedBuilding === scratched ? 'scratched' : unit.constructor.name)
  }
  assertEqual(jobs.join(' '), 'ruined scratched PeonSoldier', 'Jobs:')
})

test('Without enough resources, a repair is partial, and nobody comes when there is nothing to begin with', async () => {
  const human = await startInMeadow([])
  giveResources(human, 300)
  const mages = human.addBuilding(20, 20, Building.TYPES.ARCANA)
  mages.productionCooldown = Infinity
  mages.life = mages.maxLife / 2
  const jobOf = async (gold) => {
    human.updateResources({ gold })
    human.units = []
    const peon = human.addWorker(20, 23)
    await playUntil(() => !human.units.includes(peon), 1, 'It should get a job')
    return human.units.at(-1)
  }
  /** Repair with this gold, 12.5 for all the life. Returns the part of the life at the end (%) */
  const repairWith = async (gold) => {
    const repairer = await jobOf(gold)
    assertEqual(repairer.constructor.name, 'Repairer', `With ${gold} gold:`)
    await playUntil(() => !human.units.includes(repairer), 60, 'It should stop')
    assertEqual(human.units.at(-1).constructor.name, 'PeonSoldier', 'It becomes:')
    return 100 * mages.life / mages.maxLife
  }
  assertClose(await repairWith(2), 50 + 3 * 8, 0.1, 'Life with 2 gold, until the third one is missing:')
  assertEqual(human.resources.gold, 0, 'Gold left:')
  assertEqual((await jobOf(0)).constructor.name, 'PeonSoldier', 'Without the gold it needs now, a peon does not go there for nothing:')
  assertClose(await repairWith(1), 74 + 8, 0.1, 'With one more gold, the repair goes on:')
})

test('Nobody repairs a building in the middle of a fight', async () => {
  const human = await startInMeadow([])
  giveResources(human, 100)
  const tower = human.addBuilding(20, 20, Building.TYPES.TOWER)
  await tick()
  tower.life -= 100
  await tick()
  human.addWorker(20, 23)
  await playUntil(() => human.units[0] instanceof PeonSoldier, 1, 'It should fight')
  human.units = []
  for (let i = 0; i < 10 * TICKS_PER_SECOND; i++) await tick()

  human.addWorker(20, 23)
  await playUntil(() => human.units[0].task === 'repairing', 20, 'Once it is over, it should repair')
  tower.life -= 20
  await tick()
  const { life } = tower
  for (let i = 0; i < 5 * TICKS_PER_SECOND; i++) await tick()
  assertEqual(tower.life, life, 'Hit again, it waits:')
  assertEqual(human.units[0].task, 'waiting', 'Task:')
  await playUntil(() => tower.life > life, 6, 'Then it goes on')

  tower.life = 0
  await playUntil(() => human.units[0] instanceof PeonSoldier, 1, 'Without the building, it should fight')
  assertEqual(human.getBuildings().includes(tower), false, 'The tower is still there:')
})

test('A peon that cannot reach the building becomes a soldier', async () => {
  const human = await startInMeadow([])
  giveResources(human, 100)
  const tower = human.addBuilding(20, 20, Building.TYPES.TOWER)
  tower.life = 100
  for (let x = 18; x <= 22; x++) {
    for (let y = 18; y <= 22; y++) {
      if (Math.max(Math.abs(x - 20), Math.abs(y - 20)) === 2) Object.assign(gameState.map[x][y], { type: 'ROCK', weight: CONSTANTS.TERRAIN.TYPES.ROCK.weight })
    }
  }
  updateMapInWorker()
  human.addWorker(20, 26)
  await playUntil(() => human.units[0] instanceof PeonSoldier, 2, 'It should give up')
  assertEqual(tower.life, 100, 'Life:')
})

test('A tower that has waited shoots as soon as it sees an enemy', async () => {
  const { human, ai } = await startGame()
  for (const player of [human, ai]) player.getTents()[0].productionCooldown = Infinity
  human.getTents()[0].attackCooldown = ai.aiBuildingCooldown = Infinity
  const { x, y } = human.getTents()[0]
  const tower = human.addBuilding(x + 3, y - 2, Building.TYPES.TOWER)
  const shots = []
  tower.fireProjectile = (enemy) => shots.push(enemy)
  let seen = null
  tower.findNearestEnemy = () => seen

  // Half a cooldown after the last time it was ready
  for (let time = 0; time < tower.attackCooldown * 2.5; time += 1000 / TICKS_PER_SECOND) await tick()
  assertEqual(shots.length, 0, 'Shots without an enemy:')
  seen = ai.addPeonSoldier(x + 4, y - 4)
  await tick()
  assertEqual(shots.length, 1, 'Shots at the next tick:')
  await tick()
  assertEqual(shots.length, 1, 'Then it waits for its cooldown:')
})

for (const [typeName, addWorker, resource] of [['QUARRY', 'addQuarryMiner', 'stone'], ['WELL', 'addWaterCarrier', 'water'], ['GOLD_MINE', 'addGoldMiner', 'gold']]) {
  for (const change of ['destroyed', 'specialized']) {
    test(`A worker leaves a Tent that is ${change} for another one (${typeName})`, async () => {
      const { human, ai } = await startGame()
      human.getTents()[0].productionCooldown = ai.aiBuildingCooldown = Infinity
      const { x, y } = human.getTents()[0]
      const near = human.addBuilding(x + 6, y - 2, Building.TYPES.TENT)
      near.productionCooldown = Infinity
      const building = human.addBuilding(x + 9, y - 2, Building.TYPES[typeName])
      const worker = human[addWorker](x + 9, y - 2, building)
      for (let i = 0; i < 60 * TICKS_PER_SECOND && worker.goal !== near; i++) await tick()
      assertEqual(worker.goal, near, 'It first goes to the nearest one:')

      if (change === 'destroyed') near.life = 0
      else near.specializeInPlace('BARRACKS')
      near.productionCooldown = Infinity
      const before = human.resources[resource]
      for (let i = 0; i < 3; i++) await tick()
      for (let i = 0; i < 60 * TICKS_PER_SECOND && human.resources[resource] === before; i++) {
        assertEqual(worker.goal === near, false, `Still going to the old one, tick ${i}:`)
        await tick()
      }
      assertEqual(human.resources[resource] > before, true, 'It delivers to the other one:')
    })
  }
}

test('The AI does not build on the units it sees, and knows nothing of the others', async () => {
  const { human, ai } = await startGame()
  giveResources(ai, 5000)
  ai.aiBuildingCooldown = Infinity
  const findPlacement = async () => {
    let placement
    ai.findBuildingPlacement(Building.TYPES.LUMBERJACK).then(found => { placement = found })
    while (placement === undefined) await tick()
    return `${placement.x},${placement.y}`
  }
  const first = await findPlacement()
  const [x, y] = first.split(',').map(Number)
  for (const player of [ai, human]) {
    const soldier = player.addSoldier(x, y)
    soldier.update = () => {}
    ai.getVisibleEnemies = () => []
    assertEqual(await findPlacement() === first, player === human, `Builds on a unit of ${player.id}, unseen if it is an enemy:`)
    ai.getVisibleEnemies = () => [soldier]
    assertEqual(await findPlacement() === first, false, `Builds on a unit of ${player.id} it sees:`)
    player.units = player.units.filter(unit => unit !== soldier)
  }
})

// ── Fireblast ─────────────────────────────────────────────────

test('A Fireblast fires fireballs: strong against heavy infantry, weak against elites', async () => {
  const { human, ai } = await startGame()
  giveResources(human)
  const tower = human.addBuilding(20, 20, Building.TYPES.TOWER)
  requestAction({ type: 'branch', x: 20, y: 20, into: 'MAGE_TOWER' })
  await tick()
  assertEqual(tower.type.key, 'mageTower', 'Type:')

  const lost = (UnitType) => {
    const unit = new UnitType(21, 20, ai)
    const before = unit.life
    tower.fireProjectile(unit)
    const projectile = [...getProjectiles()].at(-1)
    assertEqual(projectile instanceof FireballProjectile, true, 'Fires a fireball:')
    unit.takeDamage(projectile.damage, human, projectile.kind)
    return before - unit.life
  }
  assertClose(lost(HeavyInfantry), 2 * tower.attackDamage, 1e-9, 'Heavy infantry:')
  assertClose(lost(EliteWarrior), tower.attackDamage / 5, 1e-9, 'Elite:')
})

// ── Chests ─────────────────────────────────────────────────────

test('Chests are only hidden in the fog of a skirmish, out of sight and the same for everyone', async () => {
  await startGame()
  assertEqual(getChests().length, 0, 'Without the fog:')
  await startGame({ fogOfWar: true, gameMode: 'campaign' })
  assertEqual(getChests().length, 0, 'In the campaign:')

  for (const aiCount of [1, 2, 3]) {
    await startGame({ fogOfWar: true, aiCount })
    const chests = getChests().map(({ x, y, contents }) => ({ x, y, contents }))
    assertEqual(chests.length > 0, true, `Some chests with ${aiCount} AIs:`)
    for (const { x, y } of chests) {
      assertEqual(gameState.players.some(player => isPositionExplored(x, y, player)), false, 'Seen from the start:')
    }
    await startGame({ fogOfWar: true, aiCount })
    assertDeepEqual(getChests().map(({ x, y, contents }) => ({ x, y, contents })), chests, 'Same map, same chests:')
  }
})

test('The first unit beside a chest opens it, and only those who see it know', async () => {
  const { human, ai } = await startGame({ fogOfWar: true })
  const [chest] = getChests()
  ai.knownChests.add(chest) // It has seen it before
  human.updateResources({ wood: 0, stone: 0, water: 0, gold: 0, money: 0 })
  const gathered = listen('resource-gathered'), opened = listen('chest-opened')

  const soldier = human.addSoldier(chest.x, chest.y)
  soldier.update = () => {}
  await tick()
  for (const [resource, amount] of Object.entries(chest.contents)) assertEqual(human.resources[resource], amount, `${resource}:`)
  assertEqual(gathered.length, 0, 'It does not count as gathered:')
  assertEqual(opened.length, 1, 'Opened:')
  assertEqual(getChests().includes(chest), false, 'Still closed:')
  assertEqual(gameState.map[chest.x][chest.y].chest, undefined, 'On the map:')
  assertEqual(human.knownChests.has(chest), false, 'The human knows:')
  assertEqual(ai.knownChests.has(chest), true, 'The AI has not seen it open:')
})

test('A soldier without an enemy in sight goes to the chest its player has seen, one unit per chest', async () => {
  const { human } = await startGame({ fogOfWar: true })
  const [chest] = getChests()
  const tent = human.getTents()[0]
  const [first, second] = [human.addSoldier(tent.x, tent.y - 1), human.addSoldier(tent.x, tent.y - 1)]
  const search = async (unit) => {
    let path
    unit.findPathToChest().then(found => { path = found })
    while (path === undefined) await tick()
    return path
  }
  for (const unit of [first, second]) unit.update = () => {}
  assertEqual(await search(first), null, 'Before seeing it:')
  human.knownChests.add(chest)
  assertDeepEqual((({ x, y }) => ({ x, y }))((await search(first)).at(-1)), { x: chest.x, y: chest.y }, 'Its path ends at the chest:')
  assertEqual(await search(second), null, 'The other one:')
})

test('Nothing is built on a chest', async () => {
  const { human } = await startGame({ fogOfWar: true })
  giveResources(human)
  const [{ x, y }] = getChests()
  gameState.updateSettings({ fogOfWar: false }) // The whole map is explored
  const build = async () => {
    requestAction({ type: 'build', x, y, building: 'TENT' })
    await tick()
    return !!gameState.map[x][y].building
  }
  assertEqual(await build(), false, 'On the chest:')
  delete gameState.map[x][y].chest
  assertEqual(await build(), true, 'Once it is gone:')
})

// ── University ─────────────────────────────────────────────────

test('A University researches one topic at a time, for the whole side', async () => {
  const { human, ai } = await startGame()
  giveResources(human, 1000)
  const [university, other] = [human.addBuilding(20, 20, Building.TYPES.UNIVERSITY), human.addBuilding(24, 20, Building.TYPES.UNIVERSITY)]
  const { DURATION, TOPICS } = CONSTANTS.RESEARCH
  requestAction({ type: 'research', x: 20, y: 20, topic: 'walls' })
  requestAction({ type: 'research', x: 20, y: 20, topic: 'tools' })
  requestAction({ type: 'research', x: 24, y: 20, topic: 'walls' })
  await tick()
  assertEqual(university.research, 'walls', 'In progress:')
  assertEqual(other.research, null, 'The same topic elsewhere:')
  assertEqual(human.getBonus('walls'), 1, 'Before the end:')

  university.update(DURATION)
  assertEqual(human.research.walls, 1, 'Level:')
  assertEqual(ai.research.walls, 0, 'Level of the enemy:')
  const life = other.life
  other.takeDamage(11, ai)
  assertClose(life - other.life, 10, 1e-9, 'Damage of a building:')
  assertEqual(university.getResearchCosts('walls').stone, 2 * TOPICS.walls.stone, 'Price of the second level:')

  human.research.walls = 3
  assertEqual(university.startResearch('walls'), false, 'After the last level:')
  human.updateResources({ wood: 0 })
  assertEqual(university.startResearch('tools'), false, 'Without enough resources:')
})

test('A research in progress is lost with its University, not the levels found', async () => {
  const { human } = await startGame()
  giveResources(human, 1000)
  const university = human.addBuilding(20, 20, Building.TYPES.UNIVERSITY)
  human.research.blades = 1
  university.startResearch('tools')
  university.life = 0
  university.update(CONSTANTS.RESEARCH.DURATION)
  await tick()
  assertEqual(human.research.tools, 0, 'Lost:')
  assertClose(human.getBonus('blades'), 1.1, 1e-9, 'Kept:')
})

// ── Upgrades of the AI ─────────────────────────────────────────

test('The AI upgrades its other buildings with what it does not need, never a Tent it can still specialize', async () => {
  const { ai } = await startGame()
  const all = () => true
  const mine = Building.create(Building.TYPES.GOLD_MINE, 1, 1, ai.color, ai)
  const barracks = Building.create(Building.TYPES.BARRACKS, 3, 1, ai.color, ai)
  const tent = Building.create(Building.TYPES.TENT, 5, 1, ai.color, ai)
  ai.buildings = [tent, barracks]
  assertEqual(ai.chooseSpareUpgrade(all), null, 'Both can be specialized:')
  ai.buildings.push(mine)
  assertEqual(ai.chooseSpareUpgrade(all), mine, 'With a gold mine:')
  assertEqual(ai.chooseSpareUpgrade(() => false), null, 'Without enough:')

  giveResources(ai)
  ai.decideNextBuildingType = async () => ({ upgrade: mine })
  await ai.buildNextBuilding()
  assertEqual(mine.level, 2, 'Level:')
})

test('The AI builds a University once it has an army, then uses it', async () => {
  const { ai } = await startGame()
  const add = (type, count) => { for (let i = 0; i < count; i++) Building.create(Building.TYPES[type], 1 + i, 1, ai.color, ai) }
  add('GOLD_MINE', 1), add('BARRACKS', 1)
  assertEqual(ai.chooseUrgentResearch(), null, 'With a small army:')
  add('BARRACKS', 1)
  assertEqual(ai.chooseUrgentResearch().type?.key, 'university', 'With two combat buildings:')
  add('UNIVERSITY', 1)
  const { research } = ai.chooseUrgentResearch()
  assertEqual(research.topic, 'tools', 'First topic:')
  giveResources(ai)
  ai.decideNextBuildingType = async () => ({ research })
  await ai.buildNextBuilding()
  assertEqual(research.university.research, 'tools', 'In progress:')
})
