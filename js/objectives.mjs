// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2024 Pixel Fortress contributors

export {
  initPhaseGoals,
  resetGoals,
  getGoals,
  areAllGoalsComplete,
  setWaveUnits,
  setOnPhaseComplete
}

'use strict'

import { getChests } from 'chests'
import { after } from 'simulation'
import gameState from 'state'
import { getExplorationPercent } from 'visibility'

// ── Runtime state ──────────────────────────────────────────────

let _goals = []          // GoalState[]
let _waveUnits = new Map() // waveTag → Unit[], dead or alive. A wave may be sent before the phase that asks to kill it
let _unsubscribers = []

// Callback invoked when all goals in the current phase are complete
let _onPhaseComplete = null
let _isStarting = false // The goals of the phase are being set up

function setOnPhaseComplete(callback) {
  _onPhaseComplete = callback
}

// ── Public API ─────────────────────────────────────────────────

/**
 * Initialize goals for a phase. Clears previous goals and event subscriptions.
 * @param {object[]} goalConfigs - Array of goal config objects from level JSON
 */
function initPhaseGoals(goalConfigs) {
  _clearGoals()

  _goals = goalConfigs.map(cfg => ({
    ...cfg,
    completed: false,
    progress: 0
  }))

  _isStarting = true
  _goals.forEach(goal => _setupEvaluator(goal))
  _isStarting = false
  gameState.events.emit('objectives-changed', _goals)
  _endPhaseIfComplete()
}

function resetGoals() {
  _clearGoals()
  _waveUnits.clear()
}

function _clearGoals() {
  _unsubscribers.forEach(fn => fn())
  _unsubscribers = []
  _goals = []
}

function getGoals() {
  return _goals
}

function areAllGoalsComplete() {
  return _goals.length > 0 && _goals.every(g => g.completed)
}

/**
 * Register units belonging to a wave, for kill_units goal tracking.
 * @param {string} waveTag
 * @param {object[]} units - Unit instances
 */
function setWaveUnits(waveTag, units) {
  _waveUnits.set(waveTag, [...(_waveUnits.get(waveTag) ?? []), ...units])
}

// ── Goal evaluators ────────────────────────────────────────────

function _complete(goal) {
  if (goal.completed) return
  goal.completed = true
  goal.progress = 1
  gameState.events.emit('objectives-changed', _goals)
  _endPhaseIfComplete()
}

function _endPhaseIfComplete() {
  if (!_isStarting && areAllGoalsComplete()) _onPhaseComplete?.()
}

function _setupEvaluator(goal) {
  switch (goal.type) {
    case 'has_buildings':
      return _evalHasBuildings(goal)
    case 'has_resources':
      return _evalHasResources(goal)
    case 'has_units':
      return _evalHasUnits(goal)
    case 'has_specialized':
      return _evalHasSpecialized(goal)
    case 'sell_resources':
      return _evalSellResources(goal)
    case 'upgrade_building':
      return _evalUpgradeBuilding(goal)
    case 'explore_percent':
      return _evalExplorePercent(goal)
    case 'kill_units':
      return _evalKillUnits(goal)
    case 'kill_building':
      return _evalKillBuilding(goal)
    case 'kill_workers':
      return _evalKillWorkers(goal)
    case 'research':
      return _evalResearch(goal)
    case 'survive':
      return _evalSurvive(goal)
    case 'open_chests':
      return _evalOpenChests(goal)
    case 'eliminate_player':
      return _evalEliminatePlayer(goal)
    default:
      console.warn(`[objectives] Unknown goal type: ${goal.type}`)
  }
}

// ── has_buildings: own N buildings of type key ─────────────────

function _evalHasBuildings(goal) {
  const check = () => {
    if (goal.completed) return
    const count = _countBuildings(goal.buildingKey)
    goal.progress = Math.min(1, count / goal.count)
    if (count >= goal.count) _complete(goal)
    else gameState.events.emit('objectives-changed', _goals)
  }
  check() // initial check
  _unsubscribers.push(
    gameState.events.on('building-built', ({ player }) => {
      if (player === gameState.humanPlayer) check()
    })
  )
  _unsubscribers.push(
    gameState.events.on('building-destroyed', ({ owner }) => {
      if (owner === gameState.humanPlayer) check()
    })
  )
}

function _countBuildings(key) {
  return (gameState.humanPlayer?.getBuildings() || []).filter(b => b.type?.key === key).length
}

// ── has_resources: currently hold N of resource ────────────────

function _evalHasResources(goal) {
  const check = () => {
    if (goal.completed) return
    const amount = gameState.humanPlayer?.getResources()?.[goal.resource] || 0
    goal.progress = Math.min(1, amount / goal.amount)
    if (amount >= goal.amount) _complete(goal)
    else gameState.events.emit('objectives-changed', _goals)
  }
  check()
  _unsubscribers.push(
    gameState.events.on('resource-gathered', ({ player }) => {
      if (player === gameState.humanPlayer) check()
    })
  )
  // Also check when resources are spent (player might have lost resources)
  _unsubscribers.push(
    gameState.events.on('resource-spent', ({ player }) => {
      if (player === gameState.humanPlayer) check()
    })
  )
}

// ── has_units: have N alive units of class name ────────────────

function _evalHasUnits(goal) {
  const check = () => {
    if (goal.completed) return
    const count = (gameState.humanPlayer?.getUnits() || []).filter(u => u.constructor.name === goal.unitClass).length
    goal.progress = Math.min(1, count / goal.count)
    if (count >= goal.count) _complete(goal)
    else gameState.events.emit('objectives-changed', _goals)
  }
  check()
  _unsubscribers.push(gameState.events.on('unit-produced', ({ player }) => {
    if (player === gameState.humanPlayer) check()
  }))
  _unsubscribers.push(gameState.events.on('unit-killed', ({ owner }) => {
    if (owner === gameState.humanPlayer) check()
  }))
}

// ── has_specialized: own N buildings of specialized type ───────

function _evalHasSpecialized(goal) {
  const check = () => {
    if (goal.completed) return
    const count = _countBuildings(goal.buildingKey)
    goal.progress = Math.min(1, count / goal.count)
    if (count >= goal.count) _complete(goal)
    else gameState.events.emit('objectives-changed', _goals)
  }
  check()
  for (const event of ['building-specialized', 'tower-specialized']) {
    _unsubscribers.push(gameState.events.on(event, ({ player }) => {
      if (player === gameState.humanPlayer) check()
    }))
  }
}

// ── sell_resources: earn N money via Market (cumulative) ────────

function _evalSellResources(goal) {
  let earned = 0
  _unsubscribers.push(
    gameState.events.on('money-earned', ({ amount, player }) => {
      if (goal.completed || player !== gameState.humanPlayer) return
      earned += amount
      goal.progress = Math.min(1, earned / goal.amount)
      if (earned >= goal.amount) _complete(goal)
      else gameState.events.emit('objectives-changed', _goals)
    })
  )
}

// ── upgrade_building: have a building at targetLevel ───────────

function _evalUpgradeBuilding(goal) {
  const check = () => {
    if (goal.completed) return
    const has = (gameState.humanPlayer?.getBuildings() || []).some(
      b => b.type?.key === goal.buildingKey && b.level >= goal.targetLevel
    )
    if (has) _complete(goal)
  }
  check()
  _unsubscribers.push(gameState.events.on('building-upgraded', ({ player }) => {
    if (player === gameState.humanPlayer) check()
  }))
}

// ── explore_percent: explored N% of the map ───────────────────

function _evalExplorePercent(goal) {
  const check = () => {
    if (goal.completed) return
    const pct = getExplorationPercent()
    const previousProgress = goal.progress
    goal.progress = Math.min(1, pct / goal.percent)
    if (pct >= goal.percent) _complete(goal)
    // Many tiles are explored at once: only tell when the progress changes by a whole percent
    else if (Math.round(goal.progress * 100) !== Math.round(previousProgress * 100)) gameState.events.emit('objectives-changed', _goals)
  }
  check()
  _unsubscribers.push(gameState.events.on('tile-explored', ({ teamId }) => {
    if (teamId === 'human') check()
  }))
}

// ── kill_units: kill all units tagged to a wave ────────────────

function _evalKillUnits(goal) {
  const check = () => {
    const units = _waveUnits.get(goal.waveTag)
    if (goal.completed || !units) return // The wave may come later
    const killed = units.filter(unit => unit.life <= 0).length
    if (killed === units.length) return _complete(goal)
    if (killed / units.length === goal.progress) return
    goal.progress = killed / units.length
    gameState.events.emit('objectives-changed', _goals)
  }
  check()
  _unsubscribers.push(gameState.events.on('unit-killed', check))
  _unsubscribers.push(gameState.events.on('campaign-wave-sent', check)) // Nobody comes from an eliminated player
}

// ── kill_building: destroy a building of type owned by target ──

function _evalKillBuilding(goal) {
  // The army does not wait for the order: it may have destroyed the last one in a previous phase
  const isStanding = (player) => player.getBuildings().some(({ type, life }) => type?.key === goal.buildingKey && life > 0)
  if (goal.targetPlayer === 'ai' && !gameState.aiPlayers.some(isStanding)) return _complete(goal)

  _unsubscribers.push(
    gameState.events.on('building-destroyed', ({ building, owner }) => {
      if (goal.completed) return
      if (building.type?.key !== goal.buildingKey) return
      const isTargetAi = goal.targetPlayer === 'ai' && owner !== gameState.humanPlayer
      if (isTargetAi) _complete(goal)
    })
  )
}

// ── kill_workers: kill N enemy workers ─────────────────────────

function _evalKillWorkers(goal) {
  // Without a Tent, no new worker comes: the goal could never be reached
  const check = () => {
    if (!gameState.aiPlayers.some(player => player.getTents().some(({ life }) => life > 0))) _complete(goal)
  }
  check()
  _unsubscribers.push(gameState.events.on('building-destroyed', check))

  let killed = 0
  _unsubscribers.push(gameState.events.on('unit-killed', ({ unit, owner }) => {
    if (goal.completed || !unit.isWorker || owner === gameState.humanPlayer || unit.lastHitBy !== gameState.humanPlayer) return
    killed++
    goal.progress = Math.min(1, killed / goal.count)
    if (killed >= goal.count) _complete(goal)
    else gameState.events.emit('objectives-changed', _goals)
  }))
}

// ── research: have found N improvements in a University ────────

function _evalResearch(goal) {
  const check = () => {
    if (goal.completed) return
    const found = Object.values(gameState.humanPlayer.research).reduce((sum, level) => sum + level, 0)
    goal.progress = Math.min(1, found / goal.count)
    if (found >= goal.count) _complete(goal)
    else gameState.events.emit('objectives-changed', _goals)
  }
  check()
  _unsubscribers.push(gameState.events.on('research-finished', ({ player }) => {
    if (player === gameState.humanPlayer) check()
  }))
}

// ── eliminate_player: this AI has no Tent left (levels whose ai.eliminates is true) ──

function _evalEliminatePlayer(goal) {
  const check = () => {
    if (gameState.aiPlayers.find(({ id }) => id === goal.player)?.isEliminated) _complete(goal)
  }
  check()
  _unsubscribers.push(gameState.events.on('player-eliminated', check))
}

// ── survive: still there `seconds` after the start of the phase ──

function _evalSurvive(goal) {
  let isOver = false
  after(goal.seconds * 1000, () => { if (!isOver) _complete(goal) })
  _unsubscribers.push(() => { isOver = true })
}

// ── open_chests: have opened N chests since the start of the level ──

function _evalOpenChests(goal) {
  const check = () => {
    if (goal.completed) return
    const { openedChests } = gameState.humanPlayer
    goal.progress = Math.min(1, openedChests / goal.count)
    // The enemy may have opened the others: the goal could never be reached
    if (openedChests >= goal.count || getChests().length === 0) _complete(goal)
    else gameState.events.emit('objectives-changed', _goals)
  }
  check()
  _unsubscribers.push(gameState.events.on('chest-opened', check))
}
