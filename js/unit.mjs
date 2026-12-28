export {
  Archer, CombatUnit, EliteWarrior, GoldMiner, HeavyInfantry, LumberjackWorker, Mage, MeleeUnit, Peon, PeonSoldier, QuarryMiner, RangedUnit, Soldier, Unit, WaterCarrier, WorkerUnit
}

'use strict'

import { Building } from 'building'
import CONSTANTS from 'constants'
import { getMapDimensions, getTileSize } from 'dimensions'
import { updateSprite } from 'game'
import { ParticleEffect, createParticleEmitter } from 'particles'
import { searchPath, updateMapInWorker } from 'pathfinding'
import { FireballProjectile, Projectile } from 'projectile'
import { indicatorMap, removeProgressIndicator } from 'renderer'
import { after, getGameTime, nextUid, random } from 'simulation'
import { UNIT_SPRITE_SIZE, unitsSprites, unitsSpritesDescription } from 'sprites'
import gameState from 'state'
import { distance } from 'utils'

const PI = CONSTANTS.MATH.PI
const TENT_REEVALUATION_COOLDOWN = CONSTANTS.UNITS.TENT_REEVALUATION_COOLDOWN
const TERRAIN_TYPES = CONSTANTS.TERRAIN.TYPES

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
|   └── Lumberjack (wood)
|   └── QuarryMiner (stone)
|   └── WaterCarrier (water)
|   └── GoldMiner (gold)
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
 * - Sprite animation and direction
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
    this.walkParticleTimer = 0

    // Tasks management
    this.task = 'idle'
    
    // Path finding
    this.path = null
    this.goal = null
    
    // Timing
    this.spriteTimer = 0
    this.lastMoveUpdate = 0
    this.lastPathUpdate = -Infinity
    
    // Unit properties (to be set by subclasses)
    this.range = null
    this.life = null
    this.maxLife = null // Initialize maxLife
    this.speed = null
    this.attack = null
    this.spriteName = null
    this.sprite = null
    this.visibilityRange = getTileSize() * 5

    // Progress indicator properties
    this.showProgressIndicator = false
    this.indicatorColor = 0x0000BB
    this.progress = 0
  }

  /**
   * Properly cleanup object
   */
  async destroy() {
    this.path = null
    this.goal = null
    this.sprite = null
    
    if (indicatorMap?.has(this.uid)) {
      removeProgressIndicator(this.uid)
    }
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

      // Create death particles
      createParticleEmitter(ParticleEffect.UNIT_DEATH, {
        x: this.x + getTileSize()/2,
        y: this.y + getTileSize()/2,
        duration: 1000
      })
      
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
    const goalX = this.goal.currentNode?.x || this.goal.x;
    const goalY = this.goal.currentNode?.y || this.goal.y;
    const dist = distance({ x: this.currentNode.x, y: this.currentNode.y }, { x: goalX, y: goalY });
    return dist <= this.getEffectiveRange();
  }

  /**
   * Check if unit is near its goal
   * @returns {boolean} True if the unit is near its goal
   */
  isNearGoal() {
    if (!this.goal) return false;
    const goalX = this.goal.currentNode?.x || this.goal.x;
    const goalY = this.goal.currentNode?.y || this.goal.y;
    const dist = distance({ x: this.currentNode.x, y: this.currentNode.y }, { x: goalX, y: goalY });
    // Consider "near" as within 5 tiles or the unit's effective range * 2, whichever is larger
    return dist <= Math.max(5, this.getEffectiveRange() * 2);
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

    const newPath = await searchPath(startNodeX, startNodeY, this.goal.x, this.goal.y);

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
        this.goal.life -= this.attack * delay / 1000
      }

      // Add attack particles
      if (Math.random() < 0.36) { // 36% chance per attack tick
        const SPRITE_SIZE = getTileSize()
        let targetX, targetY
        
        // Get target position
        if (this.goal.currentNode) {
          // Unit target
          targetX = this.goal.x
          targetY = this.goal.y
        } else {
          // Building target
          targetX = this.goal.x * SPRITE_SIZE
          targetY = this.goal.y * SPRITE_SIZE
        }
        
        // Create attack particles
        createParticleEmitter(ParticleEffect.UNIT_ATTACK, {
          x: targetX + SPRITE_SIZE/2,
          y: targetY + SPRITE_SIZE/2,
          duration: 500,
          // customProps: {
          //   targetX: targetX,
          //   targetY: targetY
          // }
        })
      }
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

  /**
   * Move unit based on current path
   * @param {number} delay - Time elapsed since last update (ms)
   */
  move(delay) {
    const SPRITE_SIZE = getTileSize()
    const devX = ((this.nextNode.x * SPRITE_SIZE - this.x) * 3 + (this.nextNextNode.x * SPRITE_SIZE - this.x)) / 4
    const devY = ((this.nextNode.y * SPRITE_SIZE - this.y) * 3 + (this.nextNextNode.y * SPRITE_SIZE - this.y)) / 4
    const theta = Math.atan2(devY, devX) // For the sprite only
    const distanceToNode = Math.sqrt(devX * devX + devY * devY)
    // Not computed with cos() and sin(): their last digit depends on the browser, and so would the game
    const directionX = distanceToNode === 0 ? 1 : devX / distanceToNode
    const directionY = distanceToNode === 0 ? 0 : devY / distanceToNode
    const nodeForSpeedFactor = { x: Math.round(this.x / SPRITE_SIZE), y: Math.round(this.y / SPRITE_SIZE) }
    const speedModulation = 1.2 // Used to balance unit walking speed
    const speedFactor = Math.max(1/gameState.map[nodeForSpeedFactor.x][nodeForSpeedFactor.y].weight, 1/8) * speedModulation
    let vx = this.speed * (delay/1000) * directionX * speedFactor * SPRITE_SIZE
    let vy = this.speed * (delay/1000) * directionY * speedFactor * SPRITE_SIZE

    let type = 'static'
    if (this.isAtGoal()) {
      // Stop walking if arrived at goal
      vx = vy = 0
    }

    // Attack
    if(this.task === 'attack') {
      type = 'attack'
    }
    if(this.task === 'gathering') {
      type = 'lumberjack'
    }
    // Walk
    if(this.goal && Math.abs(vx) + Math.abs(vy) > 0) {
      type = 'walk'
      this.x += vx
      this.y += vy
      this.theta = theta

      if(distanceToNode < SPRITE_SIZE/3) {
        // we finally are on nextNode now
        this.currentNode.x = this.nextNode.x
        this.currentNode.y = this.nextNode.y
      }

      // Terrain walk particles
      if (gameState.settings.extraParticles) {
        this.walkParticleTimer += delay
        if (this.walkParticleTimer >= 250) {
          this.walkParticleTimer -= 250
          const tileX = Math.round(this.x / SPRITE_SIZE)
          const tileY = Math.round(this.y / SPRITE_SIZE)
          const tile = gameState.map[tileX]?.[tileY]
          if (tile) {
            const walkEffect = {
              GRASS: ParticleEffect.WALK_GRASS,
              SAND: ParticleEffect.WALK_SAND,
              WATER: ParticleEffect.WALK_WATER,
              TREE: ParticleEffect.WALK_TREE,
              DEPLETED_TREE: ParticleEffect.WALK_TREE,
            }[tile.type]
            if (walkEffect) {
              createParticleEmitter(walkEffect, {
                x: this.x + SPRITE_SIZE / 2,
                y: this.y + SPRITE_SIZE * 0.9,
                duration: 400
              })
            }
          }
        }
      }
    }

    this.sprite = this.updateSprite(type, -this.theta, delay)
  }

  /**
   * Update unit sprite based on state and direction
   * @param {string} type - Sprite type ('static', 'walk', 'attack')
   * @param {number} theta - Direction angle
   * @param {number} delay - Time elapsed since last update (ms)
   * @returns {PIXI.Texture} Updated sprite
   */
  updateSprite(type, theta = -PI/2, delay) {
    if(!unitsSpritesDescription) return
    const keys = Object.keys(unitsSpritesDescription[this.spriteName][type])

    this.spriteTimer = (this.spriteTimer + delay) % (keys.length * 300)
    const spriteVar = `_${this.spriteTimer / 300 | 0}`

    try {
      if(theta > -7*PI/12 && theta < -5*PI/12) {
        return unitsSprites[this.spriteName][type][spriteVar].s
      } else if(theta >= -5*PI/12 && theta < -PI/12) {
        return unitsSprites[this.spriteName][type][spriteVar].se
      } else if(theta >= -PI/12 && theta < PI/12) {
        return unitsSprites[this.spriteName][type][spriteVar].e
      } else if(theta >= PI/12 && theta < 5*PI/12) {
        return unitsSprites[this.spriteName][type][spriteVar].ne
      } else if(theta >= 5*PI/12 && theta < 7*PI/12) {
        return unitsSprites[this.spriteName][type][spriteVar].n
      } else if(theta >= 7*PI/12 && theta < 11*PI/12) {
        return unitsSprites[this.spriteName][type][spriteVar].nw
      } else if(theta >= 11*PI/12 || theta < -11*PI/12) {
        return unitsSprites[this.spriteName][type][spriteVar].w
      } else if(theta >= -11*PI/12 && theta < -7*PI/12) {
        return unitsSprites[this.spriteName][type][spriteVar].sw
      }
    } catch {}

    return this.sprite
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
    this.maxResources = 1

    // Task states
    this.task = 'idle' // 'idle', 'gathering', 'returning', 'assigned'
    this.assignedPath = null // Path assigned by a building

    this.timeSinceLastTask = 0
    this.lastTentReevaluationTime = -Infinity
    this.nearestTentCache = null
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

}

/**
 * Peon unit implementation
 */
class Peon extends WorkerUnit {
  constructor(x, y, owner) {
    super(x, y, owner)
    this.spriteName = 'human-worker'
    this.sprite = unitsSprites[this.spriteName]['static']['_0']['s']  
  }
}

/**
 * Specialized worker for gathering wood from trees
 * Can harvest trees, transport wood back to lumberjack buildings,
 * and track resource gathering progress.
 * 
 * Has unique behaviors for tree selection, harvesting, and resource depletion.
 */
class LumberjackWorker extends WorkerUnit {
  constructor(x, y, owner) {
    super(x, y, owner)
    this.spriteName = 'human-worker'
    this.sprite = unitsSprites[this.spriteName]['static']['_0']['s']

    // Specialized properties
    this.harvestRate = 0.2 // Wood per second
    this.maxResources = 1
    this.assignedBuilding = null // Reference to lumberjack building
    this.assignedTree = null // Remember which tree this worker is harvesting

    this.showProgressIndicator = true
    this.indicatorColor = 0x804729 // Brown for wood

    this.task = 'gathering'

    // Apply game mode modifiers after setting rates
    applyGameModeModifiers(this)
  }

  async handleTasks(delay, time) {
    // if(this.task === 'idle') return

    // Store previous task to detect changes
    const previousTask = this.task
    
    if(this.resources < this.maxResources) {
      this.task = 'gathering'
    } else {
      this.task = 'returning'
    }

    // If task has changed, clear path to force recalculation
    if(previousTask !== this.task) {
      this.path = null;
      this.lastPathUpdate = -Infinity; // Force immediate path recalculation
    }

    switch(this.task) {
      case 'gathering':
        await this.findTreeToHarvest(time)
        break
      case 'returning':
        this.goal = this.assignedBuilding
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
      case 'gathering':
        this.harvest(delay)
        break
      case 'returning':
        this.depositResources()
        break
    }
  }
  
  /**
   * Find and harvest trees
   */
  async findTreeToHarvest(time) {
    if (this.goal) return

    // First check if we have an assigned tree that still has resources
    if (this.assignedTree) {
      const tree = gameState.map[this.assignedTree.x]?.[this.assignedTree.y]
      if (tree?.type === 'TREE' && tree?.resource > 0) {
        // Continue with our assigned tree
        this.goal = this.assignedTree
        this.lastPathUpdate = time
        this.path = await searchPath(this.currentNode.x, this.currentNode.y, this.assignedTree.x, this.assignedTree.y)

        if (!this.path) {
          this.goal = null
          this.assignedTree = null
        }
        return
      } else {
        // Our assigned tree is gone, clear it
        this.assignedTree = null
      }
    }

    // Get a new tree from the assigned building's list
    const tree = this.assignedBuilding?.getNextHarvestableTree()

    if (tree) {
      // Remember this tree for future trips
      this.assignedTree = tree

      // Set goal immediately to prevent other workers from claiming this tree
      this.goal = tree
      this.lastPathUpdate = time
      this.path = await searchPath(this.currentNode.x, this.currentNode.y, tree.x, tree.y)

      // If pathfinding failed, clear the goal
      if (!this.path) {
        this.goal = null
        this.assignedTree = null
      }
    } else {
      // No tree found, stay idle
      this.task = 'idle'
    }
  }
  
  /**
   * Find and harvest trees
   */
  harvest(delay) {
    // Get the tree tile
    const tree = gameState.map[this.goal.x][this.goal.y]

    // Check if this is still a valid tree
    if (tree?.type === 'TREE' && tree?.resource > 0) {
      // Calculate how much to harvest (limited by what's left in the tree)
      const amountToHarvest = Math.min(
        this.harvestRate * delay / 1000,
        tree.resource,
        this.maxResources - this.resources
      )

      // Add to worker's carried resources
      this.resources += amountToHarvest

      // Update progress for indicator
      this.progress = this.resources / this.maxResources

      // Reduce tree's remaining resources
      tree.resource -= amountToHarvest

      // Add harvest particles (occasionally, not every tick)
      if (Math.random() < 0.28) { // 28% chance per tick
        createParticleEmitter(ParticleEffect.WOOD_HARVEST, {
          x: this.goal.x * getTileSize() + getTileSize() / 2,
          y: this.goal.y * getTileSize() + getTileSize() / 2,
          duration: 800
        })
      }

      // Check if tree is depleted
      if (tree.resource <= 0) {
        this.depleteTree({ x: this.goal.x, y: this.goal.y })
        this.goal = null
        this.path = null
      }
    } else {
      // Tree is no longer valid, clear assignment
      this.assignedTree = null
      this.goal = null
      this.path = null
    }
  }

  /**
   * Handle tree depletion
   * @param {Object} tree - The tree tile
   */
  async depleteTree(tree) {
    // Update the map tile
    gameState.map[tree.x][tree.y].type = 'DEPLETED_TREE'
    gameState.map[tree.x][tree.y].weight = TERRAIN_TYPES.GRASS.weight
    updateMapInWorker()

    updateSprite(tree.x, tree.y)

    // Clear our assigned tree since it's depleted
    this.assignedTree = null

    // Remove from lumberjack's tree list if applicable
    if (this.assignedBuilding) {
        this.assignedBuilding.removeTree(tree)
    }
  }
  
  /**
   * Deposit collected resources at lumberjack building
   */
  depositResources() {
    // If we're close to the building, deposit resources
    if (this.assignedBuilding) {
      if (this.resources > 0) {
          this.assignedBuilding.owner.addResource('wood', this.resources | 0)
          this.resources = 0
          this.progress = 0 // Reset progress after depositing
      }
    } else {
      // Assigned building as been probably destroyed
      this.task = 'idle'
    }

    this.goal = null
    this.path = null
  }
}


/**
 * Specialized worker for extracting stone from rock
 */
class QuarryMiner extends WorkerUnit {
  constructor(x, y, owner) {
    super(x, y, owner)
    this.spriteName = 'human-worker'
    this.sprite = unitsSprites[this.spriteName]['static']['_0']['s']

    // Specialized properties
    this.miningRate = 0.2 // Stone per second
    this.maxResources = 1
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
        if(this.goal === this.assignedBuilding) this.goal = null
        await this.findNearestTent().then(goal => this.goal = goal)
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
      this.miningRate * this.assignedBuilding.miningSpeed * delay / 1000,
      this.maxResources - this.resources
    )

    // Add to worker's carried resources
    this.resources += amountToMine

    // Update progress for indicator
    this.progress = this.resources / this.maxResources

    // Add mining particles (occasionally, not every tick)
    if (Math.random() < 0.28) { // 28% chance per tick
      createParticleEmitter(ParticleEffect.STONE_MINE, {
        x: this.goal.x * getTileSize() + getTileSize() / 2,
        y: this.goal.y * getTileSize() + getTileSize() / 2,
        duration: 800
      })
    }
  }

  /**
   * Deposit collected resources at quarry building
   */
  async findNearestTent() {
    const time = getGameTime()

    // If cached value is still valid, return it
    if (this.nearestTentCache && (time - this.lastTentReevaluationTime < TENT_REEVALUATION_COOLDOWN)) {
      return this.nearestTentCache
    }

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
          this.resources = 0
          this.progress = 0 // Reset progress after depositing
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
 */
class WaterCarrier extends WorkerUnit {
  constructor(x, y, owner) {
    super(x, y, owner)
    this.spriteName = 'human-worker'
    this.sprite = unitsSprites[this.spriteName]['static']['_0']['s']

    // Specialized properties
    this.collectionRate = 0.2 // Water per second
    this.maxResources = 1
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
        this.goal = this.assignedBuilding
        break
      case 'returning':
        if(this.goal === this.assignedBuilding) this.goal = null
        await this.findNearestTent().then(goal => this.goal = goal)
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
    // Calculate how much to collect
    const amountToCollect = Math.min(
      this.collectionRate * delay / 1000,
      this.maxResources - this.resources
    )

    // Add to worker's carried resources
    this.resources += amountToCollect

    // Update progress for indicator
    this.progress = this.resources / this.maxResources

    // Add collection particles (occasionally)
    if (Math.random() < 0.28) { // 28% chance per tick
      createParticleEmitter(ParticleEffect.WATER_COLLECT, {
        x: this.goal.x * getTileSize() + getTileSize() / 2,
        y: this.goal.y * getTileSize() + getTileSize() / 2,
        duration: 800
      })
    }
  }

  /**
   * Find the nearest tent to return water to
   * @returns {Object|null} The nearest tent or null if none found
   */
  async findNearestTent() {
    const time = getGameTime()

    // If cached value is still valid, return it
    if (this.nearestTentCache && (time - this.lastTentReevaluationTime < TENT_REEVALUATION_COOLDOWN)) {
      return this.nearestTentCache
    }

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
        this.resources = 0
        this.progress = 0 // Reset progress after depositing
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
    this.sprite = unitsSprites[this.spriteName]['static']['_0']['s']

    // Specialized properties
    this.miningRate = 0.2 // Gold per second
    this.maxResources = 1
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
        if(this.goal === this.assignedBuilding) this.goal = null
        await this.findNearestTent().then(goal => this.goal = goal)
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
      this.miningRate * this.assignedBuilding.miningSpeed * delay / 1000,
      this.maxResources - this.resources
    )

    // Add to worker's carried resources
    this.resources += amountToMine

    // Update progress for indicator
    this.progress = this.resources / this.maxResources

    // Add mining particles (occasionally, not every tick)
    if (Math.random() < 0.28) { // 28% chance per tick
      createParticleEmitter(ParticleEffect.GOLD_SPARKLE, {
        x: this.goal.x * getTileSize() + getTileSize() / 2,
        y: this.goal.y * getTileSize() + getTileSize() / 2,
        duration: 800
      })
    }
  }

  /**
   * Find the nearest tent to return gold to
   * @returns {Object|null} The nearest tent or null if none found
   */
  async findNearestTent() {
    const time = getGameTime()

    // If cached value is still valid, return it
    if (this.nearestTentCache && (time - this.lastTentReevaluationTime < TENT_REEVALUATION_COOLDOWN)) {
      return this.nearestTentCache
    }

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
        this.resources = 0
        this.progress = 0 // Reset progress after depositing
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
  }

  async handleTasks(delay, time) {
    this.timeSinceLastTargetReevaluation = (this.timeSinceLastTargetReevaluation || 0) + delay

    // If current goal is dead or invalid, try to find a nearby enemy quickly
    if (this.goal && this.goal.life <= 0) {
      const deadTargetPos = this.goal.currentNode ?? { x: this.goal.x, y: this.goal.y }
      this.goal = null
      this.path = null

      // Quick scan: find enemies near the dead target without pathfinding
      const nearbyEnemy = this.findNearbyEnemy(deadTargetPos, 15) // Within 15 tiles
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
        const explorationDelay = random() * 1000
        after(explorationDelay, () => {
          this.findPathToUnexploredTile().then(newExplorePath => {
            if (newExplorePath) {
              this.path = newExplorePath
              this.lastPathUpdate = time
              this.lastExplorationUpdate = time // Track when exploration path was updated
              this.task = 'explore' // Set task to explore
            } else {
              this.task = 'idle' // No enemies and no unexplored areas, remain idle
            }
          })
        })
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

    for (const enemy of enemies) {
      if (enemy.life <= 0) continue // Skip dead enemies

      const enemyPos = enemy.currentNode ?? { x: enemy.x, y: enemy.y }
      const dist = distance(referencePos, enemyPos)

      if (dist < nearestDistance) {
        nearestDistance = dist
        nearestEnemy = enemy
      }
    }

    return nearestEnemy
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
      //.filter(enemy => distance(this.currentNode, enemy.currentNode ?? { x: enemy.x, y: enemy.y }) < this.visibilityRange * 2) // Only consider enemies within 2x visibility range
      .map(enemy => {
        return { enemy, distance: distance(this.currentNode, enemy.currentNode ?? { x: enemy.x, y: enemy.y }) || 1 }
      })
      .sort((a, b) => a.distance - b.distance)
      //.slice(0, 4)

    if (enemies.length > 0) {
      const nearestEnemy = enemies[0].enemy
      let tempPath
      if (nearestEnemy instanceof Unit) {
        tempPath = await searchPath(this.nextNextNode?.x ?? (this.nextNode?.x ?? this.currentNode.x), this.nextNextNode?.y ?? (this.nextNode?.y ?? this.currentNode.y), nearestEnemy.nextNode?.x ?? nearestEnemy.currentNode.x, nearestEnemy.nextNode?.y ?? nearestEnemy.currentNode.y)
      } else {
        // Buildings are not using CurrentNode
        tempPath = await searchPath(this.nextNextNode?.x ?? (this.nextNode?.x ?? this.currentNode.x), this.nextNextNode?.y ?? (this.nextNode?.y ?? this.currentNode.y), nearestEnemy.x, nearestEnemy.y)
      }

      if (!tempPath) return null // This enemy cannot be reached
      path = tempPath
      this.goal = nearestEnemy

      if(this.nextNode) return [this.currentNode, this.nextNode, ...path]
      if(this.currentNode) return [this.currentNode, ...path]
      return path
    }

    return null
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

    if (bestUnexploredTile) {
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
    if (this.goal?.life <= 0) {
      this.kills++
      this.gainExperience(5)
    }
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
        this.goal.life -= this.attack

        const SPRITE_SIZE = getTileSize()
        let targetX, targetY
        if (this.goal.currentNode) {
          targetX = this.goal.x
          targetY = this.goal.y
        } else {
          targetX = this.goal.x * SPRITE_SIZE
          targetY = this.goal.y * SPRITE_SIZE
        }
        createParticleEmitter(ParticleEffect.UNIT_ATTACK, {
          x: targetX + SPRITE_SIZE / 2,
          y: targetY + SPRITE_SIZE / 2,
          duration: 500,
        })
      }
    }

    // Credit kill/XP when the target dies
    if (this.goal?.life <= 0) {
      this.kills++
      this.gainExperience(5)
    }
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
  }
}

/**
 * Peon soldier unit implementation
 */
class PeonSoldier extends MeleeUnit {
  constructor(x, y, owner) {
    super(x, y, owner)
    this.spriteName = 'human-worker'
    this.sprite = unitsSprites[this.spriteName]['static']['_0']['s']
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
    this.sprite = unitsSprites[this.spriteName]['static']['_0']['s']
    this.life = 8
    this.maxLife = this.life // Set maxLife to match life
    applyGameModeModifiers(this)
    this.attack = 12
    this.speed = 0.8
    this.range = 5 * getTileSize()
    this.attackCooldown = 2000 // ms between fireball shots
    this.attackTimer = 0
  }

  /**
   * Fire a fireball at the goal instead of applying continuous damage.
   */
  attackEnemy(delay) {
    this.attackTimer += delay
    if (this.attackTimer >= this.attackCooldown) {
      this.attackTimer -= this.attackCooldown
      if (this.goal?.life > 0) {
        const SPRITE_SIZE = getTileSize()
        new FireballProjectile(this.x + SPRITE_SIZE / 2, this.y + SPRITE_SIZE / 2, this.goal, this.attack)
      }
    }
    // Credit kill/XP when the target dies (from a previous fireball hit)
    if (this.goal?.life <= 0) {
      this.kills++
      this.gainExperience(5)
    }
  }
}

/**
 * Archer unit implementation (ranged bow user)
 */
class Archer extends RangedUnit {
  constructor(x, y, owner) {
    super(x, y, owner)
    this.spriteName = 'archer'
    this.sprite = unitsSprites[this.spriteName]['static']['_0']['s']
    this.life = 10
    this.maxLife = this.life
    applyGameModeModifiers(this)
    this.attack = 8
    this.speed = 1.0
    this.range = 5 * getTileSize()
    this.attackCooldown = 1500 // ms between arrow shots
    this.attackTimer = 0
  }

  /**
   * Fire a projectile at the goal instead of applying continuous damage.
   * Inherits kill/XP tracking from CombatUnit via the post-hit life check.
   */
  attackEnemy(delay) {
    this.attackTimer += delay
    if (this.attackTimer >= this.attackCooldown) {
      this.attackTimer -= this.attackCooldown
      if (this.goal?.life > 0) {
        const SPRITE_SIZE = getTileSize()
        new Projectile(this.x + SPRITE_SIZE / 2, this.y + SPRITE_SIZE / 2, this.goal, this.attack)
      }
    }
    // Credit kill/XP when the target dies (from a previous arrow hit)
    if (this.goal?.life <= 0) {
      this.kills++
      this.gainExperience(5)
    }
  }
}

/**
 * Soldier unit implementation (medium melee fighter)
 */
class Soldier extends MeleeUnit {
  constructor(x, y, owner) {
    super(x, y, owner)
    this.spriteName = 'human-soldier'
    this.sprite = unitsSprites[this.spriteName]['static']['_0']['s']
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
    this.sprite = unitsSprites[this.spriteName]['static']['_0']['s']
    this.life = 40
    this.maxLife = this.life // Set maxLife to match life
    applyGameModeModifiers(this)
    this.attack = 5
    this.range = 0.5 * getTileSize()
    this.speed = 0.8
  }
}

/**
 * Elite Warrior unit implementation (very strong melee fighter)
 */
class EliteWarrior extends MeleeUnit {
  constructor(x, y, owner) {
    super(x, y, owner)
    this.spriteName = 'warrior'
    this.sprite = unitsSprites[this.spriteName]['static']['_0']['s']
    this.life = 25
    this.maxLife = this.life // Set maxLife to match life
    applyGameModeModifiers(this)
    this.attack = 12
    this.speed = 0.85
  }
}