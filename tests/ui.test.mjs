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

import { test, assertDeepEqual, assertEqual } from './testRunner.mjs'

/** Just enough of a page element for the interface to build its panels */
class FakeElement {
  constructor() {
    this.children = []
    this.style = {}
    this.dataset = {}
    this.listeners = {}
    this.text = ''
    const classes = new Set()
    this.classList = { add: (name) => classes.add(name), remove: (name) => classes.delete(name), toggle: (name, isOn) => isOn ? classes.add(name) : classes.delete(name), contains: (name) => classes.has(name) }
  }
  set innerHTML(html) { this.children = [] }
  set textContent(text) { this.text = text }
  get textContent() { return this.text + this.children.map(child => child.textContent).join(' ') }
  appendChild(child) { this.children.push(child) }
  addEventListener(name, listener) { this.listeners[name] = listener }
  removeEventListener(name) { delete this.listeners[name] }
  getBoundingClientRect() { return { left: 0, top: 0, width: 0, height: 0 } }
  querySelector() { return new FakeElement() }
  querySelectorAll() { return [] }
  click() { this.listeners.click({ stopPropagation() {} }) }
}

test('The building panel stays open and up to date while the game goes on', async () => {
  const elements = {}
  const page = {
    body: new FakeElement(),
    createElement: () => new FakeElement(),
    querySelector: () => new FakeElement(),
    querySelectorAll: () => [],
    addEventListener: () => {},
    createTextNode: (text) => Object.assign(new FakeElement(), { textContent: String(text) }),
    getElementById: (id) => elements[id] ??= new FakeElement(),
  }
  const replaced = { document: page, window: globalThis, location: new URL('http://localhost/'), Audio: class { play() { return Promise.resolve() } }, addEventListener: () => {}, requestAnimationFrame: () => 0, setTimeout: () => 0, localStorage: { getItem: () => null, setItem: () => {} } }
  const previous = Object.keys(replaced).map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)])
  for (const [name, value] of Object.entries(replaced)) Object.defineProperty(globalThis, name, { value, configurable: true, writable: true })

  try {
    await import('gameLoop') // Same loading order as the game: the display modules import each other
    const { default: gameState } = await import('state')
    const { applyActions } = await import('actions')
    const { Building } = await import('building')
    const { getMapDimensions, initMapDimensions } = await import('dimensions')
    const { Player, PlayerType } = await import('players')
    const { containers } = await import('renderer')
    const { initUI, updateUI } = await import('ui')
    const { isLevelCompleted } = await import('playerStats')
    containers.ui = globalThis.__anything // Drawn by PixiJS

    gameState.gameStatus = 'initialize'
    gameState.updateSettings({ gameMode: 'classic' })
    gameState.clearHumanPlayer()
    gameState.clearAiPlayers()
    const human = new Player(PlayerType.HUMAN)
    await initUI({ getViewTransform: () => ({ scale: 1, x: 0, y: 0 }) })
    gameState.gameStatus = 'playing'

    const buttons = () => elements['building-info-panel'].children.at(-1).children
    initMapDimensions()
    const { width, height } = getMapDimensions()
    gameState.map = Array.from({ length: width }, () => Array.from({ length: height }, () => ({ type: 'GRASS', weight: 1 })))
    const tent = Building.create(Building.TYPES.TENT, 0, 0, human.color, human)
    gameState.selectedBuilding = tent
    assertEqual(buttons().length, 2, 'Specialize and upgrade:')

    tent.productionTimer = 4200
    updateUI({ fps: 60, ticksPerSecond: 30 })
    assertEqual(elements['building-info-panel'].textContent.includes('4.2s / 10.0s'), true, 'The production time follows the building, even if the resources do not change:')
    tent.life = 123
    updateUI({ fps: 60, ticksPerSecond: 30 })
    assertEqual(elements['building-info-panel'].textContent.includes(`123/${tent.maxLife}`), true, 'So does its life:')

    buttons()[0].click()
    const choices = buttons().map(button => button.textContent)
    assertEqual(choices.length, 1 + tent.getSpecializationChoices().length, 'Back, and each specialization:')

    assertEqual(choices.map(text => text.includes('▲') && text.includes('▼')).join(), 'false,false,true,true', 'Strong and weak points of the archers and the mages:')

    human.units.push({}, {})
    updateUI({ fps: 60, ticksPerSecond: 30 })
    assertEqual(elements['res-population'].textContent, '2', 'The population follows the units, even if the resources do not change:')
    human.units = []

    elements['building-slots-panel'].children[0].listeners.mouseenter()
    assertEqual(elements['hud-tooltip'].textContent.includes('wood: '), true, 'The costs are written like everywhere else, with their translated name:')

    human.addResource('wood', 1)
    assertDeepEqual(buttons().map(button => button.textContent), choices, 'After a change of resources:')

    // A button replaced while it is pressed would lose the click
    const pressed = buttons()[1]
    human.updateResources({ wood: 0 })
    updateUI({ fps: 60, ticksPerSecond: 30 })
    assertEqual(buttons()[1], pressed, 'The button is still the same one:')
    assertEqual(pressed.disabled && pressed.classList.contains('unaffordable'), true, 'Without enough wood, it cannot be used:')
    human.updateResources({ wood: 500, stone: 500, water: 500, gold: 500, money: 500 })
    updateUI({ fps: 60, ticksPerSecond: 30 })
    assertEqual(pressed.disabled || pressed.classList.contains('unaffordable'), false, 'With enough resources, it can be used again:')

    // A Stable needs a second tile: the button says so, and works again as soon as there is one
    const barracks = Building.create(Building.TYPES.BARRACKS, 5, 5, human.color, human)
    gameState.selectedBuilding = barracks
    updateUI({ fps: 60, ticksPerSecond: 30 })
    buttons()[0].click()
    const stable = buttons().at(-1)
    assertEqual(stable.disabled, false, 'With room for a Stable:')
    gameState.map[4][5].type = gameState.map[6][5].type = 'WATER'
    updateUI({ fps: 60, ticksPerSecond: 30 })
    assertEqual(stable.disabled && stable.textContent.includes('Needs a free tile'), true, 'Without room:')
    gameState.map[4][5].type = 'GRASS'
    updateUI({ fps: 60, ticksPerSecond: 30 })
    assertEqual(stable.disabled, false, 'With room on its left:')
    gameState.selectedBuilding = tent
    updateUI({ fps: 60, ticksPerSecond: 30 })
    buttons()[0].click()

    buttons()[0].click()
    human.addResource('wood', 1)
    assertEqual(buttons().length, 2, 'The back button closes the choices for good:')

    const lumberjack = Building.create(Building.TYPES.LUMBERJACK, 1, 0, human.color, human)
    gameState.selectedBuilding = lumberjack
    lumberjack.assignedWorkers.push({})
    updateUI({ fps: 60, ticksPerSecond: 30 })
    assertEqual(elements['building-info-panel'].textContent.includes(`1 / ${lumberjack.maxWorkers}`), true, 'The number of workers follows the building:')

    // Every building that gathers a resource offers to carry more of it
    lumberjack.assignedWorkers = []
    gameState.map[1][0].building = lumberjack
    const otherHut = Building.create(Building.TYPES.LUMBERJACK, 7, 7, human.color, human)
    const loadButton = () => buttons()[1]
    assertEqual(loadButton().textContent.includes('All your Wood Huts: 2 wood per trip'), true, 'What it does:')
    loadButton().click()
    applyActions()
    assertEqual(loadButton().classList.contains('in-progress') && loadButton().disabled, true, 'It is being searched:')
    lumberjack.progress = 0.4
    updateUI({ fps: 60, ticksPerSecond: 30 })
    assertEqual(loadButton().style.backgroundSize, '40% 100%', 'The button fills up:')
    gameState.selectedBuilding = otherHut
    assertEqual(loadButton().textContent.includes('In progress') && !loadButton().classList.contains('in-progress'), true, 'In the other hut:')
    lumberjack.improveLoad(30000)
    assertEqual(loadButton().textContent.includes('Complete') && loadButton().disabled, true, 'The other hut knows that it is found:')
    human.buildings.splice(human.buildings.indexOf(otherHut), 1)

    gameState.selectedBuilding = Building.create(Building.TYPES.ARMORY, 2, 0, human.color, human)
    assertEqual(elements['building-info-panel'].textContent.includes('▲') && elements['building-info-panel'].textContent.includes('▼'), true, 'Strong and weak points of heavy infantry:')
    assertEqual(elements['building-info-panel'].textContent.includes('Heavy infantry is slow'), true, 'How they fight:')

    const market = Building.create(Building.TYPES.MARKET, 3, 0, human.color, human)
    gameState.map[3][0].building = market
    gameState.selectedBuilding = market
    const marketRows = () => elements['building-info-panel'].children.find(({ className }) => className === 'bi-market').children
      .map(({ children }) => children.filter(({ className }) => className === 'bi-market-btn'))
    const lit = () => marketRows().map(row => row.findIndex(({ classList }) => classList.contains('active'))).join()
    const clickOn = (row, index) => { marketRows()[row][index].click(); applyActions() }
    assertEqual(marketRows()[1].map(({ textContent }) => textContent.trim()).join(), '2,2,2,3', 'Prices of the wood, water, stone and gold:')
    assertEqual(lit(), '0,-1', 'A new Market sells wood and buys nothing:')
    clickOn(1, 3)
    assertEqual(lit(), '0,3', 'Click on the gold to buy:')
    market.sellingTimer = 3000
    market.buyingTimer = 9000
    updateUI({ fps: 60, ticksPerSecond: 30 })
    assertEqual(marketRows().map(row => row.map(({ style }) => style.backgroundSize ?? '-').join()).join(' / '), '20% 100%,-,-,- / -,-,-,60% 100%', 'Each lit button fills up with its own timer:')
    clickOn(0, 0)
    assertEqual(lit(), '-1,3', 'A second click on the wood stops selling it:')
    clickOn(1, 3)
    assertEqual(lit(), '-1,-1', 'Same for the gold it buys:')
    gameState.selectedBuilding = lumberjack

    const countListeners = () => [gameState, human].flatMap(({ events }) => Object.values(events.listeners).flat()).length
    const listeners = countListeners()
    for (let i = 0; i < 3; i++) {
      gameState.gameStatus = 'paused'
      gameState.gameStatus = 'playing'
    }
    assertEqual(countListeners(), listeners, 'A pause does not make the interface listen to the game once more:')

    const isPanelOpen = () => elements['building-info-panel'].classList.contains('visible')
    assertEqual(isPanelOpen(), true, 'The panel is open:')
    lumberjack.life = 0
    lumberjack.update(33)
    assertEqual(isPanelOpen(), false, 'It closes when the building is destroyed:')
    gameState.selectedBuilding = tent
    assertEqual(isPanelOpen(), true, 'The panel is open again:')
    gameState.clearHumanPlayer()
    assertEqual(isPanelOpen(), false, 'It closes at the end of the game:')

    gameState.updateSettings({ gameMode: 'campaign' })
    gameState.campaignLevelId = 'test-level'
    let completedId = null
    gameState.events.on('level-completed', ({ levelId }) => { completedId = levelId })
    gameState.gameStatus = 'win'
    assertEqual(completedId, 'test-level', 'The menu is told which level has been won:')
    assertEqual(isLevelCompleted('test-level'), true, 'A level is completed as soon as it is won, even if the page is closed on the message:')
  } finally {
    for (const [name, descriptor] of previous) descriptor ? Object.defineProperty(globalThis, name, descriptor) : delete globalThis[name]
  }
})
