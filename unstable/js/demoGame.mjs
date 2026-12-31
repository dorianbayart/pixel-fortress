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

export { CAMP, FIRE, MARKET, PARADE, createDemoGame, getBattle, runDemoTick }

'use strict'

import { getTileSize } from 'dimensions'
import { initGame, tick } from 'game'
import { getGameTime, random } from 'simulation'
import gameState from 'state'
import { TICK_MS } from 'tick'
import { CombatUnit } from 'unit'

/**
 * The game that runs behind the menu: a battle that nobody wins, and people busy at each place shown by the buttons.
 * It is a real game, on maps/menu_scene.json, whose rules are bent from here: nobody plays it. It displays nothing (see demo.mjs).
 * The map can be changed in the map editor: then check the places below.
 */

// Settings of this game, whatever the player has chosen
const SETTINGS = { gameMode: 'classic', difficulty: 'easy', aiCount: 1, fogOfWar: false, showHealthBars: false, playerHue: 180 }

// Places of the map, in tiles
const VILLAGE = { x: 34.5, y: 37.5 }
const FORD = { x: 62.5, y: 37.5 } // Where the armies fight
const ENEMY_VILLAGE = { x: 90.5, y: 37.5 }
const PARADE = { x: 22.5, y: 38.6 } // Troop in front of the Citadel
const MARKET = { x: 29.3, y: 50.6 }
const CAMP = { x: 45.6, y: 16.2 } // Miners and lumberjacks, by the lake
const FIRE = { x: 38.78, y: 40.8 } // Campfire of the starting tent

const ARMY_MAX = 34 // Soldiers of each side trained by the buildings
const RESOURCES = 400 // Neither side runs out of anything
const MIN_LIFE = 0.45 // Part of its life a building always keeps

// At first, on each side of the ford: [method of the player, how many]
const ARMY = [['addSoldier', 7], ['addArcher', 5], ['addHeavyInfantry', 3], ['addMage', 3], ['addKnight', 3], ['addEliteWarrior', 2]]

const resting = new WeakSet() // Units that do not take part in the battle

const isFighter = (unit) => unit instanceof CombatUnit && !resting.has(unit)

/**
 * Create the game, with everybody in place
 * @param {Object} map - Data of maps/menu_scene.json
 * @returns {Promise<boolean>} False if it could not be created
 */
async function createDemoGame(map) {
  gameState.startDemo(SETTINGS)
  if (!await initGame(map) || !gameState.isDemo) return false

  for (const ai of gameState.aiPlayers) ai.aiBuildingCooldown = Infinity // Its base is already built
  stayAtFord()
  placeArmies()
  fillPlaces()
  Object.assign(battle, FORD)
  battleSeenAt = -Infinity
  return true
}

/** @returns {Promise<boolean>} False if the game has been stopped */
async function runDemoTick() {
  if (!await tick()) return false
  keepBalance()
  return true
}

// ── The battle ─────────────────────────────────────────────────

/** The armies only look for enemies around the ford: they go neither to the camp of the miners, nor to those who rest */
function stayAtFord() {
  const isNearFord = ({ x, y, currentNode }) => {
    const size = currentNode ? getTileSize() : 1 // A building is placed in tiles
    return Math.abs(x / size - FORD.x) < 22 && Math.abs(y / size - FORD.y) < 10
  }
  const isTarget = (enemy) => isFighter(enemy) || !resting.has(enemy) && isNearFord(enemy)

  for (const player of gameState.players) {
    const { getVisibleEnemies } = player
    player.getVisibleEnemies = () => getVisibleEnemies.call(player).filter(isTarget)
  }
}

function placeArmies() {
  gameState.players.forEach((player, i) => {
    const side = i ? 1 : -1
    let rank = 0
    for (const [add, count] of ARMY) {
      for (let n = 0; n < count; n++, rank++) {
        const x = Math.round(FORD.x + side * (5 + Math.floor(rank / 6) * 1.6 + random() * 2))
        const y = Math.round(FORD.y - 5 + rank % 6 * 1.8 + random())
        if (['GRASS', 'SAND'].includes(gameState.map[x][y].type)) player[add](x, y)
      }
    }
  })
}

/** Nobody wins: the buildings do not fall, and the side that loses ground trains its soldiers faster */
function keepBalance() {
  const { players } = gameState
  const size = getTileSize()
  const armies = players.map(player => player.getUnits().filter(isFighter))

  // Where the front is, halfway between the two vanguards: from -1, close to the village of the player, to 1, close to the other
  const vanguard = Math.max(...armies[0].map(({ x }) => x / size), VILLAGE.x)
  const enemyVanguard = Math.min(...armies[1].map(({ x }) => x / size), ENEMY_VILLAGE.x)
  const advance = Math.max(-1, Math.min(1, ((vanguard + enemyVanguard) / 2 - FORD.x) / 12))

  players.forEach((player, i) => {
    const help = i ? advance : -advance
    for (const resource in player.resources) {
      if (resource !== 'population') player.resources[resource] = RESOURCES
    }
    for (const building of player.getBuildings()) {
      building.life = Math.max(building.life, building.maxLife * MIN_LIFE)
      if (!building.produceWarrior) continue
      building.productionTimer += TICK_MS * help * 0.8
      if (armies[i].length > ARMY_MAX || building.productionTimer < 0) building.productionTimer = 0
    }
  })
}

const battle = { x: FORD.x, y: FORD.y }
let battleSeenAt = -Infinity

/**
 * Middle of the battle: the front moves back and forth, and the camera follows it
 * @returns {{x: number, y: number}} In tiles
 */
function getBattle() {
  const time = getGameTime()
  if (time - battleSeenAt < 500 && time >= battleSeenAt) return battle
  battleSeenAt = time

  const size = getTileSize()
  const [ours, theirs] = gameState.players.map(player => player.getUnits().filter(isFighter))
  let x = 0, y = 0, count = 0
  for (const a of ours ?? []) {
    for (const b of theirs ?? []) {
      if (Math.abs(a.x - b.x) > 4 * size || Math.abs(a.y - b.y) > 4 * size) continue
      x += a.x + b.x
      y += a.y + b.y
      count += 2
    }
  }
  if (count < 6) return battle // The camera does not leave for a fight between a few
  x = x / count / size + 0.5
  y = y / count / size + 0.5
  // Nor for a small move
  if (Math.abs(x - battle.x) > 1.5) battle.x = x
  if (Math.abs(y - battle.y) > 1.5) battle.y = y
  return battle
}

// ── The people of each place ───────────────────────────────────

/**
 * Someone who does not follow the rules: they neither fight nor are attacked
 * @param {string} add - Method of the player that creates the unit
 * @param {number[]} position - In tiles
 * @param {number[]} look - Direction they look at
 */
function addExtra(add, [x, y], look = [0, 1]) {
  const size = getTileSize()
  const unit = gameState.humanPlayer[add](Math.round(x), Math.round(y))
  unit.x = unit.previousX = (x - 0.5) * size
  unit.y = unit.previousY = (y - 0.75) * size
  ;[unit.directionX, unit.directionY] = look
  resting.add(unit)
  unit.update = () => {
    unit.life = unit.maxLife ?? unit.life
    unit.previousX = unit.x
    unit.previousY = unit.y
    unit.lastMoveUpdate = getGameTime() // Moves a little on the spot
  }
  return unit
}

/**
 * Someone who walks from one point to the next, and stops at each
 * @param {string} add - Method of the player that creates the unit
 * @param {number[][]} stops - [x, y, how long to stay there (s)], in tiles
 * @param {number} speed - In tiles per second
 */
function addWalker(add, stops, speed) {
  const size = getTileSize()
  const unit = addExtra(add, stops[0])
  const { update } = unit
  let next = 1, wait = stops[0][2]
  unit.update = (delay) => {
    update()
    wait -= delay / 1000
    unit.animation = wait > 0 ? 'static' : 'walk'
    if (wait > 0) return

    const [x, y, pause] = stops[next]
    const devX = (x - 0.5) * size - unit.x, devY = (y - 0.75) * size - unit.y
    const distance = Math.sqrt(devX * devX + devY * devY), step = speed * size * delay / 1000
    if (distance <= step) {
      unit.x += devX
      unit.y += devY
      wait = pause
      next = (next + 1) % stops.length
      return
    }
    unit.directionX = devX / distance
    unit.directionY = devY / distance
    unit.x += unit.directionX * step
    unit.y += unit.directionY * step
  }
}

function fillPlaces() {
  const at = ({ x, y }, dx, dy) => [x + dx, y + dy]

  // Around the campfire
  for (const [add, dx, dy] of [['addSoldier', 1.5, -0.1], ['addArcher', 1.3, 1.95], ['addMage', -0.4, 2.2], ['addPeonSoldier', -1.75, 0.75], ['addHeavyInfantry', 2.6, 0.9]]) {
    addExtra(add, at(FIRE, dx, dy), [-dx, -dy])
  }

  // A troop in ranks in front of the Citadel, and its captain who reviews it
  for (let i = 0; i < 5; i++) {
    addExtra('addHeavyInfantry', at(PARADE, -2.9 + i * 1.45, 1.5), [0, -1])
    addExtra('addArcher', at(PARADE, -2.9 + i * 1.45, 2.8), [0, -1])
  }
  const middle = at(PARADE, 0, 0.1)
  addWalker('addKnight', [[...at(PARADE, -3.4, 0.1), 2.5], [...middle, 3.5], [...at(PARADE, 3.6, 0.1), 2.5], [...middle, 0]], 1.1)

  // The market: some talk, others go to the well or home
  addExtra('addWorker', at(MARKET, -3.1, 1), [1, 0])
  addExtra('addPeonSoldier', at(MARKET, -1.9, 1), [-1, 0])
  addExtra('addMage', at(MARKET, 1.3, 0.2), [-1, -0.4])
  addWalker('addWorker', [[...at(MARKET, -0.2, 0.75), 3], [...at(MARKET, 3.2, 0.8), 2.5]], 1)
  addWalker('addWorker', [[...at(MARKET, -5, 0.7), 2], [...at(MARKET, -2.8, 1.7), 0], [...at(MARKET, 2.2, 1.9), 3], [...at(MARKET, -2.8, 1.7), 0]], 1.1)
  addWalker('addSoldier', [[...at(MARKET, 5.5, 2.3), 4], [...at(MARKET, -4.4, 2.5), 5]], 0.9)

  // The camp by the lake: real workers, but more of them
  const player = gameState.humanPlayer
  const workers = { quarry: 'addQuarryMiner', goldMine: 'addGoldMiner', lumberjack: 'addLumberjackWorker' }
  for (const building of player.getBuildings()) {
    const add = workers[building.type.key]
    if (!add || Math.abs(building.x - CAMP.x) > 8 || Math.abs(building.y - CAMP.y) > 6) continue
    building.maxWorkers = 2
    for (let i = 0; i < 2; i++) player[add](building.x, building.y + 1, building)
  }
}
