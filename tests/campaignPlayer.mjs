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
 * Plays a level of the campaign as the interface would: only the actions, the buildings and the
 * places offered to the player. It does what the goals say, one thing at a time, and nothing more.
 */

export { ARMIES, PLAYERS, playLevel, readLevel }

import { readFileSync } from 'node:fs'
import { requestAction } from 'actions'
import { Building } from 'building'
import { initCampaign, isAllowedBuilding, resetCampaign } from 'campaign'
import { getMapDimensions, initMapDimensions, setMapDimensions } from 'dimensions'
import { initGame, tick } from 'game'
import { getGoals } from 'objectives'
import { initLevelStats } from 'playerStats'
import gameState from 'state'
import { TICKS_PER_SECOND } from 'tick'
import { isPositionExplored } from 'visibility'

const readJson = (path) => JSON.parse(readFileSync(new URL(`../${path}`, import.meta.url), 'utf8'))
const readLevel = (id) => readJson(`campaigns/${id}.json`)

const typeNameOf = (key) => Object.keys(Building.TYPES).find(name => Building.TYPES[name].key === key)
const isGround = ({ type }) => ['GRASS', 'SAND'].includes(type)

/** Same rules as isValidBuildingPosition() in ui.mjs, and the hut of the lumberjack beside a tree */
function isGoodTile(key, tile, x, y) {
  if (tile.building || !isPositionExplored(x, y)) return false
  const isBeside = (type) => [-1, 0, 1].some(dx => [-1, 0, 1].some(dy => gameState.map[x + dx]?.[y + dy]?.type === type))
  switch (key) {
    case 'quarry': return tile.type === 'ROCK'
    case 'goldMine': return tile.type === 'GOLD'
    case 'well': return isGround(tile) && isBeside('WATER')
    case 'lumberjack': return isGround(tile) && isBeside('TREE')
    default: return isGround(tile)
  }
}

/** The good tile nearest to the first Tent, but not against it: the units need room */
function findTile(key) {
  const tent = gameState.humanPlayer.getTents()[0]
  let best = null
  gameState.map.forEach((column, x) => column.forEach((tile, y) => {
    const distance = Math.hypot(x - tent.x, y - tent.y)
    if (distance >= 2 && (!best || distance < best.distance) && isGoodTile(key, tile, x, y)) best = { x, y, distance }
  }))
  return best
}

/** The action that brings this goal nearer, or null if it cannot be paid yet or if there is nothing to do but wait */
function findAction(goal) {
  const player = gameState.humanPlayer
  const build = (key) => {
    if (!isAllowedBuilding(key) || !player.canAffordBuilding(Building.TYPES[typeNameOf(key)])) return null
    const tile = findTile(key)
    return tile && { type: 'build', x: tile.x, y: tile.y, building: typeNameOf(key) }
  }

  if (goal.type === 'has_buildings') return build(goal.buildingKey)

  if (goal.type === 'upgrade_building') {
    const building = player.getBuildings().find(({ type }) => type.key === goal.buildingKey)
    return building && player.canAffordUpgrade(building) ? { type: 'upgrade', x: building.x, y: building.y } : null
  }

  if (goal.type === 'has_specialized') {
    const branch = Building.TYPES.TOWER.BRANCHES.find(({ key }) => key === goal.buildingKey)
    if (branch) {
      const tower = player.getTowers().find(({ type }) => type === Building.TYPES.TOWER)
      if (!tower) return build('tower')
      const isAffordable = Object.entries(branch.costs).every(([resource, cost]) => player.getResources()[resource] >= cost)
      return isAffordable ? { type: 'branch', x: tower.x, y: tower.y, into: branch.typeName } : null
    }

    // A Tent, or a Tent then a Barracks
    const obtain = (into) => {
      const from = player.getBuildings().find(({ canSpecialize, type }) => canSpecialize && type.canSpecializeInto.includes(into))
      if (!from) return Building.TYPES.BARRACKS.canSpecializeInto.includes(into) ? obtain('BARRACKS') : build('tent')
      const isAffordable = Object.entries(Building.TYPES[into].costs).every(([resource, cost]) => player.getResources()[resource] >= cost)
      return isAffordable ? { type: 'specialize', x: from.x, y: from.y, into } : null
    }
    return obtain(typeNameOf(goal.buildingKey))
  }

  if (goal.type === 'research') {
    const university = player.getBuildings().find(({ type }) => type.key === 'university')
    if (!university) return build('university')
    const choice = university.getResearchChoices().find(({ costs }) => university.canPay(costs))
    return choice ? { type: 'research', x: university.x, y: university.y, topic: choice.topic } : null
  }
  return null
}

const countOf = (key) => gameState.humanPlayer.getBuildings().filter(({ type }) => type.key === key).length

/** Whether a building is placed on the map, not obtained from another one */
const isPlaced = (key) => ['lumberjack', 'quarry', 'well', 'goldMine', 'market', 'university', 'tower'].includes(key)

/** Whether the level lets the player build what it starts from */
const canWant = (key) => {
  const isTower = Building.TYPES.TOWER.BRANCHES.some(branch => branch.key === key)
  return isAllowedBuilding(isPlaced(key) ? key : isTower ? 'tower' : 'tent')
}

/**
 * The two players that each level is made for. The one who learns takes its time and does what it is asked for;
 * the expert acts fast, gathers more, and has a big army.
 */
const PLAYERS = {
  learner: { reaction: 30 },
  expert: { reaction: 4, extras: ['lumberjack', 'lumberjack', 'lumberjack', 'quarry', 'quarry', 'well', 'well', 'goldMine', 'goldMine', 'market', 'armory', 'archery', 'arcana', 'barracks', 'university', 'goldMine', 'stable', 'archery', 'armory', 'arcana', 'citadel'] }
}

// What the story of a level asks for, in addition to its goals: a bigger army, and more towers
const ARMIES = {
  '05_two_fronts': ['armory', 'arcana', 'barracks', 'archery'],
  '06_until_dawn': ['barracks', 'archery', 'armory', 'rapidTower', 'sniperTower', 'mageTower', 'bulletTower', 'rapidTower'],
  '07_into_the_fog': ['barracks', 'archery'],
  '08_against_all': ['armory', 'arcana', 'barracks', 'archery']
}

/**
 * Play a level until its end.
 * @param {object} level - The content of its file
 * @param {number} [reaction] - Seconds between the moment when something can be done and the moment when it is
 * @param {string[]} [extras] - Combat buildings that it adds, in this order, when the goals leave it the time and the resources
 * @param {boolean} [isPassive] - Does nothing at all
 * @param {number} [maxMinutes] - Stop there, even if it is not finished
 * @param {(seconds: number) => void} [onSecond] - Called at each second of the game
 * @returns {Promise<{status: string, seconds: number, phases: Object<string, number>, goals: Object<string, number>}>}
 *   The time of each beginning of phase and of each goal reached, in seconds
 */
async function playLevel(level, { reaction = 10, extras = [], isPassive = false, maxMinutes = 30, onSecond = null } = {}) {
  const { fetch } = globalThis
  const { width, height } = getMapDimensions()
  globalThis.fetch = async (path) => ({ ok: true, json: async () => readJson(path) })
  let stopListening
  try {
    gameState.gameStatus = 'initialize'
    gameState.clearHumanPlayer()
    gameState.clearAiPlayers()
    gameState.customMapId = level.mapId
    gameState.updateSettings({ gameMode: 'campaign', fogOfWar: true, aiCount: level.aiCount ?? 1, difficulty: level.difficulty ?? 'easy' }) // As the menu does
    initMapDimensions()
    if (!await initGame()) throw new Error(`The map of ${level.id} cannot be played.`)
    gameState.gameStatus = 'playing'
    initLevelStats(gameState.map.length * gameState.map[0].length)

    let seconds = 0, ticks = 0, waited = 0
    const phases = {}, goals = {}
    stopListening = gameState.events.on('campaign-phase-changed', ({ phase }) => { phases[phase.id] = seconds })
    initCampaign(level)

    while (seconds < maxMinutes * 60 && await tick()) {
      if (++ticks % TICKS_PER_SECOND) continue
      seconds++
      onSecond?.(seconds)
      getGoals().forEach(({ id, completed }) => { if (completed) goals[id] ??= seconds })
      if (isPassive) continue

      const wanted = getGoals().filter(({ completed }) => !completed)
      const extra = extras.find((key, index) => countOf(key) <= extras.slice(0, index).filter(other => other === key).length && canWant(key))
      const isSaving = wanted.some(({ type }) => type === 'has_specialized') // The goals come first
      if (extra && !isSaving) wanted.push({ type: isPlaced(extra) ? 'has_buildings' : 'has_specialized', buildingKey: extra })
      const action = wanted.map(findAction).find(Boolean)
      waited = action ? waited + 1 : 0
      if (!action || waited <= reaction) continue
      requestAction(action)
      waited = 0
    }
    return { status: gameState.gameStatus, seconds, phases, goals }
  } finally {
    stopListening?.()
    resetCampaign()
    gameState.customMapId = null
    setMapDimensions(width, height) // The next tests have their own map
    globalThis.fetch = fetch
  }
}
