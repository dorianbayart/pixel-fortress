export { Arcana, Archery, Building, CombatBuilding, GoldMine, Quarry, Tent, Well, WorkerBuilding, Barracks, Armory, Citadel, Market, Stable, Tower, University, findExtraTile }

'use strict'

import CONSTANTS from 'constants'
import { getMapDimensions, getTileSize } from 'dimensions'
import { searchPath, updateMapInWorker } from 'pathfinding'
import { Player } from 'players'
import { FireballProjectile, Projectile } from 'projectile'
import { after, getGameTime, nextUid } from 'simulation'
import gameState from 'state'
import { TICK_MS } from 'tick'
import { GoldMiner, LumberjackWorker, Peon, QuarryMiner, WaterCarrier, isFreeTile, isHarvestable } from 'unit'
import { distance, neighborsOf } from 'utils'

const TERRAIN_TYPES = CONSTANTS.TERRAIN.TYPES
const REPAIRS = CONSTANTS.REPAIRS
const RESEARCH = CONSTANTS.RESEARCH
const LOADS = CONSTANTS.LOADS

/**
 * Apply game mode modifiers to buildings
 * @param {Building} building - The building to modify
 */
function applyGameModeModifiers(building) {
  const gameMode = gameState.settings?.gameMode

  if (gameMode === 'one-shot') {
    // One Shot mode: all buildings have 1 HP
    building.life = 1
    building.maxLife = 1
  } else if (gameMode === 'turbo-gathering') {
    // Turbo Gathering mode: no building-specific modifiers
    // (gathering speed is handled at the unit level)
  }
}

/**
 * Finds the best available spawn location around a building.
 * Calculates a path from the building to the target destination,
 * then uses the first valid tile from that path as the spawn location.
 * @param {number} buildingX - The x-coordinate of the building.
 * @param {number} buildingY - The y-coordinate of the building.
 * @param {number} targetX - The x-coordinate of the target destination.
 * @param {number} targetY - The y-coordinate of the target destination.
 * @returns {Promise<{x: number, y: number}|null>} A promise that resolves to the spawn location or null if none found.
 */
async function findBestSpawnLocation(buildingX, buildingY, targetX, targetY) {
    const { width: MAP_WIDTH, height: MAP_HEIGHT } = getMapDimensions()

    // Calculate path from building to target
    const path = await searchPath(buildingX, buildingY, targetX, targetY)

    if (!path || path.length === 0) {
        // No path found, fallback to adjacent tiles
        return findAdjacentWalkableTile(buildingX, buildingY)
    }

    // Try each tile in the path (starting from first step) until we find a valid spawn location
    for (const tile of path) {
        // Skip the building's own position
        if (tile.x === buildingX && tile.y === buildingY) {
            continue
        }

        // Check if this tile is valid for spawning
        if (isValidSpawnTile(tile.x, tile.y, MAP_WIDTH, MAP_HEIGHT)) {
            return { x: tile.x, y: tile.y }
        }
    }

    // If no tile in path is valid, fallback to adjacent tiles
    return findAdjacentWalkableTile(buildingX, buildingY)
}

/**
 * Checks if a tile is valid for spawning a unit.
 * @param {number} x - The x-coordinate of the tile.
 * @param {number} y - The y-coordinate of the tile.
 * @param {number} mapWidth - The width of the map.
 * @param {number} mapHeight - The height of the map.
 * @returns {boolean} True if the tile is valid for spawning.
 */
function isValidSpawnTile(x, y, mapWidth, mapHeight) {
    // Check map boundaries
    if (x < 0 || x >= mapWidth || y < 0 || y >= mapHeight) {
        return false
    }

    const tile = gameState.map[x][y]

    // Check if the tile is walkable and not occupied
    return tile &&
        tile.type !== TERRAIN_TYPES.WATER.type &&
        tile.type !== TERRAIN_TYPES.ROCK.type &&
        tile.type !== TERRAIN_TYPES.GOLD.type &&
        tile.type !== TERRAIN_TYPES.TREE.type &&
        !tile.building
}

/**
 * Finds any adjacent walkable tile as a fallback.
 * @param {number} x - The x-coordinate of the center tile.
 * @param {number} y - The y-coordinate of the center tile.
 * @returns {{x: number, y: number}|null} An adjacent walkable tile or null if none found.
 */
function findAdjacentWalkableTile(x, y) {
    const { width: MAP_WIDTH, height: MAP_HEIGHT } = getMapDimensions()

    // Check cardinal directions (N, S, E, W)
    const adjacentOffsets = [
        { dx: 0, dy: -1 },  // North
        { dx: 0, dy: 1 },   // South
        { dx: -1, dy: 0 },  // West
        { dx: 1, dy: 0 }    // East
    ]

    for (const offset of adjacentOffsets) {
        const newX = x + offset.dx
        const newY = y + offset.dy

        if (isValidSpawnTile(newX, newY, MAP_WIDTH, MAP_HEIGHT)) {
            return { x: newX, y: newY }
        }
    }

    // no adjacent walkable tile found - fallback to the building tile itself
    return { x: x, y: y }
}


/**
 * Second tile of a wide building: the one on its right if it is free, otherwise the one on its left
 * @param {{x: number, y: number}} place - Its first tile
 * @returns {{x: number, y: number}|null} Null if there is no room
 */
function findExtraTile({ x, y }) {
    const isFree = (tile) => tile && !tile.building && !tile.chest && [TERRAIN_TYPES.GRASS.type, TERRAIN_TYPES.SAND.type].includes(tile.type)
    const extraX = [x + 1, x - 1].find(nextX => isFree(gameState.map[nextX]?.[y]))
    return extraX === undefined ? null : { x: extraX, y }
}

/**
 * Base Building class for all game buildings
 * Handles common building properties and behaviors including:
 * - Health and damage
 * - Positioning on the map
 * - Production timers
 * - Player ownership
 */
class Building {
    static WEIGHT = getMapDimensions().maxWeight / 2 // Movement cost for walking through a building tile

    static TYPES = {
        LUMBERJACK: {
          key: 'lumberjack',
          gathers: 'wood',
          name: "Wood Hut",
          icon: "🪓",
          costs: { wood: 8 },
          UPGRADES: {
            benefits: { life: 25, maxWorkers: 1 } // +25 life, +1 worker
          },
          description: "Harvests wood from nearby trees",
          details: "Should be placed next to trees.",
          sprite_coords: {
            cyan: { x: 11, y: 41 },
          },
          sprite: './assets/buildings/axe.png'
        },
        GOLD_MINE: {
          key: 'goldMine',
          gathers: 'gold',
          name: "Gold Mine",
          icon: "⛏️",
          costs: { wood: 20, stone: 15 },
          UPGRADES: {
            benefits: { life: 25, productionSpeed: 20 } // +25 life, 20% faster
          },
          description: "Mines gold",
          details: "Must be placed on gold ore.",
          sprite_coords: {
            cyan: { x: 0, y: 41 },
          },
          sprite: './assets/buildings/gold-mine.png'
        },
        QUARRY: {
          key: 'quarry',
          gathers: 'stone',
          name: "Quarry",
          icon: "🪨",
          costs: { wood: 15 },
          UPGRADES: {
            benefits: { life: 25, productionSpeed: 20 } // +25 life, 20% faster
          },
          description: "Extracts stone",
          details: "Must be placed on rock.",
          sprite_coords: {
            cyan: { x: 1, y: 41 },
          },
          sprite: './assets/buildings/pick.png'
        },
        WELL: {
          key: 'well',
          gathers: 'water',
          name: "Well",
          icon: "🧱",
          costs: { wood: 8, stone: 12 },
          UPGRADES: {
            benefits: { life: 25, maxWorkers: 1 } // +25 life, +1 worker
          },
          description: "Produces water",
          details: "Must be placed next to water.",
          sprite_coords: {
            cyan: { x: 2, y: 41 },
          },
          sprite: './assets/buildings/well-1.png'
        },
        ARCANA: {
          key: 'arcana',
          matchup: { strongAgainst: 'heavyInfantry', weakAgainst: 'eliteWarriors' }, // Of its units
          name: 'Arcana',
          icon: '🔮',
          costs: { wood: 20, stone: 15, water: 10, gold: 25 },
          UPGRADES: {
            benefits: { life: 50, productionSpeed: 10 }
          },
          description: 'Trains mages',
          details: 'The mage throws powerful fireballs from afar, but is slow and fragile.',
          sprite_coords: {
            cyan: { x: 7, y: 41 },
          },
          sprite: './assets/buildings/cristal-ball.png'
        },
        ARCHERY: {
          key: 'archery',
          matchup: { strongAgainst: 'eliteWarriors', weakAgainst: 'heavyInfantry' }, // Of its units
          name: 'Archery',
          icon: '🏹',
          costs: { wood: 20, stone: 10, water: 15, gold: 10 },
          UPGRADES: {
            benefits: { life: 50, productionSpeed: 10 }
          },
          description: 'Trains archers',
          details: 'The archer shoots often and from afar, but does not last long hand to hand.',
          sprite_coords: {
            cyan: { x: 6, y: 41 },
          },
          sprite: './assets/buildings/bow-and-arrow.png'
        },
        BARRACKS: {
          key: 'barracks',
          name: "Barracks",
          icon: "⚔️",
          costs: { wood: 15, water: 10, gold: 5 },
          UPGRADES: {
            benefits: { life: 50, productionSpeed: 10 } // +50 life, 10% faster production
          },
          canSpecializeInto: ['ARMORY', 'CITADEL', 'STABLE'],
          description: "Trains soldiers",
          details: "The soldier fights hand to hand, with no strong or weak point.",
          sprite_coords: {
            cyan: { x: 3, y: 41 },
          },
          sprite: './assets/buildings/crossed-swords.png'
        },
        ARMORY: {
          key: 'armory',
          matchup: { strongAgainst: 'archers', weakAgainst: 'mages' }, // Of its units
          name: "Armory",
          icon: "🛡️",
          costs: { wood: 25, water: 20, money: 10, gold: 20 },
          UPGRADES: {
            benefits: { life: 75, productionSpeed: 10 } // +75 life, 10% faster production
          },
          description: "Trains heavy infantry",
          details: "Heavy infantry is slow but very tough: arrows do half as much damage to it.",
          sprite_coords: {
            cyan: { x: 4, y: 41 },
          },
          sprite: './assets/buildings/shield.png'
        },
        CITADEL: {
          key: 'citadel',
          matchup: { strongAgainst: 'mages', weakAgainst: 'archers' }, // Of its units
          name: "Citadel",
          icon: "🏰",
          costs: { wood: 40, water: 40, money: 20, gold: 50 },
          UPGRADES: {
            benefits: { life: 100, productionSpeed: 10 } // +100 life, 10% faster production
          },
          description: "Trains elite warriors",
          details: "The elite warrior strikes very hard hand to hand, and fireballs do little damage to it.",
          sprite_coords: {
            cyan: { x: 5, y: 41 },
          },
          sprite: './assets/buildings/fleur-de-lis.png'
        },
        STABLE: {
          key: 'stable',
          matchup: { strongAgainst: 'workers', weakAgainst: 'heavyInfantry' }, // Of its units
          name: "Stable",
          icon: "🐴",
          costs: { wood: 30, water: 25, gold: 15 },
          UPGRADES: {
            benefits: { life: 60, productionSpeed: 10 } // +60 life, 10% faster production
          },
          isWide: true, // It also takes the tile on its right, or on its left
          description: "Trains knights",
          details: "The knight is fast, and goes first for the workers nearby, even among soldiers.",
          sprite_coords: {
            cyan: { x: 17, y: 40, width: 32 },
            mirrored: { x: 19, y: 40, width: 32 }, // When it takes the tile on its left
          },
          sprite: './assets/buildings/horse.png'
        },
        MARKET: {
          key: 'market',
          name: "Market",
          icon: "🏦",
          costs: { wood: 10, stone: 10, water: 5, gold: 5 },
          UPGRADES: {
            benefits: { life: 50, sellingPrice: 1 } // +50 life, +1 selling price
          },
          buyingPrices: { wood: 2, water: 2, stone: 2, gold: 3 }, // Money for one unit: always more than a new Market sells it
          description: "Sells and buys resources",
          details: "Sells one resource little by little, and buys another one with the money.",
          sprite_coords: {
            cyan: { x: 12, y: 41 },
          },
          sprite: './assets/buildings/balance.png'
        },
        TOWER: {
          key: 'tower',
          name: "Tower",
          icon: "🗼",
          costs: { wood: 15, stone: 25 },
          attackRangeTiles: 5,
          BRANCHES: [
            {
              key: 'bulletTower',
              typeName: 'BULLET_TOWER',
              name: 'Volley',
              icon: '🗼',
              description: 'Balanced - medium attack, speed and range',
              costs: { wood: 50, stone: 60, gold: 20 },
              initialStats: { life: 230, attackDamage: 8, attackRangeTiles: 6, attackCooldown: 1200 }
            },
            {
              key: 'rapidTower',
              typeName: 'RAPID_TOWER',
              name: 'Rapidfire',
              icon: '🗼',
              description: 'Fast attacks, short range, lower damage',
              costs: { wood: 40, stone: 30, gold: 20 },
              initialStats: { life: 170, attackDamage: 3, attackRangeTiles: 3, attackCooldown: 500 }
            },
            {
              key: 'sniperTower',
              typeName: 'SNIPER_TOWER',
              name: 'Farstrike',
              icon: '🎯',
              description: 'Slow but hits hard at very long range',
              costs: { wood: 30, stone: 80, gold: 40 },
              initialStats: { life: 250, attackDamage: 25, attackRangeTiles: 10, attackCooldown: 4000 }
            },
            {
              key: 'mageTower',
              typeName: 'MAGE_TOWER',
              name: 'Fireblast',
              icon: '🔮',
              description: 'Fireballs: strong against heavy infantry, weak against elites',
              costs: { wood: 40, stone: 50, water: 20, gold: 35 },
              initialStats: { life: 200, attackDamage: 14, attackRangeTiles: 6, attackCooldown: 2400 }
            }
          ],
          description: "Defensive tower that attacks enemies",
          details: "Specialize into Volley, Rapidfire, Farstrike or Fireblast.",
          sprite_coords: {
            cyan: { x: 15, y: 26 },
            red: { x: 15, y: 26 },
          },
          sprite: './assets/buildings/tower.png'
        },
        BULLET_TOWER: {
          key: 'bulletTower',
          name: "Volley",
          icon: "🗼",
          costs: { wood: 30, stone: 40, gold: 20 },
          UPGRADES: {
            benefits: { life: 50, attackDamage: 4, range: 16, cooldown: 10 } // +50 life, +4 atk, +1 tile range, -10% cooldown
          },
          description: "Balanced tower with all-around stats",
          details: "Medium attack power, speed and range.",
          sprite_coords: {
            cyan: { x: 8, y: 41 },
          },
          sprite: './assets/buildings/tower.png'
        },
        RAPID_TOWER: {
          key: 'rapidTower',
          name: "Rapidfire",
          icon: "🗼",
          costs: { wood: 20, stone: 20, gold: 15 },
          UPGRADES: {
            benefits: { life: 30, attackDamage: 2, range: 8, cooldown: 15 } // +30 life, +2 atk, +0.5 tile range, -15% cooldown
          },
          description: "Fast-firing tower with short range",
          details: "High attack speed, lower damage and range.",
          sprite_coords: {
            cyan: { x: 9, y: 41 },
          },
          sprite: './assets/buildings/tower.png'
        },
        SNIPER_TOWER: {
          key: 'sniperTower',
          name: "Farstrike",
          icon: "🎯",
          costs: { wood: 20, stone: 60, gold: 30 },
          UPGRADES: {
            benefits: { life: 75, attackDamage: 10, range: 32, cooldown: 5 } // +75 life, +10 atk, +2 tile range, -5% cooldown
          },
          description: "Long-range tower with heavy damage",
          details: "Very slow but hits hard from extreme range.",
          sprite_coords: {
            cyan: { x: 10, y: 41, height: 24 },
          },
          sprite: './assets/buildings/tower.png'
        },
        MAGE_TOWER: {
          key: 'mageTower',
          name: "Fireblast",
          icon: "🔮",
          costs: { wood: 20, stone: 40, water: 10, gold: 25 },
          UPGRADES: {
            benefits: { life: 40, attackDamage: 6, range: 16, cooldown: 8 } // +40 life, +6 atk, +1 tile range, -8% cooldown
          },
          ProjectileType: FireballProjectile, // Arrows for the others
          description: "Tower that fires fireballs",
          details: "Strong against heavy infantry, weak against elites.",
          sprite_coords: {
            cyan: { x: 25, y: 41, height: 30 },
          },
          sprite: './assets/buildings/tower.png'
        },
        UNIVERSITY: {
          key: 'university',
          name: "University",
          icon: "📖",
          costs: { wood: 30, stone: 30, water: 10, gold: 10 },
          description: "Improves your whole side",
          details: "Researches better tools, blades, projectiles and walls.",
          sprite_coords: {
            cyan: { x: 26, y: 41 },
          },
          sprite: './assets/buildings/university.png'
        },
        TENT: {
          key: 'tent',
          name: "Tent",
          icon: "⛺",
          costs: { wood: 12, water: 8, stone: 5 },
          UPGRADES: {
            benefits: { life: 50, productionSpeed: 10 } // +50 life, 10% faster production
          },
          canSpecializeInto: ['BARRACKS', 'ARCHERY', 'ARCANA'],
          description: "Produces peons",
          details: "Work work !",
          sprite_coords: {
            cyan: { x: 4, y: 33 },
            red: { x: 14, y: 33 },
          },
          sprite: './assets/buildings/tent.png'
        },
      }

  /**
   * Create a new building
   * @param {number} x - X position in grid coordinates
   * @param {number} y - Y position in grid coordinates
   * @param {number} color - Player colour as 0xRRGGBB hex integer
   * @param {Player} owner - Player who owns this building
   */
  constructor(x, y, color, owner) {
    this.uid = nextUid()
    this.x = x
    this.y = y
    this.color = color
    this.owner = owner
    this.level = 1
    this.life = 100
    this.maxLife = 100
    this.lastLife = 0 // At the previous tick, to know when it is hit
    this.lastHitTime = -Infinity
    this.extraTile = null // { x, y } of the second tile of a wide building
    this.repairDebt = {} // Parts of units of each resource already used by its repairs, but not paid yet
    applyGameModeModifiers(this)
    this.productionTimer = 0
    this.productionCooldown = 10000 // 10 seconds by default
    this.visibilityRange = getTileSize() * 8
    this.type = null
    this.isInitialTent = false // Set to true on the very first Tent each player starts with

    // Progress indicator properties
    this.showProgressIndicator = false
    this.indicatorColor = color
    this.progress = 0
    this.selected = false
    
    // Register building with player
    if (owner) {
      if (!owner.buildings) {
        owner.buildings = []
      }
      owner.buildings.push(this)
    }

    // Position the building onto the map
    // Update map tile to make it hardly walkable
    gameState.map[x][y].weight = Building.WEIGHT
    gameState.map[x][y].type = 'BUILDING'
  }

  /**
   * Get the upgrade costs for the next level of a building.
   * @param {Building} building - The building instance.
   * @returns {Object|null} The costs for the next upgrade, or null if no more upgrades.
   */
  getUpgradeCosts() {
    const nextLevel = this.level + 1
    if (this.getUpgradeBenefits()) {
      return Object.fromEntries(
        Object.entries(this.type.costs).map(([key, value]) => [key, value * nextLevel | 0])
      )
    }
    return null
  }

  /**
   * Get the upgrade benefits for the next level of a building.
   * @param {Building} building - The building instance.
   * @returns {Object|null} The benefits for the next upgrade, or null if no more upgrades.
   */
  getUpgradeBenefits() {
    return this.type.UPGRADES?.benefits
  }

  /**
   * Whether this building can currently be specialized into a sub-type.
   * True only if: not the initial Tent, never upgraded (level === 1), and type defines canSpecializeInto.
   */
  get canSpecialize() {
    if (this.owner === gameState.humanPlayer && gameState.campaignRestrictSpecialization) return false
    return !this.isInitialTent && this.level === 1 && Array.isArray(this.type.canSpecializeInto) && this.type.canSpecializeInto.length > 0
  }

  /**
   * Returns the list of specialization options, or null if none available.
   * Each entry has { typeName, type, costs }.
   */
  getSpecializationChoices() {
    if (!this.canSpecialize) return null
    return this.type.canSpecializeInto.map(typeName => ({
      typeName,
      type: Building.TYPES[typeName],
      costs: Building.TYPES[typeName].costs
    }))
  }

  /** Whether there is room here for a type of building: a wide one needs a free tile on its right or on its left */
  hasRoomFor(type) {
    return !type.isWide || !!this.extraTile || !!findExtraTile(this)
  }

  /** Take the second tile of a wide building. Call only if hasRoomFor() its type. */
  takeExtraTile() {
    this.extraTile ??= findExtraTile(this)
    const tile = gameState.map[this.extraTile.x][this.extraTile.y]
    tile.originalType = tile.type
    tile.originalWeight = tile.weight
    tile.type = this.type
    tile.weight = Building.WEIGHT
    tile.building = this
    updateMapInWorker()
  }

  /**
   * Morph this building in-place into the target specialization.
   * Inherits current HP. Replaces type and production behavior.
   * @param {string} targetTypeName - Key in Building.TYPES (e.g. 'BARRACKS')
   */
  specializeInPlace(targetTypeName) {
    const targetType = Building.TYPES[targetTypeName]
    if (!targetType) return

    // Base max-life values per target type
    const baseMaxLifeMap = {
      BARRACKS: 50, ARCHERY: 100, ARCANA: 120, ARMORY: 150, CITADEL: 250, STABLE: 120
    }
    const baseMaxLife = baseMaxLifeMap[targetTypeName] || 100

    // Update type and HP. The additional life is given: only what was wounded stays wounded
    const maxLife = Math.max(baseMaxLife, this.maxLife)
    this.type = targetType
    this.name = targetType.name
    if (targetType.isWide) this.takeExtraTile()
    this.life += maxLife - this.maxLife
    this.maxLife = maxLife
    applyGameModeModifiers(this)

    // Update production settings
    const cooldownMap = {
      BARRACKS: 12000, ARCHERY: 16000, ARCANA: 20000, ARMORY: 20000, CITADEL: 25000, STABLE: 18000
    }
    this.productionCooldown = cooldownMap[targetTypeName] || 15000
    this.productionTimer = 0
    this.progress = 0
    this.indicatorColor = 0xFF0000

    // If this was a Tent (WorkerBuilding), install CombatBuilding update logic
    if (this.produceWorker) {
      this.update = function(delay) {
        Building.prototype.update.call(this, delay)
        this.productionTimer += delay
        this.progress = this.productionTimer / this.productionCooldown
        if (this.productionTimer >= this.productionCooldown) {
          this.produceWarrior()
          this.productionTimer -= this.productionCooldown
          this.progress = 0
        }
      }
      this.produceWorker = null
    }

    // Install the correct produceWarrior for the target type
    const unitMethodMap = {
      BARRACKS: 'addSoldier',
      ARCHERY: 'addArcher',
      ARCANA: 'addMage',
      ARMORY: 'addHeavyInfantry',
      CITADEL: 'addEliteWarrior',
      STABLE: 'addKnight',
    }
    const addMethod = unitMethodMap[targetTypeName]
    this.produceWarrior = async function() {
      if (this.owner) {
        const enemy = this.owner.getEnemies()[0]
        const target = enemy ? enemy.currentNode ?? enemy : this // A campaign may go on without any enemy left
        const spawnLocation = await findBestSpawnLocation(this.x, this.y, target.x, target.y)
        if (spawnLocation) {
          this.owner[addMethod](spawnLocation.x, spawnLocation.y)
        } else {
          console.warn(`No valid spawn location found from ${this.type.name} at (${this.x}, ${this.y})`)
        }
      }
    }
  }

  /**
   * Check affordability, deduct resources and specialize this building in-place.
   * @param {string} targetTypeName - Key in Building.TYPES (e.g. 'BARRACKS')
   * @returns {boolean} True if specialization succeeded
   */
  handleSpecialization(targetTypeName) {
    if (!this.canSpecialize) return false

    const targetType = Building.TYPES[targetTypeName]
    if (!targetType) return false
    if (!this.hasRoomFor(targetType)) {
      gameState.events.emit('action-refused', { reason: 'needsFreeTile', player: this.owner })
      return false
    }

    const costs = targetType.costs
    const canAfford = Object.entries(costs).every(
      ([resource, amount]) => (this.owner.resources[resource] || 0) >= amount
    )
    if (!canAfford) {
      gameState.events.emit('action-refused', { reason: 'cannotAffordSpec', costs, player: this.owner })
      return false
    }

    for (const [resource, amount] of Object.entries(costs)) {
      this.owner.addResource(resource, -amount)
    }

    this.specializeInPlace(targetTypeName)
    gameState.events.emit('building-specialized', { building: this, targetTypeName, player: this.owner })
    return true
  }

  /**
   * Apply an upgrade to the building.
   * @param {Building} building - The building instance.
   */
  async applyUpgrade() {
    const nextLevel = this.level + 1
    const benefits = this.getUpgradeBenefits()
    if (benefits) {
      // Apply benefits
      if (benefits.life) {
        const gameMode = gameState.settings?.gameMode
        if (gameMode === 'one-shot') {
          // In one-shot mode, keep health at 1
          this.maxLife = 1
          this.life = 1
        } else {
          this.maxLife += benefits.life
          this.life += benefits.life
        }
      }
      if (benefits.productionSpeed) {
        this.productionCooldown *= (1 - benefits.productionSpeed / 100)
        // Quarry and Gold Mine: their miners get the same bonus
        if (this.miningSpeed) {
          this.miningSpeed /= (1 - benefits.productionSpeed / 100)
        }
      }
      if (benefits.maxWorkers) {
        this.maxWorkers += benefits.maxWorkers
      }
      if (benefits.sellingPrice) {
        this.sellingPrice += benefits.sellingPrice
      }
      if(benefits.range) {
        if(this.attackRange) {
          this.attackRange += benefits.range
        }
        if(this.visibilityRange) {
          this.visibilityRange += benefits.range
        }
      }
      if(benefits.cooldown) {
        if(this.attackCooldown) {
          this.attackCooldown *= (1 - benefits.cooldown / 100)
        }
      }
      if(benefits.attackDamage) {
        if(this.attackDamage !== undefined) {
          this.attackDamage += benefits.attackDamage
        }
      }

      this.level = nextLevel
      gameState.events.emit('building-upgraded', { building: this, level: this.level, player: this.owner })

      return true
    }
    return false
  }


  /**
   * Handle building upgrade logic.
   */
  async handleBuildingUpgrade() {
    const upgradeCosts = this.getUpgradeCosts()
    if (!upgradeCosts) {
      gameState.events.emit('action-refused', { reason: 'noMoreUpgrades', player: this.owner })
      return
    }

    const canAfford = this.owner.canAffordUpgrade(this)

    if (canAfford) {
      // Deduct costs
      for (const [resource, amount] of Object.entries(upgradeCosts)) {
        this.owner.addResource(resource, -amount)
      }

      // Apply upgrade benefits
      this.applyUpgrade()
    } else {
      gameState.events.emit('action-refused', { reason: 'cannotAffordUpgrade', costs: upgradeCosts, player: this.owner })
    }
  }

  /** Lose some life, less if its owner has better walls. Same parameters as for a unit. */
  takeDamage(damage, attacker) {
    this.life -= damage / this.owner.getBonus('walls')
    this.lastHitBy = attacker
  }

  /** Whether it has just been hit: nobody repairs it in the middle of a fight */
  get isUnderAttack() {
    return getGameTime() - this.lastHitTime < REPAIRS.CALM
  }

  /** The part of its life that a repair gives back in this time (ms): not more than what it has lost */
  getRepairPart(delay) {
    return Math.min(REPAIRS.SPEED * delay / 1000, 1 - this.life / this.maxLife)
  }

  /**
   * Whole units of each resource to pay to give back a part of its life, with what is not paid yet.
   * An entire repair costs a part of the price of the building.
   */
  countRepairUnits(part) {
    return Object.fromEntries(Object.entries(this.type.costs).map(([resource, cost]) =>
      [resource, Math.floor((this.repairDebt[resource] ?? 0) + cost * REPAIRS.PRICE * part + 1e-9)])) // 0.999... is 1
  }

  /** Whether its owner has all these resources */
  canPay(costs) {
    return Object.entries(costs).every(([resource, amount]) => this.owner.resources[resource] >= amount)
  }

  /**
   * Whether a peon can come and repair it: damaged, no longer attacked, and its owner can pay to begin.
   * If there is not enough for the whole repair, it is a partial one.
   */
  canBeRepaired() {
    return this.life > 0 && this.life < this.maxLife && !this.isUnderAttack
      && this.canPay(this.countRepairUnits(this.getRepairPart(TICK_MS)))
  }

  /**
   * Give back some life, paid little by little.
   * @param {number} delay - Time worked (ms)
   * @returns {boolean} False once it is over: repaired, or stopped because a resource is missing
   */
  repair(delay) {
    const part = this.getRepairPart(delay)
    const costs = this.countRepairUnits(part)
    if (!this.canPay(costs)) return false

    for (const [resource, amount] of Object.entries(costs)) {
      this.repairDebt[resource] = (this.repairDebt[resource] ?? 0) + this.type.costs[resource] * REPAIRS.PRICE * part - amount
      if (amount > 0) this.owner.addResource(resource, -amount)
    }
    const life = Math.min(this.maxLife, this.life + this.maxLife * part)
    this.lastLife += life - this.life
    this.life = this.maxLife - life < 1e-6 ? this.maxLife : life
    gameState.events.emit('building-repairing', { building: this })
    return this.life < this.maxLife
  }

  /**
   * Update building state
   * @param {number} delay - Time elapsed since last update (ms)
   */
  update(delay) {
    if (this.life < this.lastLife) this.lastHitTime = getGameTime()
    this.lastLife = this.life

    if(this.life <= 0) {
      // Restore original terrain
      for (const { x, y } of [this, this.extraTile].filter(Boolean)) {
        const tile = gameState.map[x][y]
        tile.type = tile.originalType
        tile.weight = tile.originalWeight
        tile.originalType = undefined
        tile.originalWeight = undefined
        tile.building = undefined
      }

      gameState.events.emit('building-destroyed', { building: this, owner: this.owner })

      updateMapInWorker()

      return
    }
  }

  static create(buildingType, x, y, color, owner) {
    const tile = gameState.map[x][y]

    // Save original terrain
    tile.originalType = tile.type
    tile.originalWeight = tile.weight

    let building
    switch (buildingType) {
        case Building.TYPES.LUMBERJACK:
            building = new Lumberjack(x, y, color, owner)
            break
        case Building.TYPES.TENT:
            building = new Tent(x, y, color, owner)
            break
        case Building.TYPES.QUARRY:
          building = new Quarry(x, y, color, owner)
          break
        case Building.TYPES.WELL:
          building = new Well(x, y, color, owner)
          break
        case Building.TYPES.GOLD_MINE:
          building = new GoldMine(x, y, color, owner)
          break
        case Building.TYPES.MARKET:
          building = new Market(x, y, color, owner)
          break
        case Building.TYPES.ARCANA:
          building = new Arcana(x, y, color, owner)
          break
        case Building.TYPES.ARCHERY:
          building = new Archery(x, y, color, owner)
          break
        case Building.TYPES.BARRACKS:
          building = new Barracks(x, y, color, owner)
          break
        case Building.TYPES.ARMORY:
          building = new Armory(x, y, color, owner)
          break
        case Building.TYPES.CITADEL:
          building = new Citadel(x, y, color, owner)
          break
        case Building.TYPES.STABLE:
          building = new Stable(x, y, color, owner)
          break
        case Building.TYPES.TOWER:
          building = new Tower(x, y, color, owner)
          break
        case Building.TYPES.UNIVERSITY:
          building = new University(x, y, color, owner)
          break
    }

    gameState.map[x][y].type = building.type
    gameState.map[x][y].building = building
    updateMapInWorker()

    building.name = building.type.name

    return building
  }

  /**
   * Shoot at the nearest enemy each time the cooldown is over (towers, and the starting Tent)
   * @param {number} delay - Time elapsed since last update (ms)
   */
  shoot(delay) {
    this.attackTimer += delay
    if (this.attackTimer < this.attackCooldown) return

    const enemy = this.findNearestEnemy()
    if (enemy) {
      this.attackTimer -= this.attackCooldown
      this.fireProjectile(enemy)
    } else {
      this.attackTimer = this.attackCooldown // Ready for the next one
    }
  }

  /**
   * Find the nearest visible enemy within attack range.
   * @returns {Object|null} The closest enemy unit or building, or null if none in range
   */
  findNearestEnemy() {
    const SPRITE_SIZE = getTileSize()
    const centerX = this.x * SPRITE_SIZE + SPRITE_SIZE / 2
    const centerY = this.y * SPRITE_SIZE + SPRITE_SIZE / 2

    const enemies = this.owner.getVisibleEnemies()
    let nearest = null
    let nearestDist = Infinity

    for (const enemy of enemies) {
      if (enemy.life <= 0) continue

      const enemyX = enemy.currentNode
        ? enemy.x + SPRITE_SIZE / 2
        : enemy.x * SPRITE_SIZE + SPRITE_SIZE / 2
      const enemyY = enemy.currentNode
        ? enemy.y + SPRITE_SIZE / 2
        : enemy.y * SPRITE_SIZE + SPRITE_SIZE / 2

      const dx = enemyX - centerX
      const dy = enemyY - centerY
      const dist = Math.sqrt(dx * dx + dy * dy)

      if (dist <= this.attackRange && dist < nearestDist) {
        nearestDist = dist
        nearest = enemy
      }
    }

    return nearest
  }

  /**
   * Create and launch an arrow, or what its type fires, toward the given target.
   * @param {Object} target - Enemy unit or building to attack
   */
  fireProjectile(target) {
    const SPRITE_SIZE = getTileSize()
    const centerX = this.x * SPRITE_SIZE + SPRITE_SIZE / 2
    const centerY = this.y * SPRITE_SIZE + SPRITE_SIZE / 2
    const ProjectileType = this.type.ProjectileType ?? Projectile
    new ProjectileType(centerX, centerY, target, this.attackDamage * this.owner.getBonus('projectiles'), this.owner)
  }
}

/**
 * Building that produces worker units
 */
class WorkerBuilding extends Building {
  constructor(x, y, color, owner) {
    super(x, y, color, owner)
    this.type = 'WORKER_BUILDING'
    this.lastWorkerConversionTime = 0

    this.maxWorkers = 0
    this.assignedWorkers = []

    // Production timer for converting workers
    this.productionTimer = 0
    this.productionCooldown = 1000 // Small delay to convert a worker
    this.convertingWorker = null
    this.searchingWorker = false // Whether the paths of possible workers are being searched

    this.isImprovingLoad = false // Whether it is looking for a way to carry more of its resource
    this.loadTimer = 0 // Time already spent on it (ms)
  }

  /**
   * Pay to look for a way to carry more of its resource: all the workers of its player who gather it will,
   * not only its own. What is found is kept even if it is destroyed, but not the search in progress.
   * @returns {boolean} False if it is not possible
   */
  startLoadImprovement() {
    const { gathers } = this.type
    if (!this.owner.canImproveLoad(gathers)) return false
    const costs = LOADS.COSTS[gathers]
    if (!this.canPay(costs)) {
      gameState.events.emit('action-refused', { reason: 'cannotAffordResearch', costs, player: this.owner })
      return false
    }
    for (const [resource, amount] of Object.entries(costs)) this.owner.addResource(resource, -amount)

    this.isImprovingLoad = true
    this.loadTimer = 0
    this.showProgressIndicator = this.owner === gameState.humanPlayer
    gameState.events.emit('load-improvement-started', { building: this, resource: gathers, player: this.owner })
    return true
  }

  /** Advance the search in progress. Its workers go on gathering in the meantime. */
  improveLoad(delay) {
    this.loadTimer += delay
    this.progress = this.loadTimer / LOADS.DURATION
    if (this.loadTimer < LOADS.DURATION) return

    const { gathers } = this.type
    this.owner.loads[gathers] = LOADS.IMPROVED
    this.isImprovingLoad = false
    this.progress = 0
    this.showProgressIndicator = false
    gameState.events.emit('load-improved', { building: this, resource: gathers, player: this.owner })
  }

  /**
   * Update building state, and free the workers when it is destroyed
   * @param {number} delay - Time elapsed since last update (ms)
   */
  update(delay) {
    super.update(delay)
    if (this.life > 0) {
      if (this.isImprovingLoad) this.improveLoad(delay)
      return
    }

    this.assignedWorkers.filter(worker => worker.life > 0).forEach(worker => this.owner.releaseWorker(worker))
    this.assignedWorkers = []
    this.convertingWorker = null
  }

  /**
   * Find a nearby regular worker to convert
   */
  async findWorkerToConvert() {
    if (!this.owner || this.searchingWorker) return

    const regularWorker = this.assignedWorkers.find(unit => unit instanceof Peon)
    if (regularWorker) {
      if (distance(regularWorker.currentNode, this) < 2) {
        this.convertingWorker = regularWorker
      } else {
        this.convertingWorker = null
        this.productionTimer = 0
      }
      return
    }

    // Get all the owner's regular workers, and sort by geometric distance for initial filtering
    const regularWorkers = this.owner.getUnits()
      .filter(unit => unit instanceof Peon && unit.task !== 'assigned')
      .map(worker => ({ worker, dist: distance(worker.currentNode, this) }))
      .sort((a, b) => a.dist - b.dist)
      .slice(0, 5) // Consider only the 5 closest peons for pathfinding
      .map(item => item.worker)
    if (regularWorkers.length === 0) return

    // One search at a time: otherwise, a second one could call another worker for the same job
    this.searchingWorker = true
    const paths = await Promise.all(regularWorkers.map(worker =>
      searchPath(worker.currentNode.x, worker.currentNode.y, this.x, this.y)
    ))
    this.searchingWorker = false
    if (this.life <= 0) return

    // Find the closest worker, still free
    let closestWorker = null
    let closestDistance = Infinity
    let shortestPath = null

    regularWorkers.forEach((worker, index) => {
      const path = paths[index]
      if (path?.length < closestDistance && worker.task !== 'assigned' && worker.life > 0) {
        closestDistance = path.length
        shortestPath = path
        closestWorker = worker
      }
    })

    if (closestWorker) {
      // Move the worker to the building
      closestWorker.assignPath(shortestPath)
      this.assignedWorkers.push(closestWorker)
    }
  }
}

/**
 * Building that produces combat units
 */
class CombatBuilding extends Building {
  constructor(x, y, color, owner) {
    super(x, y, color, owner)
    this.type = 'COMBAT_BUILDING'
    this.productionCooldown = 15000 // 15 seconds by default for combat units
    this.indicatorColor = 0xFF0000 // Red color for combat production
    this.showProgressIndicator = owner === gameState.humanPlayer
  }

  /**
   * Update building state and produce combat units
   * @param {number} delay - Time elapsed since last update (ms)
   */
  update(delay) {
    super.update(delay)
    
    // Update production timer
    this.productionTimer += delay

    // Update progress for indicator
    this.progress = this.productionTimer / this.productionCooldown

    // Check if it's time to produce a combat unit
    if (this.productionTimer >= this.productionCooldown) {
      this.produceWarrior()
      this.productionTimer -= this.productionCooldown
      this.progress = 0 // Reset progress after producing
    }
  }
  
  /**
   * Produce a combat unit (to be overridden by specific combat buildings)
   */
  produceWarrior() {
    // This method will be overridden by Barracks, Armory, Citadel
  }
}

/**
 * Tent is a specialized worker building (the player's base)
 */
class Tent extends WorkerBuilding {
  constructor(x, y, color, owner) {
    super(x, y, color, owner)
    this.type = Building.TYPES.TENT
    this.life = 200
    this.maxLife = 200
    applyGameModeModifiers(this)
    this.productionCooldown = 10000 // 10 seconds
    this.indicatorColor = 0x00FF00 // Green color
    this.showProgressIndicator = owner === gameState.humanPlayer
  }

  /**
   * Make it the Tent a player starts with: it cannot specialize, and it defends itself.
   * Without this, whoever loses the first fight between peon soldiers never recovers.
   */
  becomeStartingTent() {
    this.isInitialTent = true
    this.attackRange = 5 * getTileSize()
    this.attackDamage = 3
    this.attackCooldown = 1000
    this.attackTimer = 0
  }

  /**
   * Update building and produce workers
   * @param {number} delay - Time elapsed since last update (ms)
   */
  update(delay) {
    super.update(delay)

    if (this.isInitialTent) this.shoot(delay)

    // Campaign restrictions: check production limits for the human player
    let campaignLocked = false
    if (this.owner === gameState.humanPlayer) {
      if (!gameState.campaignTentProductionEnabled) {
        campaignLocked = true
      } else {
        const workerCount = this.owner.units.filter(u => u.isWorker).length
        if (gameState.campaignMaxPeons !== null && workerCount >= gameState.campaignMaxPeons) {
          campaignLocked = true
        }
        if (!campaignLocked && gameState.campaignPeonsMatchBuilding) {
          const keys = Array.isArray(gameState.campaignPeonsMatchBuilding)
            ? gameState.campaignPeonsMatchBuilding
            : [gameState.campaignPeonsMatchBuilding]
          const buildingCapacity = this.owner.getBuildings()
            .filter(b => keys.includes(b.type?.key))
            .reduce((sum, b) => sum + (b.maxWorkers || 1), 0)
          if (workerCount >= buildingCapacity) campaignLocked = true
        }
      }
    }

    // When locked, freeze the timer and hide the indicator
    if (campaignLocked) {
      this.productionTimer = 0
      this.progress = 0
      this.showProgressIndicator = false
      return
    }
    this.showProgressIndicator = this.owner === gameState.humanPlayer

    // Update production timer
    this.productionTimer += delay * this.owner.peonProductionSpeed

    // Update progress for indicator
    this.progress = this.productionTimer / this.productionCooldown

    // Check if it's time to produce a worker
    if (this.productionTimer >= this.productionCooldown) {
      this.produceWorker()
      this.productionTimer -= this.productionCooldown
      this.progress = 0 // Reset progress after producing
    }
  }

  /**
   * Produce a worker unit
   */
  async produceWorker() {
    if (this.owner) {
      const enemies = this.owner.getEnemies()
      const enemyRef = enemies[0]
      const target = enemyRef ? (enemyRef.currentNode ?? enemyRef) : this
      const spawnLocation = await findBestSpawnLocation(this.x, this.y, target.x, target.y)
      if (spawnLocation) {
        this.owner.addWorker(spawnLocation.x, spawnLocation.y)
      } else {
        console.warn(`No valid spawn location found for worker from ${this.type.name} at (${this.x}, ${this.y})`)
      }
    }
  }
}

/**
 * Lumberjack building for wood harvesting
 * Converts regular idle workers to specialized lumberjack workers.
 * Gives each worker a tree of its own in the vicinity, and a free tile beside it.
 * Processes harvested wood and transfers it to the player's resources.
 */
class Lumberjack extends WorkerBuilding {
    constructor(x, y, color, owner) {
        super(x, y, color, owner)
        this.type = Building.TYPES.LUMBERJACK
        this.life = 150
        this.maxLife = 150
        applyGameModeModifiers(this)

        this.maxWorkers = 1

        this.treeSearchRadius = 10 // Search within 10 tiles radius
    }

    /**
     * Update building state and convert workers
     */
    update(delay) {
        super.update(delay)

        this.assignedWorkers = this.assignedWorkers.filter(unit => unit.life > 0)

        // If we're not at max capacity and not already converting
        if (this.assignedWorkers.filter(unit => unit instanceof LumberjackWorker).length < this.maxWorkers && !this.convertingWorker) {
            // Look for nearby workers to convert
            this.findWorkerToConvert()
        }

        // If we're converting a worker
        if (this.convertingWorker) {
            this.productionTimer += delay

            // Check if conversion is complete
            if (this.productionTimer >= this.productionCooldown) {
                this.completeWorkerConversion()
                this.productionTimer = 0
                this.convertingWorker = null
            }
        }
    }

    /**
     * Find where a worker can cut wood: the nearest tree on foot from here that no other worker
     * of the player cuts, and the free tile beside it to stand on.
     * If there is none, it shares a tree, from a tile of its own. It only stands on this building
     * when trees enclose it, and only crosses water or buildings when no tree is left on this side.
     * @returns {{tree: {x: number, y: number}, tile: {x: number, y: number}}|null}
     */
    findWorkplace() {
        const { maxWeight } = getMapDimensions()
        const key = ({ x, y }) => `${x},${y}`
        const taken = this.owner.getUnits().map(unit => unit.workplace).filter(Boolean)
        const takenTrees = new Set(taken.filter(({ tree }) => tree).map(({ tree }) => key(tree)))
        const takenTiles = new Set(taken.map(({ tile }) => key(tile)))

        const treesBeside = (tile) => neighborsOf(tile).filter(({ x, y }) => isHarvestable(gameState.map[x]?.[y]))
        const isTreeFree = (tree) => !takenTrees.has(key(tree))

        const treesHere = treesBeside(this)
        const treeFromHere = treesHere.find(isTreeFree) ?? treesHere[0]
        let sharedWorkplace = null

        // Visit the tiles around, the nearest first
        const costs = new Map([[key(this), 0]])
        const toVisit = [{ x: this.x, y: this.y, cost: 0 }]
        while (toVisit.length > 0) {
            const nearest = toVisit.reduce((a, b) => b.cost < a.cost ? b : a)
            toVisit.splice(toVisit.indexOf(nearest), 1)
            const { x, y, cost } = nearest
            if (cost > costs.get(key(nearest))) continue // Visited by a shorter way

            // From now on, there is something to cross
            if (cost >= TERRAIN_TYPES.TREE.weight && (sharedWorkplace || treeFromHere)) break

            if (isFreeTile(gameState.map[x][y]) && !takenTiles.has(key(nearest))) {
                const trees = treesBeside(nearest)
                const tree = trees.find(isTreeFree)
                if (tree) return { tree, tile: { x, y } }
                if (trees.length > 0) sharedWorkplace ??= { tree: trees[0], tile: { x, y } }
            }

            for (const next of neighborsOf(nearest)) {
                const weight = gameState.map[next.x]?.[next.y]?.weight ?? maxWeight
                if (weight >= maxWeight || distance(next, this) > this.treeSearchRadius) continue
                next.cost = cost + weight
                if (next.cost >= (costs.get(key(next)) ?? Infinity)) continue
                costs.set(key(next), next.cost)
                toVisit.push(next)
            }
        }

        return sharedWorkplace ?? (treeFromHere ? { tree: treeFromHere, tile: { x: this.x, y: this.y } } : null)
    }

    /**
     * Complete worker conversion
     */
    completeWorkerConversion() {
        if (!this.convertingWorker || !this.owner) return

        // Create a lumberjack's worker
        const lumberjackWorker = this.owner.addLumberjackWorker(
            this.convertingWorker.currentNode.x,
            this.convertingWorker.currentNode.y,
            this
        )
        lumberjackWorker.takePlaceOf(this.convertingWorker)

        // Remove the regular worker
        const assignedWorkerIndex = this.assignedWorkers.indexOf(this.convertingWorker)
        if (assignedWorkerIndex > -1) {
            this.assignedWorkers.splice(assignedWorkerIndex, 1)
        }
        const workerIndex = this.owner.units.indexOf(this.convertingWorker)
        if (workerIndex > -1) {
            this.owner.units.splice(workerIndex, 1)
        }
    }
}

/**
 * Quarry building for stone extraction
 * Converts regular idle workers to specialized quarry miners
 * Identifies mineable rocks in the vicinity and assigns workers to them
 */
class Quarry extends WorkerBuilding {
  constructor(x, y, color, owner) {
      super(x, y, color, owner)
      this.type = Building.TYPES.QUARRY
      this.life = 150
      this.maxLife = 150
      applyGameModeModifiers(this)

      this.maxWorkers = 1
      this.miningSpeed = 1 // Multiplies the mining rate of its miners, grows with upgrades
  }

  /**
   * Update building state and convert workers
   */
  update(delay) {
      super.update(delay)

      this.assignedWorkers = this.assignedWorkers.filter(unit => unit.life > 0)

      // If we're not at max capacity and not already converting
      if (this.assignedWorkers.filter(unit => unit instanceof QuarryMiner).length < this.maxWorkers && !this.convertingWorker) {
          // Look for nearby workers to convert
          this.findWorkerToConvert()
      }

      // If we're converting a worker
      if (this.convertingWorker) {
          this.productionTimer += delay
          
          // Check if conversion is complete
          if (this.productionTimer >= this.productionCooldown) {
              this.completeWorkerConversion()
              this.productionTimer = 0
              this.convertingWorker = null
          }
      }
  }

  /**
   * Complete worker conversion
   */
  completeWorkerConversion() {
      if (!this.convertingWorker || !this.owner) return

      // Create a quarry miner
      const quarryMiner = this.owner.addQuarryMiner(
          this.convertingWorker.currentNode.x,
          this.convertingWorker.currentNode.y,
          this
      )
      quarryMiner.takePlaceOf(this.convertingWorker)

      // Remove the regular worker
      const assignedWorkerIndex = this.assignedWorkers.indexOf(this.convertingWorker)
      if (assignedWorkerIndex > -1) {
          this.assignedWorkers.splice(assignedWorkerIndex, 1)
      }
      const workerIndex = this.owner.units.indexOf(this.convertingWorker)
      if (workerIndex > -1) {
          this.owner.units.splice(workerIndex, 1)
      }
  }
}

/**
 * Well building for water collection
 * Converts regular idle workers to specialized water carriers
 * Identifies water sources in the vicinity and assigns workers to them
 */
class Well extends WorkerBuilding {
  constructor(x, y, color, owner) {
    super(x, y, color, owner)
    this.type = Building.TYPES.WELL
    this.life = 150
    this.maxLife = 150
    applyGameModeModifiers(this)

    this.maxWorkers = 1
  }

  /**
   * Update building state and convert workers
   */
  update(delay) {
    super.update(delay)

    this.assignedWorkers = this.assignedWorkers.filter(unit => unit.life > 0)

    // If we're not at max capacity and not already converting
    if (this.assignedWorkers.filter(unit => unit instanceof WaterCarrier).length < this.maxWorkers && !this.convertingWorker) {
      // Look for nearby workers to convert
      this.findWorkerToConvert()
    }

    // If we're converting a worker
    if (this.convertingWorker) {
      this.productionTimer += delay
      
      // Check if conversion is complete
      if (this.productionTimer >= this.productionCooldown) {
        this.completeWorkerConversion()
        this.productionTimer = 0
        this.convertingWorker = null
      }
    }
  }

  /**
   * Complete worker conversion
   */
  completeWorkerConversion() {
    if (!this.convertingWorker || !this.owner) return

    // Create a water carrier
    const waterCarrier = this.owner.addWaterCarrier(
      this.convertingWorker.currentNode.x,
      this.convertingWorker.currentNode.y,
      this
    )
    waterCarrier.takePlaceOf(this.convertingWorker)

    // Remove the regular worker
    const assignedWorkerIndex = this.assignedWorkers.indexOf(this.convertingWorker)
    if (assignedWorkerIndex > -1) {
      this.assignedWorkers.splice(assignedWorkerIndex, 1)
    }
    const workerIndex = this.owner.units.indexOf(this.convertingWorker)
    if (workerIndex > -1) {
      this.owner.units.splice(workerIndex, 1)
    }
  }
}

/**
 * Gold mine building for gold extraction
 * Converts regular idle workers to specialized gold miners
 * Identifies gold deposits in the vicinity and assigns workers to them
 */
class GoldMine extends WorkerBuilding {
  constructor(x, y, color, owner) {
    super(x, y, color, owner)
    this.type = Building.TYPES.GOLD_MINE
    this.life = 150
    this.maxLife = 150
    applyGameModeModifiers(this)

    this.maxWorkers = 1
    this.miningSpeed = 1 // Multiplies the mining rate of its miners, grows with upgrades
  }

  /**
   * Update building state and convert workers
   */
  update(delay) {
    super.update(delay)

    this.assignedWorkers = this.assignedWorkers.filter(unit => unit.life > 0)

    // If we're not at max capacity and not already converting
    if (this.assignedWorkers.filter(unit => unit instanceof GoldMiner).length < this.maxWorkers && !this.convertingWorker) {
      // Look for nearby workers to convert
      this.findWorkerToConvert()
    }

    // If we're converting a worker
    if (this.convertingWorker) {
      this.productionTimer += delay
      
      // Check if conversion is complete
      if (this.productionTimer >= this.productionCooldown) {
        this.completeWorkerConversion()
        this.productionTimer = 0
        this.convertingWorker = null
      }
    }
  }

  /**
   * Complete worker conversion
   */
  completeWorkerConversion() {
    if (!this.convertingWorker || !this.owner) return

    // Create a gold miner
    const goldMiner = this.owner.addGoldMiner(
      this.convertingWorker.currentNode.x,
      this.convertingWorker.currentNode.y,
      this
    )
    goldMiner.takePlaceOf(this.convertingWorker)

    // Remove the regular worker
    const assignedWorkerIndex = this.assignedWorkers.indexOf(this.convertingWorker)
    if (assignedWorkerIndex > -1) {
      this.assignedWorkers.splice(assignedWorkerIndex, 1)
    }
    const workerIndex = this.owner.units.indexOf(this.convertingWorker)
    if (workerIndex > -1) {
      this.owner.units.splice(workerIndex, 1)
    }
  }
}

/**
 * Barracks building for training soldiers
 */
class Barracks extends CombatBuilding {
  constructor(x, y, color, owner) {
    super(x, y, color, owner)
    this.type = Building.TYPES.BARRACKS
    this.life = 50
    this.maxLife = 50
    applyGameModeModifiers(this)
    this.productionCooldown = 12000 // 12 seconds to train a soldier
  }

  /**
   * Produce a soldier unit
   */
  async produceWarrior() {
    if (this.owner) {
      const enemy = this.owner.getEnemies()[0]
      const target = enemy ? enemy.currentNode ?? enemy : this // A campaign may go on without any enemy left
      const spawnLocation = await findBestSpawnLocation(this.x, this.y, target.x, target.y)
      if (spawnLocation) {
        this.owner.addSoldier(spawnLocation.x, spawnLocation.y)
      } else {
        console.warn(`No valid spawn location found for soldier from ${this.type.name} at (${this.x}, ${this.y})`)
      }
    }
  }
}

/**
 * Arcana building (magic school) for training mages
 */
class Arcana extends CombatBuilding {
  constructor(x, y, color, owner) {
    super(x, y, color, owner)
    this.type = Building.TYPES.ARCANA
    this.life = 120
    this.maxLife = 120
    applyGameModeModifiers(this)
    this.productionCooldown = 20000 // 20 seconds to train a mage
  }

  /**
   * Produce a mage unit
   */
  async produceWarrior() {
    if (this.owner) {
      const enemy = this.owner.getEnemies()[0]
      const target = enemy ? enemy.currentNode ?? enemy : this // A campaign may go on without any enemy left
      const spawnLocation = await findBestSpawnLocation(this.x, this.y, target.x, target.y)
      if (spawnLocation) {
        this.owner.addMage(spawnLocation.x, spawnLocation.y)
      } else {
        console.warn(`No valid spawn location found for mage from ${this.type.name} at (${this.x}, ${this.y})`)
      }
    }
  }
}

/**
 * Archery building for training archers
 */
class Archery extends CombatBuilding {
  constructor(x, y, color, owner) {
    super(x, y, color, owner)
    this.type = Building.TYPES.ARCHERY
    this.life = 100
    this.maxLife = 100
    applyGameModeModifiers(this)
    this.productionCooldown = 16000 // 16 seconds to train an archer
  }

  /**
   * Produce an archer unit
   */
  async produceWarrior() {
    if (this.owner) {
      const enemy = this.owner.getEnemies()[0]
      const target = enemy ? enemy.currentNode ?? enemy : this // A campaign may go on without any enemy left
      const spawnLocation = await findBestSpawnLocation(this.x, this.y, target.x, target.y)
      if (spawnLocation) {
        this.owner.addArcher(spawnLocation.x, spawnLocation.y)
      } else {
        console.warn(`No valid spawn location found for archer from ${this.type.name} at (${this.x}, ${this.y})`)
      }
    }
  }
}

/**
 * Armory building for training heavy infantry
 */
class Armory extends CombatBuilding {
  constructor(x, y, color, owner) {
    super(x, y, color, owner)
    this.type = Building.TYPES.ARMORY
    this.life = 150
    this.maxLife = 150
    applyGameModeModifiers(this)
    this.productionCooldown = 20000 // 20 seconds to train heavy infantry
  }

  /**
   * Produce a heavy infantry unit
   */
  async produceWarrior() {
    if (this.owner) {
      const enemy = this.owner.getEnemies()[0]
      const target = enemy ? enemy.currentNode ?? enemy : this // A campaign may go on without any enemy left
      const spawnLocation = await findBestSpawnLocation(this.x, this.y, target.x, target.y)
      if (spawnLocation) {
        this.owner.addHeavyInfantry(spawnLocation.x, spawnLocation.y)
      } else {
        console.warn(`No valid spawn location found for heavy infantry from ${this.type.name} at (${this.x}, ${this.y})`)
      }
    }
  }
}

/**
 * Citadel building for training elite warriors
 */
class Citadel extends CombatBuilding {
  constructor(x, y, color, owner) {
    super(x, y, color, owner)
    this.type = Building.TYPES.CITADEL
    this.life = 250
    this.maxLife = 250
    applyGameModeModifiers(this)
    this.productionCooldown = 25000 // 25 seconds to train an elite warrior
  }

  /**
   * Produce an elite warrior unit
   */
  async produceWarrior() {
    if (this.owner) {
      const enemy = this.owner.getEnemies()[0]
      const target = enemy ? enemy.currentNode ?? enemy : this // A campaign may go on without any enemy left
      const spawnLocation = await findBestSpawnLocation(this.x, this.y, target.x, target.y)
      if (spawnLocation) {
        this.owner.addEliteWarrior(spawnLocation.x, spawnLocation.y)
      } else {
        console.warn(`No valid spawn location found for elite warrior from ${this.type.name} at (${this.x}, ${this.y})`)
      }
    }
  }
}

/**
 * Stable for training knights. It takes two tiles.
 */
class Stable extends CombatBuilding {
  constructor(x, y, color, owner) {
    super(x, y, color, owner)
    this.type = Building.TYPES.STABLE
    this.life = 120
    this.maxLife = 120
    applyGameModeModifiers(this)
    this.productionCooldown = 18000 // 18 seconds to train a knight
    this.takeExtraTile()
  }

  /**
   * Produce a knight
   */
  async produceWarrior() {
    if (this.owner) {
      const enemy = this.owner.getEnemies()[0]
      const target = enemy ? enemy.currentNode ?? enemy : this // A campaign may go on without any enemy left
      const spawnLocation = await findBestSpawnLocation(this.x, this.y, target.x, target.y)
      if (spawnLocation) {
        this.owner.addKnight(spawnLocation.x, spawnLocation.y)
      } else {
        console.warn(`No valid spawn location found for knight from ${this.type.name} at (${this.x}, ${this.y})`)
      }
    }
  }
}

/**
 * Market building for selling resources
 */
class Market extends Building {
  constructor(x, y, color, owner) {
    super(x, y, color, owner)
    this.type = Building.TYPES.MARKET
    this.life = 100
    this.maxLife = 100
    applyGameModeModifiers(this)
    this.productionCooldown = 15000 // At most one sale and one purchase every 15 seconds
    this.indicatorColor = 0xFFA500 // Orange color for market
    this.sellingResource = 'wood' // Null to sell nothing
    this.buyingResource = null // Same, to buy
    this.sellingTimer = 0
    this.buyingTimer = 0
    this.sellingPrice = 1 // Default price per unit
    this.showProgressIndicator = owner === gameState.humanPlayer
  }

  /**
   * Update building state, sell and buy resources
   * @param {number} delay - Time elapsed since last update (ms)
   */
  update(delay) {
    super.update(delay)

    // In this order, to use the money at once
    this.sellingTimer = this.advanceTimer(this.sellingTimer, delay, this.sellingResource, () => this.sellResources())
    this.buyingTimer = this.advanceTimer(this.buyingTimer, delay, this.buyingResource, () => this.buyResources())

    // Update progress for indicator
    this.progress = (this.sellingResource ? this.sellingTimer : this.buyingTimer) / this.productionCooldown
  }

  /**
   * Advance the timer of the sales or of the purchases. Once full, it stays full until the trade is possible.
   * @param {number} timer
   * @param {number} delay - Time elapsed since last update (ms)
   * @param {string|null} resource - Resource sold or bought, null for none
   * @param {Function} trade - Returns true if the trade has been made
   * @returns {number} The new value of the timer
   */
  advanceTimer(timer, delay, resource, trade) {
    if (!resource) return 0
    timer += delay
    if (timer < this.productionCooldown) return timer
    return trade() ? timer - this.productionCooldown : this.productionCooldown
  }

  getValidSellingResources() {
    return ['wood', 'water', 'stone', 'gold']
  }

  /**
   * Set the resource to be sold by the market.
   * @param {string|null} resourceType - The type of resource to sell ('wood', 'water', 'stone', 'gold'), null for none.
   */
  setSellingResource(resourceType) {
    const validResources = this.getValidSellingResources()
    if (resourceType === null || validResources.includes(resourceType)) {
      this.sellingResource = resourceType
      if (this.buyingResource === resourceType) this.buyingResource = null // Buying it back would only lose money
      gameState.events.emit('selling-resource-changed', { building: this })
      // // Adjust selling price based on resource type (example logic, can be refined)
      // switch (resourceType) {
      //   case 'wood':
      //     this.sellingPrice = 5
      //     break
      //   case 'water':
      //     this.sellingPrice = 7
      //     break
      //   case 'stone':
      //     this.sellingPrice = 6
      //     break
      //   case 'gold':
      //     this.sellingPrice = 10
      //     break
      //   default:
      //     this.sellingPrice = 5
      // }
    } else {
      console.warn(`Invalid resource type for Market: ${resourceType}`)
    }
  }

  /**
   * Sell resources to gain money
   * @returns {boolean} False if there is nothing left to sell
   */
  sellResources() {
    const resourceAmount = 1 // Sell 1 unit of resource at a time
    if (!(this.owner?.resources[this.sellingResource] >= resourceAmount)) return false
    this.owner.addResource(this.sellingResource, -resourceAmount)
    const moneyEarned = this.sellingPrice * resourceAmount | 0
    gameState.events.emit('money-earned', { amount: moneyEarned, player: this.owner })
    this.owner.addResource('money', moneyEarned)
    return true
  }

  /**
   * Set the resource to be bought by the market.
   * @param {string|null} resourceType - The type of resource to buy ('wood', 'water', 'stone', 'gold'), null for none.
   */
  setBuyingResource(resourceType) {
    if (resourceType !== null && !this.type.buyingPrices[resourceType]) {
      console.warn(`Invalid resource type for Market: ${resourceType}`)
      return
    }
    this.buyingResource = resourceType
    if (this.sellingResource === resourceType) this.sellingResource = null
    gameState.events.emit('buying-resource-changed', { building: this })
  }

  /**
   * Buy one unit of a resource
   * @returns {boolean} False without enough money
   */
  buyResources() {
    const price = this.type.buyingPrices[this.buyingResource]
    if (!(this.owner?.resources.money >= price)) return false
    this.owner.addResource(this.buyingResource, 1, false)
    this.owner.addResource('money', -price) // Last: the goals of the campaign are checked when something is spent
    return true
  }
}

/**
 * University: researches what improves the whole side of its player, one topic at a time.
 * What is found is kept even if it is destroyed, but not the research in progress.
 */
class University extends Building {
  constructor(x, y, color, owner) {
    super(x, y, color, owner)
    this.type = Building.TYPES.UNIVERSITY
    this.life = 150
    this.maxLife = 150
    applyGameModeModifiers(this)
    this.indicatorColor = 0x4FA3FF // Blue
    this.research = null // Topic in progress, key of RESEARCH.TOPICS
    this.productionTimer = 0
  }

  /**
   * What it can research now. Not what another University of its player is already researching.
   * @returns {{topic: string, level: number, costs: object}[]} Level it gives, and its price
   */
  getResearchChoices() {
    if (this.research) return []
    const inProgress = this.owner.getBuildings().filter(({ life }) => life > 0).map(({ research }) => research)
    return Object.keys(RESEARCH.TOPICS)
      .map(topic => ({ topic, level: this.owner.research[topic] + 1, costs: this.getResearchCosts(topic) }))
      .filter(({ topic, level }) => level <= RESEARCH.MAX_LEVEL && !inProgress.includes(topic))
  }

  /** Price of the next level of a topic */
  getResearchCosts(topic) {
    const level = this.owner.research[topic] + 1
    return Object.fromEntries(Object.entries(RESEARCH.TOPICS[topic]).map(([resource, cost]) => [resource, cost * level]))
  }

  /**
   * Pay for a research and start it
   * @returns {boolean} False if it is not possible
   */
  startResearch(topic) {
    const choice = this.getResearchChoices().find(choice => choice.topic === topic)
    if (!choice) return false
    const { level, costs } = choice
    if (!this.canPay(costs)) {
      gameState.events.emit('action-refused', { reason: 'cannotAffordResearch', costs, player: this.owner })
      return false
    }
    for (const [resource, amount] of Object.entries(costs)) this.owner.addResource(resource, -amount)

    this.research = topic
    this.productionTimer = 0
    this.productionCooldown = RESEARCH.DURATION * level
    this.showProgressIndicator = this.owner === gameState.humanPlayer
    gameState.events.emit('research-started', { building: this, topic, level, player: this.owner })
    return true
  }

  /**
   * Advance the research in progress
   * @param {number} delay - Time elapsed since last update (ms)
   */
  update(delay) {
    super.update(delay)
    if (this.life <= 0 || !this.research) return

    this.productionTimer += delay
    this.progress = this.productionTimer / this.productionCooldown
    if (this.productionTimer < this.productionCooldown) return

    const topic = this.research
    const level = ++this.owner.research[topic]
    this.research = null
    this.progress = 0
    this.showProgressIndicator = false
    gameState.events.emit('research-finished', { building: this, topic, level, player: this.owner })
  }
}

/**
 * Tower building for defense
 * Automatically attacks enemies within range (to be implemented)
 */
class Tower extends Building {
  constructor(x, y, color, owner) {
    super(x, y, color, owner)
    this.type = Building.TYPES.TOWER
    this.life = 200
    this.maxLife = 200
    applyGameModeModifiers(this)
    this.attackRange = this.type.attackRangeTiles * getTileSize() // Attack range in pixels
    this.visibilityRange = this.attackRange + 2 * getTileSize()
    this.attackDamage = 5 // Base attack damage
    this.attackCooldown = 2000 // 2 seconds between attacks
    this.attackTimer = 0
  }

  /** Base Tower can only be specialized; specialized towers use the normal upgrade path */
  getUpgradeCosts() {
    if (this.type.BRANCHES) return null // unspecialized: branch selection only
    return super.getUpgradeCosts()
  }

  /** Returns branch specialization options, or null if already specialized */
  getBranchChoices() {
    return this.type.BRANCHES || null
  }

  /**
   * Check affordability, deduct resources and specialize this tower.
   * @param {Object} branchInfo - One entry from TOWER.BRANCHES
   * @returns {boolean} True if the specialization succeeded
   */
  handleBranchUpgrade(branchInfo) {
    const costs = branchInfo.costs
    const canAfford = Object.entries(costs).every(
      ([resource, amount]) => (this.owner.resources[resource] || 0) >= amount
    )

    if (!canAfford) {
      gameState.events.emit('action-refused', { reason: 'cannotAffordSpec', costs, player: this.owner })
      return false
    }

    for (const [resource, amount] of Object.entries(costs)) {
      this.owner.addResource(resource, -amount)
    }

    this.specialize(branchInfo)
    return true
  }

  /**
   * Morph this Tower instance into a specialized branch in-place.
   * @param {Object} branchInfo - One entry from TOWER.BRANCHES
   */
  specialize(branchInfo) {
    const branchType = Building.TYPES[branchInfo.typeName]
    if (!branchType) return

    const stats = branchInfo.initialStats
    const SPRITE_SIZE = getTileSize()

    this.type = branchType
    this.maxLife = stats.life
    this.life = stats.life
    this.attackDamage = stats.attackDamage
    this.attackRange = SPRITE_SIZE * stats.attackRangeTiles
    this.visibilityRange = Math.max(this.attackRange + 2 * getTileSize(), this.visibilityRange)
    this.attackCooldown = stats.attackCooldown
    this.level = 1
    applyGameModeModifiers(this)

    gameState.events.emit('tower-specialized', { building: this, player: this.owner })
  }

  /**
   * Update tower state: tick attack timer and fire when ready
   * @param {number} delay - Time elapsed since last update (ms)
   */
  update(delay) {
    super.update(delay)

    this.shoot(delay)
  }
}