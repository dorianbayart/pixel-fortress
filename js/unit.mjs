export {
  Archer, CombatUnit, EliteWarrior, GoldMiner, HeavyInfantry, Knight, LumberjackWorker, Mage, MeleeUnit, Peon, PeonSoldier, QuarryMiner, RangedUnit, Repairer, Soldier, Unit, WaterCarrier, WorkerUnit, isFreeTile, isHarvestable
}

'use strict'

import { Building } from 'building'
import CONSTANTS from 'constants'
import { getMapDimensions, getTileSize } from 'dimensions'
import { searchPath, updateMapInWorker } from 'pathfinding'
import { FireballProjectile, Projectile } from 'projectile'
import { after, getGameTime, getTick, nextUid, random } from 'simulation'
import gameState from 'state'
import { distance, neighborsOf } from 'utils'

const PI = CONSTANTS.MATH.PI
const TENT_REEVALUATION_COOLDOWN = CONSTANTS.UNITS.TENT_REEVALUATION_COOLDOWN
const TREE_SEARCH_COOLDOWN = CONSTANTS.UNITS.TREE_SEARCH_COOLDOWN
const MAP_UPDATE_INTERVAL = CONSTANTS.PATHFINDING.MAP_UPDATE_INTERVAL
const MAX_SIDESTEP = 0.4 // How far from the middle of its tile a worker may stand, sideways (tiles)
const MAX_STEP = 0.12 // The same, nearer to its work or further from it
const SHARED_TILE_COST = 500 // Longer than any detour to a free tile, shorter than crossing a tree or water
const SEARCHES_PER_TURN = 20 // Units of an army that search a new target at the same tick
const MAX_SEARCH_TURNS = 10 // Ticks between two turns of a unit, at most
const WORKER_HUNT_DISTANCE = 12 // A knight leaves the other enemies for a worker this close, at most (tiles)
const TERRAIN_TYPES = CONSTANTS.TERRAIN.TYPES

/** Whether a unit can stand on a tile of the map: no tree, water, rock or building there */
const isFreeTile = (tile) => tile?.weight < TERRAIN_TYPES.TREE.weight

/** Whether a tile of the map is a tree with some wood left */
const isHarvestable = (tile) => tile?.type === TERRAIN_TYPES.TREE.type && tile.resource > 0

/**
 * Apply game mode modifiers to units
 * @param {Unit} unit - The unit to modify
 */
function applyGameModeModifiers(unit) {
  const gameMode = gameState.settings?.gameMode

  if (gameMode === 'one-shot') {
    // One Shot mode: all units have 1 HP
    unit.life = 1
    unit.maxLife = 1
  } else if (gameMode === 'turbo-gathering') {
    // Turbo Gathering mode: worker units gather 5x faster
    // Multiply gathering rates by 5 (divides gathering time by 5)
    if (unit.harvestRate) {
      unit.harvestRate *= 5 // LumberjackWorker
    }
    if (unit.miningRate) {
      unit.miningRate *= 5 // QuarryMiner and GoldMiner
    }
    if (unit.collectionRate) {
      unit.collectionRate *= 5 // WaterCarrier
    }
  }
}

/*
Class hierarchy

Unit (base class)
├── WorkerUnit (collects resources)
│   ├── Peon
│   ├── OutdoorWorker (stands on its own tile to work)
│   │   ├── LumberjackWorker (wood)
│   │   ├── WaterCarrier (water)
│   │   └── Repairer (repairs a building, then becomes a PeonSoldier)
│   ├── QuarryMiner (stone)
│   └── GoldMiner (gold)
├── CombatUnit (fighting capabilities)
│   ├── MeleeUnit (close combat)
│   │   ├── PeonSoldier
│   │   ├── Soldier
│   │   └── HeavyInfantry
│   │   └── EliteWarrior
│   └── RangedUnit (attacks from distance)
│       └── Archer
│       └── Mage

*/



/**
 * Base Unit class for all game units
 * Handles common unit behaviors including:
 * - Movement and pathfinding
 * - What it does and the direction it goes, for the display (see unitSprites.mjs)
 * - Task management
 * - Basic unit properties (health, speed, etc.)
 * 
 * Acts as the foundation for specialized unit types.
 */
class Unit {
  /**
   * Create a new unit
   * @param {number} x - X position in grid coordinates
   * @param {number} y - Y position in grid coordinates
   * @param {Player} owner - The Player owning this unit
   */
  constructor(x, y, owner) {
    const SPRITE_SIZE = getTileSize()

    this.owner = owner

    // Position and movement
    this.uid = nextUid()
    this.x = x * SPRITE_SIZE | 0
    this.y = y * SPRITE_SIZE | 0
    this.previousX = this.x // Position at the previous tick, to draw smooth movements
    this.previousY = this.y
    this.currentNode = { x: this.x/SPRITE_SIZE, y: this.y/SPRITE_SIZE }
    this.nextNode = { x: this.x/SPRITE_SIZE, y: this.y/SPRITE_SIZE }
    this.nextNextNode = { x: this.x/SPRITE_SIZE, y: this.y/SPRITE_SIZE }
    this.angle = -PI/2
    this.visible = true

    // What the display needs to choose a sprite
    this.animation = 'static' // 'static', 'walk', 'attack' or 'lumberjack'
    this.directionX = null // Direction of the last move, null if it never moved
    this.directionY = null

    // Tasks management
    this.task = 'idle'
    
    // Path finding
    this.path = null
    this.goal = null
    
    // Timing
    this.lastMoveUpdate = 0
    this.lastPathUpdate = -Infinity
    
    // Unit properties (to be set by subclasses)
    this.range = null
    this.life = null
    this.maxLife = null // Initialize maxLife
    this.speed = null
    this.attack = null
    this.spriteName = null
    this.visibilityRange = getTileSize() * 5
    this.damageFactors = {} // By kind of projectile: 0.5 halves its damage, 2 doubles it

    // Progress indicator properties
    this.showProgressIndicator = false
    this.indicatorColor = 0x0000BB
    this.progress = 0
  }

  /**
   * Lose some life
   * @param {number} damage
   * @param {Player} attacker
   * @param {string|null} kind - Kind of the projectile, null for a melee attack
   */
  takeDamage(damage, attacker, kind = null) {
    this.life -= damage * (this.damageFactors[kind] ?? 1)
    this.lastHitBy = attacker
  }

  /**
   * Properly cleanup object
   */
  async destroy() {
    this.path = null
    this.goal = null
  }

  /**
   * Stand exactly where another unit is, turned the same way: this one replaces it, when a peon
   * gets a job for example, and the player must only see one unit.
   * @param {Unit} unit - The unit it replaces
   */
  takePlaceOf(unit) {
    this.x = this.previousX = unit.x
    this.y = this.previousY = unit.y
    this.directionX = unit.directionX
    this.directionY = unit.directionY
    this.animation = unit.animation === 'walk' ? 'walk' : 'static'

    // Its nodes are the ones of its last path: start again from the tile where it really is
    const tile = { x: Math.round(unit.x / getTileSize()), y: Math.round(unit.y / getTileSize()) }
    for (const node of [this.currentNode, this.nextNode, this.nextNextNode]) Object.assign(node, tile)
  }

  /**
   * Update unit state
   * @param {number} delay - Time elapsed since last update (ms)
   */
  async update(delay) {
    const time = getGameTime()
    this.previousX = this.x
    this.previousY = this.y
    this.timeSinceLastTask += delay

    if(this.life <= 0) {
      // Cleanup unit
      this.destroy()
      gameState.events.emit('unit-died', { unit: this })
      return
    }

    this.handleTasks(delay, time)

    if(!this.goal) return

    if(!this.isAtGoal()) {
      this.updatePath(delay, time)
    } else {
      this.goalReached(delay, time)
      this.timeSinceLastTask = 0
    }

    this.updateMovement(delay, time)
  }

  /**
   * Handle tasks
   * @param {number} delay - Time elapsed since last update (ms)
   * @param {number} time - The current time (ms)
   */
  handleTasks(delay, time) {
    // To be implemented by subclasses
  }

  /**
   * Update path of the unit
   * @param {number} delay - Time elapsed since last update (ms)
   * @param {number} time - The current time (ms)
   */
  async updatePath(delay, time) {
    const mathPathLength = this.path?.length || 1
    // For moving targets (enemy units), keep the original 600ms floor — the enemy position changes frequently.
    // For static targets (buildings, tiles), floor at 2500ms to match the map worker update interval.
    const isMovingGoal = this.goal?.currentNode !== undefined
    const maxTime = isMovingGoal
      ? Math.min(6000, mathPathLength * 600)
      : Math.max(2500, Math.min(6000, mathPathLength * 600))
    const updatePath = time - this.lastPathUpdate > maxTime
    const distToNextNode = distance(this.currentNode, this.nextNode) || 0

    if(distToNextNode <= 1 && mathPathLength > 1) {
      // Just trim the path if we've reached the next node
      this.path.splice(0, 1)
      this.timeSinceLastTask = 0
    }

    if(!this.path || updatePath) {
      this.lastPathUpdate = time
      this.findPath()
    }

  }

  /**
   * Get effective attack range for the current goal
   * Different goal types need different effective ranges:
   * - Units (combat): Add buffer for unit-to-unit interaction
   * - Buildings (workers enter): Very small range to force walking onto building
   * - Buildings (workers stay outside): Range allowing orthogonal adjacency only
   * - Resources (trees, etc.): Range allowing orthogonal adjacency only
   * @returns {number} Effective range in tiles
   */
  getEffectiveRange() {
    const baseRange = this.range / getTileSize()
    if (!this.goal) return baseRange

    // If goal is a unit (has currentNode), add buffer for unit-to-unit interaction
    if (this.goal.currentNode) {
      return baseRange + 0.35 // Add small buffer so melee units can attack adjacent units
    }

    // If goal is a building (has uid property - Building instances have this)
    if (this.goal.uid !== undefined) {
      // For combat units, use their actual attack range with buffer for diagonal attacks
      if (this instanceof CombatUnit) {
        return baseRange + 0.35 // Add buffer to allow attacking from diagonal adjacent positions (~1.41 tiles)
      }

      // For workers: different ranges depending on building type
      const buildingType = this.goal.type
      if (buildingType === Building.TYPES.QUARRY ||
          buildingType === Building.TYPES.GOLD_MINE) {
        return baseRange // Very small range - forces worker to walk onto building
      }

      // For other buildings (Lumberjack, Well), workers work from orthogonally adjacent tiles only
      return 1.05 // Allows distance ~1.0 (orthogonal adjacent) but not ~1.41 (diagonal)
    }

    // For resource tiles (trees, rocks, etc.) - these are simple coordinate objects {x, y}
    // Workers should only interact from orthogonally adjacent tiles, not diagonals
    return 1.05 // Allows distance ~1.0 (orthogonal adjacent) but not ~1.41 (diagonal)
  }

  /**
   * Check if unit is at goal or very close to it
   * @returns {boolean} True if the unit is at or very close to its goal
   */
  isAtGoal() {
    if (!this.goal) return false;
    return this.getDistanceToGoal() <= this.getEffectiveRange();
  }

  /** Distance to its goal (tiles): to the nearest of its tiles if it is a wide building */
  getDistanceToGoal() {
    const { currentNode, extraTile } = this.goal
    const goalX = currentNode?.x || this.goal.x;
    const goalY = currentNode?.y || this.goal.y;
    const dist = distance(this.currentNode, { x: goalX, y: goalY });
    return extraTile ? Math.min(dist, distance(this.currentNode, extraTile)) : dist
  }

  /**
   * Check if unit is near its goal
   * @returns {boolean} True if the unit is near its goal
   */
  isNearGoal() {
    if (!this.goal) return false;
    // Consider "near" as within 5 tiles or the unit's effective range * 2, whichever is larger
    return this.getDistanceToGoal() <= Math.max(5, this.getEffectiveRange() * 2);
  }

  /**
   * Find the best path to the goal
   */
  async findPath() {
    let startNodeX = this.currentNode.x;
    let startNodeY = this.currentNode.y;
    let prependNodes = [];

    // If we have a nextNode and it's different from currentNode,
    // we want the new path to start from nextNode, but still include currentNode
    // and nextNode in the path for smooth transition.
    if (this.nextNode && (this.currentNode.x !== this.nextNode.x || this.currentNode.y !== this.nextNode.y)) {
      startNodeX = this.nextNode.x;
      startNodeY = this.nextNode.y;
      prependNodes = [this.currentNode, this.nextNode];
    } else {
      // If no nextNode or it's the same as currentNode, start path from currentNode
      prependNodes = [this.currentNode];
    }

    const { x: goalX, y: goalY } = this.goal.currentNode ?? this.goal // The x and y of a unit are pixels, not tiles
    const newPath = await searchPath(startNodeX, startNodeY, goalX, goalY);

    if (newPath) {
      this.path = [...prependNodes, ...newPath];
    } else {
      // If no path found, unit should stay at current node or next node if it's already moving there
      this.path = prependNodes.length > 1 ? [this.currentNode, this.nextNode] : [this.currentNode];
    }
  }

  /**
   * Do action when goal is reached
   * @param {number} delay - Time elapsed since last update (ms)
   * @param {number} time - The current time (ms)
   */
  goalReached(delay, time) {
    // To be implemented by subclasses
  }

  /**
   * Update movement of the unit
   * @param {number} delay - Time elapsed since last update (ms)
   * @param {number} time - The current time (ms)
   */
  updateMovement(delay, time) {
    // Handle no path case
    if(!this.path) {
      this.handleNoPath(delay)
    } else {
      // Set next node in path
      this.nextNode.x = this.path[1]?.x
      this.nextNode.y = this.path[1]?.y

      // Look ahead one more node if possible
      if(this.path[2]) {
        this.nextNextNode.x = this.path[2]?.x
        this.nextNextNode.y = this.path[2]?.y
      } else {
        this.nextNextNode.x = this.path[1]?.x
        this.nextNextNode.y = this.path[1]?.y
      }
    }

    this.lastMoveUpdate = time
    this.move(delay)
  }

  /**
   * Attack the target enemy
   * @param {number} delay - Time elapsed since last update (ms)
   */
  attackEnemy(delay) {
    if(this.goal) {
      // Determine if the goal is a unit or a building and apply damage accordingly
      if (this.goal.life !== undefined) { // It's a unit or building
        this.goal.takeDamage(this.attack * delay / 1000, this.owner)
      }
      gameState.events.emit('target-hit', { target: this.goal, continuous: true })
    }
  }

  /**
   * Handle case when no path is found
   * @param {number} delay - Time elapsed since last update (ms)
   */
  handleNoPath(delay) {
    // this.life -= delay / 1000
    // this.goal = null
  }

  /** Speed when it walks (tiles per second) */
  getSpeed() {
    return this.speed
  }

  /** Vector (pixels) to where the unit walks: its next node, and a little the one after, to round the corners */
  getHeading() {
    const SPRITE_SIZE = getTileSize()
    return {
      devX: ((this.nextNode.x * SPRITE_SIZE - this.x) * 3 + (this.nextNextNode.x * SPRITE_SIZE - this.x)) / 4,
      devY: ((this.nextNode.y * SPRITE_SIZE - this.y) * 3 + (this.nextNextNode.y * SPRITE_SIZE - this.y)) / 4
    }
  }

  /**
   * Move unit based on current path
   * @param {number} delay - Time elapsed since last update (ms)
   */
  move(delay) {
    const SPRITE_SIZE = getTileSize()
    const { devX, devY } = this.getHeading()
    const distanceToNode = Math.sqrt(devX * devX + devY * devY)
    // Not computed with cos() and sin(): their last digit depends on the browser, and so would the game
    const directionX = distanceToNode === 0 ? 1 : devX / distanceToNode
    const directionY = distanceToNode === 0 ? 0 : devY / distanceToNode
    const nodeForSpeedFactor = { x: Math.round(this.x / SPRITE_SIZE), y: Math.round(this.y / SPRITE_SIZE) }
    const speedModulation = 1.8 // Used to balance unit walking speed
    const speedFactor = Math.max(1/gameState.map[nodeForSpeedFactor.x][nodeForSpeedFactor.y].weight, 1/8) * speedModulation
    const speed = this.getSpeed()
    let vx = speed * (delay/1000) * directionX * speedFactor * SPRITE_SIZE
    let vy = speed * (delay/1000) * directionY * speedFactor * SPRITE_SIZE

    let type = 'static'
    if (this.isAtGoal()) {
      // Stop walking if arrived at goal
      vx = vy = 0
    }

    // Attack
    if(this.task === 'attack') {
      type = 'attack'
    }
    if(this.task === 'gathering' || this.task === 'repairing') {
      type = 'lumberjack'
    }
    // Walk
    if(this.goal && Math.abs(vx) + Math.abs(vy) > 0) {
      type = 'walk'
      this.x += vx
      this.y += vy
      this.directionX = directionX
      this.directionY = directionY

      if(distanceToNode < SPRITE_SIZE/3) {
        // we finally are on nextNode now
        this.currentNode.x = this.nextNode.x
        this.currentNode.y = this.nextNode.y
      }
    }

    this.animation = type
  }
}

/**
 * Base class for worker units
 */
class WorkerUnit extends Unit {
  constructor(x, y, owner) {
    super(x, y, owner)
    this.isWorker = true

    // Peon units have weaker stats but can collect resources
    this.life = 5
    this.maxLife = this.life // Set maxLife to initial life
    applyGameModeModifiers(this)
    this.attack = 1
    this.range = 1 * getTileSize()
    this.speed = 1 // 1 tile per second
    this.resources = 0
    this.maxResources = 0 // What it brings back from this trip

    // Task states
    this.task = 'idle' // 'idle', 'gathering', 'returning', 'assigned'
    this.assignedPath = null // Path assigned by a building

    this.timeSinceLastTask = 0
    this.lastTentReevaluationTime = -Infinity
    this.nearestTentCache = null
  }

  /** The tools of its player make a worker faster, when it walks and when it works */
  getSpeed() {
    return this.speed * this.owner.getBonus('tools')
  }

  /** Leave with empty hands. An improvement found in the meantime only counts from its next trip: it never turns back. */
  startTrip(resource) {
    this.resources = 0
    this.progress = 0
    this.maxResources = this.owner.loads[resource]
  }

  /**
   * Set an assigned path from a building
   * @param {Array} path - Path to follow
   */
  assignPath(path) {
    this.assignedPath = path
    this.path = path
    this.task = 'assigned'
    this.goal = path[path.length - 1]
  }

  /** The Tent it has chosen, unless it was too long ago or it is no longer a Tent: destroyed, specialized */
  getKnownTent(time) {
    const tent = this.nearestTentCache
    const isRecent = time - this.lastTentReevaluationTime < TENT_REEVALUATION_COOLDOWN
    return isRecent && tent?.life > 0 && tent.type === Building.TYPES.TENT ? tent : null
  }

  /** Bring what it carries to the nearest Tent. If it is not the same one as before, it changes its way. */
  async returnToTent() {
    if (this.goal === this.assignedBuilding) this.goal = null
    const tent = await this.findNearestTent()
    if (this.task !== 'returning' || this.goal === tent) return
    this.goal = tent
    this.path = null
    this.lastPathUpdate = -Infinity
  }
}

/**
 * Peon unit implementation
 */
class Peon extends WorkerUnit {
  constructor(x, y, owner) {
    super(x, y, owner)
    this.spriteName = 'human-worker'
  }
}

/**
 * Base class for the workers who work outside, beside a tree or their building.
 * Each one has its own tile to stand on, and never works from a building or a tree.
 */
class OutdoorWorker extends WorkerUnit {
  constructor(x, y, owner) {
    super(x, y, owner)
    this.workplace = null // { tile }: the tile where it stands to work, kept from the other workers
    this.spot = null // Where it stands on this tile, rarely in the middle (tiles)
    this.assignedBuilding = null
    this.isChoosingTile = false // Whether the paths to the tiles beside its building are being searched
  }

  /**
   * Go to its workplace, and stand at the nearest place of its tile from here: it depends on where it
   * comes from, but it is never against what is beside its tile.
   * @param {{x: number, y: number}} work - What it works on, beside its tile: a tree or a well
   */
  goToWorkplace(work) {
    const { tile } = this.workplace
    if (this.goal === tile) return
    this.goal = tile
    this.path = null
    this.lastPathUpdate = -Infinity // Force immediate path recalculation

    const front = { x: work.x - tile.x, y: work.y - tile.y }
    const roomBeside = (side) => isFreeTile(gameState.map[tile.x + side * front.y]?.[tile.y + side * front.x]) ? MAX_SIDESTEP : MAX_STEP
    const [left, right] = [roomBeside(-1), roomBeside(1)]
    const from = { x: this.x / getTileSize() - tile.x, y: this.y / getTileSize() - tile.y }
    const sidestep = Math.max(-left, Math.min(right, from.x * front.y + from.y * front.x))
    const step = Math.max(-MAX_STEP, Math.min(MAX_STEP, from.x * front.x + from.y * front.y))
    this.spot = {
      x: tile.x + front.x * step + front.y * sidestep,
      y: tile.y + front.y * step + front.x * sidestep
    }
  }

  /** Turn to what it works on */
  face({ x, y }) {
    this.directionX = x * getTileSize() - this.x
    this.directionY = y * getTileSize() - this.y
  }

  /** It works from its spot, not from the first place within reach */
  isAtGoal() {
    if (!this.goal || this.goal !== this.workplace?.tile) return super.isAtGoal()
    const SPRITE_SIZE = getTileSize()
    return Math.abs(this.x - this.spot.x * SPRITE_SIZE) < 1 && Math.abs(this.y - this.spot.y * SPRITE_SIZE) < 1
  }

  /** Once its tile is the next one, go straight to its spot */
  getHeading() {
    const { goal, nextNode, spot } = this
    const isLastStep = goal && goal === this.workplace?.tile && nextNode.x === goal.x && nextNode.y === goal.y
    if (!isLastStep) return super.getHeading()
    return { devX: spot.x * getTileSize() - this.x, devY: spot.y * getTileSize() - this.y }
  }

  /** Follow the path tile by tile, or diagonally where there is room, never over the trees and the buildings */
  updatePath(delay, time) {
    const { x, y } = this.currentNode
    const isReached = (node) => node.x === x && node.y === y
    while (this.path?.length > 2 && (isReached(this.path[1]) || this.canGoDiagonally(this.path[2]))) this.path.shift()

    if (!this.path || time - this.lastPathUpdate > MAP_UPDATE_INTERVAL) {
      this.lastPathUpdate = time
      this.findPath()
    }
  }

  /** Whether a tile touches its own by a corner, with nothing on it nor on the two tiles beside */
  canGoDiagonally({ x, y }) {
    const from = this.currentNode
    if (Math.abs(x - from.x) !== 1 || Math.abs(y - from.y) !== 1) return false
    return [[x, y], [from.x, y], [x, from.y]].every(([x, y]) => isFreeTile(gameState.map[x][y]))
  }

  /**
   * Choose where to stand to work on its building: the tile beside it with the shortest way from here,
   * if possible one that no other worker has. On the building itself only if there is no room around.
   */
  async chooseTile() {
    if (this.isChoosingTile) return
    this.isChoosingTile = true
    const { x, y } = this.assignedBuilding
    const beside = neighborsOf({ x, y }).filter(tile => isFreeTile(gameState.map[tile.x]?.[tile.y]))
    const tiles = beside.length > 0 ? beside : [{ x, y }]
    const paths = await Promise.all(tiles.map(tile => searchPath(this.currentNode.x, this.currentNode.y, tile.x, tile.y)))
    this.isChoosingTile = false

    const taken = this.owner.getUnits().map(unit => unit.workplace?.tile).filter(Boolean)
    let lowestCost = Infinity
    tiles.forEach((tile, index) => {
      if (!paths[index]) return
      const isTaken = taken.some(({ x, y }) => x === tile.x && y === tile.y)
      const cost = paths[index].reduce((sum, { weight }) => sum + weight, isTaken ? SHARED_TILE_COST : 0)
      if (cost >= lowestCost) return
      lowestCost = cost
      this.workplace = { tile }
    })
  }

  /** Whether it can still stand on its tile: something may have been built there */
  isWorkplaceFree() {
    const { building } = gameState.map[this.workplace.tile.x][this.workplace.tile.y]
    return !building || building === this.assignedBuilding
  }
}

/**
 * Specialized worker for gathering wood from trees
 * Its building gives it a workplace, { tree, tile }: a tree, and the free tile beside it where it stands.
 * It keeps it until the tree is depleted, and brings the wood back to its building.
 */
class LumberjackWorker extends OutdoorWorker {
  constructor(x, y, owner) {
    super(x, y, owner)
    this.spriteName = 'human-worker'

    // Specialized properties
    this.harvestRate = 0.2 // Wood per second
    this.startTrip('wood')
    this.assignedBuilding = null // Reference to lumberjack building
    this.nextTreeSearch = 0 // When it may search a tree again, if there was none

    this.showProgressIndicator = true
    this.indicatorColor = 0x804729 // Brown for wood

    this.task = 'gathering'

    // Apply game mode modifiers after setting rates
    applyGameModeModifiers(this)
  }

  handleTasks(delay, time) {
    this.task = this.resources < this.maxResources ? 'gathering' : 'returning'
    if (this.task === 'gathering') this.updateWorkplace(time)

    if (this.task === 'returning') {
      if (this.goal !== this.assignedBuilding) {
        this.goal = this.assignedBuilding
        this.path = null
        this.lastPathUpdate = -Infinity // Force immediate path recalculation
      }
    } else if (this.workplace) {
      this.goToWorkplace(this.workplace.tree)
    } else {
      this.goal = this.path = null
      this.task = 'idle'
    }

    this.timeSinceLastTask = 0
  }

  /** Keep its workplace while there is wood and nothing is built on its tile, or get another one */
  updateWorkplace(time) {
    if (this.workplace) {
      const { tree } = this.workplace
      if (isHarvestable(gameState.map[tree.x][tree.y]) && this.isWorkplaceFree()) return
      this.workplace = null
    }
    if (time < this.nextTreeSearch) return

    this.workplace = this.assignedBuilding?.findWorkplace() ?? null
    if (!this.workplace) this.nextTreeSearch = time + TREE_SEARCH_COOLDOWN
  }

  /**
   * Do action when goal is reached
   * @param {number} delay - Time elapsed since last update (ms)
   * @param {number} time - The current time (ms)
   */
  goalReached(delay, time) {
    switch(this.task) {
      case 'gathering':
        this.harvest(delay)
        break
      case 'returning':
        this.depositResources()
        break
    }
  }

  /**
   * Harvest the tree of its workplace
   */
  harvest(delay) {
    const { x, y } = this.workplace.tree
    const tree = gameState.map[x][y]
    this.face({ x, y })

    // Calculate how much to harvest (limited by what's left in the tree)
    const amountToHarvest = Math.min(
      this.harvestRate * this.owner.getBonus('tools') * delay / 1000,
      tree.resource,
      this.maxResources - this.resources
    )

    // Add to worker's carried resources
    this.resources += amountToHarvest

    // Update progress for indicator
    this.progress = this.resources / this.maxResources

    // Reduce tree's remaining resources
    tree.resource -= amountToHarvest

    gameState.events.emit('worker-gathering', { resource: 'wood', x, y })

    if (tree.resource <= 0) this.depleteTree({ x, y })
  }

  /**
   * Handle tree depletion
   * @param {Object} tree - The tree tile
   */
  depleteTree(tree) {
    // Update the map tile
    gameState.map[tree.x][tree.y].type = 'DEPLETED_TREE'
    gameState.map[tree.x][tree.y].weight = TERRAIN_TYPES.GRASS.weight
    updateMapInWorker()
    gameState.events.emit('tree-depleted', { x: tree.x, y: tree.y })

    this.workplace = null
  }

  /**
   * Deposit collected resources at lumberjack building
   */
  depositResources() {
    // If we're close to the building, deposit resources
    if (this.assignedBuilding) {
      if (this.resources > 0) {
          this.assignedBuilding.owner.addResource('wood', this.resources | 0)
          this.startTrip('wood')
      }
      // Enclosed by trees, it works from the building: a way out may be open now
      if (this.workplace && gameState.map[this.workplace.tile.x][this.workplace.tile.y].building) this.workplace = null
    } else {
      // Assigned building as been probably destroyed
      this.task = 'idle'
    }

    this.goal = null
    this.path = null
  }
}


/**
 * A peon that no building needs, sent to repair a damaged one. It works beside it, and only when it is
 * no longer attacked. Once it has finished, or cannot go on, it is idle: its player makes it a soldier.
 */
class Repairer extends OutdoorWorker {
  constructor(x, y, owner) {
    super(x, y, owner)
    this.spriteName = 'human-worker'
    this.task = 'assigned' // Then 'repairing', 'waiting' while the building is attacked, and 'idle'
  }

  handleTasks(delay, time) {
    if (this.task === 'idle') return
    this.timeSinceLastTask = 0
    const { life, maxLife } = this.assignedBuilding
    if (life <= 0 || life >= maxLife) return this.stop()

    if (this.workplace && !this.isWorkplaceFree()) this.workplace = null
    if (this.workplace) {
      this.goToWorkplace(this.assignedBuilding)
    } else {
      this.goal = null
      this.task = 'assigned'
      this.chooseTile()
    }
  }

  async chooseTile() {
    if (this.isChoosingTile) return
    await super.chooseTile()
    if (!this.workplace) this.stop() // No way to the building
  }

  goalReached(delay, time) {
    this.face(this.assignedBuilding)
    this.task = this.assignedBuilding.isUnderAttack ? 'waiting' : 'repairing'
    if (this.task === 'repairing' && !this.assignedBuilding.repair(delay * this.owner.getBonus('tools'))) this.stop()
  }

  stop() {
    this.task = 'idle'
    this.goal = this.path = this.workplace = null
  }
}

/**
 * Specialized worker for extracting stone from rock
 */
class QuarryMiner extends WorkerUnit {
  constructor(x, y, owner) {
    super(x, y, owner)
    this.spriteName = 'human-worker'

    // Specialized properties
    this.miningRate = 0.4 // Stone per second
    this.startTrip('stone')
    this.assignedBuilding = null // Reference to quarry building

    this.showProgressIndicator = true
    this.indicatorColor = 0xAAAAAA // Gray color for stone

    this.task = 'mining'
    this.timeSinceLastTask = 0

    // Apply game mode modifiers after setting rates
    applyGameModeModifiers(this)
  }

  async handleTasks(delay, time) {
    // Store previous task to detect changes
    const previousTask = this.task
    
    if(this.resources < this.maxResources) {
      this.task = 'mining'
    } else {
      this.task = 'returning'

      // Always make the miner visible when returning
      this.visible = true
    }

    // If task has changed, clear path to force recalculation
    if(previousTask !== this.task) {
      this.path = null
      this.lastPathUpdate = -Infinity // Force immediate path recalculation
    }

    switch(this.task) {
      case 'mining':
        this.goal = this.assignedBuilding
        break
      case 'returning':
        await this.returnToTent()
        break
    }

    this.timeSinceLastTask = 0
  }

  /**
   * Do action when goal is reached
   * @param {number} delay - Time elapsed since last update (ms)
   * @param {number} time - The current time (ms)
   */
  goalReached(delay, time) {
    switch(this.task) {
      case 'mining':
        this.mine(delay)
        this.visible = false // Hide the miner when mining at the quarry
        break
      case 'returning':
        this.depositResources()
        break
    }
  }
  
  /**
   * Mine stone from rock
   */
  mine(delay) {
    // Calculate how much to mine
    const amountToMine = Math.min(
      this.miningRate * this.assignedBuilding.miningSpeed * this.owner.getBonus('tools') * delay / 1000,
      this.maxResources - this.resources
    )

    // Add to worker's carried resources
    this.resources += amountToMine

    // Update progress for indicator
    this.progress = this.resources / this.maxResources

    gameState.events.emit('worker-gathering', { resource: 'stone', x: this.goal.x, y: this.goal.y })
  }

  /**
   * Deposit collected resources at quarry building
   */
  async findNearestTent() {
    const time = getGameTime()

    const knownTent = this.getKnownTent(time)
    if (knownTent) return knownTent

    this.lastTentReevaluationTime = time // Update re-evaluation time

    const tents = this.assignedBuilding.owner.getTents()

    // If there's only one tent, return it immediately
    if (tents.length === 1) {
      this.nearestTentCache = tents[0]
      return this.nearestTentCache
    }
    // If we have multiple tents, find the nearest one
    else if (tents.length > 1) {
      // Sort tents by Euclidean distance first to prioritize closer ones
      const sortedTents = tents.sort((a, b) => {
        const distA = distance(this.assignedBuilding, a)
        const distB = distance(this.assignedBuilding, b)
        return distA - distB
      })

      let nearestTent = null
      let shortestPathLength = Infinity

      // Calculate paths concurrently for the top few closest tents
      const closestTents = sortedTents.slice(0, Math.min(sortedTents.length, 3))
      const pathPromises = closestTents.map(tent =>
        searchPath(
          this.assignedBuilding.x,
          this.assignedBuilding.y,
          tent.x,
          tent.y
        ).then(path => ({ tent, path }))
      )

      const results = await Promise.all(pathPromises)

      for (const { tent, path } of results) {
        if (path && path.length < shortestPathLength) {
          shortestPathLength = path.length
          nearestTent = tent
        }
      }

      this.nearestTentCache = nearestTent || tents[0]
      return this.nearestTentCache
    }

    this.nearestTentCache = null
    return null
  }
  
  /**
   * Deposit collected resources
   */
  depositResources() {
    // If we're close to the building, deposit resources
    if (this.goal) {
      if (this.resources > 0) {
          this.assignedBuilding.owner.addResource('stone', this.resources | 0)
          this.startTrip('stone')
      }
    } else {
      // Assigned building has been probably destroyed
      this.task = 'idle'
    }

    this.goal = null
    this.path = null
  }
}

/**
 * Specialized worker for collecting water
 * For each trip, it takes a free tile beside its well, then brings the water to the nearest Tent.
 */
class WaterCarrier extends OutdoorWorker {
  constructor(x, y, owner) {
    super(x, y, owner)
    this.spriteName = 'human-worker'

    // Specialized properties
    this.collectionRate = 0.4 // Water per second
    this.startTrip('water')
    this.assignedBuilding = null // Reference to well building

    this.showProgressIndicator = true
    this.indicatorColor = 0x0088FF // Blue color for water

    this.task = 'collecting'
    this.timeSinceLastTask = 0
    this.waterSource = null

    // Apply game mode modifiers after setting rates
    applyGameModeModifiers(this)
  }

  async handleTasks(delay, time) {
    // Store previous task to detect changes
    const previousTask = this.task
    
    if(this.resources < this.maxResources) {
      this.task = 'collecting'
    } else {
      this.task = 'returning'
    }

    // If task has changed, clear path to force recalculation
    if(previousTask !== this.task) {
      this.path = null
      this.lastPathUpdate = -Infinity // Force immediate path recalculation
    }

    switch(this.task) {
      case 'collecting':
        // this.findWaterSource()
        if (this.workplace && !this.isWorkplaceFree()) this.workplace = null
        if (this.workplace) {
          this.goToWorkplace(this.assignedBuilding)
        } else {
          this.goal = null // Not the Tent it comes from
          this.chooseTile()
        }
        break
      case 'returning':
        if (this.workplace) this.workplace = this.goal = null // Its tile is free for the others
        await this.returnToTent()
        break
    }

    this.timeSinceLastTask = 0
  }

  /**
   * Do action when goal is reached
   * @param {number} delay - Time elapsed since last update (ms)
   * @param {number} time - The current time (ms)
   */
  goalReached(delay, time) {
    switch(this.task) {
      case 'collecting':
        this.collectWater(delay)
        break
      case 'returning':
        this.depositResources()
        break
    }
  }
  
  // /**
  //  * Find a water source to collect from
  //  */
  // async findWaterSource() {
  //   if (this.goal) return
    
  //   // // If we don't have a water source yet, find one
  //   // if (!this.waterSource) {
  //   //   this.waterSource = this.assignedBuilding?.findNearestWaterTile()
  //   // }
    
  //   if (this.waterSource) {
  //     this.path = await searchPath(this.currentNode.x, this.currentNode.y, this.waterSource.x, this.waterSource.y)
  //     if (this.path) this.goal = this.waterSource
  //   } else {
  //     // No water source found, stay idle
  //     this.task = 'idle'
  //   }
  // }
  
  /**
   * Collect water from a water source
   */
  collectWater(delay) {
    const { x, y } = this.assignedBuilding
    this.face({ x, y })

    // Calculate how much to collect
    const amountToCollect = Math.min(
      this.collectionRate * this.owner.getBonus('tools') * delay / 1000,
      this.maxResources - this.resources
    )

    // Add to worker's carried resources
    this.resources += amountToCollect

    // Update progress for indicator
    this.progress = this.resources / this.maxResources

    gameState.events.emit('worker-gathering', { resource: 'water', x, y })
  }

  /**
   * Find the nearest tent to return water to
   * @returns {Object|null} The nearest tent or null if none found
   */
  async findNearestTent() {
    const time = getGameTime()

    const knownTent = this.getKnownTent(time)
    if (knownTent) return knownTent

    this.lastTentReevaluationTime = time // Update re-evaluation time

    const tents = this.assignedBuilding.owner.getTents()

    // If there's only one tent, return it immediately
    if (tents.length === 1) {
      this.nearestTentCache = tents[0]
      return this.nearestTentCache
    }
    // If we have multiple tents, find the nearest one
    else if (tents.length > 1) {
      let nearestTent = null
      let shortestDistance = Infinity

      // Calculate paths concurrently to all tents
      const pathPromises = tents.map(tent =>
        searchPath(
          this.currentNode.x,
          this.currentNode.y,
          tent.x,
          tent.y
        ).then(path => ({ tent, path }))
      )

      const results = await Promise.all(pathPromises)

      for (const { tent, path } of results) {
        // If path exists and is shorter than current shortest
        if (path && path.length < shortestDistance) {
          shortestDistance = path.length
          nearestTent = tent
        }
      }

      // Return nearest tent, or first tent if no path found
      this.nearestTentCache = nearestTent || tents[0]
      return this.nearestTentCache
    }

    this.nearestTentCache = null
    return null
  }
  
  /**
   * Deposit collected water resources
   */
  depositResources() {
    // If we're close to a tent, deposit resources
    if (this.goal) {
      if (this.resources > 0) {
        this.assignedBuilding.owner.addResource('water', this.resources | 0)
        this.startTrip('water')
      }
    } else {
      // Tent has been probably destroyed
      this.task = 'idle'
    }

    this.goal = null
    this.path = null
  }
}

/**
 * Specialized worker for extracting gold from gold deposits
 */
class GoldMiner extends WorkerUnit {
  constructor(x, y, owner) {
    super(x, y, owner)
    this.spriteName = 'human-worker'

    // Specialized properties
    this.miningRate = 0.4 // Gold per second
    this.startTrip('gold')
    this.assignedBuilding = null // Reference to gold mine building

    this.showProgressIndicator = true
    this.indicatorColor = 0xFFD700 // Gold color

    this.task = 'mining'
    this.timeSinceLastTask = 0

    // Apply game mode modifiers after setting rates
    applyGameModeModifiers(this)
  }

  async handleTasks(delay, time) {
    // Store previous task to detect changes
    const previousTask = this.task
    
    if(this.resources < this.maxResources) {
      this.task = 'mining'
    } else {
      this.task = 'returning'

      // Always make the miner visible when returning
      this.visible = true
    }

    // If task has changed, clear path to force recalculation
    if(previousTask !== this.task) {
      this.path = null
      this.lastPathUpdate = -Infinity // Force immediate path recalculation
    }

    switch(this.task) {
      case 'mining':
        this.goal = this.assignedBuilding
        break
      case 'returning':
        await this.returnToTent()
        break
    }

    this.timeSinceLastTask = 0
  }

  /**
   * Do action when goal is reached
   * @param {number} delay - Time elapsed since last update (ms)
   * @param {number} time - The current time (ms)
   */
  goalReached(delay, time) {
    switch(this.task) {
      case 'mining':
        this.mine(delay)
        this.visible = false // Hide the miner when mining at the gold mine
        break
      case 'returning':
        this.depositResources()
        break
    }
  }
  
  /**
   * Mine gold from deposit
   */
  mine(delay) {
    // Calculate how much to mine (gold never gets depleted)
    const amountToMine = Math.min(
      this.miningRate * this.assignedBuilding.miningSpeed * this.owner.getBonus('tools') * delay / 1000,
      this.maxResources - this.resources
    )

    // Add to worker's carried resources
    this.resources += amountToMine

    // Update progress for indicator
    this.progress = this.resources / this.maxResources

    gameState.events.emit('worker-gathering', { resource: 'gold', x: this.goal.x, y: this.goal.y })
  }

  /**
   * Find the nearest tent to return gold to
   * @returns {Object|null} The nearest tent or null if none found
   */
  async findNearestTent() {
    const time = getGameTime()

    const knownTent = this.getKnownTent(time)
    if (knownTent) return knownTent

    this.lastTentReevaluationTime = time // Update re-evaluation time

    const tents = this.assignedBuilding.owner.getTents()

    // If there's only one tent, return it immediately
    if (tents.length === 1) {
      this.nearestTentCache = tents[0]
      return this.nearestTentCache
    }
    // If we have multiple tents, find the nearest one
    else if (tents.length > 1) {
      let nearestTent = null
      let shortestDistance = Infinity

      // Calculate paths concurrently to all tents
      const pathPromises = tents.map(tent =>
        searchPath(
          this.currentNode.x,
          this.currentNode.y,
          tent.x,
          tent.y
        ).then(path => ({ tent, path }))
      )

      const results = await Promise.all(pathPromises)

      for (const { tent, path } of results) {
        // If path exists and is shorter than current shortest
        if (path && path.length < shortestDistance) {
          shortestDistance = path.length
          nearestTent = tent
        }
      }

      // Return nearest tent, or first tent if no path found
      this.nearestTentCache = nearestTent || tents[0]
      return this.nearestTentCache
    }

    this.nearestTentCache = null
    return null
  }
  
  /**
   * Deposit collected gold resources
   */
  depositResources() {
    // If we're close to a tent, deposit resources
    if (this.goal) {
      if (this.resources > 0) {
        this.assignedBuilding.owner.addResource('gold', this.resources | 0)
        this.startTrip('gold')
      }
    } else {
      // Tent has been probably destroyed
      this.task = 'idle'
    }

    this.goal = null
    this.path = null
  }
}

/**
 * Base class for combat units
 */
class CombatUnit extends Unit {
  constructor(x, y, owner) {
    super(x, y, owner)
    
    this.range = 0.75 * getTileSize()
    this.life = 10
    this.maxLife = this.life // Set maxLife to initial life
    applyGameModeModifiers(this)
    this.speed = 1
    this.attack = 2

    // Combat units have specialized stats for fighting
    this.kills = 0
    this.experience = 0
    this.level = 1

    this.task = 'idle' // 'idle', 'attack', 'explore'
    this.lastExplorationUpdate = -Infinity // Track when exploration path was last updated
    this.deadTargetPos = null // Where the last target died, until another one is searched
    this.destination = null // Tile where it goes when it sees no enemy: a wave of the campaign knows where the player is
    this.isExplorationPlanned = false // Whether a search for a place to explore is planned or running
  }

  async handleTasks(delay, time) {
    this.timeSinceLastTargetReevaluation = (this.timeSinceLastTargetReevaluation || 0) + delay

    // If current goal is dead or invalid, try to find a nearby enemy quickly
    if (this.goal && this.goal.life <= 0) {
      this.deadTargetPos = this.goal.currentNode ?? { x: this.goal.x, y: this.goal.y }
      this.goal = null
      this.path = null
      this.task = 'idle'
    }

    // Many units may be without a goal at the same tick (their target has died, they have finished
    // exploring...). In a big army they search in turn, a few at each tick: the game would freeze
    // while all their paths are calculated
    if (this.task === 'idle' && !this.goal) {
      const turns = Math.min(MAX_SEARCH_TURNS, Math.ceil(this.owner.units.length / SEARCHES_PER_TURN))
      if ((getTick() + this.uid) % turns !== 0) return
    }

    if (this.deadTargetPos) {
      // Quick scan: find enemies near the dead target without pathfinding
      const nearbyEnemy = this.findNearbyEnemy(this.deadTargetPos, 15) // Within 15 tiles
      this.deadTargetPos = null
      if (nearbyEnemy) {
        // Set goal directly, pathfinding will happen in normal update cycle
        this.goal = nearbyEnemy
        this.task = 'moving'
        // Reset timer so it doesn't immediately trigger full reevaluation
        this.timeSinceLastTargetReevaluation = 0
      } else {
        this.task = 'idle'
      }
    }

    // Quick enemy detection for explorers: immediately switch to combat if enemy in visibility range
    // This prevents explorers from ignoring nearby enemies during the 15s exploration cooldown
    if (this.task === 'explore') {
      const visibilityRangeInTiles = this.visibilityRange / getTileSize()
      const nearbyEnemy = this.findNearbyEnemy(this.currentNode, visibilityRangeInTiles)
      if (nearbyEnemy) {
        // Enemy spotted! Immediately switch to combat mode
        this.goal = nearbyEnemy
        this.path = null // Clear exploration path
        this.task = 'moving'
        this.timeSinceLastTargetReevaluation = 0
        // Continue to normal pathfinding below
      }
    }

    // Determine re-evaluation interval based on current task
    // Explorers get much longer cooldown to avoid constant path changes
    let reevaluateInterval
    if (this.task === 'explore' && this.goal && this.path) {
      // If actively exploring with a goal, use longer cooldown (15 seconds) to prevent constant re-pathfinding
      const timeSinceLastExploration = time - this.lastExplorationUpdate
      if (timeSinceLastExploration < 15000) {
        // Skip re-evaluation if we recently updated exploration path
        return
      }
      reevaluateInterval = 15000
    } else if (this.task === 'explore') {
      // If in explore mode but no goal (reached destination), find new path immediately
      reevaluateInterval = 0
    } else {
      // For combat or idle, use shorter interval
      reevaluateInterval = Math.min(2000, (this.path?.length || 1) * 350)
    }

    // Periodically re-evaluate nearest enemy, even if currently attacking
    // This allows units to switch targets if a closer or more critical enemy appears
    if (this.task === 'idle' || this.timeSinceLastTargetReevaluation > reevaluateInterval) {
      this.timeSinceLastTargetReevaluation = 0
      const newEnemyPath = await this.pathToNearestEnemy()
      if (newEnemyPath) {
        this.path = newEnemyPath
        this.lastPathUpdate = time
        this.task = 'moving' // Set task to moving if a new path to enemy is found
      } else {
        // No visible enemies, try to explore
        this.task = 'explore'

        // Add randomized delay (0-1000ms) to spread out exploration pathfinding requests
        // This prevents spikes when many units transition to explore mode simultaneously
        // While it waits, the unit comes back here at every tick: plan one search only
        if (!this.isExplorationPlanned) {
          this.isExplorationPlanned = true
          after(random() * 1000, async () => {
            // An enemy may have been found in the meantime
            const newExplorePath = this.goal ? null : await this.findPathToDestination() ?? await this.findPathToChest() ?? await this.findPathToUnexploredTile()
            this.isExplorationPlanned = false
            if (newExplorePath) {
              this.path = newExplorePath
              this.lastPathUpdate = time
              this.lastExplorationUpdate = time // Track when exploration path was updated
              this.task = 'explore' // Set task to explore
            } else if (!this.goal) {
              this.task = 'idle' // No enemies and no unexplored areas, remain idle
            }
          })
        }
      }
    }

    // If we have a goal and are within range, check if it's an enemy to attack
    // Simple task management based on current state
    if (this.goal && this.goal.life !== undefined) {
      // We have an enemy target (unit or building)
      if (this.isAtGoal()) {
        this.task = 'attack'
      } else {
        this.task = 'moving'
      }
    } else if (this.goal && this.task === 'explore') {
      // Exploration mode
      this.task = 'explore'
    } else if (!this.goal) {
      // No goal
      this.task = 'idle'
    } else {
      // Has goal but not an enemy (shouldn't happen for combat units)
      this.task = 'moving'
    }
  }


  /**
   * Find a nearby enemy using simple distance checks (no pathfinding)
   * This is used for quick target acquisition when previous target dies
   * @param {Object} referencePos - Position to search from (usually dead target's position)
   * @param {number} maxDistance - Maximum distance to search
   * @returns {Object|null} Nearby enemy or null if none found
   */
  findNearbyEnemy(referencePos, maxDistance) {
    const enemies = this.owner.getVisibleEnemies()
    let nearestEnemy = null
    let nearestDistance = maxDistance
    let isNearestPreferred = false

    for (const enemy of enemies) {
      if (enemy.life <= 0) continue // Skip dead enemies

      const enemyPos = enemy.currentNode ?? { x: enemy.x, y: enemy.y }
      const dist = distance(referencePos, enemyPos)
      if (dist >= maxDistance) continue

      const isPreferred = this.isPreferredTarget(enemy)
      if (isPreferred === isNearestPreferred ? dist < nearestDistance : isPreferred) {
        nearestDistance = dist
        nearestEnemy = enemy
        isNearestPreferred = isPreferred
      }
    }

    return nearestEnemy
  }

  /** Whether this unit goes for this enemy before the others, even if it is further */
  isPreferredTarget(enemy) {
    return false
  }

  /**
   * Find path to nearest enemy
   * @param {Array} enemies - Array of enemy units
   * @returns {Array|null} Path to nearest enemy or null if no path found
   */
  async pathToNearestEnemy() {
    const { width: MAP_WIDTH, height: MAP_HEIGHT } = getMapDimensions()
    let path, pathLength = MAP_WIDTH * MAP_HEIGHT
    this.goal = null
    const enemies = this.owner.getVisibleEnemies()
      .filter(enemy => enemy.life > 0) // The list is only refreshed from time to time: it may hold dead enemies
      //.filter(enemy => distance(this.currentNode, enemy.currentNode ?? { x: enemy.x, y: enemy.y }) < this.visibilityRange * 2) // Only consider enemies within 2x visibility range
      .map(enemy => {
        return { enemy, isPreferred: this.isPreferredTarget(enemy), distance: distance(this.currentNode, enemy.currentNode ?? { x: enemy.x, y: enemy.y }) || 1 }
      })
      .sort((a, b) => b.isPreferred - a.isPreferred || a.distance - b.distance)
      //.slice(0, 4)

    // The first one, or the nearest of the others if it was preferred but cannot be reached
    const others = enemies[0]?.isPreferred ? enemies.filter(({ isPreferred }) => !isPreferred).slice(0, 1) : []
    for (const { enemy: nearestEnemy } of [...enemies.slice(0, 1), ...others]) {
      if (nearestEnemy.life <= 0) continue // It has died during the search for the first one
      let tempPath
      if (nearestEnemy instanceof Unit) {
        // Where it is going if it walks, otherwise where it is: it keeps its next node when it stops to attack
        const isWalking = nearestEnemy.animation === 'walk' && nearestEnemy.nextNode?.x !== undefined
        const { x, y } = isWalking ? nearestEnemy.nextNode : nearestEnemy.currentNode
        tempPath = await searchPath(this.nextNextNode?.x ?? (this.nextNode?.x ?? this.currentNode.x), this.nextNextNode?.y ?? (this.nextNode?.y ?? this.currentNode.y), x, y)
      } else {
        // Buildings are not using CurrentNode
        tempPath = await searchPath(this.nextNextNode?.x ?? (this.nextNode?.x ?? this.currentNode.x), this.nextNextNode?.y ?? (this.nextNode?.y ?? this.currentNode.y), nearestEnemy.x, nearestEnemy.y)
      }

      if (!tempPath) continue // This enemy cannot be reached
      path = tempPath
      this.goal = nearestEnemy

      if(this.nextNode) return [this.currentNode, this.nextNode, ...path]
      if(this.currentNode) return [this.currentNode, ...path]
      return path
    }

    return null
  }

  /** Path to its destination, or null if it has none or if it is there */
  async findPathToDestination() {
    const { destination } = this
    if (!destination) return null
    if (distance(this.currentNode, destination) < 4) {
      this.destination = null
      return null
    }
    const path = await searchPath(this.currentNode.x, this.currentNode.y, destination.x, destination.y)
    if (!path || this.goal) return null
    this.goal = destination
    return path
  }

  /**
   * Find a path to the nearest chest its player has seen, if no other unit is going there.
   * It may be open by now: the unit only finds out once there.
   * @returns {Array|null} Path to a chest or null
   */
  async findPathToChest() {
    const isWanted = (chest) => !this.owner.getUnits().some(unit => unit !== this && unit.goal === chest)
    const [chest] = [...this.owner.knownChests].filter(isWanted)
      .sort((a, b) => distance(this.currentNode, a) - distance(this.currentNode, b))
    if (!chest) return null

    const path = await searchPath(this.currentNode.x, this.currentNode.y, chest.x, chest.y)
    // Things may have changed during the search
    if (!path || this.goal || !isWanted(chest) || !this.owner.knownChests.has(chest)) return null
    this.goal = chest
    return path
  }

  /**
   * Find a path to an unexplored tile for exploration
   * @returns {Array|null} Path to an unexplored tile or null if no path found
   */
  async findPathToUnexploredTile() {
    const currentTile = this.currentNode
    const borderTiles = this.owner.getExploredBorderTiles()

    if (borderTiles.length === 0) return null

    let bestUnexploredTile = null
    let shortestPath = null
    let shortestPathLength = Infinity

    // Sort border tiles by distance to prioritize nearby exploration
    const sortedBorderTiles = borderTiles
      .map(tile => ({
        tile,
        dist: distance(currentTile, tile)
      }))
      .sort((a, b) => a.dist - b.dist)

    // Pick the closest 4 candidates — tiles are already sorted by euclidean distance,
    // so top 4 gives sufficient coverage without firing 10 concurrent pathfinding requests
    const candidates = sortedBorderTiles.slice(0, Math.min(borderTiles.length, 4)).map(item => item.tile)

    // Check all paths concurrently instead of sequentially to avoid long delays
    const pathPromises = candidates.map(tile =>
      searchPath(currentTile.x, currentTile.y, tile.x, tile.y)
        .then(path => ({ tile, path }))
    )

    const results = await Promise.all(pathPromises)

    // Find the shortest valid path
    for (const { tile, path } of results) {
      if (path && path.length < shortestPathLength) {
        shortestPathLength = path.length
        shortestPath = path
        bestUnexploredTile = tile
      }
    }

    if (bestUnexploredTile && !this.goal) { // An enemy found during the search comes first
      this.goal = bestUnexploredTile
      return shortestPath
    }
    return null
  }

  /**
   * Do action when goal is reached
   */
  goalReached(delay, time) {
    switch (this.task) {
      case 'attack':
        this.attackEnemy(delay)
        break
      case 'explore':
        // When exploration goal is reached, clear it but wait for cooldown timer
        // to find a new path. This prevents constant re-pathfinding.
        this.goal = null
        this.path = null
        // Don't update lastExplorationUpdate here - let the cooldown timer control re-pathfinding
        break
    }
  }
  
  /**
   * Override attack to track kills and gain experience
   */
  attackEnemy(delay) {
    super.attackEnemy(delay)
    
    // Check if killed enemy
    if (this.goal?.life <= 0) this.creditKill()
  }

  /** Called when this unit has killed an enemy. It may be dead itself, if its arrow was still flying. */
  creditKill() {
    if (this.life <= 0) return
    this.kills++
    this.gainExperience(5)
  }
  
  /**
   * Gain combat experience
   * @param {number} amount - Amount of experience to gain
   */
  gainExperience(amount) {
    this.experience += amount
    
    // Check for level up
    const expNeeded = this.level * 10
    if (this.experience >= expNeeded) {
      this.levelUp()
    }
  }
  
  /**
   * Level up the unit, improving stats
   */
  levelUp() {
    this.level++
    this.attack *= 1.2

    const gameMode = gameState.settings?.gameMode
    if (gameMode === 'one-shot') {
      // In one-shot mode, keep health at 1
      this.life = 1
      this.maxLife = 1
    } else {
      this.life *= 1.1
      this.maxLife *= 1.1
    }

    this.experience = 0

    // console.log(`Unit level up !`, this)
  }
}

/**
 * Base class for melee combat units (close-range fighters)
 */
class MeleeUnit extends CombatUnit {
  constructor(x, y, owner) {
    super(x, y, owner)

    // Melee units have shorter range but higher health
    this.range = 0.75 * getTileSize()
    this.attackCooldown = 1000 // ms between strikes
    this.attackTimer = 0
  }

  /**
   * Melee attack with cooldown-based discrete hits (mirrors RangedUnit pattern).
   * Damage = this.attack per strike, applied when attackTimer reaches attackCooldown.
   */
  attackEnemy(delay) {
    this.attackTimer += delay
    if (this.attackTimer >= this.attackCooldown) {
      this.attackTimer -= this.attackCooldown
      if (this.goal?.life > 0) {
        this.goal.takeDamage(this.attack * this.owner.getBonus('blades'), this.owner)

        gameState.events.emit('target-hit', { target: this.goal })
      }
    }

    // Credit kill/XP when the target dies
    if (this.goal?.life <= 0) this.creditKill()
  }
}

/**
 * Base class for ranged combat units (long-range attackers)
 */
class RangedUnit extends CombatUnit {
  constructor(x, y, owner) {
    const SPRITE_SIZE = getTileSize()
    super(x, y, owner)
    
    // Ranged units have longer range but lower health
    this.range = 4 * getTileSize()
    this.visibilityRange = getTileSize() * 8
    this.ProjectileType = Projectile // What it fires
    this.attackCooldown = 1500 // ms between two shots
    this.attackTimer = 0
  }

  /**
   * Fire a projectile at the goal instead of applying continuous damage.
   * The kill is credited when the projectile hits: the unit may aim at another enemy by then.
   */
  attackEnemy(delay) {
    this.attackTimer += delay
    if (this.attackTimer < this.attackCooldown) return
    this.attackTimer -= this.attackCooldown
    if (!(this.goal?.life > 0)) return

    const half = getTileSize() / 2
    const projectile = new this.ProjectileType(this.x + half, this.y + half, this.goal, this.attack * this.owner.getBonus('projectiles'), this.owner)
    projectile.shooter = this
  }
}

/**
 * Peon soldier unit implementation
 */
class PeonSoldier extends MeleeUnit {
  constructor(x, y, owner) {
    super(x, y, owner)
    this.spriteName = 'human-worker'
    this.life = 5
    this.maxLife = this.life // Set maxLife to match life
    applyGameModeModifiers(this)
    this.attack = 1
    this.speed = 1
  }
}



/**
 * Mage unit implementation (ranged magic user, fires animated fireballs)
 */
class Mage extends RangedUnit {
  constructor(x, y, owner) {
    super(x, y, owner)
    this.spriteName = 'mage'
    this.life = 8
    this.maxLife = this.life // Set maxLife to match life
    applyGameModeModifiers(this)
    this.attack = 12
    this.speed = 0.8
    this.range = 5 * getTileSize()
    this.ProjectileType = FireballProjectile
    this.attackCooldown = 2000 // ms between fireball shots
  }
}

/**
 * Archer unit implementation (ranged bow user)
 */
class Archer extends RangedUnit {
  constructor(x, y, owner) {
    super(x, y, owner)
    this.spriteName = 'archer'
    this.life = 10
    this.maxLife = this.life
    applyGameModeModifiers(this)
    this.attack = 4 // Less than the life of a PeonSoldier: it never dies from a single arrow
    this.speed = 1.0
    this.range = 5 * getTileSize()
    this.attackCooldown = 1500 // ms between arrow shots
  }
}

/**
 * Soldier unit implementation (medium melee fighter)
 */
class Soldier extends MeleeUnit {
  constructor(x, y, owner) {
    super(x, y, owner)
    this.spriteName = 'human-soldier'
    this.life = 12
    this.maxLife = this.life // Set maxLife to match life
    applyGameModeModifiers(this)
    this.attack = 5
    this.speed = 0.925
  }
}



/**
 * Heavy Infantry unit implementation (stronger melee fighter)
 */
class HeavyInfantry extends MeleeUnit {
  constructor(x, y, owner) {
    super(x, y, owner)
    this.spriteName = 'soldier'
    this.life = 40
    this.maxLife = this.life // Set maxLife to match life
    applyGameModeModifiers(this)
    this.attack = 5
    this.range = 0.7 * getTileSize() // Shorter than the others, but at least 0.65: below, it cannot strike the next tile
    this.speed = 0.8
    this.damageFactors = { arrow: 0.5, fireball: 2 } // The armour stops arrows, not fire
  }
}

/**
 * Elite Warrior unit implementation (very strong melee fighter)
 */
class EliteWarrior extends MeleeUnit {
  constructor(x, y, owner) {
    super(x, y, owner)
    this.spriteName = 'warrior'
    this.life = 25
    this.maxLife = this.life // Set maxLife to match life
    applyGameModeModifiers(this)
    this.attack = 12
    this.speed = 0.85
    this.damageFactors = { fireball: 1 / 5 }
  }
}

/**
 * Knight unit implementation (fast rider, who goes for the workers first)
 */
class Knight extends MeleeUnit {
  constructor(x, y, owner) {
    super(x, y, owner)
    this.spriteName = 'knight'
    this.life = 20
    this.maxLife = this.life // Set maxLife to match life
    applyGameModeModifiers(this)
    this.attack = 6
    this.speed = 1.6
  }

  /** The workers around it. It does not cross the whole map for one: its whole side sees them, even far away. */
  isPreferredTarget(enemy) {
    return enemy instanceof WorkerUnit && distance(this.currentNode, enemy.currentNode) <= WORKER_HUNT_DISTANCE
  }
}
