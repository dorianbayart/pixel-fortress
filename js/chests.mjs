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

export { getChests, placeChests, setChests, updateChests }

'use strict'

import CONSTANTS from 'constants'
import { getMapDimensions, getTileSize } from 'dimensions'
import { random } from 'simulation'
import gameState from 'state'
import { distance, neighborsOf } from 'utils'
import { isPositionVisible } from 'visibility'

/**
 * Chests hidden in the fog of war. The first unit that comes beside one opens it, and its player gets what is inside.
 * Each player only knows those that it has seen (`knownChests`): one of them may have been opened since then.
 */

const TERRAIN_TYPES = CONSTANTS.TERRAIN.TYPES

const REACH = 1.05 // A unit opens a chest from its tile or from the next one, not diagonally (tiles)
const HIDDEN_DISTANCE = 14 // From every Tent, at least: a player knows the 12 tiles around its first one
const HOME_DISTANCES = [16, 26] // Walk from its Tent to the chest near each player (tiles)
const HOME_TOLERANCE = 3 // Between the walks of the players to these chests
const HOME_ADVANTAGE = 1.3 // How much further it is for the others
const CONTESTED_GAP = 1.15 // Between the walks of the two nearest players to one of the other chests, at most
const TILES_PER_CONTESTED = 2000 // One of the other chests for this many tiles of the map
const SPACING = 10 // Between two chests, at least (tiles)

// Near each player: the same thing for all of them
const HOME_CONTENTS = [{ wood: 20, stone: 10 }, { stone: 15, water: 15 }, { water: 10, gold: 5 }]
// Between the players
const CONTESTED_CONTENTS = [{ gold: 15 }, { water: 20, gold: 10 }, { wood: 40, stone: 30 }, { money: 30 }]

let chests = [] // Those still closed: { x, y, contents }

/** The chests nobody has opened yet */
const getChests = () => chests

const pick = (list) => list[Math.floor(random() * list.length)]

/** Tiles to walk from a building to each tile of the map, without crossing water nor trees: [x][y] */
function measureWalks({ x, y }) {
  const { map } = gameState
  const walks = map.map(column => column.map(() => Infinity))
  walks[x][y] = 0
  let reached = [{ x, y }]
  while (reached.length > 0) {
    const next = []
    for (const tile of reached) {
      for (const { x, y } of neighborsOf(tile)) {
        if (!(map[x]?.[y]?.weight < TERRAIN_TYPES.TREE.weight) || walks[x][y] < Infinity) continue
        walks[x][y] = walks[tile.x][tile.y] + 1
        next.push({ x, y })
      }
    }
    reached = next
  }
  return walks
}

function add({ x, y }, contents) {
  const chest = { x, y, contents }
  chests.push(chest)
  gameState.map[x][y].chest = chest
}

/**
 * Place the chests chosen by a level of the campaign
 * @param {{x: number, y: number, contents: object}[]} list
 */
function setChests(list) {
  for (const { x, y } of chests) delete gameState.map[x][y].chest
  chests = []
  for (const chest of list) add(chest, chest.contents)
}

/**
 * Place the chests of a new game, on the way of nobody in particular: one at the same distance from each player,
 * the others halfway between them. Call once the players have their first Tent.
 * None without the fog of war, which hides them, nor in the campaign, where each level chooses what the player has.
 */
function placeChests() {
  chests = []
  if (!gameState.settings.fogOfWar || gameState.settings.gameMode === 'campaign') return

  const { players, map } = gameState
  const tents = players.map(player => player.getTents()[0]).filter(Boolean)
  if (tents.length < players.length) return
  const walksFrom = tents.map(measureWalks)

  const spots = []
  map.forEach((column, x) => column.forEach(({ type, building }, y) => {
    if (building || ![TERRAIN_TYPES.GRASS.type, TERRAIN_TYPES.SAND.type].includes(type)) return
    if (players.some(player => player.getBuildings().some(other => distance({ x, y }, other) < HIDDEN_DISTANCE))) return
    const walks = walksFrom.map(walksOf => walksOf[x][y])
    if (walks.every(walk => walk < Infinity)) spots.push({ x, y, walks })
  }))

  const isFarFrom = (others) => (spot) => others.every(other => distance(spot, other) >= SPACING)

  // One for each player, or none: nobody must be left out
  const [nearest, furthest] = HOME_DISTANCES
  const wantedWalk = nearest + HOME_TOLERANCE + random() * (furthest - nearest - 2 * HOME_TOLERANCE)
  const homes = []
  for (const index of players.keys()) {
    const choices = spots.filter(({ walks }) => Math.abs(walks[index] - wantedWalk) <= HOME_TOLERANCE
      && walks.every((walk, other) => other === index || walk >= walks[index] * HOME_ADVANTAGE)).filter(isFarFrom(homes))
    if (choices.length > 0) homes.push(pick(choices))
  }
  if (homes.length === players.length) {
    const contents = pick(HOME_CONTENTS)
    homes.forEach(spot => add(spot, contents))
  }

  const { width, height } = getMapDimensions()
  const contested = spots.filter(({ walks }) => {
    const [first, second] = [...walks].sort((a, b) => a - b)
    return second <= first * CONTESTED_GAP
  })
  for (let count = Math.round(width * height / TILES_PER_CONTESTED); count > 0; count--) {
    const choices = contested.filter(isFarFrom(chests))
    if (choices.length === 0) break
    add(pick(choices), pick(CONTESTED_CONTENTS))
  }
}

/** Open the chests that a unit has reached, and update what each player knows. Call at each tick, after the visibility. */
function updateChests() {
  const SPRITE_SIZE = getTileSize()
  for (const chest of [...chests]) {
    const finder = gameState.players.find(player => player.getUnits().some(({ life, x, y }) =>
      life > 0 && distance(chest, { x: Math.round(x / SPRITE_SIZE), y: Math.round(y / SPRITE_SIZE) }) <= REACH))
    if (finder) open(chest, finder)
  }

  for (const player of gameState.players) {
    for (const chest of chests) if (isPositionVisible(chest.x, chest.y, player)) player.knownChests.add(chest)
    for (const chest of player.knownChests) {
      if (!chests.includes(chest) && isPositionVisible(chest.x, chest.y, player)) player.knownChests.delete(chest)
    }
  }
}

function open(chest, player) {
  chests.splice(chests.indexOf(chest), 1)
  delete gameState.map[chest.x][chest.y].chest
  player.knownChests.delete(chest)
  player.openedChests++
  for (const [resource, amount] of Object.entries(chest.contents)) player.addResource(resource, amount, false)
  gameState.events.emit('chest-opened', { chest, player })
}
