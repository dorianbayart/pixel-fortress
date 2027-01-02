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
 * Tests for the pause menu: what it tells about the game, and the question before losing it
 */

import { readFileSync } from 'node:fs'
import { test, assertEqual } from './testRunner.mjs'
import CONSTANTS from 'constants'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

/** Just enough of a page element for the menu */
class FakeElement {
  children = []
  style = {}
  hidden = false
  text = ''
  set innerHTML(html) { this.children = [] }
  set textContent(text) { this.text = text }
  get textContent() { return [this.text, ...this.children.map(child => child.textContent)].filter(Boolean).join(' ') }
  appendChild(child) { this.children.push(child) }
  addEventListener() {}
  classes = new Set()
  classList = { add: (name) => this.classes.add(name), remove: (name) => this.classes.delete(name), contains: (name) => this.classes.has(name) }
}

/** Run a test with the menu in a fake page, in French */
async function withPauseMenu(run) {
  const elements = {}
  const replaced = {
    document: { createElement: () => new FakeElement(), getElementById: (id) => elements[id] ??= new FakeElement(), querySelectorAll: () => [] },
    window: globalThis,
    location: new URL('http://pf.localhost/'),
    localStorage: { getItem: () => null, setItem: () => {} },
    fetch: async (path) => ({ ok: true, json: async () => JSON.parse(read(path)) }),
  }
  const previous = Object.keys(replaced).map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)])
  for (const [name, value] of Object.entries(replaced)) Object.defineProperty(globalThis, name, { value, configurable: true, writable: true })
  const { default: gameState } = await import('state')
  const { setLanguage } = await import('i18n')
  try {
    await setLanguage('fr')
    gameState.clearHumanPlayer()
    gameState.clearAiPlayers()
    await run({ elements, gameState, menu: await import('pauseMenu'), textOf: (id) => elements[id].textContent })
  } finally {
    await setLanguage('en')
    for (const [name, descriptor] of previous) descriptor ? Object.defineProperty(globalThis, name, descriptor) : delete globalThis[name]
  }
}

test('Every element the interface looks for is in the page', () => {
  const page = read('play.html')
  for (const path of ['js/ui.mjs', 'js/pauseMenu.mjs']) {
    const ids = [...read(path).matchAll(/(?:getElementById|byId)\('([\w-]+)'\)/g)].map(([, id]) => id)
    assertEqual([...new Set(ids)].filter(id => !page.includes(`id="${id}"`)).join(', '), '', `Missing for ${path}:`)
  }
})

test('The pause menu has a text for every map size and difficulty', () => {
  const { sizes, difficulty } = JSON.parse(read('locales/en.json')).gameMenu
  assertEqual(CONSTANTS.MAP_SIZES.getAll().filter(({ id }) => !sizes[id]).length, 0, 'Sizes without a text:')
  assertEqual(['easy', 'medium', 'hard'].filter(level => !difficulty[level]).length, 0, 'Difficulties without a text:')
})

test('The pause menu tells about the battles, the opponents and the map', () => withPauseMenu(async ({ elements, gameState, menu, textOf }) => {
  const { Player, PlayerType } = await import('players')
  const { initLevelStats } = await import('playerStats')
  gameState.updateSettings({ gameMode: 'classic', difficulty: 'medium', mapSize: 'medium' })
  gameState.customMapId = null
  gameState.mapSeed = 859
  const human = new Player(PlayerType.HUMAN, 'medium', 3)
  const ais = [new Player(PlayerType.AI, 'medium', 3), new Player(PlayerType.AI, 'medium', 3)]
  initLevelStats(100)
  gameState.events.emit('unit-killed', { unit: { lastHitBy: ais[0] }, owner: human })
  for (let i = 0; i < 2; i++) gameState.events.emit('unit-killed', { unit: { lastHitBy: human }, owner: ais[0] })
  ais[1].isEliminated = true
  ais[0].units.push({}, {}, {})

  menu.updatePauseMenu()
  assertEqual(textOf('pauseMap'), 'Carte 859, taille moyenne. Difficulté moyenne.', 'Map:')
  assertEqual(textOf('pauseArmy'), "Aucun combattant pour l'instant", 'Without an army:')
  assertEqual(textOf('pauseBattles'), '2 ennemis tués 1 unité perdue', 'Battles:')
  assertEqual(textOf('pauseOpponents'), 'IA 1 IA 2, éliminée', 'Nothing about the army of an opponent, only whether it is still there:')
  assertEqual([elements.pauseSkirmish.hidden, elements.pauseCampaign.hidden].join(), 'false,true', 'No goals in a skirmish:')

  Object.assign(gameState, { mapSeed: null, customMapId: 'twin_fords', customMapData: { name: 'The Two Fords' } })
  menu.updatePauseMenu()
  assertEqual(textOf('pauseMap').startsWith('Carte Les deux gués, '), true, 'The maps of the game have a translated name:')
  Object.assign(gameState, { customMapId: 'own_1', customMapData: { name: 'Ma carte' } })
  menu.updatePauseMenu()
  assertEqual(textOf('pauseMap').startsWith('Carte Ma carte, '), true, 'Not those of the player:')
  Object.assign(gameState, { customMapId: null, customMapData: null })

  gameState.updateSettings({ mapSize: '45x30' })
  menu.updatePauseMenu()
  assertEqual(textOf('pauseMap').includes(' cases. '), true, 'Size of a map made with the editor:')
  gameState.updateSettings({ mapSize: 'medium' })
  ais[0].units = []
}))

test('The pause menu shows the goals of a campaign level', () => withPauseMenu(async ({ elements, gameState, menu, textOf }) => {
  const { initPhaseGoals, resetGoals } = await import('objectives')
  gameState.updateSettings({ gameMode: 'campaign' })
  gameState.campaignLevelId = '01_tutorial'
  const goals = 'campaigns.tutorial01.phase1.goals'
  initPhaseGoals([1, 2].map(i => ({ id: `goal${i}`, type: 'none', title: `${goals}.lumberjack${i}.title`, description: `${goals}.lumberjack${i}.desc` })))
  const { getGoals } = await import('objectives')
  getGoals()[0].completed = true

  menu.updatePauseMenu()
  const [first, second] = elements.pauseGoals.children
  assertEqual(first.className, 'completed', 'First goal:')
  assertEqual(first.children.length + second.children.length, 1, 'Only the goal that remains is explained:')
  assertEqual(textOf('pauseMap'), 'Campagne, mission 1', 'Level:')
  assertEqual(elements.pauseSkirmish.hidden, true, 'No opponents:')
  resetGoals()
  gameState.updateSettings({ gameMode: 'classic' })
}))

test('The pause menu asks before losing the game', () => withPauseMenu(async ({ elements, menu }) => {
  let isLost = false
  menu.stopAskingToConfirm()
  assertEqual(menu.isAskingToConfirm(), false, 'Nothing is asked when the menu opens:')
  menu.askToConfirm('reset', () => { isLost = true })
  assertEqual([menu.isAskingToConfirm(), elements.pauseActions.hidden, isLost].join(), 'true,true,false', 'The question takes the place of the buttons, and nothing is lost yet:')
  elements.pauseConfirmButton.onclick()
  assertEqual(isLost, true, 'After the confirmation:')
}))

test('Escape closes the options, then the pause menu', () => withPauseMenu(async ({ elements }) => {
  const { setupGameMenuEventListeners } = await import('ui')
  const listeners = []
  const previous = { addEventListener: globalThis.addEventListener, setTimeout: globalThis.setTimeout }
  Object.assign(globalThis, { addEventListener: (type, listener, options) => type === 'keydown' && listeners.push({ listener, options }), setTimeout: () => 0 })
  try {
    setupGameMenuEventListeners()
    const [{ listener, options }] = listeners
    assertEqual(options?.capture, true, 'The menu looks at the options before they close:')
    const pressEscape = () => listener({ key: 'Escape' })
    const isMenuOpen = () => elements.gameMenuSection.classList.contains('show')

    elements.pauseConfirm = Object.assign(new FakeElement(), { hidden: true })
    elements.gameMenuSection.classList.add('show')
    elements.optionsSection = new FakeElement()
    elements.optionsSection.classList.add('show')
    pressEscape()
    assertEqual(isMenuOpen(), true, 'With the options open, the menu stays:')
    elements.optionsSection.classList.remove('show')
    pressEscape()
    assertEqual(isMenuOpen(), false, 'Without them, it closes:')
  } finally {
    Object.assign(globalThis, previous)
  }
}))
