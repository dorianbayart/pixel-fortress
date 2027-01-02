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

export { askToConfirm, formatGameTime, isAskingToConfirm, stopAskingToConfirm, updatePauseMenu }

'use strict'

import CONSTANTS from 'constants'
import { getMapDimensions } from 'dimensions'
import { getLanguage, t } from 'i18n'
import { getGoals } from 'objectives'
import { getPlayerTexture } from 'playerColors'
import { getLevelStats } from 'playerStats'
import { getGameTime } from 'simulation'
import { UNIT_SPRITE_SIZE, unitsMaskTextures, unitsSprites } from 'sprites'
import gameState from 'state'

/**
 * What the pause menu tells about the game. ui.mjs opens and closes it.
 * It only shows what the player knows: nothing about the army of the opponents.
 */

/** The units that fight, in the order of the menu */
const ARMY = ['Soldier', 'Archer', 'Mage', 'HeavyInfantry', 'EliteWarrior', 'Knight', 'PeonSoldier']

/** Part of the image of a unit where it stands, the same for all of them, but higher for a rider. The rest is empty. */
const PORTRAIT = { x: 8, y: 4, width: 16, height: 20 }

const byId = (id) => document.getElementById(id)

const add = (parent, tag, text = '', className = '') => {
  const el = document.createElement(tag)
  el.className = className
  el.textContent = text
  parent.appendChild(el)
  return el
}

/** Time played since the start of the game: minutes and seconds */
function formatGameTime() {
  const seconds = Math.floor(getGameTime() / 1000)
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

// ── Content ────────────────────────────────────────────────────

/** Call when the menu opens, and when the language changes */
function updatePauseMenu() {
  const isCampaign = gameState.settings.gameMode === 'campaign'
  byId('pauseTime').textContent = t('gameMenu.timePlayed', { time: formatGameTime() })
  byId('pauseSkirmish').hidden = isCampaign
  byId('pauseCampaign').hidden = !isCampaign
  byId('exportMapButton').hidden = isCampaign

  if (isCampaign) showGoals()
  else {
    showArmy()
    showOpponents()
    showBattles()
  }
  byId('pauseMap').textContent = isCampaign ? getLevelText() : getMapText()
}

/** A number, then what it counts: "1 archer", "2 archers" */
function addCount(parent, count, key) {
  const el = add(parent, 'span')
  add(el, 'b', count.toLocaleString(getLanguage()))
  const form = new Intl.PluralRules(getLanguage()).select(count) === 'one' ? 'one' : 'other'
  add(el, 'span', t(`gameMenu.${key}.${form}`))
  return el
}

function showArmy() {
  const list = byId('pauseArmy')
  list.innerHTML = ''
  for (const name of ARMY) {
    const units = gameState.humanPlayer.getUnits().filter(unit => unit.constructor.name === name)
    if (units.length) addCount(list, units.length, `units.${name}`).prepend(createPortrait(units[0]))
  }
  if (!list.children.length) add(list, 'span', t('gameMenu.noArmy'))
}

/** The unit seen from the front, in the colour of its player */
function createPortrait({ spriteName, owner }) {
  const canvas = document.createElement('canvas')
  const { source, frame } = getPlayerTexture(unitsSprites[spriteName].static._0.s, unitsMaskTextures[spriteName], owner.color)
  canvas.width = PORTRAIT.width
  canvas.height = PORTRAIT.height + frame.height - UNIT_SPRITE_SIZE
  canvas.getContext('2d').drawImage(source.resource, -frame.x - PORTRAIT.x, -frame.y - PORTRAIT.y)
  return canvas
}

function showOpponents() {
  const list = byId('pauseOpponents')
  list.innerHTML = ''
  gameState.aiPlayers.forEach(({ color, isEliminated }, i) => {
    const name = `${t('skirmish.ai')} ${i + 1}`
    const el = add(list, 'span', '', isEliminated ? 'eliminated' : '')
    add(el, 'i').style.backgroundColor = `#${color.toString(16).padStart(6, '0')}`
    add(el, 'span', isEliminated ? t('gameMenu.eliminated', { name }) : name)
  })
}

function showBattles() {
  const { unitsKilled, unitsLost } = getLevelStats()
  const list = byId('pauseBattles')
  list.innerHTML = ''
  addCount(list, Object.values(unitsKilled).reduce((total, count) => total + count, 0), 'enemiesKilled')
  addCount(list, unitsLost, 'unitsLost')
}

/** The goals of the phase, with the explanation of those that remain */
function showGoals() {
  const list = byId('pauseGoals')
  list.innerHTML = ''
  for (const { id, title, description, completed } of getGoals()) {
    const el = add(list, 'li', title ? t(title) : id, completed ? 'completed' : '')
    if (!completed && description) add(el, 'small', t(description))
  }
}

function getLevelText() {
  return t('gameMenu.level', { number: Number.parseInt(gameState.campaignLevelId, 10) }) // '01_tutorial'
}

/** The maps of the game have a translated name, unlike those of the player */
function getMapName() {
  const name = t(`maps.${gameState.customMapId}.name`)
  return name === 'name' ? gameState.customMapData?.name ?? '' : name // The last word of the key: it has no translation
}

function getMapText() {
  const { mapSize, difficulty } = gameState.settings
  const isKnownSize = CONSTANTS.MAP_SIZES.getAll().some(({ id }) => id === mapSize)
  return t('gameMenu.map', {
    map: gameState.mapSeed ?? getMapName(),
    size: isKnownSize ? t(`gameMenu.sizes.${mapSize}`) : t('gameMenu.sizes.custom', getMapDimensions()), // Made with the editor
    difficulty: t(`gameMenu.difficulty.${difficulty}`)
  })
}

// ── Confirmation ───────────────────────────────────────────────

/**
 * Ask before doing something that ends the game. The question takes the place of the buttons.
 * @param {'reset'|'quit'} name - What the player wants to do
 * @param {Function} action - Called if the player confirms
 */
function askToConfirm(name, action) {
  byId('pauseQuestion').textContent = t(`gameMenu.confirm.${name}`, { time: formatGameTime() })
  const button = byId('pauseConfirmButton')
  button.textContent = t(`gameMenu.confirm.${name}Button`)
  button.onclick = action
  byId('pauseActions').hidden = true
  byId('pauseConfirm').hidden = false
}

function stopAskingToConfirm() {
  byId('pauseActions').hidden = false
  byId('pauseConfirm').hidden = true
}

const isAskingToConfirm = () => !byId('pauseConfirm').hidden
