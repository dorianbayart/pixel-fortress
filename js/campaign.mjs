// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2024 Pixel Fortress contributors

export {
  initCampaign,
  resetCampaign,
  onGameLoop,
  isAllowedBuilding,
  isTentProductionEnabled,
  isSpecializationDisabled,
  getMaxPeons
}

'use strict'

import { setChests } from 'chests'
import { initPhaseGoals, resetGoals, setWaveUnits, setOnPhaseComplete } from 'objectives'
import { random } from 'simulation'
import gameState from 'state'

// ── Internal state ─────────────────────────────────────────────

const HOUR_CHANGE = 6000 // Between the light of two phases (ms)

let _levelConfig = null
let _currentPhaseIndex = -1
let _campaignElapsedMs = 0
let _phaseElapsedMs = 0
let _executedEntries = new Set()    // entries of the AI script already executed
let _phaseStartHour = null           // hour when the current phase started, if the level chooses the hours
let _aiHomes = {}                   // where the waves of each AI come from, even once its Tent is destroyed
let _active = false

// ── Public API ─────────────────────────────────────────────────

/**
 * Initialize campaign with a pre-fetched level config object (synchronous).
 * Called from init.mjs after startGame() completes.
 * @param {object} levelConfig - Parsed JSON from campaigns/*.json
 */
function initCampaign(levelConfig) {
  _levelConfig = levelConfig
  _currentPhaseIndex = -1
  _campaignElapsedMs = 0
  _executedEntries.clear()
  _active = true

  // Apply starting resources to human player
  if (levelConfig.startingResources && gameState.humanPlayer) {
    gameState.humanPlayer.updateResources(levelConfig.startingResources)
  }

  // Without it, the enemy only has its first buildings and the waves of the script
  gameState.campaignNormalAiEnabled = levelConfig.ai?.enabled === true

  gameState.campaignEliminatesAi = levelConfig.ai?.eliminates === true

  _aiHomes = {}
  for (const player of gameState.aiPlayers ?? []) {
    const tent = player.getTents()[0]
    if (tent) _aiHomes[player.id] = { x: tent.x, y: tent.y }
  }

  if (levelConfig.chests) setChests(levelConfig.chests)

  // Register phase completion callback so objectives.mjs can notify us
  setOnPhaseComplete(_advancePhase)

  // Enter first phase
  _enterPhase(0)
}

function resetCampaign() {
  resetGoals()
  _active = false
  _levelConfig = null
  _currentPhaseIndex = -1
  _campaignElapsedMs = 0
  _executedEntries.clear()
  _aiHomes = {}
  // Reset gameState campaign flags to defaults
  gameState.campaignAllowedBuildings = null
  gameState.campaignRestrictSpecialization = false
  gameState.campaignTentProductionEnabled = true
  gameState.campaignMaxPeons = null
  gameState.campaignPeonsMatchBuilding = null
  gameState.campaignNormalAiEnabled = false
  gameState.campaignEliminatesAi = false
  gameState.campaignHour = null
}

/**
 * Called every simulation tick. Evaluates time-based AI script triggers.
 * @param {number} elapsedMs - Game time elapsed since the last tick (ms)
 */
function onGameLoop(elapsedMs) {
  if (!_active || !_levelConfig) return
  _campaignElapsedMs += elapsedMs
  _phaseElapsedMs += elapsedMs
  _updateHour()

  const phaseId = _levelConfig.phases[_currentPhaseIndex]?.id
  _executeScript(entry => {
    if (entry.trigger !== 'on_time' || (entry.phaseId && entry.phaseId !== phaseId)) return false
    // Nobody comes from an eliminated player: do not make the human player wait for its wave
    if (entry.action === 'send_wave' && _getAi(entry)?.isEliminated) return true
    return (entry.phaseId ? _phaseElapsedMs : _campaignElapsedMs) >= entry.seconds * 1000
  })
}

function isAllowedBuilding(key) {
  const allowed = gameState.campaignAllowedBuildings
  return !allowed || allowed.includes(key)
}

function isTentProductionEnabled() {
  return gameState.campaignTentProductionEnabled
}

function isSpecializationDisabled() {
  return gameState.campaignRestrictSpecialization
}

function getMaxPeons() {
  return gameState.campaignMaxPeons
}

// ── Phase management ───────────────────────────────────────────

function _enterPhase(index) {
  if (!_levelConfig || index >= _levelConfig.phases.length) return

  _currentPhaseIndex = index
  _phaseElapsedMs = 0
  _phaseStartHour = gameState.campaignHour
  const phase = _levelConfig.phases[index]

  // Apply restrictions for this phase
  _applyRestrictions(phase.restrictions || {})
  _updateHour()

  // The UI shows the new phase: allowed buildings, banner, story
  gameState.events.emit('campaign-phase-changed', { phaseIndex: index, phase })

  _executeScript(entry => entry.trigger === 'on_phase_start' && entry.phaseId === phase.id)

  // Last: the goals may already be reached, and the next phase then starts at once
  initPhaseGoals(phase.goals || [])
}

function _advancePhase() {
  if (!_levelConfig) return
  const completedPhase = _levelConfig.phases[_currentPhaseIndex]
  const nextIndex = _currentPhaseIndex + 1

  // Fire on_phase_complete triggers for the phase that just finished
  if (completedPhase) {
    _executeScript(entry => entry.trigger === 'on_phase_complete' && entry.phaseId === completedPhase.id)
  }

  if (nextIndex >= _levelConfig.phases.length) {
    _onLevelComplete()
  } else {
    _enterPhase(nextIndex)
  }
}

function _applyRestrictions(restrictions) {
  gameState.campaignTentProductionEnabled = restrictions.tentProduction !== false
  gameState.campaignMaxPeons = restrictions.maxPeons ?? null
  gameState.campaignPeonsMatchBuilding = restrictions.peonsMatchBuilding ?? null
  gameState.campaignAllowedBuildings = restrictions.allowedBuildings ?? null
  gameState.campaignRestrictSpecialization = restrictions.disableSpecialization === true
}

/**
 * A phase may choose its light: `hours` is [hour at its start, hour at its end, seconds between them], then it stays there.
 * The hours go on after midnight (26 is 2 in the morning). Between two phases, the light changes in a few seconds.
 */
function _updateHour() {
  const { hours } = _levelConfig.phases[_currentPhaseIndex]
  if (!hours) {
    gameState.campaignHour = null
    return
  }
  const [from, to, seconds] = hours
  const hour = from + (to - from) * Math.min(1, _phaseElapsedMs / (seconds * 1000))
  const start = _phaseStartHour ?? hour
  gameState.campaignHour = start + (hour - start) * Math.min(1, _phaseElapsedMs / HOUR_CHANGE)
}

// ── Level completion ───────────────────────────────────────────

function _onLevelComplete() {
  _active = false
  gameState.gameStatus = 'win'
}

// ── AI script execution ────────────────────────────────────────

/*
 * An entry of `ai.script` is an `action` and its `trigger`:
 * - on_phase_start, on_phase_complete: of the phase `phaseId`;
 * - on_time: `seconds` after the start of the phase `phaseId`, only while it lasts. Without `phaseId`, after the start of the level.
 */

/** Execute the entries of the script that are due, once each. */
function _executeScript(isDue) {
  for (const entry of _levelConfig.ai?.script || []) {
    if (_executedEntries.has(entry) || !isDue(entry)) continue
    _executedEntries.add(entry)
    _executeScriptEntry(entry)
  }
}

function _executeScriptEntry(entry) {
  switch (entry.action) {
    case 'send_wave':
      _spawnWave(entry)
      break
    case 'enable_normal_ai':
      gameState.campaignNormalAiEnabled = true
      break
    default:
      console.warn(`[campaign] Unknown AI script action: ${entry.action}`)
  }
}

function _getAi({ player = 'ai_1' }) {
  return gameState.aiPlayers?.find(({ id }) => id === player)
}

/**
 * Spawn a scripted wave of units for an AI: `player` of the entry, the first one by default.
 * It comes from its Tent, or from the tile `from`: it then knows where the player is, and goes there.
 * Spawned units are registered with objectives.mjs for kill_units goal tracking.
 */
function _spawnWave(entry) {
  const aiPlayer = _getAi(entry)
  if (!aiPlayer || !_aiHomes[aiPlayer.id]) return

  const { x: spawnX, y: spawnY } = entry.from ?? _aiHomes[aiPlayer.id]
  const target = gameState.humanPlayer.getTents()[0]
  const spawnedUnits = []

  const unitMethodMap = {
    'Peon': 'addWorker',
    'Soldier': 'addSoldier',
    'Archer': 'addArcher',
    'Mage': 'addMage',
    'HeavyInfantry': 'addHeavyInfantry',
    'EliteWarrior': 'addEliteWarrior',
    'Knight': 'addKnight',
    'PeonSoldier': 'addPeonSoldier'
  }

  // An eliminated player sends nobody: its wave is already beaten
  for (const unitDef of aiPlayer.isEliminated ? [] : entry.units || []) {
    const method = unitMethodMap[unitDef.unitClass]
    if (!method || typeof aiPlayer[method] !== 'function') {
      console.warn(`[campaign] Unknown unit class for wave: ${unitDef.unitClass}`)
      continue
    }
    const count = unitDef.count || 1
    for (let i = 0; i < count; i++) {
      // Slightly offset each unit from the tent position
      const offsetX = spawnX + (random() * 4 - 2) | 0
      const offsetY = spawnY + (random() * 4 - 2) | 0
      const unit = aiPlayer[method](offsetX, offsetY)
      if (unit) {
        // Apply custom HP if specified (boss units)
        if (unitDef.hp !== undefined) {
          unit.life = unitDef.hp
          unit.maxLife = unitDef.hp
        }
        if (entry.from && target) unit.destination = { x: target.x, y: target.y }
        spawnedUnits.push(unit)
      }
    }
  }

  // Register units with objectives for kill_units tracking
  if (entry.waveTag) {
    setWaveUnits(entry.waveTag, spawnedUnits)
  }
  gameState.events.emit('campaign-wave-sent', { waveTag: entry.waveTag })
}

