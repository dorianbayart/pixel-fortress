// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) Pixel Fortress contributors
export {
  handleMouseInteraction, initUI, mouse, setupEventListeners, setupGameMenuEventListeners, showDebugMessage, updateUI, recreateUIElements
}

'use strict'

import { requestAction } from 'actions'
import { playClickSound, playCloseSound, playConfirmSound } from 'audio'
import { Building, WorkerBuilding } from 'building'
import CONSTANTS from 'constants'
import { t, getLanguage } from 'i18n'
import { getCanvasDimensions, getMapDimensions, getTileSize } from 'dimensions'
import { DEBUG, drawBack, toggleDebug } from 'globals'
import { getHiddenBuildings } from 'lastSeen'
import { exportMapToJSON } from 'maps'
import { resetNarratives } from 'narrative'
import { ParticleEffect, createParticleEmitter } from 'particles'
import { askToConfirm, formatGameTime, isAskingToConfirm, stopAskingToConfirm, updatePauseMenu } from 'pauseMenu'
import * as PIXI from 'pixijs'
import { getLevelStats, recordLevelComplete, saveGameStats } from 'playerStats'
import { app, containers, createRangeCircle, indicatorMap, updateZoom, unitSpriteMap, backgroundSpriteMap, worldObjectSpriteMap, getRenderStats } from 'renderer'
import gameState from 'state'
import { getPathfindingStats } from 'pathfinding'
import { getBuildingSprite } from 'unitSprites'
import { viewportChange } from 'viewport'
import { isPositionExplored, isPositionVisible } from 'visibility'

const UI_FONTS = CONSTANTS.UI.FONTS

// Mouse object (will be initialized in initUI)
let mouse = null
let elapsedUI = -5000

// UI elements
let statsText = null
let statsBackground = null

// building placement
let buildingPreviewSprite = null
let isValidPlacement = false
let selectedBuildingType = null

// DOM-based HUD state
let selectedBuildingIndex = -1
let currentSpecMode = false
let panelUpdates = [] // What the building panel shows and changes while it is open: see keepUpToDate()
let playerWithResourcesShown = null
let keptIcons = [] // See keepIcons()
let _gameModeMenuBtnBound = null

function getBuildingList() {
  const all = [
    Building.TYPES.LUMBERJACK,
    Building.TYPES.QUARRY,
    Building.TYPES.WELL,
    Building.TYPES.GOLD_MINE,
    Building.TYPES.TENT,
    Building.TYPES.TOWER,
    Building.TYPES.MARKET,
    Building.TYPES.UNIVERSITY,
  ]
  const allowed = gameState.campaignAllowedBuildings
  if (!allowed) return all
  return all.filter(bt => allowed.includes(bt.key))
}

const RESOURCE_IMG = {
  wood: 'assets/buildings/wood.png',
  stone: 'assets/buildings/rock.png',
  gold: 'assets/buildings/gold-ore.png',
  water: 'assets/buildings/droplet.png',
  money: 'assets/buildings/coin.png',
}
const UPGRADE_IMG = 'assets/ui/upgrade.png'

/**
 * What the units of a combat building are good and bad at
 * @param {object} type - The building type
 * @param {boolean} isShort - Symbols only, for the buttons
 * @returns {HTMLElement|null} Null if its units have no strong and weak point
 */
function _makeMatchupEl(type, isShort = false) {
  if (!type.matchup) return null
  const el = document.createElement('div')
  el.className = isShort ? 'bi-matchup bi-matchup-short' : 'bi-matchup'
  for (const [side, symbol] of [['strongAgainst', '▲'], ['weakAgainst', '▼']]) {
    const unit = t(`units.${type.matchup[side]}`)
    const line = document.createElement('span')
    line.className = side === 'strongAgainst' ? 'bi-strong' : 'bi-weak'
    line.textContent = `${symbol} ${isShort ? unit : t(`ui.${side}`, { unit })}`
    line.title = t(`ui.${side}`, { unit })
    el.appendChild(line)
  }
  return el
}

/**
 * Keep the icons of the building panel in memory. The panel is built again each time it opens:
 * otherwise the browser forgets the icons once it is closed, and asks for them again.
 */
function keepIcons() {
  const sources = new Set([...Object.values(Building.TYPES).map(type => type.sprite), ...Object.values(RESOURCE_IMG), UPGRADE_IMG])
  keptIcons = [...sources].filter(Boolean).map(src => {
    const img = document.createElement('img')
    img.src = src
    return img
  })
}

/** Costs in words, for the messages: "wood: 10, stone: 5" in the language of the player */
function getCostText(costs) {
  return Object.entries(costs).map(([resource, amount]) => `${t(`resources.${resource}`)}: ${amount}`).join(', ')
}

function _makeCostEl(costs) {
  const el = document.createElement('div')
  el.className = 'bi-btn-cost'
  for (const [r, a] of Object.entries(costs)) {
    const item = document.createElement('span')
    item.className = 'bi-btn-cost-item'
    if (RESOURCE_IMG[r]) {
      const img = document.createElement('img')
      img.src = RESOURCE_IMG[r]
      img.alt = r
      item.appendChild(img)
    } else {
      item.appendChild(document.createTextNode(r + ' '))
    }
    item.appendChild(document.createTextNode(a))
    el.appendChild(item)
  }
  return el
}

// ── DOM helpers ────────────────────────────────────────────────

function showGameUI() {
  document.body.classList.add('playing-mode')
  document.getElementById('game-top-bar').classList.add('visible')
  document.getElementById('game-bottom-bar').classList.add('visible')

  const btn = document.getElementById('game-menu-btn')
  if (!_gameModeMenuBtnBound) {
    _gameModeMenuBtnBound = (e) => { e.stopPropagation(); toggleGameMenu() }
  }
  btn.removeEventListener('click', _gameModeMenuBtnBound)
  btn.addEventListener('click', _gameModeMenuBtnBound)
}

function hideGameUI() {
  document.body.classList.remove('playing-mode')
  document.getElementById('game-top-bar').classList.remove('visible')
  document.getElementById('game-bottom-bar').classList.remove('visible')

  const btn = document.getElementById('game-menu-btn')
  if (_gameModeMenuBtnBound) {
    btn.removeEventListener('click', _gameModeMenuBtnBound)
  }
}

function updateResourceDisplay(resources) {
  const keys = ['wood', 'stone', 'gold', 'water', 'money']
  for (const key of keys) {
    const el = document.getElementById(`res-${key}`)
    if (el && resources[key] !== undefined) {
      el.textContent = resources[key].toString()
    }
  }
  // Also refresh affordability on slots (the building panel does it by itself, at every frame)
  _refreshSlotAffordability()
}

/** Not with the resources: a unit is born or dies without changing them */
function updatePopulation() {
  const el = document.getElementById('res-population')
  const population = String(gameState.humanPlayer.getUnits().length)
  if (el.textContent !== population) el.textContent = population
}

function _refreshSlotAffordability() {
  const panel = document.getElementById('building-slots-panel')
  if (!panel || !panel.children.length) return
  getBuildingList().forEach((bt, i) => {
    const slot = panel.children[i]
    if (!slot) return
    const canAfford = gameState.humanPlayer?.canAffordBuilding(bt)
    slot.classList.toggle('unaffordable', !canAfford)
    slot.classList.toggle('selected', i === selectedBuildingIndex)
  })
}

function renderBuildingSlots() {
  const panel = document.getElementById('building-slots-panel')
  panel.innerHTML = ''

  getBuildingList().forEach((bt, i) => {
    const canAfford = gameState.humanPlayer?.canAffordBuilding(bt)
    const btn = document.createElement('button')
    btn.className = 'building-slot' + (canAfford ? '' : ' unaffordable')
    if (i === selectedBuildingIndex) btn.classList.add('selected')

    const img = document.createElement('img')
    img.src = bt.sprite || ''
    img.alt = bt.key ? t(`buildings.${bt.key}.name`) : bt.name
    btn.appendChild(img)

    const name = document.createElement('span')
    name.className = 'slot-name'
    name.textContent = bt.key ? t(`buildings.${bt.key}.name`) : bt.name
    btn.appendChild(name)

    btn.addEventListener('click', (e) => {
      e.stopPropagation()
      hideTooltip()
      handleBuildingSelect(i)
      addButtonSparkles(e)
    })

    btn.addEventListener('mouseenter', () => showTooltip(bt, btn))
    btn.addEventListener('mouseleave', () => hideTooltip())

    panel.appendChild(btn)
  })
}

function showTooltip(bt, slotEl) {
  const tooltip = document.getElementById('hud-tooltip')
  const name = bt.key ? t(`buildings.${bt.key}.name`) : bt.name
  const desc = bt.key ? t(`buildings.${bt.key}.description`) : (bt.description || '')
  const details = bt.key ? t(`buildings.${bt.key}.details`) : (bt.details || '')
  const costs = gameState.humanPlayer?.getBuildingCost(bt) || {}

  tooltip.innerHTML = ''

  const titleEl = document.createElement('span')
  titleEl.className = 'tooltip-title'
  titleEl.textContent = name
  tooltip.appendChild(titleEl)

  if (desc) {
    const descEl = document.createElement('span')
    descEl.className = 'tooltip-desc'
    descEl.textContent = desc
    tooltip.appendChild(descEl)
  }

  if (details) {
    const detEl = document.createElement('span')
    detEl.className = 'tooltip-details'
    detEl.textContent = details
    tooltip.appendChild(detEl)
  }

  if (Object.keys(costs).length > 0) {
    const costEl = document.createElement('span')
    costEl.className = 'tooltip-costs'
    costEl.textContent = `${t('ui.costs')}: ${getCostText(costs)}`
    tooltip.appendChild(costEl)
  }

  tooltip.classList.add('visible')

  // Position: above the slot, centered
  const rect = slotEl.getBoundingClientRect()
  const tw = tooltip.offsetWidth || 200
  let left = rect.left + rect.width / 2 - tw / 2
  left = Math.max(4, Math.min(left, window.innerWidth - tw - 4))
  const top = rect.top - tooltip.offsetHeight - 6
  tooltip.style.left = `${left}px`
  tooltip.style.top = `${Math.max(4, top)}px`
}

function hideTooltip() {
  document.getElementById('hud-tooltip').classList.remove('visible')
}

// ── Building Info Panel ────────────────────────────────────────

/**
 * Show something that changes while the panel is open. The panel is not built again for that:
 * replacing a button while the player presses it would lose the click.
 * @param {Function} update - Writes the current value
 */
function keepUpToDate(update) {
  update()
  panelUpdates.push(update)
}

/** A line of the panel whose text changes with time */
function addLiveText(parent, className, getText) {
  const el = document.createElement('span')
  el.className = className
  keepUpToDate(() => {
    const text = getText()
    if (el.textContent !== text) el.textContent = text
  })
  parent.appendChild(el)
}

/** Whether the human player has these resources */
const canAfford = (costs) => Object.entries(costs).every(([r, a]) => (gameState.humanPlayer.resources[r] || 0) >= a)

/**
 * A button of the panel that depends on the resources of the player
 * @param {Function} isAffordable - Whether the player has enough resources now
 * @param {boolean} needsResources - False if it can be clicked without them (to see the choices)
 */
function makeActionButton(isAffordable, needsResources = true) {
  const btn = document.createElement('button')
  btn.className = 'bi-btn'
  keepUpToDate(() => {
    const affordable = isAffordable()
    btn.classList.toggle('unaffordable', !affordable)
    btn.disabled = needsResources && !affordable
  })
  return btn
}

/** The button of a type of building that this one can become. It says why when there is no room for it. */
function makeSpecializationButton(building, { type, costs }) {
  const btn = makeActionButton(() => building.hasRoomFor(type) && canAfford(costs))
  keepUpToDate(() => { btn.title = building.hasRoomFor(type) ? '' : t('ui.needsFreeTile') })
  return btn
}

function _makeResourceImg(resource) {
  const img = document.createElement('img')
  img.src = RESOURCE_IMG[resource]
  img.alt = resource
  return img
}

/**
 * What a Market can sell or buy: one button per resource. The chosen one is lit and fills up until
 * the next trade, clicking it again stops.
 * @param {Building} market
 * @param {'sell'|'buy'} action - Requested by the buttons, and name of the row
 * @param {string|null} chosen - Resource sold or bought at the moment
 * @param {Function} describe - Text of the button of a resource which is not chosen
 */
function _makeMarketRow(market, action, chosen, describe) {
  const row = document.createElement('div')
  row.className = 'bi-market-row'
  const label = document.createElement('span')
  label.className = 'bi-market-label'
  label.textContent = t(`ui.${action}`)
  row.appendChild(label)

  for (const resource of Object.keys(market.type.buyingPrices)) {
    const isChosen = resource === chosen
    const button = document.createElement('button')
    button.className = 'bi-market-btn'
    button.classList.toggle('active', isChosen)
    button.title = isChosen ? t(`ui.${action}Stop`) : describe(resource)
    button.appendChild(_makeResourceImg(resource))
    if (action === 'buy') button.appendChild(_makePriceEl(market.type.buyingPrices[resource]))
    if (isChosen) keepUpToDate(() => {
      const timer = action === 'sell' ? market.sellingTimer : market.buyingTimer
      const size = `${Math.round(100 * timer / market.productionCooldown)}% 100%`
      if (button.style.backgroundSize !== size) button.style.backgroundSize = size
    })
    button.addEventListener('click', (e) => {
      e.stopPropagation()
      requestAction({ type: action, x: market.x, y: market.y, resource: isChosen ? null : resource })
    })
    row.appendChild(button)
  }
  return row
}

/** An amount of money, with its image */
function _makePriceEl(text) {
  const el = document.createElement('span')
  el.className = 'bi-market-price'
  el.appendChild(document.createTextNode(text))
  el.appendChild(_makeResourceImg('money'))
  return el
}

function renderBuildingInfo(building, specMode = false) {
  currentSpecMode = specMode
  panelUpdates = []

  const slotsPanel = document.getElementById('building-slots-panel')
  const infoPanel = document.getElementById('building-info-panel')

  slotsPanel.style.display = 'none'
  infoPanel.innerHTML = ''
  infoPanel.classList.add('visible')

  const padding = 10
  const SPRITE_SIZE = getTileSize()

  // Icon
  if (building.type.sprite) {
    const icon = document.createElement('img')
    icon.className = 'bi-icon'
    icon.src = building.type.sprite
    icon.alt = ''
    infoPanel.appendChild(icon)
  }

  // Main text column
  const main = document.createElement('div')
  main.className = 'bi-main'
  if (building.type.gathers) main.classList.add('bi-gathers')

  const buildingName = building.type.key ? t(`buildings.${building.type.key}.name`) : building.type.name
  const nameEl = document.createElement('span')
  nameEl.className = 'bi-name'
  nameEl.textContent = `${buildingName} (${t('ui.level')} ${building.level})`
  main.appendChild(nameEl)

  const buildingDesc = building.type.key ? t(`buildings.${building.type.key}.description`) : building.type.description
  const descEl = document.createElement('span')
  descEl.className = 'bi-desc'
  descEl.textContent = buildingDesc
  main.appendChild(descEl)

  addLiveText(main, 'bi-life', () => `${t('ui.life')}: ${Math.max(0, building.life).toFixed(0)}/${building.maxLife}`)

  // Production info. A Market has two timers, shown by its buttons
  if (![Building.TYPES.MARKET, Building.TYPES.UNIVERSITY].includes(building.type) && building.attackDamage === undefined && building.productionCooldown > 1000 && building.productionTimer !== undefined) {
    addLiveText(main, 'bi-extra', () => `${t('ui.producing')}: ${(building.productionTimer / 1000).toFixed(1)}s / ${(building.productionCooldown / 1000).toFixed(1)}s`)
  }

  // Research in progress
  if (building.research) {
    addLiveText(main, 'bi-extra', () => `${t(`research.${building.research}.name`)}: ${(building.productionTimer / 1000).toFixed(1)}s / ${(building.productionCooldown / 1000).toFixed(1)}s`)
  }

  // Workers
  if (building.maxWorkers > 0 && building instanceof WorkerBuilding) {
    addLiveText(main, 'bi-extra', () => `${t('ui.workers')}: ${building.assignedWorkers?.length ?? 0} / ${building.maxWorkers}`)
  }

  // Attack stats
  if (building.attackDamage !== undefined) {
    const statsEl = document.createElement('span')
    statsEl.className = 'bi-stats'
    statsEl.textContent = `${t('ui.atk')}: ${building.attackDamage}  ${t('ui.spd')}: ${(1000 / building.attackCooldown).toFixed(2)}/s  ${t('ui.range')}: ${(building.attackRange / SPRITE_SIZE).toFixed(1)} ${t('ui.tiles')}`
    main.appendChild(statsEl)
  }

  infoPanel.appendChild(main)

  const matchupEl = _makeMatchupEl(building.type)
  if (matchupEl) infoPanel.appendChild(matchupEl)

  // How its units fight. The choices need the room
  if (building.produceWarrior && !specMode) {
    const detailsEl = document.createElement('div')
    detailsEl.className = 'bi-details'
    detailsEl.textContent = t(`buildings.${building.type.key}.details`)
    infoPanel.appendChild(detailsEl)
  }

  // Market UI
  if (building.type === Building.TYPES.MARKET) {
    const marketArea = document.createElement('div')
    marketArea.className = 'bi-market'

    const sellRow = _makeMarketRow(building, 'sell', building.sellingResource,
      resource => t('ui.selling', { resource: t(`resources.${resource}`), price: building.sellingPrice }))
    sellRow.appendChild(_makePriceEl(`+${building.sellingPrice}`))
    marketArea.appendChild(sellRow)

    marketArea.appendChild(_makeMarketRow(building, 'buy', building.buyingResource,
      resource => t('ui.buying', { resource: t(`resources.${resource}`), price: building.type.buyingPrices[resource] })))

    infoPanel.appendChild(marketArea)
  }

  // Actions area
  const actionsDiv = document.createElement('div')
  actionsDiv.className = 'bi-actions'

  const branchChoices = building.getBranchChoices?.()
  const specializationChoices = building.getSpecializationChoices?.()
  const upgradeCosts = building.getUpgradeCosts()
  const upgradeBenefits = building.getUpgradeBenefits()
  const hasBothActions = specializationChoices && upgradeCosts && upgradeBenefits

  if (building.getResearchChoices) {
    const choices = building.getResearchChoices()
    for (const topic of Object.keys(CONSTANTS.RESEARCH.TOPICS)) {
      actionsDiv.appendChild(_makeResearchButton(building, topic, choices.find(choice => choice.topic === topic)))
    }
  } else if (branchChoices) {
    // Tower branch selection
    for (const branch of branchChoices) {
      const btn = makeActionButton(() => canAfford(branch.costs))
      btn.classList.add('bi-branch')

      const branchName = branch.key ? t(`buildings.${branch.key}.name`) : branch.name
      const statsLabel = branch.key ? t(`buildings.${branch.key}.description`) : branch.description

      if (branch.sprite) {
        const iconEl = document.createElement('img')
        iconEl.className = 'bi-btn-icon'
        iconEl.src = branch.sprite
        iconEl.alt = ''
        btn.appendChild(iconEl)
      }

      const textEl = document.createElement('div')
      textEl.className = 'bi-btn-text'

      const titleEl2 = document.createElement('span')
      titleEl2.className = 'bi-btn-title'
      titleEl2.textContent = branchName
      textEl.appendChild(titleEl2)

      const subEl = document.createElement('span')
      subEl.className = 'bi-btn-sub'
      subEl.textContent = statsLabel
      textEl.appendChild(subEl)

      textEl.appendChild(_makeCostEl(branch.costs))
      btn.appendChild(textEl)

      btn.addEventListener('click', (e) => {
        e.stopPropagation()
        requestAction({ type: 'branch', x: building.x, y: building.y, into: branch.typeName })
      })
      actionsDiv.appendChild(btn)
    }
  } else if (hasBothActions) {
    if (specMode) {
      // Back button
      const backBtn = document.createElement('button')
      backBtn.className = 'bi-back-btn'
      backBtn.textContent = '← ' + t('menu.back')
      backBtn.addEventListener('click', (e) => {
        e.stopPropagation()
        renderBuildingInfo(building, false)
      })
      actionsDiv.appendChild(backBtn)

      // Spec choices
      for (const choice of specializationChoices) {
        const btn = makeSpecializationButton(building, choice)

        const choiceName = choice.type.key ? t(`buildings.${choice.type.key}.name`) : choice.type.name
        const choiceDesc = choice.type.key ? t(`buildings.${choice.type.key}.description`) : choice.type.description

        if (choice.type.sprite) {
          const iconEl = document.createElement('img')
          iconEl.className = 'bi-btn-icon'
          iconEl.src = choice.type.sprite
          iconEl.alt = ''
          btn.appendChild(iconEl)
        }

        const textEl = document.createElement('div')
        textEl.className = 'bi-btn-text'

        const t1 = document.createElement('span')
        t1.className = 'bi-btn-title'
        t1.textContent = choiceName
        textEl.appendChild(t1)

        const t2 = document.createElement('span')
        t2.className = 'bi-btn-sub'
        keepUpToDate(() => { t2.textContent = building.hasRoomFor(choice.type) ? choiceDesc : t('ui.needsFreeTile') })
        textEl.appendChild(t2)

        const matchupEl = _makeMatchupEl(choice.type, true)
        if (matchupEl) {
          textEl.className += ' bi-btn-text-dense'
          textEl.appendChild(matchupEl)
        }

        textEl.appendChild(_makeCostEl(choice.costs))
        btn.appendChild(textEl)

        btn.addEventListener('click', (e) => {
          e.stopPropagation()
          requestAction({ type: 'specialize', x: building.x, y: building.y, into: choice.typeName })
        })
        actionsDiv.appendChild(btn)
      }
    } else {
      // Specialize button (primary)
      const specBtn = makeActionButton(() => specializationChoices.some(choice => canAfford(choice.costs)), false)
      const specText = document.createElement('div')
      specText.className = 'bi-btn-text'
      const specTitle = document.createElement('span')
      specTitle.className = 'bi-btn-title'
      specTitle.textContent = t('ui.specialize') + ' →'
      specText.appendChild(specTitle)
      const specNames = specializationChoices.map(c => c.type.key ? t(`buildings.${c.type.key}.name`) : c.type.name).join(' · ')
      const specSub = document.createElement('span')
      specSub.className = 'bi-btn-sub'
      specSub.textContent = specNames
      specText.appendChild(specSub)
      specBtn.appendChild(specText)
      specBtn.addEventListener('click', (e) => {
        e.stopPropagation()
        renderBuildingInfo(building, true)
      })
      actionsDiv.appendChild(specBtn)

      // Upgrade button (secondary)
      actionsDiv.appendChild(_makeUpgradeButton(building, upgradeBenefits, upgradeCosts))
    }
  } else if (specializationChoices) {
    // Only specialization
    for (const choice of specializationChoices) {
      const btn = makeSpecializationButton(building, choice)

      const choiceName = choice.type.key ? t(`buildings.${choice.type.key}.name`) : choice.type.name
      const choiceDesc = choice.type.key ? t(`buildings.${choice.type.key}.description`) : choice.type.description

      if (choice.type.sprite) {
        const iconEl = document.createElement('img')
        iconEl.className = 'bi-btn-icon'
        iconEl.src = choice.type.sprite
        iconEl.alt = ''
        btn.appendChild(iconEl)
      }

      const textEl = document.createElement('div')
      textEl.className = 'bi-btn-text'

      const t1 = document.createElement('span')
      t1.className = 'bi-btn-title'
      t1.textContent = choiceName
      textEl.appendChild(t1)

      const t2 = document.createElement('span')
      t2.className = 'bi-btn-sub'
      keepUpToDate(() => { t2.textContent = building.hasRoomFor(choice.type) ? choiceDesc : t('ui.needsFreeTile') })
      textEl.appendChild(t2)

      const matchupEl = _makeMatchupEl(choice.type, true)
      if (matchupEl) {
        textEl.className += ' bi-btn-text-dense'
        textEl.appendChild(matchupEl)
      }

      textEl.appendChild(_makeCostEl(choice.costs))
      btn.appendChild(textEl)

      btn.addEventListener('click', (e) => {
        e.stopPropagation()
        requestAction({ type: 'specialize', x: building.x, y: building.y, into: choice.typeName })
      })
      actionsDiv.appendChild(btn)
    }
  } else if (upgradeCosts && upgradeBenefits) {
    // Only upgrade
    actionsDiv.appendChild(_makeUpgradeButton(building, upgradeBenefits, upgradeCosts))
    if (building.type.gathers) actionsDiv.appendChild(_makeLoadButton(building))
  }

  if (actionsDiv.children.length > 0) {
    infoPanel.appendChild(actionsDiv)
  }
}

/**
 * A topic a University can research, with its level. It fills up while it is being researched.
 * @param {Building} university
 * @param {string} topic
 * @param {object} [choice] - From getResearchChoices(), if it can be researched now
 */
function _makeResearchButton(university, topic, choice) {
  const { BONUS, MAX_LEVEL } = CONSTANTS.RESEARCH
  const { humanPlayer } = gameState
  const level = humanPlayer.research[topic]
  const isInProgress = humanPlayer.getBuildings().some(({ research }) => research === topic)
  return _makeSearchButton({
    title: `${t(`research.${topic}.name`)} ${level}/${MAX_LEVEL}`,
    description: t(`research.${topic}.description`, { amount: Math.round(100 * BONUS) }),
    isInProgress,
    isComplete: level >= MAX_LEVEL,
    isPossible: !!choice,
    costs: university.getResearchCosts(topic),
    getProgress: university.research === topic ? () => university.progress : null,
    action: { type: 'research', x: university.x, y: university.y, topic }
  })
}

/** Makes all the workers of a resource carry more of it. Every building that gathers it offers it. */
function _makeLoadButton(building) {
  const { gathers } = building.type
  const { humanPlayer } = gameState
  const isComplete = humanPlayer.loads[gathers] >= CONSTANTS.LOADS.IMPROVED
  const isPossible = humanPlayer.canImproveLoad(gathers)
  return _makeSearchButton({
    title: t('ui.doubleLoad'),
    description: t(`loads.${gathers}`, { amount: CONSTANTS.LOADS.IMPROVED }),
    isInProgress: !isComplete && !isPossible,
    isComplete,
    isPossible,
    costs: CONSTANTS.LOADS.COSTS[gathers],
    getProgress: building.isImprovingLoad ? () => building.progress : null,
    action: { type: 'improve-load', x: building.x, y: building.y }
  })
}

/**
 * The button of something to search, with its price or how far it is
 * @param {(() => number)|null} getProgress - From 0 to 1, if this building is searching it: the button fills up
 */
function _makeSearchButton({ title, description, isInProgress, isComplete, isPossible, costs, getProgress, action }) {
  const btn = makeActionButton(() => isPossible && canAfford(costs))
  btn.classList.add('bi-research')

  const textEl = document.createElement('div')
  textEl.className = 'bi-btn-text'
  const add = (className, text) => {
    const el = document.createElement('span')
    el.className = className
    el.textContent = text
    textEl.appendChild(el)
  }
  add('bi-btn-title', title)
  add('bi-btn-sub', description)
  if (isInProgress) add('bi-btn-sub', t('ui.researchInProgress'))
  else if (isComplete) add('bi-btn-sub', t('ui.researchComplete'))
  else textEl.appendChild(_makeCostEl(costs))
  btn.appendChild(textEl)

  if (getProgress) {
    btn.classList.add('in-progress')
    keepUpToDate(() => { btn.style.backgroundSize = `${Math.round(100 * getProgress())}% 100%` })
  }
  btn.addEventListener('click', (e) => {
    e.stopPropagation()
    requestAction(action)
  })
  return btn
}

function _makeUpgradeButton(building, benefits, costs) {
  const btn = makeActionButton(() => gameState.humanPlayer.canAffordUpgrade(building))

  const iconEl = document.createElement('img')
  iconEl.className = 'bi-btn-icon'
  iconEl.src = UPGRADE_IMG
  iconEl.alt = ''
  btn.appendChild(iconEl)

  const textEl = document.createElement('div')
  textEl.className = 'bi-btn-text'

  const titleEl3 = document.createElement('span')
  titleEl3.className = 'bi-btn-title'
  titleEl3.textContent = t('ui.upgrade')
  textEl.appendChild(titleEl3)

  // Benefits summary
  let benefitsArr = []
  if (benefits.life) benefitsArr.push(t('ui.lifeUpgrade', { amount: benefits.life }))
  if (benefits.attackDamage) benefitsArr.push(t('ui.atkUpgrade', { amount: benefits.attackDamage }))
  if (benefits.cooldown) benefitsArr.push(t('ui.cooldownUpgrade', { amount: benefits.cooldown }))
  if (benefits.range) benefitsArr.push(t('ui.rangeUpgrade', { amount: (benefits.range / getTileSize()).toFixed(1) }))
  if (benefits.productionSpeed) benefitsArr.push(t('ui.productionSpeedUpgrade', { amount: benefits.productionSpeed }))
  if (benefits.maxWorkers) benefitsArr.push(t('ui.maxWorkersUpgrade', { amount: benefits.maxWorkers }))

  if (benefitsArr.length > 0) {
    const subEl2 = document.createElement('span')
    subEl2.className = 'bi-btn-sub'
    subEl2.textContent = benefitsArr.join(', ')
    textEl.appendChild(subEl2)
  }

  textEl.appendChild(_makeCostEl(costs))
  btn.appendChild(textEl)

  btn.addEventListener('click', (e) => {
    e.stopPropagation()
    requestAction({ type: 'upgrade', x: building.x, y: building.y })
    addButtonSparkles(e)
  })
  return btn
}

function hideBuildingInfoDOM() {
  const slotsPanel = document.getElementById('building-slots-panel')
  const infoPanel = document.getElementById('building-info-panel')
  infoPanel.classList.remove('visible')
  infoPanel.innerHTML = ''
  panelUpdates = []
  slotsPanel.style.display = ''
  renderBuildingSlots()
}

// ── Main UI init ───────────────────────────────────────────────

/**
 * Initialize UI components
 * @param {Object} mouseInstance - Mouse controller instance
 */
async function initUI(mouseInstance) {
  if(!mouse) {
    keepIcons()

    // Subscribe to state changes, only once: 'playing' also comes back after each pause
    gameState.events.on('debug-changed', (value) => {
      statsText.visible = value
      if (statsBackground) statsBackground.visible = value
    })

    gameState.events.on('game-status-changed', async (status) => {
      if (status === 'playing') {
        playConfirmSound()

        document.getElementById('homeMenu').style.opacity = 0
        setTimeout(() => {
          document.getElementById('homeMenu').style.display = 'none'
        }, 600)

        showGameUI()
        renderBuildingSlots()

        // Show objectives panel if in campaign mode
        const objPanel = document.getElementById('objectives-panel')
        if (gameState.settings?.gameMode === 'campaign') {
          objPanel?.classList.add('visible')
        } else {
          objPanel?.classList.remove('visible')
        }

        // Resources: each game has its own player
        const human = gameState.humanPlayer
        if (human) {
          if (human !== playerWithResourcesShown) {
            human.events.on('resources-changed', () => updateResourceDisplay(human.getResources()))
            playerWithResourcesShown = human
          }
          // Initial resource display
          updateResourceDisplay(human.getResources())
        }
        // The language may have changed during the pause
        if (gameState.selectedBuilding) renderBuildingInfo(gameState.selectedBuilding, currentSpecMode)

        // Resize canvas for bars
        viewportChange()

      } else if (status === 'paused') {
        playCloseSound()

        // Remove preview sprite if it exists
        if (buildingPreviewSprite && buildingPreviewSprite.parent) {
          buildingPreviewSprite.parent.removeChild(buildingPreviewSprite)
          buildingPreviewSprite = null
        }
        selectedBuildingType = null
        selectedBuildingIndex = -1

      } else if (status === 'menu') {
        playClickSound()

        // Remove preview sprite if it exists
        if (buildingPreviewSprite?.parent) {
          buildingPreviewSprite.parent.removeChild(buildingPreviewSprite)
          buildingPreviewSprite = null
        }
        selectedBuildingType = null
        selectedBuildingIndex = -1

        // Show home menu
        document.getElementById('homeMenu').style.display = 'flex'
        setTimeout(() => {
          document.getElementById('homeMenu').style.opacity = 1
        }, 20)

        document.getElementById('objectives-panel')?.classList.remove('visible')
        hideGameUI()
        viewportChange()

      } else if (status === 'gameOver' || status === 'win') {
        document.getElementById('objectives-panel')?.classList.remove('visible')
        hideGameUI()
        viewportChange()
        showEndOfGame(status)
      }
    })

    // Re-render building slots when campaign phase changes (allowed buildings may change)
    gameState.events.on('campaign-phase-changed', () => {
      renderBuildingSlots()
      if (gameState.selectedBuilding) renderBuildingInfo(gameState.selectedBuilding, currentSpecMode)
    })

    gameState.events.on('selected-building-changed', (building) => {
      currentSpecMode = false
      if (building) {
        renderBuildingInfo(building)
      } else {
        hideBuildingInfoDOM()
      }
    })

    followActions()
  } else if (gameState.gameStatus === 'playing') {
    showGameUI()
    renderBuildingSlots()
  }

  mouse = mouseInstance
  gameState.UI = { mouse: mouse }

  // Create debug stats background
  statsBackground = new PIXI.Graphics()
  statsBackground.position.set(5, 33)
  statsBackground.visible = DEBUG()
  containers.ui.addChild(statsBackground)

  // Create debug stats text
  statsText = new PIXI.Text({
    text: '',
    style: {
      fontFamily: UI_FONTS.MONOSPACE,
      fontSize: 14 * (window.devicePixelRatio || 1),
      fill: 0xffffff,
      stroke: 0x000000,
      strokeThickness: 2
    },
    resolution: window.devicePixelRatio || 1
  })
  statsText.position.set(10, 38)
  statsText.scale.set(1 / (window.devicePixelRatio || 1))
  statsText.visible = DEBUG()
  containers.ui.addChild(statsText)
}

/**
 * Recreate UI elements after renderer recreation
 * Call this after containers have been recreated
 */
function recreateUIElements() {
  // Recreate debug stats background
  statsBackground = new PIXI.Graphics()
  statsBackground.position.set(5, 33)
  statsBackground.visible = DEBUG()
  containers.ui.addChild(statsBackground)

  // Recreate debug stats text
  statsText = new PIXI.Text({
    text: '',
    style: {
      fontFamily: UI_FONTS.MONOSPACE,
      fontSize: 14 * (window.devicePixelRatio || 1),
      fill: 0xffffff,
      stroke: 0x000000,
      strokeThickness: 2
    },
    resolution: window.devicePixelRatio || 1
  })
  statsText.position.set(10, 38)
  statsText.scale.set(1 / (window.devicePixelRatio || 1))
  statsText.visible = DEBUG()
  containers.ui.addChild(statsText)
}

/**
 * Setup all event listeners for UI interaction
 */
function setupEventListeners() {

  // Keyboard shortcuts
  window.addEventListener('keypress', (event) => {
    // Don't prevent default if user is typing in an input field
    if (event.target.tagName === 'INPUT' || event.target.tagName === 'TEXTAREA') {
      return
    }
    if (gameState.gameStatus === 'menu') return // The keys are those of the buttons of the menu

    event.preventDefault()
    switch(event.key) {
      case 'd':
        toggleDebug()
        break
      case 'h':
        gameState.showHealthBars = !gameState.showHealthBars
        showDebugMessage(gameState.showHealthBars ? t('ui.healthBarsOn') : t('ui.healthBarsOff'))
        break
      case 'u':
        if (gameState.selectedBuilding && gameState.humanPlayer.canAffordUpgrade(gameState.selectedBuilding)) {
          requestAction({ type: 'upgrade', x: gameState.selectedBuilding.x, y: gameState.selectedBuilding.y })
          addButtonSparkles({ clientX: window.innerWidth / 2, clientY: window.innerHeight - CONSTANTS.UI.BOTTOM_BAR_HEIGHT / 2 })
        }
        break
    }
  })

  setupGameMenuEventListeners()
}

/**
 * Setup event listeners for the in-game menu
 */
function setupGameMenuEventListeners() {
  const gameMenuSection = document.getElementById('gameMenuSection')
  const resumeGameButton = document.getElementById('resumeGame')
  const openOptionsButton = document.getElementById('openOptionsFromGame')
  const resetMapButton = document.getElementById('resetMap')
  const quitToHomeButton = document.getElementById('quitToHome')
  const exportMapButton = document.getElementById('exportMapButton')

  // Resume game button
  resumeGameButton.addEventListener('click', closeGameMenu)

  // Options button - open options on top of the game menu (keep game menu open)
  openOptionsButton.addEventListener('click', () => {
    playClickSound()
    openOptionsModal()
  })

  // Restart and quit buttons: the game would be lost, so ask first
  resetMapButton.addEventListener('click', () => {
    playClickSound()
    askToConfirm('reset', resetCurrentMap)
  })
  quitToHomeButton.addEventListener('click', () => {
    playClickSound()
    askToConfirm('quit', quitToHome)
  })
  document.getElementById('pauseCancelButton').addEventListener('click', () => {
    playCloseSound()
    stopAskingToConfirm()
  })

  // Export map button
  exportMapButton.addEventListener('click', handleExportMap)

  // Resume the game if the user clicks on it
  window.addEventListener('click', (event) => {
    if (event.target === gameMenuSection) {
      closeGameMenu('game')
    }
  })

  // The language can be changed in the options, opened from the menu
  gameState.events.on('language-changed', () => {
    if (!gameMenuSection.classList.contains('show')) return
    updatePauseMenu()
    stopAskingToConfirm()
  })

  // Escape key toggles the menu, but only closes the options when they are open over it.
  // Captured, to come before the listener that closes them: afterwards, nothing tells that they were open
  window.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || document.getElementById('optionsSection').classList.contains('show')) return
    if (gameMenuSection.classList.contains('show') && isAskingToConfirm()) stopAskingToConfirm()
    else toggleGameMenu()
  }, { capture: true })
}

/**
 * Open the Options modal from in-game
 */
function openOptionsModal() {
  const optionsSection = document.getElementById('optionsSection')
  const debugToggle = document.getElementById('debugToggle')
  const healthBarsToggle = document.getElementById('healthBarsToggle')
  const extraParticlesToggle = document.getElementById('extraParticlesToggle')
  const fullscreenToggle = document.getElementById('fullscreenToggle')
  const antialiasingToggle = document.getElementById('antialiasingToggle')
  const antialiasingStatus = document.getElementById('antialiasingStatus')
  const fpsCapSelect = document.getElementById('fpsCapSelect')
  const sfxVolumeSlider = document.getElementById('sfxVolumeSlider')
  const musicVolumeSlider = document.getElementById('musicVolumeSlider')

  // Set current values based on game settings
  debugToggle.checked = gameState.settings?.debugMode === true
  healthBarsToggle.checked = gameState.settings?.showHealthBars === true
  extraParticlesToggle.checked = gameState.settings?.extraParticles ?? true
  document.getElementById('lightEffectsToggle').checked = gameState.settings?.lightEffects ?? true
  fullscreenToggle.checked = gameState.settings?.fullscreen ?? false
  antialiasingToggle.checked = gameState.settings?.antialiasing ?? false
  fpsCapSelect.value = gameState.settings?.fpsCap ?? 0
  sfxVolumeSlider.value = gameState.settings?.sfxVolume ?? 0.8
  musicVolumeSlider.value = gameState.settings?.musicVolume ?? 0.5
  const languageSelect = document.getElementById('languageSelect')
  if (languageSelect) languageSelect.value = getLanguage()

  // Update antialiasing status text
  if (antialiasingToggle.checked) {
    antialiasingStatus.textContent = '(2x resolution)'
  } else {
    antialiasingStatus.textContent = ''
  }

  // Show the modal
  optionsSection.style.display = 'block'
  setTimeout(() => {
    optionsSection.classList.add('show')
  }, 20)
}

/**
 * Handle mouse interactions with the game
 * @param {Array} map - Game map
 * @param {Object} player - Player object
 */
function handleMouseInteraction(map, player) {
  // Right-click cancels building placement
  if (mouse?.rightClicked) {
    mouse.rightClicked = false
    if (selectedBuildingIndex >= 0) {
      handleBuildingSelect(selectedBuildingIndex) // toggles off
    }
  }

  // Update building preview if a building type is selected
  if (selectedBuildingType) {
    updateBuildingPreview()

    // Handle mouse click to place building
    if (mouse?.clicked) {
      // Check if player can afford the building
      if (isValidPlacement && player.canAffordBuilding(selectedBuildingType)) {
        // Create the building
        const building = Object.keys(Building.TYPES).find(key => Building.TYPES[key] === selectedBuildingType)
        requestAction({ type: 'build', x: mouse.x, y: mouse.y, building })

        // Show message
        const placedName = selectedBuildingType.key ? t(`buildings.${selectedBuildingType.key}.name`) : selectedBuildingType.name
        showDebugMessage(t('ui.placed', { name: placedName }))

        // Clear selection
        if (selectedBuildingIndex >= 0) {
          handleBuildingSelect(selectedBuildingIndex)
        }

        // Request background redraw
        drawBack()
      }
    }
  }

  // Always consume the click so stale clicks don't trigger placements
  if (mouse?.clicked) {
    mouse.clicked = false
  }

  // Handle zoom changes
  if (mouse?.zoomChanged) {
    updateZoom()

    statsText.style.fontSize = 14 * (window.devicePixelRatio || 1)
    statsText.resolution = window.devicePixelRatio || 1
    statsText.scale.set(1 / (window.devicePixelRatio || 1))

    // Remove preview sprite if it exists
    if (buildingPreviewSprite && buildingPreviewSprite.parent) {
      buildingPreviewSprite.parent.removeChild(buildingPreviewSprite)
      buildingPreviewSprite = null
    }
    // Recreate the preview sprite
    updateBuildingPreview()

    drawBack()
    mouse.zoomChanged = false
  }
}

/**
 * Update UI elements
 * @param {{fps: number, ticksPerSecond: number}} rates - Images displayed and simulation ticks per second
 */
function updateUI(rates) {
  const now = performance.now()

  panelUpdates.forEach(update => update())
  updatePopulation()

  // Only update debug UI every 250ms (4 times per second) to reduce CPU usage
  if ((DEBUG() && now - elapsedUI > 250)) {
    drawUI(rates)
    elapsedUI = now
  }
}

/**
 * Draw UI elements
 * @param {{fps: number, ticksPerSecond: number}} rates - Images displayed and simulation ticks per second
 */
function drawUI({ fps, ticksPerSecond }) {
  // Update debug stats text
  const unitsCount = gameState.humanPlayer?.getUnits().length
  const aiUnitsCount = gameState.aiPlayers?.reduce((sum, ai) => sum + ai.getUnits().length, 0)
  const viewTransform = mouse.getViewTransform()

  const { width: MAP_WIDTH, height: MAP_HEIGHT } = getMapDimensions()
  const SPRITE_SIZE = getTileSize()

  const pathfindingStats = getPathfindingStats()
  const renderStats = getRenderStats()

  // Calculate viewport dimensions
  const viewportTiles = renderStats.viewportTiles
  const viewportWidth = viewportTiles.endX - viewportTiles.startX
  const viewportHeight = viewportTiles.endY - viewportTiles.startY
  const totalViewportTiles = viewportWidth * viewportHeight

  // Format background sprite info (bitmap vs individual sprites)
  const backgroundInfo = renderStats.backgroundSpritesVisible === 1 ? '1 (bitmap)' : String(renderStats.backgroundSpritesVisible)

  statsText.text = [
    `== Performance ==`,
    `FPS: ${fps.toFixed(1)} | Frame Time: ${fps > 0 ? (1000 / fps).toFixed(2) : '-'}ms`,
    `Ticks: ${ticksPerSecond.toFixed(1)}/s`,
    `DPR: ${getCanvasDimensions().dpr}:${globalThis.devicePixelRatio || 1}`,
    ``,
    `== Rendering ==`,
    `Map: ${MAP_WIDTH}x${MAP_HEIGHT} tiles (${renderStats.tilesRendered} total)`,
    `Visible Sprites: ${renderStats.backgroundSpritesVisible + renderStats.worldObjectSpritesVisible + renderStats.unitSpritesVisible}`,
    `  - Background: ${backgroundInfo}`,
    `  - World Objects: ${renderStats.worldObjectSpritesVisible}`,
    `  - Units: ${renderStats.unitSpritesVisible}`,
    `Particles: ${containers.particles.children?.length}`,
    ``,
    `== Sprite Maps (Cached) ==`,
    `World Objects: ${worldObjectSpriteMap.size}`,
    `Units: ${unitSpriteMap.size} | Indicators: ${indicatorMap.size}`,
    ``,
    `== Game State ==`,
    `Status: ${gameState.gameStatus}`,
    `Units: ${unitsCount} human, ${aiUnitsCount} AI`,
    `Zoom: ${viewTransform.scale?.toFixed(2)}x`,
    `Mouse: (${mouse.x}, ${mouse.y}) World: (${mouse.worldX.toFixed(0)}, ${mouse.worldY.toFixed(0)})${mouse.isDragging ? ' [dragging]' : ''}`,
    `Pathfinding (/s): ${pathfindingStats.map((count, i) => `W${i}: ${count}`).join(', ')}`,
    ``,
    `== Map ==`,
    `Size: ${MAP_WIDTH}x${MAP_HEIGHT} (${MAP_WIDTH*SPRITE_SIZE}x${MAP_HEIGHT*SPRITE_SIZE}px)`,
    `Renderer: ${app.renderer.width}x${app.renderer.height}`,
  ].join('\n')

  // Update background size to match text
  if (statsBackground && statsText) {
    const padding = 8
    const textBounds = statsText.getBounds()
    statsBackground.clear()
      .roundRect(0, 0, textBounds.width + padding * 2, textBounds.height + padding * 2, 6)
      .fill({ color: 0x000000, alpha: 0.7 })
  }
}

// ── Building slot selection ────────────────────────────────────

function handleBuildingSelect(index) {
  // If clicking same building, deselect it
  if (selectedBuildingIndex === index) {
    selectedBuildingIndex = -1
    selectedBuildingType = null

    // Remove preview sprite if it exists
    if (buildingPreviewSprite && buildingPreviewSprite.parent) {
      buildingPreviewSprite.parent.removeChild(buildingPreviewSprite)
      buildingPreviewSprite = null
    }
    _refreshSlotAffordability()
    return
  }

  const bt = getBuildingList()[index]
  if (!bt) return

  selectedBuildingIndex = index
  selectedBuildingType = bt

  const canAfford = gameState.humanPlayer.canAffordBuilding(bt)
  _refreshSlotAffordability()

  const costs = gameState.humanPlayer.getBuildingCost(bt)
  const slotName = bt.key ? t(`buildings.${bt.key}.name`) : bt.name
  const statusMessage = canAfford ?
    t('ui.selectedForPlacement', { name: slotName }) :
    t('ui.cannotAfford', { name: slotName, costs: getCostText(costs) })
  showDebugMessage(statusMessage)

  if (!canAfford) {
    selectedBuildingIndex = -1
    selectedBuildingType = null
    _refreshSlotAffordability()
  }
}

// ── Building placement preview ─────────────────────────────────

function isValidBuildingPosition(x, y) {
  // Check if coordinates are in bounds
  if (!gameState.map[x] || !gameState.map[x][y]) return false

  // Nothing can be built on an unknown tile, and the preview must not tell what is there
  if (!isPositionExplored(x, y)) return false

  // Same in the fog: the preview must not tell that a building is gone, nor that there is a new one
  if (getHiddenBuildings().some(({ x: left, y: top, extraTile }) => top === y && (left === x || extraTile?.x === x))) return false
  if (gameState.humanPlayer.isChestKnownAt(x, y)) return false
  const { type, originalType } = gameState.map[x][y]
  const knownType = isPositionVisible(x, y) ? type : originalType ?? type

  // For quarry, check if it's placed on ROCK tile
  if (selectedBuildingType === Building.TYPES.QUARRY) {
    return knownType === 'ROCK';
  }

  // For gold mine, check if it's placed on GOLD tile
  if (selectedBuildingType === Building.TYPES.GOLD_MINE) {
    return knownType === 'GOLD';
  }

  // For well, check if it's placed next to WATER tile
  if (selectedBuildingType === Building.TYPES.WELL) {
    // Check orthogonal and diagonal neighbors for water
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        if (dx === 0 && dy === 0) continue // Skip the center tile

        const nx = x + dx
        const ny = y + dy

        // Check bounds
        if (nx >= 0 && nx < getMapDimensions().width &&
            ny >= 0 && ny < getMapDimensions().height) {
          // Check if this neighbor is water
          if (gameState.map[nx][ny].type === 'WATER') {
            // Target tile must be grass or sand
            return ['GRASS', 'SAND'].includes(knownType)
          }
        }
      }
    }
    return false // No adjacent water found
  }

  // For other buildings, only allow building on grass or sand tiles
  return ['GRASS', 'SAND'].includes(knownType)
}

/**
 * Draw a building sprite preview following the mouse cursor.
 */
async function updateBuildingPreview() {
  if (!selectedBuildingType || !mouse) return

  const viewTransform = gameState.UI?.mouse?.getViewTransform()

  // Create preview sprite if it doesn't exist
  if (!buildingPreviewSprite) {
    const texture = getBuildingSprite({ type: selectedBuildingType })
    buildingPreviewSprite = new PIXI.Sprite(texture)
    buildingPreviewSprite.anchor.set(0.5, 1 - getTileSize() / 2 / texture.height) // Centre of its tile
    const { attackRangeTiles } = selectedBuildingType
    if (attackRangeTiles) buildingPreviewSprite.addChild(createRangeCircle(attackRangeTiles * getTileSize()))
    containers.ui.addChild(buildingPreviewSprite)
  }

  // Check if the current position is valid
  isValidPlacement = isValidBuildingPosition(mouse.x, mouse.y)

  // Update preview position
  const tileSize = getTileSize()

  // Convert grid coordinates to world coordinates (center of the tile)
  const worldX = (mouse.x * tileSize) + (tileSize / 2)
  const worldY = (mouse.y * tileSize) + (tileSize / 2)

  // Convert world coordinates to screen coordinates (with zoom)
  const screenX = (worldX - viewTransform.x) * viewTransform.scale
  const screenY = (worldY - viewTransform.y) * viewTransform.scale

  // Update preview position to be at the center of the grid tile
  buildingPreviewSprite.x = screenX
  buildingPreviewSprite.y = screenY
  buildingPreviewSprite.scale.set(viewTransform.scale)

  // Set tint color based on validity (green if valid, red if invalid)
  buildingPreviewSprite.tint = isValidPlacement ? 0x00FF00 : 0xFF0000

  // Set alpha for better visibility
  buildingPreviewSprite.alpha = 0.7
}

// ── Sparkles ───────────────────────────────────────────────────

/**
 * Add sparkle effect at button position
 * @param {Object} event - The click/touch event
 */
function addButtonSparkles(event) {
  const x = event.clientX || (event.touches ? event.touches[0].clientX : 0)
  const y = event.clientY || (event.touches ? event.touches[0].clientY : 0)

  createParticleEmitter(ParticleEffect.UI_BUTTON_CLICK, {
    x: x,
    y: y,
    duration: 500
  })
}

// ── Game menu ──────────────────────────────────────────────────

function toggleGameMenu() {
  if (document.getElementById('gameMenuSection').classList.contains('show')) closeGameMenu('game')
  else if (gameState.gameStatus === 'playing') openGameMenu()
}

/**
 * Open the pause menu, pausing the game
 */
function openGameMenu() {
  gameState.gameStatus = 'paused'

  updatePauseMenu()
  stopAskingToConfirm()

  // Show the menu
  const gameMenuSection = document.getElementById('gameMenuSection')
  gameMenuSection.style.display = 'block'

  // Slight delay for the fog to come
  setTimeout(() => {
    gameMenuSection.classList.add('show')
  }, 20)
}

/**
 * Close the pause menu, resuming the game
 */
function closeGameMenu(destination) {
  const gameMenuSection = document.getElementById('gameMenuSection')
  gameMenuSection.classList.remove('show')

  playCloseSound()

  // Wait for transition to complete before hiding and resuming
  setTimeout(() => {
    gameMenuSection.style.display = 'none'

    // Resume game state unless navigating away
    if (destination !== 'home' && destination !== 'reset') {
      gameState.gameStatus = 'playing'
    }
  }, 250) // Same as transition time
}

/**
 * Reset the current map while keeping the same seed
 */
function resetCurrentMap() {
  // Close the menu first
  closeGameMenu('reset')

  console.log('Reset to Map Seed: ', gameState.mapSeed)
  gameState.gameStatus = 'initialize'

  showDebugMessage(t('ui.resettingMap'))
}

/**
 * Quit to the home menu
 */
function quitToHome() {
  // Close the menu first
  closeGameMenu('home')

  // Set game status to menu (triggers hideGameUI via event listener)
  gameState.gameStatus = 'menu'

  showDebugMessage(t('ui.returningToMenu'))
}

/**
 * Download the exported map as a JSON file
 * @param {string} mapName - Optional name for the map (used in filename)
 * @param {string} description - Optional description for the map
 */
const downloadMapJSON = (mapName = 'Custom Map', description = 'Exported from Pixel Fortress') => {
  const mapData = exportMapToJSON(mapName, description)

  // Create a blob from the JSON data
  const jsonString = JSON.stringify(mapData, null, 2)
  const blob = new Blob([jsonString], { type: 'application/json' })

  // Create a download link
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url

  // Generate filename
  const sanitizedName = mapName.toLowerCase().replace(/[^a-z0-9]/g, '_')
  const filename = `${sanitizedName}_${gameState.mapSeed || Date.now()}.json`
  link.download = filename

  // Trigger download
  document.body.appendChild(link)
  link.click()

  // Cleanup
  document.body.removeChild(link)
  URL.revokeObjectURL(url)

  console.log(`Map exported: ${filename}`)

  return filename
}

/**
 * Handle map export button click
 */
function handleExportMap() {
  playConfirmSound()

  try {
    // Get map name - use custom map name if available, otherwise use seed
    let mapName
    if (gameState.customMapData?.name) {
      mapName = `${gameState.customMapData.name} (Modified)`
    } else if (gameState.mapSeed !== null && gameState.mapSeed !== undefined) {
      mapName = `Map Seed ${gameState.mapSeed}`
    } else {
      mapName = 'Random Map'
    }

    const mapSize = gameState.settings.mapSize || 'medium'
    const description = gameState.customMapData?.description
      ? `Modified from: ${gameState.customMapData.description}`
      : `Exported ${mapSize} map from Pixel Fortress`

    // Download the map as JSON
    const filename = downloadMapJSON(mapName, description)

    showDebugMessage(t('ui.mapExported', { filename }))
  } catch (error) {
    console.error('Error exporting map:', error)
    showDebugMessage(t('ui.errorExportingMap'))
  }
}

// ── Results of the player's actions ────────────────────────────

/** Tell the player what their actions did, and keep the info panel up to date */
function followActions() {
  const tell = (event, getMessage) => gameState.events.on(event, (data) => {
    if (data.player === gameState.humanPlayer) showDebugMessage(getMessage(data))
  })
  const nameOf = ({ type }) => type.key ? t(`buildings.${type.key}.name`) : type.name

  tell('building-upgraded', ({ building, level }) => t('ui.upgradedToLevel', { name: nameOf(building), level }))
  tell('building-specialized', ({ building }) => t('ui.specializedInto', { name: nameOf(building) }))
  tell('tower-specialized', ({ building }) => t('ui.towerSpecialized', { name: nameOf(building) }))
  tell('research-finished', ({ topic, level }) => t('ui.researchFinished', { name: t(`research.${topic}.name`), level }))
  tell('load-improved', ({ resource }) => t(`loads.${resource}`, { amount: CONSTANTS.LOADS.IMPROVED }))
  tell('chest-opened', ({ chest }) => t('ui.chestOpened', { contents: getCostText(chest.contents) }))
  tell('action-refused', ({ reason, costs = {} }) => t(`ui.${reason}`, { costs: getCostText(costs) }))

  gameState.events.on('building-destroyed', ({ building }) => {
    if (gameState.selectedBuilding === building) gameState.selectedBuilding = null
  })

  gameState.events.on('player-eliminated', ({ player }) => {
    if (gameState.aiPlayers.every(ai => ai.isEliminated)) return // The end of the game tells it
    showDebugMessage(t('game.aiEliminated', { number: gameState.aiPlayers.indexOf(player) + 1 }))
  })

  for (const event of ['building-upgraded', 'building-specialized', 'tower-specialized', 'selling-resource-changed', 'buying-resource-changed']) {
    gameState.events.on(event, ({ building }) => {
      if (gameState.selectedBuilding === building) gameState.events.emit('selected-building-changed', building)
    })
  }

  // Every University shows the topics of the whole side, and every building that gathers a resource what its workers carry
  for (const event of ['research-started', 'research-finished', 'load-improvement-started', 'load-improved', 'building-destroyed']) {
    gameState.events.on(event, ({ building }) => {
      const { selectedBuilding } = gameState
      const isSameSearch = (selectedBuilding?.getResearchChoices && building.getResearchChoices)
        || (selectedBuilding?.type.gathers && selectedBuilding.type.gathers === building.type.gathers)
      if (isSameSearch && selectedBuilding.owner === building.owner) renderBuildingInfo(selectedBuilding)
    })
  }
}

// ── Debug message ──────────────────────────────────────────────

const showDebugMessage = async (message) => {
  if (gameState.isDemo) return // Nobody plays the game behind the menu
  const debugElement = document.createElement('div')
  debugElement.style.position = 'fixed'
  debugElement.style.bottom = `${CONSTANTS.UI.BOTTOM_BAR_HEIGHT + 8}px`
  debugElement.style.right = '16px'
  debugElement.style.backgroundColor = 'rgba(0,0,0,0.75)'
  debugElement.style.color = '#fff'
  debugElement.style.padding = '5px 10px'
  debugElement.style.borderRadius = '4px'
  debugElement.style.zIndex = '30'
  debugElement.style.fontFamily = 'system-ui, sans-serif'
  debugElement.style.fontSize = '13px'
  debugElement.style.pointerEvents = 'none'
  debugElement.textContent = message
  document.body.appendChild(debugElement)

  setTimeout(() => {
      document.body.removeChild(debugElement)
  }, 3000)
}

// ── Generic modal ──────────────────────────────────────────────

/** Show in the generic modal what the player did during the game */
function showGameSummary() {
  const stats = getLevelStats()
  const format = (number) => number.toLocaleString(getLanguage())
  const sum = (counts) => Object.values(counts).reduce((total, count) => total + count, 0)

  const details = document.getElementById('genericModalDetails')
  details.innerHTML = ''
  const add = (parent, tag, className, text = '') => {
    const el = document.createElement(tag)
    el.className = className
    el.textContent = text
    parent.appendChild(el)
    return el
  }

  const list = add(details, 'dl', 'summary-list')
  for (const [name, value] of [
    ['duration', formatGameTime()],
    ['enemiesKilled', format(sum(stats.unitsKilled))],
    ['unitsLost', format(stats.unitsLost)],
    ['buildingsDestroyed', format(stats.buildingsDestroyed)],
    ['buildingsBuilt', format(sum(stats.buildingsBuilt))],
    ['buildingsLost', format(stats.buildingsLost)],
  ]) {
    const row = add(list, 'div', 'summary-row')
    add(row, 'dt', '', t(`summary.${name}`))
    add(row, 'dd', '', value)
  }

  add(details, 'h3', 'summary-title', t('summary.resourcesGathered'))
  const resources = add(details, 'div', 'summary-resources')
  for (const resource of ['wood', 'stone', 'gold', 'water', 'money']) {
    const amount = resource === 'money' ? stats.moneyEarned : stats.resourcesGathered[resource] ?? 0
    const item = add(resources, 'span', 'summary-resource')
    const img = add(item, 'img', '')
    img.src = RESOURCE_IMG[resource]
    img.alt = resource
    add(item, 'span', '', format(amount))
  }
}

/**
 * Tell the player that the game is over
 * @param {'win'|'gameOver'} status
 */
function showEndOfGame(status) {
  showGameSummary()
  const isCampaign = gameState.settings.gameMode === 'campaign'

  if (status === 'gameOver') {
    // Campaign: restart the level instead of returning to menu
    if (isCampaign) showModal(t('campaign.missionFailed'), t('campaign.missionFailedMsg'), 'initialize')
    else showModal(t('game.gameOver'), t('game.gameOverMsg'), 'menu')
    return
  }

  if (!isCampaign) {
    showModal(t('game.win'), t(gameState.aiPlayers.length > 1 ? 'game.winSeveralMsg' : 'game.winMsg'), 'menu')
    return
  }
  resetNarratives()
  if (gameState.campaignLevelId) {
    recordLevelComplete(gameState.campaignLevelId)
    saveGameStats()
    gameState.events.emit('level-completed', { levelId: gameState.campaignLevelId })
  }
  showModal(t('campaign.levelComplete'), t('campaign.levelCompleteMsg'), 'menu')
}

/**
 * Show a generic modal with a title, message, and a close button.
 */
function showModal(title, message, destinationStatus) {
  const modalSection = document.getElementById('genericModalSection')
  const modalTitle = document.getElementById('genericModalTitle')
  const modalMessage = document.getElementById('genericModalMessage')
  const genericCloseButton = document.getElementById('genericModalCloseButton')
  const closeButton = document.getElementById('modalCloseButton')

  modalTitle.textContent = title
  modalMessage.textContent = message

  // Ensure previous listeners are removed to prevent multiple calls
  const newCloseHandler = (event) => {
    event.stopPropagation()
    closeModal(destinationStatus)
    genericCloseButton.removeEventListener('click', newCloseHandler)
    closeButton.removeEventListener('click', newCloseHandler)
  }
  genericCloseButton.addEventListener('click', newCloseHandler)
  closeButton.addEventListener('click', newCloseHandler)

  modalSection.style.display = 'block'
  setTimeout(() => {
    modalSection.classList.add('show')
  }, 20)
}

/**
 * Close the generic modal and resume the game.
 */
function closeModal(destination) {
  const modalSection = document.getElementById('genericModalSection')
  modalSection.classList.remove('show')

  setTimeout(() => {
    modalSection.style.display = 'none'
    gameState.gameStatus = destination ?? 'playing'

    if(gameState.gameStatus === 'menu') {
      quitToHome()
    }
  }, 500)
}
