export { Player, PlayerType }

'use strict'

import { Building } from 'building'
import CONSTANTS from 'constants'
import gameState, { EventSystem } from 'state'
import { getMapDimensions } from 'dimensions'
import { Archer, CombatUnit, EliteWarrior, GoldMiner, HeavyInfantry, Knight, LumberjackWorker, Mage, Peon, PeonSoldier, QuarryMiner, Repairer, Soldier, WaterCarrier, WorkerUnit } from 'unit'
import { searchPath } from 'pathfinding'
import { after, getGameTime, random } from 'simulation'
import { distance } from 'utils'
import { isBuildingVisible, isPositionVisible, isPositionExplored } from 'visibility'

const TERRAIN_TYPES = CONSTANTS.TERRAIN.TYPES
const RESEARCH = CONSTANTS.RESEARCH
const LOADS = CONSTANTS.LOADS

/**
 * Convert an HSL hue (0–360) to a 0xRRGGBB hex integer.
 * Saturation is fixed at 70 %, lightness at 50 % for vivid player colours.
 */
function hueToHex(hue) {
  const s = 0.7, l = 0.5
  const c = (1 - Math.abs(2 * l - 1)) * s
  const x = c * (1 - Math.abs((hue / 60) % 2 - 1))
  const m = l - c / 2
  let r, g, b
  if      (hue < 60)  { r = c; g = x; b = 0 }
  else if (hue < 120) { r = x; g = c; b = 0 }
  else if (hue < 180) { r = 0; g = c; b = x }
  else if (hue < 240) { r = 0; g = x; b = c }
  else if (hue < 300) { r = x; g = 0; b = c }
  else                { r = c; g = 0; b = x }
  return (Math.round((r + m) * 255) << 16)
       | (Math.round((g + m) * 255) << 8)
       |  Math.round((b + m) * 255)
}

const PlayerType = {
  HUMAN: 'human',
  AI: 'ai'
}

// What changes with the difficulty of an AI
const AI_LEVELS = {
  easy: {
    cooldown: 25000, // Between two building decisions (ms)
    peonProductionSpeed: 0.75, // 1 is the speed of the human player
    lumberjacks: 2, // Wood Huts it starts with
    lumberjacksPerStage: 1, // More of them at each stage of its growth
    stages: 8, // When it stops growing
    advancedUnitsFrom: 12 * 60000, // When it starts to want better units than soldiers (ms)
    towersPerStage: 0.5, // Towers it adds at each stage
    firstMarketFrom: 3, // Combat buildings it has before its first Market becomes urgent
    maxMarkets: 1,
    marketLevel: 1, // Level it gives to its Markets before the rest of its army
    armyPerResearch: 3, // Combat buildings it wants for each research of its University
    adaptsToEnemies: false // Whether it chooses them according to the enemies it has seen
  },
  medium: { cooldown: 9500, peonProductionSpeed: 1, lumberjacks: 3, lumberjacksPerStage: 2, stages: 12, advancedUnitsFrom: 8 * 60000, towersPerStage: 1, firstMarketFrom: 2, maxMarkets: 2, marketLevel: 2, armyPerResearch: 2, adaptsToEnemies: true },
  hard: { cooldown: 5000, peonProductionSpeed: 1.3, lumberjacks: 4, lumberjacksPerStage: 2, stages: 20, advancedUnitsFrom: 5 * 60000, towersPerStage: 1, firstMarketFrom: 1, maxMarkets: Infinity, marketLevel: 3, armyPerResearch: 2, adaptsToEnemies: true }
}
const AI_MEMORY = 120000 // How long an AI remembers an enemy it no longer sees (ms)
const AI_PLENTY = 30 // Above this stock of a resource, an AI does not build anything to gather more of it
const AI_SURPLUS = 200 // Each time it has this much of a resource, an AI wants one more Market to sell it
const AI_MAX_TOWERS = 8
const AI_THREAT_DISTANCE = 10 // Enemy soldiers this close to one of its buildings threaten the base of an AI (tiles)
const AI_THREAT_SIZE = 3 // How many of them it takes: a tower is not worth it against a lone peon
const AI_TOWER_DISTANCE = 5 // Between a tower of an AI and the Tent it protects, at most (tiles)
const AI_ARMY_PER_IMPROVEMENT = 2 // How many combat buildings an AI wants for each improvement of its towers
const AI_SPARE = 30 // What an AI keeps of each resource, except gold, when it upgrades a building with what it does not need
const AI_WORKERS_PER_LOAD = 2 // How many workers of a resource an AI has before it makes them carry more of it
const TOWER_IMPROVEMENT = 'tower-improvement' // A goal of an AI, among the types of buildings it wants

// The building that trains each advanced unit. The names are those of `matchup` in Building.TYPES
const ADVANCED_UNITS = [
  { name: 'archers', isOne: unit => unit instanceof Archer, building: 'ARCHERY' },
  { name: 'mages', isOne: unit => unit instanceof Mage, building: 'ARCANA' },
  { name: 'heavyInfantry', isOne: unit => unit instanceof HeavyInfantry, building: 'ARMORY' },
  { name: 'eliteWarriors', isOne: unit => unit instanceof EliteWarrior, building: 'CITADEL' },
  { name: 'knights', isOne: unit => unit instanceof Knight, building: 'STABLE' }
]

class Player {
  /**
   * @param {string} type - One of PlayerType
   * @param {string} difficulty - Level of an AI: 'easy', 'medium' or 'hard'
   * @param {number} playerCount - Number of players in the game, to share the colours
   */
  constructor(type = PlayerType.HUMAN, difficulty = 'medium', playerCount = 2) {

    this.type = type

    // 'human', 'ai_1', 'ai_2'... as in the starting positions of the maps
    const index = this.isHuman() ? 0 : 1 + gameState.aiPlayers.length
    this.id = this.isHuman() ? 'human' : `ai_${index}`

    // Assign a unique player colour by evenly distributing hues around the wheel.
    // Human gets the chosen base hue; each AI is offset by 360/playerCount steps.
    const baseHue = gameState.settings?.playerHue ?? 180
    this.color = hueToHex((baseHue + index * 360 / playerCount) % 360)

    this.isEliminated = false // Whether it has lost its last tent
    this.openedChests = 0
    this.knownChests = new Set() // Those it has seen, even if they may be open by now (see chests.mjs)

    this.units = []
    this.buildings = []
    this._cachedEnemies = null
    this._lastEnemyCacheUpdateTime = 0
    this._enemyCacheInterval = 1500 // 1.5 seconds
    this._cachedExploredBorderTiles = null
    this._lastExploredBorderTilesUpdateTime = 0
    this._exploredBorderTilesInterval = 2500 // 2.5 seconds
    this._cachedVisibleEnemies = null
    this._lastVisibleEnemiesCacheTime = 0

    this.resources = {
      wood: 15 + (Building.TYPES.TENT.costs.wood || 0),
      stone: 8 + (Building.TYPES.TENT.costs.stone || 0),
      water: 8 + (Building.TYPES.TENT.costs.water || 0),
      gold: 5 + (Building.TYPES.TENT.costs.gold || 0),
      money: 0 + (Building.TYPES.TENT.costs.money || 0),
      population: 0
    }

    // Track how many of each building type has been built
    this.buildingsBuiltCount = {}
    for (const type in Building.TYPES) {
      this.buildingsBuiltCount[Building.TYPES[type].name] = 0
    }

    // Track first tent placement so it is marked as non-specializable
    this.initialTentPlaced = false

    this.research = Object.fromEntries(Object.keys(RESEARCH.TOPICS).map(topic => [topic, 0])) // Levels found by its Universities

    this.loads = Object.fromEntries(Object.keys(LOADS.COSTS).map(resource => [resource, LOADS.START])) // What its workers carry of each resource

    this.peonProductionSpeed = 1 // How fast its Tents produce peons (depends on the difficulty for the AIs)

    if(this.isHuman()) {
      gameState.humanPlayer = this

      // Dev mode: Set starting resources for testing
      if (CONSTANTS.DEV_MODE.isEnabled()) {
        this.resources.wood = CONSTANTS.DEV_MODE.STARTING_RESOURCES
        this.resources.stone = CONSTANTS.DEV_MODE.STARTING_RESOURCES
        this.resources.water = CONSTANTS.DEV_MODE.STARTING_RESOURCES
        this.resources.gold = CONSTANTS.DEV_MODE.STARTING_RESOURCES
        this.resources.money = CONSTANTS.DEV_MODE.STARTING_RESOURCES
      }
    } else {
      gameState.addAiPlayer(this)
      this.difficulty = difficulty
      this.aiBuildingTimer = 0
      this.isDeciding = false // Whether the AI is choosing its next building (takes a few ticks)
      this.seenUnits = new Map() // Advanced enemy units it has seen: uid -> { name, time }
      this.lastThreat = null // Where and when it last saw a group of enemy soldiers near its base: { x, y, time }

      console.log(gameState)

      this.aiBuildingCooldown = AI_LEVELS[this.difficulty].cooldown
      this.peonProductionSpeed = AI_LEVELS[this.difficulty].peonProductionSpeed

      // Pre-calculate resource tile locations for AI
      this.goldTiles = []
      this.rockTiles = []
      after(2500, () => {
        const { width: MAP_WIDTH, height: MAP_HEIGHT } = getMapDimensions()
        for (let x = 0; x < MAP_WIDTH; x++) {
          for (let y = 0; y < MAP_HEIGHT; y++) {
            const tile = gameState.map[x][y]
            if (tile.type === TERRAIN_TYPES.GOLD.type) {
              this.goldTiles.push({ x, y })
            }
            if (tile.type === TERRAIN_TYPES.ROCK.type) {
              this.rockTiles.push({ x, y })
            }
          }
        }
      })
    }

    this.events = new EventSystem()
  }

  clear() {
    if (this.units) {
      this.units.forEach(unit => {
        unit.destroy()
      })
      this.units = []
    }
    this.buildings = []

    if (this.events) {
      this.events.removeAllListeners()
    }
  }

  getUnits() {
    return this.units
  }

  getBuildings() {
    return this.buildings
  }

  getTents() {
    return this.buildings.filter(building => building.type === Building.TYPES.TENT)
  }

  /** The towers, specialized or not */
  getTowers() {
    const { TOWER } = Building.TYPES
    const types = [TOWER, ...TOWER.BRANCHES.map(({ typeName }) => Building.TYPES[typeName])]
    return this.buildings.filter(({ type }) => types.includes(type))
  }

  /**
   * What its research multiplies: 1 without any
   * @param {string} topic - Key of RESEARCH.TOPICS
   */
  getBonus(topic) {
    return 1 + RESEARCH.BONUS * this.research[topic]
  }

  /** Whether it can look for a way to carry more of a resource: not found yet, nor searched by one of its buildings */
  canImproveLoad(resource) {
    return this.loads[resource] < LOADS.IMPROVED
      && !this.buildings.some(({ type, isImprovingLoad, life }) => isImprovingLoad && type.gathers === resource && life > 0)
  }

  /** The buildings that train an army */
  getCombatBuildings() {
    const { BARRACKS, ARCHERY, ARCANA, ARMORY, CITADEL, STABLE } = Building.TYPES
    return this.buildings.filter(({ type }) => [BARRACKS, ARCHERY, ARCANA, ARMORY, CITADEL, STABLE].includes(type))
  }

  /** @deprecated Use `player.color` (hex integer) directly. */
  getColor() {
    return this.color
  }

  isHuman() {
    return this.type === PlayerType.HUMAN
  }

  /** Whether it has seen a chest on this tile: nothing is built there */
  isChestKnownAt(x, y) {
    for (const chest of this.knownChests) if (chest.x === x && chest.y === y) return true
    return false
  }

  getEnemies() {
    if (this._cachedEnemies && (getGameTime() - this._lastEnemyCacheUpdateTime < this._enemyCacheInterval)) {
      return this._cachedEnemies
    }

    // Every player is the enemy of all the others
    const opponents = gameState.players.filter(player => player !== this)
    const enemies = [
      ...opponents.flatMap(player => player.getUnits()),
      ...opponents.flatMap(player => player.getBuildings())
    ]
    this._cachedEnemies = enemies
    this._lastEnemyCacheUpdateTime = getGameTime()
    return enemies
  }

  getExploredBorderTiles() {
    if (this._cachedExploredBorderTiles && (getGameTime() - this._lastExploredBorderTilesUpdateTime < this._exploredBorderTilesInterval)) {
      return this._cachedExploredBorderTiles
    }

    const { width: MAP_WIDTH, height: MAP_HEIGHT } = getMapDimensions()
    const borderTiles = []
    const uniqueBorderTiles = new Set()

    for (let x = 0; x < MAP_WIDTH; x++) {
      for (let y = 0; y < MAP_HEIGHT; y++) {
        const tile = gameState.map[x]?.[y]
        // Check if it's a walkable tile (use this player's explored grid)
        if (isPositionExplored(x, y, this) && tile && (tile.type === TERRAIN_TYPES.GRASS.type || tile.type === TERRAIN_TYPES.SAND.type || tile.type === TERRAIN_TYPES.DEPLETED_TREE.type)) {
          const tileKey = `${x},${y}`
          // Check neighbors
          for (let dx = -1; dx <= 1; dx++) {
            if(uniqueBorderTiles.has(tileKey)) continue
            for (let dy = -1; dy <= 1; dy++) {
              if (dx === 0 && dy === 0) continue // Skip self
              if(uniqueBorderTiles.has(tileKey)) continue

              const nx = x + dx
              const ny = y + dy

              // Check bounds, and if neighbor is unexplored (use this player's explored grid)
              if (nx >= 0 && nx < MAP_WIDTH && ny >= 0 && ny < MAP_HEIGHT && !isPositionExplored(nx, ny, this)) {
                if (!uniqueBorderTiles.has(tileKey)) {
                  uniqueBorderTiles.add(tileKey)
                  borderTiles.push({ x: x, y: y })
                }
              }
            }
          }
        }
      }
    }

    this._cachedExploredBorderTiles = borderTiles
    this._lastExploredBorderTilesUpdateTime = getGameTime()
    return borderTiles
  }

  getVisibleEnemies() {
    const now = getGameTime()
    if (this._cachedVisibleEnemies && (now - this._lastVisibleEnemiesCacheTime < CONSTANTS.FOG_OF_WAR.UPDATE_INTERVAL)) {
      return this._cachedVisibleEnemies
    }
    const result = this.getEnemies().filter(enemy => {
      // Use this player's visibility grid
      return enemy.currentNode ? isPositionVisible(enemy.currentNode.x, enemy.currentNode.y, this) : isBuildingVisible(enemy, this)
    })
    this._cachedVisibleEnemies = result
    this._lastVisibleEnemiesCacheTime = now
    return result
  }

  getResources() {
    // Calculate current population based on units
    this.resources.population = this.units.length
    return { ...this.resources }
  }

  updateResources(updates) {
    const oldResources = { ...this.resources }
    this.resources = { ...this.resources, ...updates }
    this.events.emit('resources-changed', this.resources, oldResources)
    for (const [type, newVal] of Object.entries(updates)) {
      const oldVal = oldResources[type] ?? 0
      const diff = newVal - oldVal
      if (diff < 0) {
        gameState.events.emit('resource-spent', { type, amount: -diff, player: this })
      } else if (diff > 0 && type !== 'money') {
        gameState.events.emit('resource-gathered', { type, amount: diff, player: this })
      }
    }
  }

  /**
   * Add wood, subtract wood, etc.
   * @param {string} type - Name of the resource
   * @param {number} amount - Negative to subtract
   * @param {boolean} isGathered - False for what is bought: it does not count as gathered
   */
  addResource(type, amount, isGathered = true) {
    if (this.resources[type] !== undefined) {
      this.resources[type] += amount
      this.events.emit('resources-changed', this.resources)
      if (amount > 0 && type !== 'money') {
        if (!isGathered) return
        gameState.events.emit('resource-gathered', { type, amount, player: this })
      } else if (amount < 0) {
        gameState.events.emit('resource-spent', { type, amount: -amount, player: this })
      }
    }
  }

  /**
   * Check if the player can afford a building
   * @param {object} buildingType - The building type object
   * @returns {boolean} - True if the player can afford it, false otherwise
   */
  canAffordBuilding(buildingType) {
    const resources = this.getResources()
    const costs = this.getBuildingCost(buildingType)
    for (const [resource, cost] of Object.entries(costs)) {
      if (!resources[resource] || resources[resource] < cost) {
        return false
      }
    }
    return true
  }

  /**
   * Check if the player can afford a building upgrade
   * @param {Building} building - The building instance to check for upgrade affordability
   * @returns {boolean} - True if the player can afford the upgrade, false otherwise
   */
  canAffordUpgrade(building) {
    const resources = this.getResources()
    const upgradeCosts = building.getUpgradeCosts()

    if (!upgradeCosts) return false // No upgrades available

    for (const [resource, cost] of Object.entries(upgradeCosts)) {
      if (!resources[resource] || resources[resource] < cost) {
        return false
      }
    }
    return true
  }

  /**
   * Find a suitable placement for a new building
   * @param {object} buildingType - The building type object
   * @returns {Promise<object|null>} - An object with x, y coordinates or null if no placement found
   */
  async findBuildingPlacement(buildingType) {
    const { width: MAP_WIDTH, height: MAP_HEIGHT } = getMapDimensions()
    const tents = this.getTents()

    if (tents.length === 0) return null // No base to build from
    if (buildingType === Building.TYPES.TOWER) return this.findTowerPlacement()

    // Tiles where it sees a unit
    const unitTiles = new Set([...this.getUnits(), ...this.getVisibleEnemies()]
      .filter(({ currentNode }) => currentNode)
      .map(({ currentNode: { x, y } }) => `${x},${y}`))

    // Helper to check if a tile is occupied, or still unknown: like the human player, an AI only builds where it has been
    const isOccupied = (x, y) => gameState.map[x][y].building || !isPositionExplored(x, y, this) || unitTiles.has(`${x},${y}`) || this.isChestKnownAt(x, y)

    // Helper to check for water adjacency for Well
    const isAdjacentToWater = (x, y) => {
      for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
          if (dx === 0 && dy === 0) continue
          const nx = x + dx
          const ny = y + dy
          if (nx >= 0 && nx < MAP_WIDTH && ny >= 0 && ny < MAP_HEIGHT && gameState.map[nx][ny].type === TERRAIN_TYPES.WATER.type) {
            return true
          }
        }
      }
      return false
    }

    // Helper to count nearby trees for Lumberjack
    const countNearbyTrees = (x, y, radius) => {
      let count = 0
      for (let dx = -radius; dx <= radius; dx++) {
        for (let dy = -radius; dy <= radius; dy++) {
          const nx = (x + dx) | 0
          const ny = (y + dy) | 0
          if (nx >= 0 && nx < MAP_WIDTH && ny >= 0 && ny < MAP_HEIGHT && gameState.map[nx][ny].type === TERRAIN_TYPES.TREE.type) {
            count++
          }
        }
      }
      return count
    }

    let potentialPlacements = []
    const searchRadius = MAP_WIDTH / 2 * 0.80 | 0; // Define a search radius around tents
    // Rows searched around a tent: as many of them wherever it is, even next to the edge of the map
    const getRows = (tent) => {
      const startY = Math.max(0, Math.min(tent.y - searchRadius, MAP_HEIGHT - 1 - 2 * searchRadius))
      return { startY, endY: Math.min(MAP_HEIGHT - 1, startY + 2 * searchRadius) }
    }

    // Specific search logic based on building type
    switch (buildingType) {
      case Building.TYPES.LUMBERJACK:
        for (const tent of tents) {
          const startX = Math.max(0, tent.x - searchRadius);
          const endX = Math.min(MAP_WIDTH - 1, tent.x + searchRadius);
          const { startY, endY } = getRows(tent);

          for (let x = startX; x <= endX; x++) {
            for (let y = startY; y <= endY; y++) {
              const tile = gameState.map[x][y];
              if (isOccupied(x, y)) continue;
              if ((tile.type === TERRAIN_TYPES.GRASS.type || tile.type === TERRAIN_TYPES.SAND.type) && countNearbyTrees(x, y, 3) >= 3 && !this.getBuildings().some(b => distance({ x, y }, b) < 3)) {
                potentialPlacements.push({ x, y });
              }
            }
          }
        }
        break;

      case Building.TYPES.QUARRY:
        for (const { x, y } of this.rockTiles) {
          if (!isOccupied(x, y)) {
            potentialPlacements.push({ x, y });
          }
        }
        break;

      case Building.TYPES.WELL:
        for (const tent of tents) {
          const startX = Math.max(0, tent.x - searchRadius);
          const endX = Math.min(MAP_WIDTH - 1, tent.x + searchRadius);
          const { startY, endY } = getRows(tent);

          for (let x = startX; x <= endX; x++) {
            for (let y = startY; y <= endY; y++) {
              const tile = gameState.map[x][y];
              if (isOccupied(x, y)) continue;
              if ((tile.type === TERRAIN_TYPES.GRASS.type || tile.type === TERRAIN_TYPES.SAND.type) && isAdjacentToWater(x, y) && !this.getBuildings().some(b => distance({ x, y }, b) < 2)) {
                potentialPlacements.push({ x, y });
              }
            }
          }
        }
        break;

      case Building.TYPES.GOLD_MINE:
        for (const { x, y } of this.goldTiles) {
          if (!isOccupied(x, y)) {
            potentialPlacements.push({ x, y });
          }
        }
        break;

      default: // For TENT, BARRACKS, ARMORY, CITADEL (general buildings)
        for (const tent of tents) {
          const startX = Math.max(0, tent.x - searchRadius);
          const endX = Math.min(MAP_WIDTH - 1, tent.x + searchRadius);
          const { startY, endY } = getRows(tent);

          for (let x = startX; x <= endX; x++) {
            for (let y = startY; y <= endY; y++) {
              const tile = gameState.map[x][y];
              if (isOccupied(x, y)) continue;
              if ((tile.type === TERRAIN_TYPES.GRASS.type || tile.type === TERRAIN_TYPES.SAND.type) && !this.getBuildings().some(b => distance({ x, y }, b) < 3)) {
                potentialPlacements.push({ x, y });
              }
            }
          }
        }
        break;
    }

    // Sort potential placements by Euclidean distance to the nearest tent
    potentialPlacements.sort((a, b) => {
      let distA = Infinity
      for (const tent of tents) {
        distA = Math.min(distA, distance(a, tent))
      }
      let distB = Infinity
      for (const tent of tents) {
        distB = Math.min(distB, distance(b, tent))
      }
      return distA - distB
    })

    // For resource buildings, check path for a limited number of closest candidates
    if ([Building.TYPES.LUMBERJACK, Building.TYPES.QUARRY, Building.TYPES.WELL, Building.TYPES.GOLD_MINE].includes(buildingType)) {
      const candidatesToCheck = potentialPlacements.slice(0, 5); // Check up to 5 closest candidates

      // Check all combinations concurrently
      const pathChecks = []
      for (const placement of candidatesToCheck) {
        for (const tent of tents) {
          pathChecks.push(
            searchPath(tent.x, tent.y, placement.x, placement.y)
              .then(path => ({ placement, path }))
          )
        }
      }

      // Wait for all path checks
      const results = await Promise.all(pathChecks)

      // Return first placement with a valid path
      for (const { placement, path } of results) {
        if (path) {
          return placement
        }
      }
    } else {
      // For general buildings, return the closest valid placement without pathfinding
      if (potentialPlacements.length > 0) {
        const length = Math.min(5, potentialPlacements.length)
        return potentialPlacements[Math.floor(random()*length)]
      }
    }

    return null
  }

  /**
   * Find a spot for a tower of the AI: next to the Tent with the fewest towers around it, on the side
   * where it last saw enemies, or else towards the middle of the map.
   * @returns {{x: number, y: number}|null}
   */
  findTowerPlacement() {
    const { width: MAP_WIDTH, height: MAP_HEIGHT } = getMapDimensions()
    const front = this.lastThreat ?? { x: MAP_WIDTH / 2, y: MAP_HEIGHT / 2 }
    const towers = this.getTowers()
    const countTowersAround = tent => towers.filter(tower => distance(tower, tent) <= AI_TOWER_DISTANCE).length
    const tents = this.getTents()
      .map(tent => ({ tent, towerCount: countTowersAround(tent), toFront: distance(tent, front) }))
      .sort((a, b) => a.towerCount - b.towerCount || a.toFront - b.toFront)

    for (const { tent } of tents) {
      let best = null
      for (let x = Math.max(0, tent.x - AI_TOWER_DISTANCE); x <= Math.min(MAP_WIDTH - 1, tent.x + AI_TOWER_DISTANCE); x++) {
        for (let y = Math.max(0, tent.y - AI_TOWER_DISTANCE); y <= Math.min(MAP_HEIGHT - 1, tent.y + AI_TOWER_DISTANCE); y++) {
          const tile = gameState.map[x][y]
          if (tile.building || this.isChestKnownAt(x, y) || (tile.type !== TERRAIN_TYPES.GRASS.type && tile.type !== TERRAIN_TYPES.SAND.type)) continue
          if (distance({ x, y }, tent) > AI_TOWER_DISTANCE) continue
          if (this.getBuildings().some(building => distance({ x, y }, building) < 2)) continue // Leaves room to walk
          if (towers.some(tower => distance({ x, y }, tower) < 3)) continue

          const toFront = distance({ x, y }, front)
          if (!best || toFront < best.toFront) best = { x, y, toFront }
        }
      }
      if (best) return { x: best.x, y: best.y }
    }
    return null
  }

  /** How many towers the AI wants at a stage of its growth */
  countWantedTowers(stage) {
    return Math.min(AI_MAX_TOWERS, Math.floor(stage * AI_LEVELS[this.difficulty].towersPerStage))
  }

  /** Whether the AI has recently seen a group of enemy soldiers near its base */
  isThreatened() {
    return this.lastThreat !== null && getGameTime() - this.lastThreat.time < AI_MEMORY
  }

  /**
   * The next improvement of its towers the AI wants: first specialize them all, into the type it has the least of
   * (the one it can pay for the soonest if there are several), then level up the lowest one.
   * @returns {{tower: Building, branch: object|null, costs: object}|null}
   */
  chooseTowerImprovement() {
    const towers = this.getTowers()
    const tower = towers.find(({ type }) => type === Building.TYPES.TOWER)
    if (tower) {
      const countOf = ({ typeName }) => towers.filter(({ type }) => type === Building.TYPES[typeName]).length
      const lackingFor = ({ costs }) => Math.max(0, ...Object.entries(costs).map(([resource, cost]) => cost - (this.resources[resource] ?? 0)))
      const [branch] = [...Building.TYPES.TOWER.BRANCHES].sort((a, b) => countOf(a) - countOf(b) || lackingFor(a) - lackingFor(b))
      return { tower, branch, costs: branch.costs }
    }
    if (towers.length === 0) return null
    const lowest = towers.reduce((best, other) => other.level < best.level ? other : best)
    return { tower: lowest, branch: null, costs: lowest.getUpgradeCosts() }
  }

  /** How many times its towers have been improved: 1 for a specialized tower, then 1 for each level */
  countTowerImprovements() {
    return this.getTowers().reduce((sum, { type, level }) => sum + (type === Building.TYPES.TOWER ? 0 : level), 0)
  }

  /**
   * The improvement of a tower that comes before the next specialization of the AI, if its army is big enough.
   * Otherwise its army would take all the gold, and its towers would never improve.
   * @returns {{tower: Building, branch: object|null, costs: object}|null}
   */
  chooseUrgentTowerImprovement() {
    if (!this.getBuildings().some(({ type }) => type === Building.TYPES.GOLD_MINE)) return null // It may never have the gold
    const wantedArmy = AI_ARMY_PER_IMPROVEMENT * (this.countTowerImprovements() + 1)
    return this.getCombatBuildings().length >= wantedArmy ? this.chooseTowerImprovement() : null
  }

  /**
   * What the next Market costs, if the AI wants it before the rest of its army: to buy the gold it lacks.
   * The first one once it has a few combat buildings, the next ones to sell what it has too much of.
   * @returns {object|null}
   */
  getUrgentMarketCost() {
    const { MARKET, GOLD_MINE } = Building.TYPES
    const { firstMarketFrom, maxMarkets } = AI_LEVELS[this.difficulty]
    const countOf = wanted => this.getBuildings().filter(({ type }) => type === wanted).length
    if (countOf(GOLD_MINE) === 0 || this.getCombatBuildings().length < firstMarketFrom) return null
    const { wood, stone, water } = this.resources
    const wantedMarkets = Math.min(maxMarkets, 1 + Math.floor(Math.max(wood, stone, water) / AI_SURPLUS))
    return countOf(MARKET) < wantedMarkets ? this.getBuildingCost(MARKET) : null
  }

  /** Its building of this type with the lowest level */
  findLowest(type) {
    return this.getBuildings().filter(building => building.type === type)
      .reduce((lowest, building) => !lowest || building.level < lowest.level ? building : lowest, null)
  }

  /**
   * The Market the AI wants to upgrade before the rest of its army: it sells for more, which buys gold.
   * @returns {Building|null}
   */
  chooseUrgentMarketUpgrade() {
    const { MARKET, GOLD_MINE } = Building.TYPES
    const market = this.findLowest(MARKET)
    if (!market || !this.findLowest(GOLD_MINE)) return null
    const isWanted = market.level < AI_LEVELS[this.difficulty].marketLevel && this.getCombatBuildings().length > market.level
    return isWanted ? market : null
  }

  /**
   * What the AI wants to research before the rest of its army, if this one is big enough to make the most of it:
   * first a University, then the topic with the lowest level. It begins with its workers, then the weapons it uses the most.
   * @returns {{type: object, costs: object}|{research: {university: Building, topic: string}, costs: object}|null}
   */
  chooseUrgentResearch() {
    const { UNIVERSITY, GOLD_MINE, ARCHERY, ARCANA } = Building.TYPES
    const army = this.getCombatBuildings()
    const levels = Object.values(this.research).reduce((sum, level) => sum + level, 0)
    if (!this.findLowest(GOLD_MINE) || army.length < AI_LEVELS[this.difficulty].armyPerResearch * (levels + 1)) return null

    const university = this.findLowest(UNIVERSITY)
    if (!university) return { type: UNIVERSITY, costs: this.getBuildingCost(UNIVERSITY) }

    const shooters = army.filter(({ type }) => type === ARCHERY || type === ARCANA).length
    const topics = shooters > army.length / 2 ? ['tools', 'projectiles', 'blades', 'walls'] : ['tools', 'blades', 'projectiles', 'walls']
    const [choice] = university.getResearchChoices().sort((a, b) => a.level - b.level || topics.indexOf(a.topic) - topics.indexOf(b.topic))
    return choice ? { research: { university, topic: choice.topic }, costs: choice.costs } : null
  }

  /**
   * What the AI wants before the next specialization, in order. Its army would take all the gold otherwise.
   * @returns {object[]} Decisions as in decideNextBuildingType(), with what they cost
   */
  getUrgentGoals() {
    const improvement = this.chooseUrgentTowerImprovement()
    const marketCosts = this.getUrgentMarketCost()
    const upgrade = this.chooseUrgentMarketUpgrade()
    return [
      improvement && { improvement, costs: improvement.costs },
      marketCosts && { type: Building.TYPES.MARKET, costs: marketCosts },
      upgrade && { upgrade, costs: upgrade.getUpgradeCosts() },
      this.chooseUrgentResearch()
    ].filter(Boolean)
  }

  /**
   * A Wood Hut or a Well to upgrade instead of building another one: the new worker comes at a better price.
   * @param {object} type - What the AI is about to build
   * @returns {Building|null}
   */
  chooseCheaperUpgrade(type) {
    if (!type.UPGRADES?.benefits.maxWorkers) return null
    const lowest = this.findLowest(type)
    if (!lowest) return null
    const newCosts = this.getBuildingCost(type)
    return Object.entries(lowest.getUpgradeCosts()).every(([resource, cost]) => cost <= newCosts[resource]) ? lowest : null
  }

  /**
   * Whether the AI makes the workers of a resource carry more of it, before it adds one more.
   * Not before its first combat building: its army would come a minute later.
   * @param {object} type - What the AI is about to build
   * @param {number} workers - How many work there already
   */
  wantsLoadImprovement({ gathers }, workers) {
    return !!gathers && workers >= AI_WORKERS_PER_LOAD && this.canImproveLoad(gathers) && this.getCombatBuildings().length > 0
  }

  /**
   * A building the AI can upgrade with what it does not need: the lowest one, and first those that bring gold.
   * Not a Tent nor a Barracks that can still be specialized, nor its towers, which have their own turn.
   * @param {Function} isAffordable - Whether it has enough, without what it keeps for its goals
   * @returns {Building|null}
   */
  chooseSpareUpgrade(isAffordable) {
    const { GOLD_MINE, MARKET, TENT, BARRACKS, ARCHERY, ARMORY, ARCANA, CITADEL, STABLE, QUARRY } = Building.TYPES
    const order = [GOLD_MINE, MARKET, TENT, CITADEL, ARMORY, ARCANA, STABLE, ARCHERY, BARRACKS, QUARRY]
    const canUpgrade = (building) => order.includes(building.type) && !building.canSpecialize
      && isAffordable(Object.fromEntries(Object.entries(building.getUpgradeCosts()).map(([resource, cost]) => [resource, resource === 'gold' ? cost : cost + AI_SPARE])))
    return this.getBuildings().filter(canUpgrade)
      .sort((a, b) => a.level - b.level || order.indexOf(a.type) - order.indexOf(b.type))[0] ?? null
  }

  /**
   * AI logic to decide the next building type to construct based on difficulty.
   * Its goals are in order: what the first ones cost is set aside, and the next ones only use the rest.
   * Otherwise it would spend everything on the cheapest buildings, and never have an army.
   * Combat buildings (Barracks, Archery, etc.) are no longer built directly;
   * instead the AI builds Tents and then calls decideSpecialization() to convert them.
   * A building without any valid spot is skipped, so it never blocks the next ones.
   * It may also decide to improve one of its buildings instead, or to start a research.
   * @returns {Promise<{type: object, placement: {x: number, y: number}}|{improvement: object}|{upgrade: Building}|{load: Building}|{research: object}|null>}
   *   The building type and its spot, the improvement of a tower (see chooseTowerImprovement), the building to upgrade,
   *   the one that looks for a way to carry more (see wantsLoadImprovement), the research to start (see chooseUrgentResearch), or null if nothing is decided.
   */
  async decideNextBuildingType() {
    const types = Building.TYPES
    const buildings = this.getBuildings()
    // One more worker is as good as one more building
    const countWorkers = wanted => buildings.reduce((sum, { type, maxWorkers }) => sum + (type === wanted ? maxWorkers ?? 1 : 0), 0)
    const lumberjacks = countWorkers(types.LUMBERJACK)
    const quarries = buildings.filter(b => b.type === types.QUARRY).length
    const wells = countWorkers(types.WELL)
    const goldMines = buildings.filter(b => b.type === types.GOLD_MINE).length
    const markets = buildings.filter(b => b.type === types.MARKET).length
    const tents = buildings.filter(b => b.type === types.TENT).length
    const towers = this.getTowers()
    const towerImprovements = this.countTowerImprovements()

    // Combat capacity: all specialized combat buildings + unspecialized Tents (potential slots)
    const combatCapacity = this.getCombatBuildings().length + buildings.filter(b => b.type === types.TENT && b.canSpecialize).length

    // What must be kept for a more important goal
    const reserved = {}
    const reserve = (costs) => {
      for (const [resource, cost] of Object.entries(costs)) reserved[resource] = (reserved[resource] ?? 0) + cost
    }
    const isAffordable = (costs) => Object.entries(costs)
      .every(([resource, cost]) => (this.resources[resource] ?? 0) >= cost + (reserved[resource] ?? 0))

    // First of all what is urgent, then the next specialization
    const urgentGoals = this.getUrgentGoals()
    for (const { costs, type, ...decision } of urgentGoals) {
      if (!isAffordable(costs)) {
        reserve(costs)
        continue
      }
      if (!type) return decision
      const placement = await this.findBuildingPlacement(type)
      if (placement) return { type, placement }
    }
    const specialization = this.chooseSpecialization()
    if (specialization) reserve(types[specialization.typeName].costs)

    // The AI grows by stages: it wants a bit more of everything at each one
    const { lumberjacks: firstLumberjacks, lumberjacksPerStage, stages, advancedUnitsFrom, maxMarkets } = AI_LEVELS[this.difficulty]
    const withoutSpot = new Set()
    if (quarries >= this.rockTiles.length) withoutSpot.add(types.QUARRY)
    if (goldMines >= this.goldTiles.length) withoutSpot.add(types.GOLD_MINE)

    // Whether it will never have enough of a resource: it must not wait for it (a map without gold...)
    const sources = { wood: [types.LUMBERJACK, lumberjacks], stone: [types.QUARRY, quarries], water: [types.WELL, wells], gold: [types.GOLD_MINE, goldMines] }
    const isOutOfReach = (costs) => Object.entries(costs).some(([resource, cost]) => {
      const [source, count] = sources[resource] ?? []
      return count === 0 && withoutSpot.has(source) && (this.resources[resource] ?? 0) < cost + (reserved[resource] ?? 0)
    })

    // After the first stage, it gathers first what it lacks the most
    const stockOf = (resource) => (this.resources[resource] ?? 0) - (reserved[resource] ?? 0)
    const scarceResources = ['stone', 'water', 'gold']
      .filter(resource => stockOf(resource) < AI_PLENTY)
      .sort((a, b) => stockOf(a) - stockOf(b))
    const wantsArmy = goldMines > 0 && getGameTime() >= advancedUnitsFrom

    for (let stage = 0; stage < stages; stage++) {
      const gatherers = {
        stone: [types.QUARRY, quarries, 2 + stage],
        water: [types.WELL, wells, 1 + stage],
        gold: [types.GOLD_MINE, goldMines, 1 + stage]
      }
      const armyTent = [types.TENT, combatCapacity, 1 + stage] // Specialized later
      const goals = [
        [types.LUMBERJACK, lumberjacks, 2],
        [types.TOWER, towers.length, this.isThreatened() ? 1 : 0],
        ...(wantsArmy ? [armyTent] : []),
        ...(stage === 0 ? [gatherers.stone] : []),
        [types.LUMBERJACK, lumberjacks, firstLumberjacks + stage * lumberjacksPerStage],
        ...(stage === 0 ? [gatherers.water, gatherers.gold] : scarceResources.map(resource => gatherers[resource])),
        ...(wantsArmy ? [] : [armyTent]),
        [types.TOWER, towers.length, this.countWantedTowers(stage)],
        [TOWER_IMPROVEMENT, towerImprovements, urgentGoals.some(({ improvement }) => improvement) ? 0 : this.countWantedTowers(stage)],
        [types.MARKET, markets, Math.min(stage, maxMarkets)],
        [types.TENT, tents, 1 + (stage >> 1)]
      ]

      let isStageOver = true
      for (const [type, count, target] of goals) {
        if (count >= target) continue

        if (this.wantsLoadImprovement(type, count)) {
          const costs = LOADS.COSTS[type.gathers]
          if (isAffordable(costs)) return { load: this.findLowest(type) }
          if (!isOutOfReach(costs)) {
            reserve(costs)
            isStageOver = false
            continue
          }
        }

        const upgrade = withoutSpot.has(type) && type.UPGRADES?.benefits.maxWorkers ? this.findLowest(type) : this.chooseCheaperUpgrade(type)
        if (upgrade && isAffordable(upgrade.getUpgradeCosts())) return { upgrade }
        if (withoutSpot.has(type)) continue

        const improvement = type === TOWER_IMPROVEMENT ? this.chooseTowerImprovement() : null
        if (type === TOWER_IMPROVEMENT && !improvement) continue // No tower yet

        const costs = improvement ? improvement.costs : this.getBuildingCost(type)
        if (isAffordable(costs)) {
          if (improvement) return { improvement }
          const placement = await this.findBuildingPlacement(type)
          if (placement) return { type, placement }
          withoutSpot.add(type) // Never blocks the next goals
        } else if (improvement && stockOf('gold') < costs.gold) {
          continue // Its army needs gold more, until the improvement becomes urgent
        } else if (!isOutOfReach(costs)) {
          reserve(costs)
          isStageOver = false
        }
      }
      if (!isStageOver) break
    }

    // Nothing to build for now: it uses what is left
    const upgrade = this.chooseSpareUpgrade(isAffordable)
    return upgrade && { upgrade }
  }

  /**
   * Remember the advanced units of the enemies, and where they threaten its base. Only those that
   * its own units and buildings can see: an AI never knows what is in the fog of war.
   */
  rememberEnemies() {
    const time = getGameTime()
    const attackers = []
    for (const enemy of this.getVisibleEnemies()) {
      const kind = ADVANCED_UNITS.find(({ isOne }) => isOne(enemy))
      if (kind) this.seenUnits.set(enemy.uid, { name: kind.name, time })
      if (enemy instanceof CombatUnit && enemy.life > 0
        && this.getBuildings().some(building => distance(building, enemy.currentNode) <= AI_THREAT_DISTANCE)) attackers.push(enemy.currentNode)
    }
    if (attackers.length >= AI_THREAT_SIZE) this.lastThreat = { x: attackers[0].x, y: attackers[0].y, time }
    for (const [uid, seen] of this.seenUnits) {
      if (time - seen.time > AI_MEMORY) this.seenUnits.delete(uid)
    }
  }

  /**
   * What the AI wants to turn one of its Tents or Barracks into. It saves what it costs.
   * Barracks first, then better and better units after some time.
   * @returns {{building: Building, typeName: string}|null}
   */
  chooseSpecialization() {
    const types = Building.TYPES
    const buildings = this.getBuildings()
    const countOf = typeName => buildings.filter(b => b.type === types[typeName]).length
    const findOne = (type, wideType = null) => buildings.find(b => b.type === type && b.canSpecialize && (!wideType || b.hasRoomFor(wideType)))

    const { advancedUnitsFrom, adaptsToEnemies } = AI_LEVELS[this.difficulty]
    const hasArmy = ['BARRACKS', ...ADVANCED_UNITS.map(({ building }) => building)].some(countOf)
    const tent = findOne(types.TENT)
    if (!hasArmy || getGameTime() < advancedUnitsFrom) return tent ? { building: tent, typeName: 'BARRACKS' } : null

    const seen = adaptsToEnemies ? [...this.seenUnits.values()] : []
    // How many of the enemies it has seen these units beat, less those that beat them. It is told on either side
    const beats = (winner, loser) => winner.matchup.strongAgainst === loser.name || types[loser.building].matchup.weakAgainst === winner.name
    const countBeaten = (unit) => ADVANCED_UNITS.reduce((sum, enemy) => {
      const [one, other] = [unit, enemy].map(({ name, building }) => ({ name, building, matchup: types[building].matchup }))
      return sum + (beats(one, other) - beats(other, one)) * seen.filter(({ name }) => name === enemy.name).length
    }, 0)
    let best = null
    for (const unit of ADVANCED_UNITS) {
      const typeName = unit.building
      const needsBarracks = types.BARRACKS.canSpecializeInto.includes(typeName)
      const { costs, isWide } = types[typeName]
      // A Stable needs a free tile beside it: another Barracks or Tent than the first one may have it
      const [barracks, tent] = [types.BARRACKS, types.TENT].map(type => findOne(type, isWide ? types[typeName] : null))
      const building = needsBarracks ? barracks : tent
      if (!building && !(needsBarracks && tent)) continue
      if (costs.money > this.resources.money && countOf('MARKET') === 0) continue // No way to earn money yet

      // Something of everything, rather what it can soon pay for, and above all what beats the enemies it has seen
      const advantage = countBeaten(unit) / Math.max(1, seen.length)
      const lacking = Math.max(0, ...Object.entries(costs).map(([resource, cost]) => cost - (this.resources[resource] ?? 0)))
      const score = 3 * advantage - countOf(typeName) - lacking / 10
      if (best && score <= best.score) continue
      best = building ? { building, typeName, score } : { building: tent, typeName: 'BARRACKS', score } // Barracks first
    }
    return best
  }

  /**
   * Specialize a Tent or a Barracks of the AI, if it can afford what it wants.
   * @returns {boolean} True if a specialization was performed.
   */
  decideSpecialization() {
    const choice = this.chooseSpecialization()
    if (!choice) return false
    const saved = this.getUrgentGoals()
    const isAffordable = Object.entries(Building.TYPES[choice.typeName].costs)
      .every(([resource, cost]) => this.resources[resource] >= saved.reduce((sum, { costs }) => sum + (costs[resource] ?? 0), cost))
    return isAffordable && choice.building.handleSpecialization(choice.typeName)
  }

  /** The Markets of the AI sell what it has the most of, but never gold: it lacks it for its army */
  chooseWhatToSell() {
    const resource = ['wood', 'stone', 'water'].reduce((best, name) => this.resources[name] > this.resources[best] ? name : best)
    for (const building of this.getBuildings()) {
      if (building.type === Building.TYPES.MARKET && building.sellingResource !== resource) building.setSellingResource(resource)
    }
  }

  /** The Markets of the AI buy what it lacks for its next goal, and keep the money this goal costs */
  chooseWhatToBuy() {
    const markets = this.getBuildings().filter(({ type }) => type === Building.TYPES.MARKET)
    if (markets.length === 0) return
    const { buyingPrices } = Building.TYPES.MARKET
    const specialization = this.chooseSpecialization()
    const unitCosts = specialization ? Building.TYPES[specialization.typeName].costs : {}
    const costs = this.getUrgentGoals().find(({ type }) => type !== Building.TYPES.MARKET)?.costs ?? unitCosts
    const lacking = { ...costs }
    for (const resource in lacking) lacking[resource] -= this.resources[resource]
    let money = this.resources.money - (unitCosts.money ?? 0)

    for (const market of markets) {
      // The scarcest first. Each Market only buys one unit at a time
      const resource = ['gold', 'stone', 'water', 'wood'].find(name => lacking[name] > 0 && buyingPrices[name] <= money) ?? null
      if (resource) {
        lacking[resource]--
        money -= buyingPrices[resource]
      }
      if (market.buyingResource !== resource) market.setBuyingResource(resource)
    }
  }

  /** The player has lost its last tent: it is out of the game, with everything it owns. */
  eliminate() {
    this.isEliminated = true
    gameState.events.emit('player-eliminated', { player: this })
  }

  update(delay) {
    // Nothing of an eliminated player is left, not even what it was about to produce
    if (this.isEliminated) {
      [...this.units, ...this.buildings].forEach(entity => { entity.life = 0 })
    }

    // Update all buildings
    for (let i = 0; i < this.getBuildings().length; i++) {
      this.buildings[i].update(delay)
    }
    
    // Update all units
    this.getUnits().map(async unit => {
      unit.update(delay)

      if(unit instanceof WorkerUnit && unit.timeSinceLastTask > 75 && unit.task === 'idle') {
        // A peon that no building needs repairs a damaged one. If there is none, or once it has finished, it becomes a soldier
        const { x, y } = unit.currentNode
        const damaged = unit instanceof Peon ? this.findBuildingToRepair() : null
        const replacement = damaged ? this.addRepairer(x, y, damaged) : this.addPeonSoldier(x, y)
        replacement.takePlaceOf(unit)
        unit.life = 0
        unit.lastHitBy = null // Not killed
      }
    })

    this.getUnits().forEach(unit => {
      if (unit.life <= 0) {
        gameState.events.emit('unit-killed', { unit, owner: this })
      }
    })
    this.units = this.getUnits().filter(unit => unit.life > 0)
    this.buildings = this.getBuildings().filter(building => building.life > 0)

    // AI building logic (skipped in campaign until enable_normal_ai script action fires)
    if (!this.isHuman() && !this.isEliminated && !(gameState.settings.gameMode === 'campaign' && !gameState.campaignNormalAiEnabled)) {
      this.aiBuildingTimer += delay
      if (this.aiBuildingTimer >= this.aiBuildingCooldown && !this.isDeciding) {
        this.aiBuildingTimer -= this.aiBuildingCooldown

        this.rememberEnemies()
        this.chooseWhatToSell()
        this.chooseWhatToBuy()

        // First try to specialize an existing Tent or Barracks, otherwise build a new building
        if (!this.decideSpecialization()) this.buildNextBuilding()
      }
    }
  }

  /**
   * Let the AI choose its next building and build it, improve one it has, or start a research.
   * The simulation goes on in the meantime: the choice waits for paths, which come a few ticks later.
   */
  async buildNextBuilding() {
    this.isDeciding = true
    const decision = await this.decideNextBuildingType().finally(() => { this.isDeciding = false })

    if (!decision || this.isEliminated) return
    if (decision.improvement) {
      const { tower, branch } = decision.improvement
      if (tower.life <= 0) return // Destroyed in the meantime
      if (branch) tower.handleBranchUpgrade(branch)
      else tower.handleBuildingUpgrade()
      return
    }
    if (decision.upgrade) {
      if (decision.upgrade.life > 0) decision.upgrade.handleBuildingUpgrade()
      return
    }
    if (decision.load) {
      if (decision.load.life > 0) decision.load.startLoadImprovement()
      return
    }
    if (decision.research) {
      const { university, topic } = decision.research
      if (university.life > 0) university.startResearch(topic)
      return
    }
    const { type, placement } = decision
    if (gameState.map[placement.x][placement.y].building) return // The spot has been taken in the meantime

    this.addBuilding(placement.x, placement.y, type)
  }

  /**
   * Get the current cost of a building, adjusted by how many have been built.
   * @param {object} buildingType - The building type object.
   * @returns {object} - An object containing the adjusted costs.
   */
  getBuildingCost(buildingType) {
    const baseCosts = buildingType.costs
    const builtCount = this.buildingsBuiltCount[buildingType.name] || 0
    const adjustedCosts = {}

    for (const [resource, cost] of Object.entries(baseCosts)) {
      // Increase cost by 25% for each building of the same type already built
      adjustedCosts[resource] = cost * (1 + builtCount * 0.25) | 0
    }
    return adjustedCosts
  }

  addBuilding(x, y, buildingType) {
    // Deduct resources
    const currentCosts = this.getBuildingCost(buildingType)
    const resources = this.getResources()
    for (const [resource, cost] of Object.entries(currentCosts)) {
      resources[resource] -= cost
    }
    this.updateResources(resources)

    // Increment the count for this building type
    if(buildingType.name === 'Tent' && this.buildingsBuiltCount[buildingType.name] === 0) {
      this.buildingsBuiltCount[buildingType.name] = -1 // First Tent is not counted
    }
    this.buildingsBuiltCount[buildingType.name] = (this.buildingsBuiltCount[buildingType.name] || 0) + 1

    // Create building
    const building = Building.create(buildingType, x, y, this.color, this)

    // Mark the very first Tent as the initial tent (cannot specialize)
    if (buildingType === Building.TYPES.TENT && !this.initialTentPlaced) {
      this.initialTentPlaced = true
      building.becomeStartingTent()
    }

    gameState.events.emit('building-built', { building, player: this })
    return building
  }

  /**
   * Give it a building that is on the map from the start. The player has not built it: it is free,
   * and the next ones do not cost more.
   */
  receiveBuilding(x, y, buildingType) {
    // A specialized tower is a Tower first
    const { TOWER } = Building.TYPES
    const branch = TOWER.BRANCHES.find(({ typeName }) => Building.TYPES[typeName] === buildingType)
    const building = Building.create(branch ? TOWER : buildingType, x, y, this.color, this)
    if (branch) building.specialize(branch)
    return building
  }

  addWorker(x, y) {
    const unit = new Peon(x, y, this)
    this.units.push(unit)
    gameState.events.emit('unit-produced', { unit, player: this })
    return unit
  }

  /**
   * The building of this worker is destroyed: it is a peon again, free for another job.
   * What it carried is lost.
   */
  releaseWorker(worker) {
    if (worker instanceof Peon) { // It had not started yet
      worker.path = worker.assignedPath = worker.goal = null
      worker.task = 'idle'
      worker.timeSinceLastTask = 0 // Leaves another building the time to call it
      return
    }
    const index = this.units.indexOf(worker)
    if (index === -1) return
    this.units[index] = new Peon(worker.currentNode.x, worker.currentNode.y, this)
    this.units[index].takePlaceOf(worker)
  }

  addLumberjackWorker(x, y, assignedBuilding) {
    const worker = new LumberjackWorker(x, y, this)

    if (assignedBuilding) {
      // Assign the worker to the building
      worker.assignedBuilding = assignedBuilding
      assignedBuilding.assignedWorkers.push(worker)
    }

    this.units.push(worker)
    gameState.events.emit('unit-produced', { unit: worker, player: this })
    return worker
  }

  addQuarryMiner(x, y, assignedBuilding) {
    const miner = new QuarryMiner(x, y, this)

    if (assignedBuilding) {
      // Assign the miner to the building
      miner.assignedBuilding = assignedBuilding
      assignedBuilding.assignedWorkers.push(miner)
    }

    this.units.push(miner)
    gameState.events.emit('unit-produced', { unit: miner, player: this })
    return miner
  }

  addWaterCarrier(x, y, assignedBuilding) {
    const carrier = new WaterCarrier(x, y, this)

    if (assignedBuilding) {
      // Assign the worker to the building
      carrier.assignedBuilding = assignedBuilding
      assignedBuilding.assignedWorkers.push(carrier)
    }

    this.units.push(carrier)
    gameState.events.emit('unit-produced', { unit: carrier, player: this })
    return carrier
  }

  addGoldMiner(x, y, assignedBuilding) {
    const miner = new GoldMiner(x, y, this)

    if (assignedBuilding) {
      // Assign the miner to the building
      miner.assignedBuilding = assignedBuilding
      assignedBuilding.assignedWorkers.push(miner)
    }

    this.units.push(miner)
    gameState.events.emit('unit-produced', { unit: miner, player: this })
    return miner
  }

  /** The most damaged building that can be repaired, and that nobody repairs yet */
  findBuildingToRepair() {
    const taken = this.units.filter(unit => unit instanceof Repairer && unit.task !== 'idle').map(unit => unit.assignedBuilding)
    return this.getBuildings()
      .filter(building => building.canBeRepaired() && !taken.includes(building))
      .reduce((worst, building) => !worst || building.life / building.maxLife < worst.life / worst.maxLife ? building : worst, null)
  }

  addRepairer(x, y, assignedBuilding) {
    const repairer = new Repairer(x, y, this)
    repairer.assignedBuilding = assignedBuilding
    this.units.push(repairer)
    gameState.events.emit('unit-produced', { unit: repairer, player: this })
    return repairer
  }

  addPeonSoldier(x, y) {
    const unit = new PeonSoldier(x, y, this)
    this.units.push(unit)
    gameState.events.emit('unit-produced', { unit, player: this })
    return unit
  }

  addMage(x, y) {
    const unit = new Mage(x, y, this)
    this.units.push(unit)
    gameState.events.emit('unit-produced', { unit, player: this })
    return unit
  }

  addArcher(x, y) {
    const unit = new Archer(x, y, this)
    this.units.push(unit)
    gameState.events.emit('unit-produced', { unit, player: this })
    return unit
  }

  addSoldier(x, y) {
    const unit = new Soldier(x, y, this)
    this.units.push(unit)
    gameState.events.emit('unit-produced', { unit, player: this })
    return unit
  }

  addHeavyInfantry(x, y) {
    const unit = new HeavyInfantry(x, y, this)
    this.units.push(unit)
    gameState.events.emit('unit-produced', { unit, player: this })
    return unit
  }

  addEliteWarrior(x, y) {
    const unit = new EliteWarrior(x, y, this)
    this.units.push(unit)
    gameState.events.emit('unit-produced', { unit, player: this })
    return unit
  }

  addKnight(x, y) {
    const unit = new Knight(x, y, this)
    this.units.push(unit)
    gameState.events.emit('unit-produced', { unit, player: this })
    return unit
  }
}