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

export { initSkirmish, loadScene, playEditorMap }

'use strict'

import { playClickSound, playCloseSound, playConfirmSound } from 'audio'
import CONSTANTS from 'constants'
import { getLanguage, t } from 'i18n'
import { loadGame } from 'loading'
import { addOwnMap, countAiPositions, getOwnMaps, getPredefinedMaps } from 'maps'
import gameState from 'state'

/**
 * The skirmish page: the armies face to face on a piece of the chosen map, and the settings of the game in a sentence,
 * whose golden words can be changed. The player chooses the opponents first: only the maps with enough room are shown.
 * Loaded with the menu: the pictures come from skirmishScene.mjs, once the game is there. Everything works without them.
 */

const RANDOM = 'random' // Instead of the identifier of a map
const MAX_AI_COUNT = 3
const HUE_STEP = 15
const MODES = { 'classic': 'classic', 'one-shot': 'oneShot', 'turbo-gathering': 'turboGathering' } // Translation keys
const SPEEDS = { NORMAL: 'normal', ACCELERATED: 'accelerated', VERY_FAST: 'veryFast' } // Same
const DIFFICULTIES = ['easy', 'medium', 'hard']
const SIZES = CONSTANTS.MAP_SIZES.getAll().map(({ id }) => id)

/** Kept until the page of the game is closed */
const choice = {
  mapId: null, // null: the first one of the list
  wantedMapId: null, // The one chosen by the player, when `mapId` replaces it because it has not enough room
  aiCount: 1, difficulty: 'easy', gameMode: 'classic', speed: 'NORMAL', fogOfWar: true, hue: 180,
  seed: 0, size: 'medium', // Of the random map
}

let predefinedMaps = []
let replacedMap = null // Name of the map that had not enough room, until the next change

const byId = (id) => document.getElementById(id)
const getPage = () => byId('skirmishPage')
const isOpen = () => !getPage().hidden
const pick = (list) => list[Math.floor(Math.random() * list.length)]
const createSeed = () => Math.floor(Math.random() * (CONSTANTS.SEED.MAX + 1))
const capitalize = (text) => text.charAt(0).toLocaleUpperCase(getLanguage()) + text.slice(1)
const inSentence = (text) => text.toLocaleLowerCase(getLanguage())

/** The names of the player's own maps come from files made by anyone: never put texts in HTML here */
function create(tag, properties = {}, ...children) {
  const element = Object.assign(document.createElement(tag), properties)
  element.append(...children)
  return element
}

// ── Maps ───────────────────────────────────────────────────────

/** All the maps, as the page shows them: those of the player first */
function getMaps() {
  const own = getOwnMaps().map(map => ({ id: map.id, name: map.name, description: map.description, size: map.size, players: 1 + countAiPositions(map) }))
  const predefined = predefinedMaps.map(map => ({ players: 1 + MAX_AI_COUNT, ...map, name: t(map.name), description: t(map.description) }))
  return [...own, ...predefined]
}

const hasRoom = ({ players }, aiCount = choice.aiCount) => players > aiCount

function getRandomMap() {
  const { seed, size } = choice
  return { id: RANDOM, type: 'seed', name: t('skirmish.randomMap'), description: t('skirmish.randomMapDescription'), seed, size, players: 1 + MAX_AI_COUNT }
}

/** The chosen map. A random one if the list could not be downloaded */
function getMap() {
  if (choice.mapId === RANDOM) return getRandomMap()
  const maps = getMaps()
  return maps.find(({ id }) => id === choice.mapId) ?? maps.find(map => hasRoom(map)) ?? getRandomMap()
}

/** @param {string} id - Chosen by the player: it comes back after having been replaced */
function chooseMap(id) {
  if (id === RANDOM && choice.mapId !== RANDOM) choice.seed = createSeed()
  Object.assign(choice, { mapId: id, wantedMapId: id })
  replacedMap = null
  render()
}

/** Another map is proposed when there is not enough room on this one. The page tells it */
function setAiCount(aiCount) {
  const current = getMap()
  const wanted = getMaps().find(({ id }) => id === choice.wantedMapId)
  choice.aiCount = aiCount
  replacedMap = null
  if (current.id !== choice.wantedMapId && wanted && hasRoom(wanted)) {
    choice.mapId = wanted.id
  } else if (!hasRoom(current)) {
    choice.wantedMapId ??= current.id
    choice.mapId = pick(getMaps().filter(map => hasRoom(map)))?.id ?? RANDOM
    replacedMap = current.name
  }
  render()
}

/** Opponents, map and colour at random */
function drawLots() {
  choice.aiCount = 1 + Math.floor(Math.random() * MAX_AI_COUNT)
  choice.hue = Math.floor(Math.random() * 360 / HUE_STEP) * HUE_STEP
  chooseMap(pick(getMaps().filter(map => hasRoom(map)))?.id ?? RANDOM)
}

// ── Sentence ───────────────────────────────────────────────────

/** The golden words: what they show, and what they open */
const WORDS = {
  color: { getText: () => '', open: openColors, label: 'skirmish.playerColor' },
  opponents: { getText: () => t(`skirmish.opponents.${choice.aiCount}`), open: openOpponents, label: 'skirmish.aiOpponents' },
  difficulty: { getText: () => inSentence(t(`skirmish.difficulty.${choice.difficulty}`)), open: openDifficulties, label: 'skirmish.difficultyLabel' },
  map: { getText: () => getMap().name, open: openMaps, label: 'skirmish.map' },
  mode: { getText: () => t(`skirmish.modes.${MODES[choice.gameMode]}`), open: openModes, label: 'skirmish.gameMode' },
  speed: { getText: () => inSentence(t(`skirmish.speed.${SPEEDS[choice.speed]}`)), open: openSpeeds, label: 'skirmish.gameSpeed' },
  fog: { getText: () => t(choice.fogOfWar ? 'skirmish.withFog' : 'skirmish.withoutFog') } // Only changes
}

const getWord = (name) => byId('skirmishSentence').querySelector(`[data-word="${name}"]`)

/** In the language of the player. Each word keeps the punctuation that follows it on its line */
function createSentence() {
  const parts = t('skirmish.sentence').split(/\{(\w+)\}([.,]?)/) // Text, word, punctuation, text...
  const nodes = []
  for (let i = 0; i < parts.length; i += 3) {
    nodes.push(parts[i])
    const name = parts[i + 1]
    if (!name) continue
    const { open } = WORDS[name]
    const button = create('button', { type: 'button', className: 'skirmish-word' })
    button.dataset.word = name
    if (open) Object.assign(button, { ariaHasPopup: 'dialog', ariaExpanded: 'false' })
    button.addEventListener('click', () => {
      playClickSound()
      if (open) return togglePopover(name)
      closePopover()
      choice.fogOfWar = !choice.fogOfWar
      render()
    })
    nodes.push(create('span', { className: 'skirmish-nowrap' }, button, parts[i + 2]))
  }
  byId('skirmishSentence').replaceChildren(...nodes)
  getWord('color').ariaLabel = t('skirmish.changeColor')
}

function renderSentence() {
  for (const [name, { getText }] of Object.entries(WORDS)) {
    if (name !== 'color') getWord(name).textContent = getText()
  }
  // The tent of the player, or its colour as long as the pictures are not there
  const tent = scene?.getTroops('player', choice.hue)[0].frames[0]
  const icon = create('canvas', { width: 16, height: 20 })
  const ctx = icon.getContext('2d')
  if (tent) {
    ctx.drawImage(tent, 0, 0)
  } else {
    ctx.fillStyle = `hsl(${choice.hue} 70% 50%)`
    ctx.fillRect(1, 3, 14, 14)
  }
  getWord('color').replaceChildren(icon)
}

/** Under the sentence: what the map is like */
function renderAbout() {
  const { description, size } = getMap()
  const isKnownSize = SIZES.includes(size)
  const texts = [description, isKnownSize ? t(`skirmish.mapSizes.${size}`) : t('skirmish.customMapSize', { size: size.replace('x', ' × ') })]
  const sentences = texts.filter(Boolean).map(text => /[.?!…]$/.test(text) ? text : `${text}.`).join(' ')
  const note = replacedMap && create('strong', { textContent: t('skirmish.noRoom', { map: replacedMap, count: 1 + choice.aiCount }) })
  const error = !predefinedMaps.length && create('strong', { textContent: t('skirmish.errorLoadingMaps') })
  byId('skirmishAbout').replaceChildren(...[error, note, sentences].filter(Boolean))
}

// ── Armies ─────────────────────────────────────────────────────

/** Middle of the feet of each army: part of the width and height of the scene */
const PLACES = {
  wide: [[0.2, 0.66], [0.53, 0.5], [0.72, 0.78], [0.88, 0.46]],
  tall: [[0.23, 0.78], [0.72, 0.82], [0.3, 0.42], [0.77, 0.44]]
}
const isSmall = () => innerWidth < 760 || innerHeight < 520
const isTall = () => innerWidth < 760 && innerHeight > innerWidth
const getPlaces = () => PLACES[isTall() ? 'tall' : 'wide']
const getZoom = () => isSmall() ? 2 : innerWidth < 1900 ? 3 : 4 // A pixel of the game is a whole number of pixels

const ANIMATION_STEP = 180 // Of the fire in front of the tents. The units move three times slower (ms)

let scene = null // The module skirmishScene.mjs, once its pictures are loaded
let animation = 0 // Timer, while the page is open
let shownArmies = '', shownLand = '' // What is on the screen: nothing is drawn twice
let shownSize = { width: 0, height: 0 }

const getHue = (index) => (choice.hue + index * 360 / (1 + choice.aiCount)) % 360 // As in players.mjs

/** The tent and the units of an army */
function createTroops(army, index) {
  return scene.getTroops(army, getHue(index), isTall() ? 3 : undefined).map(({ frames, x, bottom }, order) => {
    const [{ width, height }] = frames
    const canvas = create('canvas', { width, height, className: order ? 'skirmish-unit' : 'skirmish-tent' })
    canvas.getContext('2d').drawImage(frames[0], 0, 0)
    canvas.frames = frames
    const values = { x: isTall() ? x * 0.55 : x, bottom, width, height, order, from: index ? 60 : -60 }
    for (const [name, value] of Object.entries(values)) canvas.style.setProperty(`--${name}`, value)
    return canvas
  })
}

function createArmy(index) {
  const { aiCount, difficulty } = choice
  if (index > aiCount) {
    const add = create('button', { type: 'button', className: 'skirmish-army skirmish-add', textContent: t('skirmish.addAi') })
    add.addEventListener('click', () => {
      playClickSound()
      setAiCount(index)
    })
    return add
  }

  const name = !index ? t('skirmish.you') : aiCount > 1 ? `${t('skirmish.ai')} ${index}` : t('skirmish.ai')
  const tags = create('div', { className: 'skirmish-tags' }, create('span', { className: 'skirmish-tag', textContent: name }))
  if (index > 1 && index === aiCount) {
    const remove = create('button', { type: 'button', className: 'skirmish-tag', textContent: t('skirmish.removeAi') })
    remove.addEventListener('click', () => {
      playCloseSound()
      setAiCount(aiCount - 1)
    })
    tags.append(remove)
  }
  return create('div', { className: 'skirmish-army' }, tags, ...(scene ? createTroops(index ? difficulty : 'player', index) : []))
}

/** One army for each player, and a place for one more */
function renderArmies() {
  const { aiCount, difficulty, hue } = choice
  const armies = [getLanguage(), !!scene, getZoom(), isTall(), difficulty, aiCount].join()
  if (`${armies},${hue}` === shownArmies) return

  const root = byId('skirmishArmies')
  const hadFocus = root.contains(document.activeElement)
  root.classList.toggle('still', shownArmies.startsWith(`${armies},`)) // Only another colour
  root.style.setProperty('--zoom', getZoom())
  root.replaceChildren(...getPlaces().slice(0, Math.min(aiCount, MAX_AI_COUNT - 1) + 2).map(([x, y], index) => {
    const army = createArmy(index)
    army.style.left = `${x * 100}%`
    army.style.top = `${y * 100}%`
    return army
  }))
  if (hadFocus) root.querySelector('button')?.focus()
  shownArmies = `${armies},${hue}`
}

function animateArmies() {
  const step = Math.floor(performance.now() / ANIMATION_STEP)
  byId('skirmishArmies').querySelectorAll('canvas').forEach((canvas, index) => {
    const { frames, width, height } = canvas
    const frame = canvas.className === 'skirmish-tent' ? step : Math.floor((step + index * 2) / 3)
    const ctx = canvas.getContext('2d')
    ctx.clearRect(0, 0, width, height)
    ctx.drawImage(frames[frame % frames.length], 0, 0)
  })
}

/** The ground under the armies: a piece of the chosen map */
async function renderGround() {
  const { clientWidth: width, clientHeight: height } = byId('skirmishScene')
  const tile = 16 * getZoom()
  const { id, type, seed, size } = getMap()
  const isSameSize = Math.abs(width - shownSize.width) <= tile && Math.abs(height - shownSize.height) <= tile
  const wanted = [id, type === 'seed' && seed, size, tile].join()
  if (!scene || !width || (wanted === shownLand && isSameSize)) return
  shownLand = wanted
  shownSize = { width, height }

  const land = await scene.getLand({ id, type, seed, size })
  if (shownLand !== wanted) return // Another map has been chosen in the meantime
  if (!land) {
    shownLand = '' // Not downloaded: try again next time
    return
  }
  const canvas = byId('skirmishGround')
  scene.drawGround(canvas, land, {
    columns: Math.ceil(width / tile) + 1,
    rows: Math.ceil(height / tile) + 2, // The bar may become a bit smaller
    feet: getPlaces().map(([x, y]) => ({ x: x * width / tile, y: y * height / tile - 0.6 })),
    reach: isTall() ? 2.3 : 3.7
  })
  canvas.style.width = `${canvas.width * getZoom()}px`
  canvas.classList.remove('appears')
  void canvas.offsetWidth // Starts the animation again
  canvas.classList.add('appears')
}

/** The pictures need the game: the page does not wait for them. Done before the player opens it, unless the connection is slow */
async function loadScene() {
  if (scene) return
  try {
    if (!await loadGame()) return
    const module = await import('skirmishScene')
    await module.loadPictures()
    scene = module
    if (!isOpen()) return
    render()
    popover.onSceneReady?.()
  } catch (error) {
    console.error('The pictures of the skirmish page could not be loaded:', error) // Try again next time
  }
}

function render() {
  renderSentence()
  renderAbout()
  renderArmies()
  renderGround()
}

// ── Popover: what a word of the sentence can be changed for ────

const popover = { word: null, onSceneReady: null }

function togglePopover(name) {
  const wasOpen = popover.word === name
  closePopover()
  if (wasOpen) return getWord(name).focus()

  const { open, label } = WORDS[name]
  const word = getWord(name), element = byId('skirmishPopover')
  popover.word = name
  word.ariaExpanded = 'true'
  element.ariaLabel = t(label)
  element.className = `skirmish-popover-${name}`
  element.hidden = byId('skirmishVeil').hidden = false
  element.replaceChildren(...open())

  // Over the word. On a phone, at the bottom of the screen
  const { left, top } = word.getBoundingClientRect()
  element.style.left = `${Math.max(16, Math.min(left, innerWidth - element.offsetWidth - 16))}px`
  element.style.bottom = `${innerHeight - top + 8}px`
  element.style.setProperty('--room', `${top - 8}px`)
  const first = element.querySelector('[aria-pressed="true"], .skirmish-maps :checked') ?? element.querySelector('button, input')
  first?.focus()
}

/** @param {boolean} [isBack] - Whether the word gets the focus back */
function closePopover(isBack = false) {
  if (!popover.word) return
  const word = getWord(popover.word)
  byId('skirmishPopover').hidden = byId('skirmishVeil').hidden = true
  word.ariaExpanded = 'false'
  Object.assign(popover, { word: null, onSceneReady: null })
  if (isBack) word.focus()
}

/**
 * Choices one above the other
 * @param {Array<{value: *, label: string, hint?: string}>} options
 * @param {*} current
 * @param {Function} choose - Receives the value
 */
function createChoices(options, current, choose) {
  return options.map(({ value, label, hint }) => {
    const button = create('button', { type: 'button', className: 'skirmish-choice', ariaPressed: String(value === current) }, label)
    if (hint) button.append(create('small', { textContent: hint }))
    button.addEventListener('click', () => {
      playClickSound()
      choose(value)
      closePopover(true)
    })
    return button
  })
}

/** @param {string} name - Of a setting of `choice` */
function createSettingChoices(name, options) {
  return createChoices(options, choice[name], (value) => {
    choice[name] = value
    render()
  })
}

function openOpponents() {
  const options = Array.from({ length: MAX_AI_COUNT }, (_, i) => ({ value: i + 1, label: capitalize(t(`skirmish.opponents.${i + 1}`)) }))
  return createChoices(options, choice.aiCount, setAiCount)
}

function openDifficulties() {
  return createSettingChoices('difficulty', DIFFICULTIES.map(value => ({ value, label: t(`skirmish.difficulty.${value}`) })))
}

function openModes() {
  return createSettingChoices('gameMode', Object.entries(MODES).map(([value, key]) => ({ value, label: t(`skirmish.modes.${key}`), hint: t(`skirmish.modes.${key}Desc`) })))
}

function openSpeeds() {
  return createSettingChoices('speed', Object.entries(SPEEDS).map(([value, key]) => ({ value, label: t(`skirmish.speed.${key}`) })))
}

function openColors() {
  const input = create('input', { type: 'range', min: 0, max: 360 - HUE_STEP, step: HUE_STEP, value: choice.hue })
  const showHue = () => input.style.setProperty('--hue', choice.hue)
  input.addEventListener('input', () => {
    choice.hue = Number(input.value)
    showHue()
    render()
  })
  showHue()
  return [create('label', { className: 'skirmish-color' }, t('skirmish.playerColor'), input)]
}

// ── Choice of the map ──────────────────────────────────────────

/**
 * Radio buttons side by side: the arrows of the keyboard go from one to another
 * @param {string} name - Different for each group of the page
 */
function createRadios(name, legend, options, current, choose) {
  const fieldset = create('fieldset', { className: 'skirmish-radios' }, create('legend', { textContent: legend }))
  for (const { value, label } of options) {
    const input = create('input', { type: 'radio', name, value, checked: value === current })
    input.addEventListener('change', () => {
      playClickSound()
      choose(value)
    })
    fieldset.append(create('label', {}, input, create('span', { textContent: label })))
  }
  return fieldset
}

function openMaps() {
  const sizes = SIZES.map(value => ({ value, label: t(`mapEditor.size.${value}`) }))
  const count = create('strong', { role: 'status' })
  const list = create('div', { className: 'skirmish-maps' })
  const problem = create('p', { className: 'skirmish-problem', role: 'alert', hidden: true })
  let shownSizes = '' // All of them

  const showMaps = () => {
    const maps = getMaps().filter(map => hasRoom(map) && (!shownSizes || map.size === shownSizes))
    const key = maps.length > 1 ? 'mapCount' : maps.length ? 'mapCountOne' : 'noMap'
    count.textContent = t(`skirmish.${key}`, { count: maps.length, players: 1 + choice.aiCount })
    list.replaceChildren(...[getRandomMap(), ...maps].map(createMapItem))
    drawMaps(list, maps)
    list.querySelector(':checked')?.scrollIntoView({ block: 'nearest' })
  }

  // Only for a random map
  const number = create('input', { type: 'number', min: CONSTANTS.SEED.MIN, max: CONSTANTS.SEED.MAX, value: choice.seed })
  const setSeed = (seed) => {
    choice.seed = number.value = Math.min(CONSTANTS.SEED.MAX, Math.abs(seed) || 0)
    render()
  }
  number.addEventListener('change', () => setSeed(parseInt(number.value, 10)))
  const another = create('button', { type: 'button', className: 'skirmish-button', textContent: t('skirmish.anotherMap') })
  another.addEventListener('click', () => {
    playClickSound()
    setSeed(createSeed())
  })
  const randomOptions = create('div', { className: 'skirmish-random', hidden: getMap().id !== RANDOM },
    createRadios('skirmish random size', t('skirmish.mapSize'), sizes, choice.size, (size) => {
      choice.size = size
      render()
    }),
    create('div', { className: 'skirmish-number' }, create('label', {}, t('skirmish.mapNumber'), number), another))

  // The map already shown can be chosen too: it may only replace another one
  list.addEventListener('click', ({ target, detail }) => {
    if (!target.matches('input')) return
    playClickSound()
    chooseMap(target.value)
    number.value = choice.seed
    randomOptions.hidden = target.value !== RANDOM
    if (detail && target.value !== RANDOM) closePopover(true) // Not with the arrows of the keyboard, which go through the maps
  })
  list.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return
    event.preventDefault() // It would also press the word, which gets the focus back
    closePopover(true)
  })

  const file = create('input', { type: 'file', accept: '.json', hidden: true })
  const openFile = create('button', { type: 'button', className: 'skirmish-button', textContent: t('ownMaps.open') })
  openFile.addEventListener('click', () => {
    playClickSound()
    file.click()
  })
  file.addEventListener('change', async () => {
    const [chosen] = file.files
    file.value = '' // The same file can be opened again
    if (!chosen) return
    const { id, problem: reason } = await openMapFile(chosen)
    problem.hidden = !reason
    if (reason) problem.textContent = t(`ownMaps.problems.${reason}`)
    else chooseOwnMap(id)
  })

  popover.onSceneReady = showMaps
  showMaps()
  return [
    create('div', { className: 'skirmish-filters' }, count,
      createRadios('skirmish shown size', t('skirmish.mapSize'), [{ value: '', label: t('skirmish.allSizes') }, ...sizes], shownSizes, (size) => {
        shownSizes = size
        showMaps()
      }), openFile, file),
    problem, randomOptions, list
  ]
}

function createMapItem({ id, name }) {
  const isRandom = id === RANDOM
  const input = create('input', { type: 'radio', name: 'skirmish map', value: id, checked: id === getMap().id })
  const picture = isRandom ? create('i') : create('canvas', { width: 1, height: 1 })
  if (!isRandom) picture.dataset.mapId = id
  return create('label', { className: 'skirmish-map' }, input, picture, create('span', { textContent: isRandom ? t('skirmish.random') : name }))
}

/** The picture of each map, when it comes on the screen: there are many of them, and their files are heavy */
function drawMaps(list, maps) {
  if (!scene) return
  const observer = new IntersectionObserver(entries => {
    for (const { isIntersecting, target } of entries) {
      if (!isIntersecting) continue
      observer.unobserve(target)
      const { id, type, seed, size } = maps.find(({ id }) => id === target.dataset.mapId)
      scene.getLand({ id, type, seed, size }).then(land => { if (land) scene.drawMap(target, land) })
    }
  }, { rootMargin: '100px' })
  list.querySelectorAll('canvas').forEach(canvas => observer.observe(canvas))
}

/** Open the file of a map: the player's own, or one that somebody has sent */
async function openMapFile(file) {
  try {
    return addOwnMap(JSON.parse(await file.text()), file.name.replace(/\.json$/i, ''))
  } catch (error) {
    console.error('Invalid map file:', error)
    return { problem: 'invalid' }
  }
}

/** A map the player has just opened: it matters more than the number of opponents */
function chooseOwnMap(id) {
  choice.aiCount = Math.min(choice.aiCount, getMaps().find(map => map.id === id).players - 1)
  chooseMap(id)
  closePopover(true)
}

/**
 * Choose the settings of a game on the map of the editor
 * @returns {string|undefined} Why it cannot be played, if so
 */
function playEditorMap(mapData) {
  const { id, problem } = addOwnMap(mapData)
  if (problem) return problem
  openSkirmish()
  chooseOwnMap(id)
}

// ── Open and close ─────────────────────────────────────────────

async function openSkirmish() {
  playClickSound()
  choice.seed = createSeed() // Not the same random map as in the previous game
  replacedMap = null
  shownArmies = shownLand = '' // They appear each time
  getPage().hidden = false
  byId('homeMenu').inert = true
  createSentence()
  render()
  byId('startSkirmishGame').focus()

  clearInterval(animation)
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) animation = setInterval(animateArmies, ANIMATION_STEP)

  loadScene()
  if (predefinedMaps.length) return
  predefinedMaps = await getPredefinedMaps()
  if (isOpen()) render()
}

function hidePage() {
  closePopover()
  clearInterval(animation)
  getPage().hidden = true
  byId('homeMenu').inert = false
}

function closeSkirmish() {
  playCloseSound()
  hidePage()
  byId('skirmishButton').focus()
}

function startGame() {
  playConfirmSound()
  const { id, seed, size } = getMap()
  const isRandom = id === RANDOM
  gameState.updateSettings({
    mapSize: isRandom ? size : choice.size, // A map of the list has its own
    aiCount: choice.aiCount,
    difficulty: choice.difficulty,
    gameSpeedMultiplier: CONSTANTS.GAME_SPEED_MULTIPLIERS[choice.speed],
    gameMode: choice.gameMode,
    fogOfWar: choice.fogOfWar,
    playerHue: choice.hue,
  })
  gameState.customMapId = isRandom ? null : id
  gameState.mapSeed = isRandom ? seed : null
  gameState.startingPlaces = null // Drawn when the game is created
  gameState.gameStatus = 'initialize'
  byId('homeMenu').style.display = 'none'
  hidePage()
}

/** Call once, when the menu is displayed */
function initSkirmish() {
  byId('skirmishButton').addEventListener('click', openSkirmish)
  byId('skirmishBack').addEventListener('click', closeSkirmish)
  byId('startSkirmishGame').addEventListener('click', startGame)
  byId('skirmishLots').addEventListener('click', () => {
    playClickSound()
    drawLots()
  })

  addEventListener('keydown', ({ key }) => {
    if (key !== 'Escape' || !isOpen()) return
    if (popover.word) closePopover(true)
    else closeSkirmish()
  })
  // A click beside the popover closes it. A word of the sentence does it by itself
  getPage().addEventListener('pointerdown', ({ target }) => {
    if (!byId('skirmishPopover').contains(target) && !target.closest('.skirmish-word')) closePopover()
  })

  let resizing = 0
  new ResizeObserver(() => {
    if (!isOpen()) return
    clearTimeout(resizing)
    resizing = setTimeout(() => {
      renderArmies()
      renderGround()
    }, 100)
  }).observe(byId('skirmishScene'))
}
