export { initHomeMenu, loadMenuExtras, startMusic }

'use strict'

import gameState from 'state'
import CONSTANTS from 'constants'
import { isMuted, musicManager, playClickSound, playCloseSound, playConfirmSound, toggleMute } from 'audio'
import { t, setLanguage, getLanguage, getSupportedLanguages } from 'i18n'
import { addOwnMap, countAiPositions, findPredefinedMap, getOwnMaps, getPredefinedMaps, loadCustomMap } from 'maps'
import { renderCustomMapPreview, renderSeedPreview } from 'map-preview'
import { isLevelCompleted } from 'playerStats'

/**
 * Apply translations to all elements with data-i18n attributes
 */
function applyI18n() {
  document.querySelectorAll('[data-i18n]').forEach(el => {
    el.textContent = t(el.dataset.i18n)
  })
  document.querySelectorAll('[data-i18n-placeholder]').forEach(el => {
    el.placeholder = t(el.dataset.i18nPlaceholder)
  })
  // Buttons with only an icon
  document.querySelectorAll('[data-i18n-label]').forEach(el => {
    setButtonLabel(el, el.dataset.i18nLabel)
  })
}


/**
 * Change the name of a button with only an icon
 * @param {HTMLElement} button
 * @param {string} key - Translation key
 */
function setButtonLabel(button, key) {
  button.dataset.i18nLabel = key
  button.title = t(key)
  button.setAttribute('aria-label', button.title)
}

// Initialize all menu functions
function initHomeMenu() {
  setupAboutSection()
  setupOptionsSection()
  setupSkirmishSection()

  drawFog()
  setupMainMenu()
  setupAudioButton()
  setupFullscreenButton()

  // Apply translations to all static elements
  applyI18n()

  // Re-apply translations when language changes
  gameState.events.on('language-changed', () => {
    applyI18n()
  })

  fetchGameVersion().then(version => {
    if (version) document.getElementById('gameVersion').textContent = `v${version}`
  })
}

/**
 * Prepare what the buttons of the menu open, so that nobody has to wait
 */
async function loadMenuExtras() {
  getPredefinedMaps() // Not the maps themselves: they are heavy, and would delay the game
  await loadMapEditor().catch(error => console.error('The map editor could not be loaded:', error))
}

/**
 * Fog of war between the game and the pause menu: a few steps of darker and darker tiles, never twice the same.
 * Its long side can be repeated.
 */
function drawFog() {
  const LENGTH = 24, DEPTH = 8
  const tiles = {} // Opacity → [along the edge, towards the menu]
  for (let i = 0; i < LENGTH; i++) {
    for (let j = 0; j < DEPTH; j++) {
      const density = (j + 0.8) / DEPTH + Math.sin(i / LENGTH * 4 * Math.PI) * 0.13 + (Math.random() - 0.5) * 0.3
      const opacity = density > 0.88 ? 1 : Math.max(0, Math.round(density * 4) / 5)
      if (opacity) (tiles[opacity] ??= []).push([i, j])
    }
  }

  const svg = (width, height, toXY) => {
    const paths = Object.entries(tiles).map(([opacity, list]) =>
      `<path fill-opacity="${opacity}" d="${list.map(tile => `M${toXY(tile)}h1v1h-1z`).join('')}"/>`)
    return `url('data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" fill="#1a1a1a" shape-rendering="crispEdges">${paths.join('')}</svg>`)}')`
  }
  const { style } = document.getElementById('gameMenuSection')
  style.setProperty('--fog-side', svg(DEPTH, LENGTH, ([i, j]) => `${j} ${i}`))
  style.setProperty('--fog-bottom', svg(LENGTH, DEPTH, ([i, j]) => `${i} ${j}`))
}

// Function to fetch the game version from manifest.json
async function fetchGameVersion() {
    let version = ''
    try {
        const response = await fetch('manifest.json')
        if (!response.ok) {
            throw new Error(`HTTP error! Status: ${response.status}`)
        }
        const manifestData = await response.json()
        
        // Extract version from the manifest
        // If you don't have a specific version field, you can add one or use another field
        version = manifestData.version_name || manifestData.version
    } catch (error) {
        console.error('Error fetching game version:', error)
    }
    return version
}



// Function to handle the Skirmish Setup section modal
// Get DOM elements for Skirmish Setup
const skirmishSetupSection = document.getElementById('skirmishSetupSection')
const closeSkirmishSetupModalButton = skirmishSetupSection.querySelector('.close')
const startSkirmishGameButton = document.getElementById('startSkirmishGame')
const closeSkirmishSetupButton = document.getElementById('closeSkirmishSetup')
const skirmishFogToggle = document.getElementById('skirmishFogToggle')
const mapIdInput = document.getElementById('mapIdInput')
const clearMapIdButton = document.getElementById('clearMapIdButton')
const mapSeedInput = document.getElementById('mapSeedInput')
const randomSeedButton = document.getElementById('randomSeedButton')

// Get tab elements
const tabButtons = skirmishSetupSection.querySelectorAll('.tab-button')
const randomMapTab = document.getElementById('randomMapTab')
const predefinedMapTab = document.getElementById('predefinedMapTab')
const predefinedMapsList = document.getElementById('predefinedMapsList')
const ownMapsList = document.getElementById('ownMapsList')
const openMapButton = document.getElementById('openMapButton')
const openMapInput = document.getElementById('openMapInput')
const openMapError = document.getElementById('openMapError')

// Get option button containers
const mapSizeContainer = skirmishSetupSection.querySelector('#mapSizeButtons')
const aiCountButtons = skirmishSetupSection.querySelectorAll('.option-btn[data-ai-count]')
const difficultyButtons = skirmishSetupSection.querySelectorAll('.option-btn[data-difficulty]')
const gameSpeedButtons = skirmishSetupSection.querySelectorAll('.option-btn[data-game-speed]')
const gameModeButtons = skirmishSetupSection.querySelectorAll('.option-btn[data-game-mode]')
const gameModeDescription = document.getElementById('gameModeDescription')

// ---------------------------------------------------------------------------
// Hue wheel — player color picker
// ---------------------------------------------------------------------------
const hueWheelCanvas = document.getElementById('hueWheelCanvas')
const colorSwatches  = document.getElementById('colorSwatches')
let selectedHue      = gameState.chosenSettings?.playerHue ?? 180
let hueWheelDragging = false

/** Convert a hue (0–360) to a CSS hsl string, s=70%, l=50%. */
function hueToCss(hue) {
  return `hsl(${hue}, 70%, 50%)`
}

/** Convert hue (0–360) to [r, g, b] bytes at s=70%, l=50%. */
function hueToRgb(hue) {
  const s = 0.7, l = 0.5
  const c = (1 - Math.abs(2 * l - 1)) * s
  const x = c * (1 - Math.abs((hue / 60) % 2 - 1))
  const m = l - c / 2
  let r, g, b
  if      (hue < 60)  { r = c; g = x; b = 0 }
  else if (hue < 120) { r = x; g = c; b = 0 }
  else if (hue < 180) { r = 0; g = c; b = x }
  else if (hue < 240) { r = 0; g = x; b = c }
  else if (hue < 300) { r = x; g = 0; b = c }
  else                { r = c; g = 0; b = x }
  return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)]
}

const HUE_STEPS = 24
const HUE_STEP  = 360 / HUE_STEPS

/** Snap a raw hue to the nearest quantised step. */
function quantiseHue(hue) {
  return Math.round(hue / HUE_STEP) % HUE_STEPS * HUE_STEP
}

/** Redraw the hue wheel canvas with the current selectedHue.
 *  Drawn at ¼ resolution then scaled up without smoothing.
 *  Colours are quantised to HUE_STEPS discrete bands. */
function drawHueWheel() {
  const canvas = hueWheelCanvas
  const ctx    = canvas.getContext('2d')
  const W  = canvas.width
  const H  = canvas.height
  const cx = W / 2
  const cy = H / 2

  ctx.clearRect(0, 0, W, H)

  const SCALE  = 4
  const sw     = Math.floor(W / SCALE)
  const sh     = Math.floor(H / SCALE)
  const scx    = (sw - 1) / 2
  const scy    = (sh - 1) / 2
  const souter = (cx - 4) / SCALE
  const sinner = (cx * 0.55) / SCALE

  const offscreen = document.createElement('canvas')
  offscreen.width  = sw
  offscreen.height = sh
  const octx = offscreen.getContext('2d')
  const imageData = octx.createImageData(sw, sh)
  const data = imageData.data

  for (let py = 0; py < sh; py++) {
    for (let px = 0; px < sw; px++) {
      const dx = px - scx
      const dy = py - scy
      const r  = Math.sqrt(dx * dx + dy * dy)
      if (r < sinner || r > souter) continue

      const rawHue = (Math.atan2(dy, dx) * 180 / Math.PI + 90 + 360) % 360
      const hue    = quantiseHue(rawHue)
      const [ri, gi, bi] = hueToRgb(hue)
      const idx = (py * sw + px) * 4
      data[idx]     = ri
      data[idx + 1] = gi
      data[idx + 2] = bi
      data[idx + 3] = 255
    }
  }

  octx.putImageData(imageData, 0, 0)
  ctx.imageSmoothingEnabled = false
  ctx.drawImage(offscreen, 0, 0, W, H)

  // Pixel-snapped square handle
  const ha   = ((selectedHue - 90) * Math.PI) / 180
  const smid = (souter + sinner) / 2
  const hx   = Math.round(cx + Math.cos(ha) * smid * SCALE)
  const hy   = Math.round(cy + Math.sin(ha) * smid * SCALE)
  const [hr, hg, hb] = hueToRgb(selectedHue)
  ctx.fillStyle = `rgb(${hr},${hg},${hb})`
  ctx.fillRect(hx - SCALE, hy - SCALE, SCALE * 2, SCALE * 2)
  ctx.strokeStyle = 'white'
  ctx.lineWidth = 1
  ctx.strokeRect(hx - SCALE, hy - SCALE, SCALE * 2, SCALE * 2)
}

/** Update the color swatch row from the current selectedHue and aiCount. */
function updateColorSwatches() {
  const aiCount = parseInt(skirmishSetupSection.querySelector('.option-btn[data-ai-count].selected')?.dataset.aiCount ?? '1', 10)
  const total   = aiCount + 1
  const step    = 360 / total
  colorSwatches.innerHTML = ''

  const aiLabel = t('skirmish.ai')
  const labels = [t('skirmish.you'), ...Array.from({ length: aiCount }, (_, i) => `${aiLabel}${aiCount > 1 ? ' ' + (i + 1) : ''}`)]
  for (let i = 0; i < total; i++) {
    const hue     = (selectedHue + i * step) % 360
    const wrapper = document.createElement('div')
    wrapper.className = 'color-swatch-wrapper'

    const swatch  = document.createElement('div')
    swatch.className = 'color-swatch'
    swatch.style.background = hueToCss(hue)

    const label   = document.createElement('span')
    label.className   = 'color-swatch-label'
    label.textContent = labels[i]

    wrapper.appendChild(swatch)
    wrapper.appendChild(label)
    colorSwatches.appendChild(wrapper)
  }
}

/** Compute the hue from a pointer event on the wheel canvas. */
function hueFromPointer(event) {
  const rect = hueWheelCanvas.getBoundingClientRect()
  const scaleX = hueWheelCanvas.width  / rect.width
  const scaleY = hueWheelCanvas.height / rect.height
  const clientX = event.touches ? event.touches[0].clientX : event.clientX
  const clientY = event.touches ? event.touches[0].clientY : event.clientY
  const px    = (clientX - rect.left) * scaleX - hueWheelCanvas.width  / 2
  const py    = (clientY - rect.top)  * scaleY - hueWheelCanvas.height / 2
  const angle = (Math.atan2(py, px) * 180 / Math.PI + 90 + 360) % 360
  return angle
}

/** Check whether a pointer is inside the ring area of the wheel. */
function isOnRing(event) {
  const rect   = hueWheelCanvas.getBoundingClientRect()
  const scaleX = hueWheelCanvas.width  / rect.width
  const scaleY = hueWheelCanvas.height / rect.height
  const clientX = event.touches ? event.touches[0].clientX : event.clientX
  const clientY = event.touches ? event.touches[0].clientY : event.clientY
  const px     = (clientX - rect.left) * scaleX - hueWheelCanvas.width  / 2
  const py     = (clientY - rect.top)  * scaleY - hueWheelCanvas.height / 2
  const r      = Math.sqrt(px * px + py * py)
  const cx     = hueWheelCanvas.width / 2
  const outer  = cx - 4
  const inner  = cx * 0.55
  return r >= inner - 8 && r <= outer + 8  // small tolerance
}

function onHuePointerDown(event) {
  if (isOnRing(event)) {
    hueWheelDragging = true
    selectedHue      = quantiseHue(hueFromPointer(event))
    drawHueWheel()
    updateColorSwatches()
    event.preventDefault()
  }
}

function onHuePointerMove(event) {
  if (!hueWheelDragging) return
  selectedHue = quantiseHue(hueFromPointer(event))
  drawHueWheel()
  updateColorSwatches()
  event.preventDefault()
}

function onHuePointerUp() {
  hueWheelDragging = false
}

hueWheelCanvas.addEventListener('mousedown',  onHuePointerDown)
hueWheelCanvas.addEventListener('touchstart', onHuePointerDown, { passive: false })
window.addEventListener('mousemove',  onHuePointerMove)
window.addEventListener('touchmove',  onHuePointerMove, { passive: false })
window.addEventListener('mouseup',   onHuePointerUp)
window.addEventListener('touchend',  onHuePointerUp)

// Game mode description keys (for i18n)
const gameModeDescriptionKeys = {
  'classic': 'skirmish.modes.classicDesc',
  'one-shot': 'skirmish.modes.oneShotDesc',
  'turbo-gathering': 'skirmish.modes.turboGatheringDesc',
  'tower-defense': 'skirmish.modes.towerDefenseDesc',
}

// Get localized game mode description
function getGameModeDescription(mode) {
  const key = gameModeDescriptionKeys[mode]
  return key ? t(key) : ''
}

// Dynamically create map size buttons from constants
let mapSizeButtons = []
if (mapSizeContainer) {
  CONSTANTS.MAP_SIZES.getAll().forEach((size, index) => {
    const button = document.createElement('button')
    button.className = 'option-btn'
    button.dataset.mapSize = size.id
    button.dataset.i18n = `mapEditor.size.${size.id}` // Written by applyI18n()
    if (size.id === 'medium') {
      button.classList.add('selected')
    }
    mapSizeContainer.appendChild(button)
    mapSizeButtons.push(button)
  })
}

// Function to update selected button in a group (reused from options)
const updateSelection = (buttons, value, datasetKey) => {
  playClickSound()
  buttons.forEach(button => {
      if (button.dataset[datasetKey] === String(value)) {
          button.classList.add('selected')
      } else {
          button.classList.remove('selected')
      }
  })
}

// Function to highlight the chosen map in the list
const highlightSelectedMap = () => {
  predefinedMapTab.querySelectorAll('.predefined-map-item').forEach(item => {
    item.classList.toggle('selected', item.dataset.mapId === mapIdInput.value)
  })
}

/**
 * Draw the previews of the list, each one when it comes on the screen: there are many maps, and their files are heavy.
 * The ones that fail (connection lost...) try again while the window is open
 */
const drawMapPreviews = (maps) => {
  clearTimeout(previewsRetry)
  previewsObserver?.disconnect()

  const draw = async (canvas) => {
    const { id, seed, size, type } = maps.find(({ id }) => id === canvas.dataset.mapId)
    if (type === 'seed') return renderSeedPreview(canvas, seed, size, 80)

    if (await renderCustomMapPreview(canvas, id, 80)) return // Drawn once its file is loaded
    clearTimeout(previewsRetry)
    previewsRetry = setTimeout(() => {
      if (skirmishSetupSection.classList.contains('show')) drawMapPreviews(maps)
    }, 2000)
  }

  previewsObserver = new IntersectionObserver((entries, observer) => {
    for (const { isIntersecting, target } of entries) {
      if (!isIntersecting) continue
      observer.unobserve(target)
      draw(target)
    }
  })
  predefinedMapsList.querySelectorAll('.map-preview-canvas').forEach(canvas => previewsObserver.observe(canvas))
}

/** Choose a map of the list */
const selectMap = (mapId) => {
  mapIdInput.value = mapId
  updateAiCountLimit()
  highlightSelectedMap()
}

/** The player's own maps, above the others. Their names come from files made by anyone: never put them in HTML */
const renderOwnMapsList = () => {
  ownMapsList.innerHTML = ''
  getOwnMaps().forEach(({ id, name, mapSize: { width, height } }) => {
    const item = document.createElement('div')
    item.className = 'predefined-map-item'
    item.dataset.mapId = id
    item.innerHTML = `
      <div class="map-item-preview"><canvas class="map-preview-canvas"></canvas></div>
      <div class="map-item-info">
        <div class="map-item-header"><h4 class="map-item-name"></h4></div>
        <div class="map-item-tags">
          <span class="map-badge map-badge--type" data-i18n="skirmish.mapTypes.custom">${t('skirmish.mapTypes.custom')}</span>
          <span class="map-badge map-badge--size">${width} × ${height}</span>
        </div>
      </div>`
    item.querySelector('.map-item-name').textContent = name
    item.addEventListener('click', () => {
      playClickSound()
      selectMap(id)
    })
    ownMapsList.appendChild(item)
    renderCustomMapPreview(item.querySelector('canvas'), id, 80)
  })
}

/** Open the file of a map: the player's own, or one that somebody has sent */
const openMapFile = async (file) => {
  let result
  try {
    result = addOwnMap(JSON.parse(await file.text()), file.name.replace(/\.json$/i, ''))
  } catch (error) {
    console.error('Invalid map file:', error)
    result = { problem: 'invalid' }
  }
  openMapError.hidden = !result.problem
  if (result.problem) {
    openMapError.dataset.i18n = `ownMaps.problems.${result.problem}` // Follows a change of language
    openMapError.textContent = t(openMapError.dataset.i18n)
    return
  }
  renderOwnMapsList()
  selectMap(result.id)
  ownMapsList.parentElement.scrollTop = 0
}

/**
 * Choose the settings of a game on the map of the editor
 * @returns {string|undefined} Why it cannot be played, if so
 */
const playEditorMap = (mapData) => {
  const { id, problem } = addOwnMap(mapData)
  if (problem) return problem
  gameState.customMapId = id
  openSkirmishSetupModal()
}

let previewsRetry = null
let previewsObserver = null
let isMapsListReady = false

// Function to render the predefined maps list: only once, except the previews
const renderPredefinedMapsList = async () => {
  try {
    const maps = await getPredefinedMaps()
    if (isMapsListReady) return drawMapPreviews(maps) // The browser may have lost the pictures
    isMapsListReady = true

    if (!maps || maps.length === 0) {
      predefinedMapsList.innerHTML = `<p class="maps-list-empty">${t('skirmish.noMapsAvailable')}</p>`
      isMapsListReady = false // Try again next time
      return
    }

    // Build the list HTML. With the keys, its texts follow a change of language
    const translate = (key) => `data-i18n="${key}">${t(key)}`
    let html = '<div class="maps-list-grid">'

    maps.forEach((map, index) => {
      const sizeBadge = map.size ? `<span class="map-badge map-badge--size" ${translate(`mapEditor.size.${map.size}`)}</span>` : ''

      html += `
        <div class="predefined-map-item" data-map-id="${map.id}" data-map-index="${index}">
          <div class="map-item-preview">
            <canvas
              class="map-preview-canvas"
              data-map-id="${map.id}"
            ></canvas>
          </div>
          <div class="map-item-info">
            <div class="map-item-header">
              <h4 class="map-item-name" ${translate(map.name)}</h4>
              <span class="map-badge map-badge--difficulty map-badge--${map.difficulty}" ${translate(`skirmish.difficulty.${map.difficulty}`)}</span>
            </div>
            <p class="map-item-description" ${translate(map.description)}</p>
            <div class="map-item-tags">
              <span class="map-badge map-badge--type" ${translate(map.players ? `skirmish.playerCounts.${map.players}` : `skirmish.mapTypes.${map.type}`)}</span>
              ${sizeBadge}
              <span class="map-item-id">${map.id}</span>
            </div>
          </div>
        </div>
      `
    })

    html += '</div>'
    predefinedMapsList.innerHTML = html

    // Add click handlers to map items
    const mapItems = predefinedMapsList.querySelectorAll('.predefined-map-item')
    mapItems.forEach(item => {
      item.addEventListener('click', () => {
        playClickSound()
        selectMap(item.dataset.mapId)
      })
    })
    highlightSelectedMap()

    drawMapPreviews(maps)
  } catch (error) {
    console.error('Error rendering predefined maps:', error)
    predefinedMapsList.innerHTML = `<p class="maps-list-error">${t('skirmish.errorLoadingMaps')}</p>`
  }
}

/** Only offer as many AIs as the chosen map has room for (custom maps have fixed starting positions) */
const updateAiCountLimit = async () => {
  const getMapId = () => predefinedMapTab.classList.contains('active') ? mapIdInput.value.trim() : ''
  const mapId = getMapId()
  const isCustomMap = mapId && (await findPredefinedMap(mapId))?.type !== 'seed'
  const mapData = isCustomMap ? await loadCustomMap(mapId) : null
  if (getMapId() !== mapId) return // Another map has been chosen in the meantime

  const limit = mapData ? countAiPositions(mapData) : Infinity
  aiCountButtons.forEach(button => {
    button.disabled = Number(button.dataset.aiCount) > limit
    button.title = button.disabled ? t('skirmish.aiCountLimited', { count: limit }) : ''
  })
  if ([...aiCountButtons].some(button => button.disabled && button.classList.contains('selected'))) {
    aiCountButtons.forEach(button => button.classList.toggle('selected', button.dataset.aiCount === String(limit)))
    updateColorSwatches()
  }
}

// Function to switch tabs
const switchTab = (tabName) => {
  // Update tab buttons
  tabButtons.forEach(button => {
    if (button.dataset.tab === tabName) {
      button.classList.add('active')
    } else {
      button.classList.remove('active')
    }
  })

  // Update tab content
  if (tabName === 'randomMap') {
    randomMapTab.classList.add('active')
    predefinedMapTab.classList.remove('active')
  } else if (tabName === 'predefinedMap') {
    randomMapTab.classList.remove('active')
    predefinedMapTab.classList.add('active')
  }
  updateAiCountLimit()
}

// Function to open the Skirmish Setup modal
const openSkirmishSetupModal = () => {
  playClickSound()

  // Restore saved hue and redraw wheel
  selectedHue = gameState.chosenSettings?.playerHue ?? 180
  drawHueWheel()

  // Set current values based on game settings or defaults
  updateSelection(mapSizeButtons, gameState.chosenSettings?.mapSize || 'medium', 'mapSize')
  updateSelection(aiCountButtons, gameState.chosenSettings?.aiCount || 1, 'aiCount')
  updateColorSwatches() // One colour for each player
  updateSelection(difficultyButtons, gameState.chosenSettings?.difficulty || 'medium', 'difficulty')
  updateSelection(gameSpeedButtons, Object.keys(CONSTANTS.GAME_SPEED_MULTIPLIERS).find(key => CONSTANTS.GAME_SPEED_MULTIPLIERS[key] === gameState.chosenSettings?.gameSpeedMultiplier)?.toLowerCase() || 'normal', 'gameSpeed')
  const currentGameMode = gameState.chosenSettings?.gameMode || 'classic'
  updateSelection(gameModeButtons, currentGameMode, 'gameMode')
  // Update game mode description
  if (gameModeDescription && getGameModeDescription(currentGameMode)) {
    gameModeDescription.textContent = getGameModeDescription(currentGameMode)
  }
  skirmishFogToggle.checked = gameState.chosenSettings?.fogOfWar !== false

  // Set map ID input (empty or show current custom map ID)
  mapIdInput.value = gameState.customMapId || ''

  // Always clear seed input when opening the modal so a new random map is generated
  mapSeedInput.value = ''

  openMapError.hidden = true
  renderOwnMapsList()
  renderPredefinedMapsList()
  highlightSelectedMap()

  // Always default to predefined map tab when opening the modal
  switchTab('predefinedMap')

  skirmishSetupSection.style.display = 'block'
  setTimeout(() => {
      skirmishSetupSection.classList.add('show')
  }, 20)
}

// Function to close the Skirmish Setup modal
const closeSkirmishSetupModal = () => {
  playCloseSound()
  skirmishSetupSection.classList.remove('show')
  setTimeout(() => {
      skirmishSetupSection.style.display = 'none'
  }, 600)
}

// Function to start the game with selected options
const startSkirmishGame = () => {
  playConfirmSound()

  const selectedMapSize = skirmishSetupSection.querySelector('.option-btn[data-map-size].selected')?.dataset.mapSize || 'medium'
  const selectedAiCount = parseInt(skirmishSetupSection.querySelector('.option-btn[data-ai-count].selected')?.dataset.aiCount || '1', 10)
  const selectedDifficulty = skirmishSetupSection.querySelector('.option-btn[data-difficulty].selected')?.dataset.difficulty || 'medium'
  const selectedGameSpeed = skirmishSetupSection.querySelector('.option-btn[data-game-speed].selected')?.dataset.gameSpeed || 'normal'
  const selectedGameMode = skirmishSetupSection.querySelector('.option-btn[data-game-mode].selected')?.dataset.gameMode || 'classic'
  const fogOfWarEnabled = skirmishFogToggle.checked

  // Check which tab is active
  const activeTab = skirmishSetupSection.querySelector('.tab-button.active')?.dataset.tab

  let mapId = null
  let mapSeed = null

  if (activeTab === 'predefinedMap') {
    // Get map ID from predefined maps tab
    const mapIdValue = mapIdInput.value.trim()
    mapId = mapIdValue || null
  } else {
    // Get seed from random map tab (null if empty for random generation)
    const seedValue = mapSeedInput.value.trim()
    mapSeed = seedValue ? parseInt(seedValue, 10) : null
  }

  gameState.updateSettings({
      mapSize: selectedMapSize,
      aiCount: selectedAiCount,
      difficulty: selectedDifficulty,
      gameSpeedMultiplier: CONSTANTS.GAME_SPEED_MULTIPLIERS[selectedGameSpeed.toUpperCase()],
      gameMode: selectedGameMode,
      fogOfWar: fogOfWarEnabled,
      playerHue: Math.round(selectedHue),
  })

  // Set custom map ID or seed based on active tab
  gameState.customMapId = mapId
  gameState.mapSeed = mapSeed

  gameState.gameStatus = 'initialize'
  document.getElementById('homeMenu').style.display = 'none'
  closeSkirmishSetupModal()
}

async function setupSkirmishSection() {
  // Set seed input constraints from constants
  mapSeedInput.min = CONSTANTS.SEED.MIN
  mapSeedInput.max = CONSTANTS.SEED.MAX

  // Add event listeners
  closeSkirmishSetupModalButton.addEventListener('click', closeSkirmishSetupModal)
  closeSkirmishSetupButton.addEventListener('click', closeSkirmishSetupModal)
  startSkirmishGameButton.addEventListener('click', startSkirmishGame)

  // Tab switching
  tabButtons.forEach(button => {
    button.addEventListener('click', () => {
      playClickSound()
      switchTab(button.dataset.tab)
    })
  })

  // Clear map ID button
  clearMapIdButton.addEventListener('click', () => {
    playClickSound()
    mapIdInput.value = ''
    updateAiCountLimit()
  })
  mapIdInput.addEventListener('change', updateAiCountLimit)

  openMapButton.addEventListener('click', () => {
    playClickSound()
    openMapInput.click()
  })
  openMapInput.addEventListener('change', () => {
    const [file] = openMapInput.files
    openMapInput.value = '' // The same file can be opened again
    if (file) openMapFile(file)
  })

  // Random seed button generates a random seed number
  randomSeedButton.addEventListener('click', () => {
    playClickSound()
    mapSeedInput.value = Math.floor(Math.random() * (CONSTANTS.SEED.MAX + 1))
  })

  // Play click sound when focusing inputs
  mapIdInput.addEventListener('focus', playClickSound)
  mapSeedInput.addEventListener('focus', playClickSound)

  // Escape key also closes the modal
  window.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && document.getElementById('skirmishSetupSection').classList.contains('show')) {
          closeSkirmishSetupModal()
      }
  })

  // Add click handlers for option buttons
  mapSizeButtons.forEach(button => {
      button.addEventListener('click', () => {
          updateSelection(mapSizeButtons, button.dataset.mapSize, 'mapSize')
      })
  })
  aiCountButtons.forEach(button => {
      button.addEventListener('click', () => {
          updateSelection(aiCountButtons, button.dataset.aiCount, 'aiCount')
          updateColorSwatches()
      })
  })
  difficultyButtons.forEach(button => {
      button.addEventListener('click', () => {
          updateSelection(difficultyButtons, button.dataset.difficulty, 'difficulty')
      })
  })
  gameSpeedButtons.forEach(button => {
      button.addEventListener('click', () => {
          updateSelection(gameSpeedButtons, button.dataset.gameSpeed, 'gameSpeed')
      })
  })
  gameModeButtons.forEach(button => {
      button.addEventListener('click', () => {
          updateSelection(gameModeButtons, button.dataset.gameMode, 'gameMode')
          // Update description
          const mode = button.dataset.gameMode
          if (gameModeDescription && getGameModeDescription(mode)) {
            gameModeDescription.textContent = getGameModeDescription(mode)
          }
      })
  })
  skirmishFogToggle.addEventListener('change', playClickSound)

  // Close the modal if the user clicks outside of it
  window.addEventListener('click', (event) => {
      if (event.target === skirmishSetupSection) {
          closeSkirmishSetupModal()
      }
  })

  // Re-apply game mode description on language change
  gameState.events.on('language-changed', () => {
    const activeMode = skirmishSetupSection.querySelector('.option-btn[data-game-mode].selected')?.dataset.gameMode
    if (gameModeDescription && activeMode) {
      gameModeDescription.textContent = getGameModeDescription(activeMode)
    }
  })

  // Escape key also closes the options modal (if open while skirmish setup was active)
  window.addEventListener('keydown', (event) => {
    const optSect = document.getElementById('optionsSection')
    if (event.key === 'Escape' && optSect?.classList.contains('show')) {
      optSect.classList.remove('show')
      setTimeout(() => { optSect.style.display = 'none' }, 600)
    }
  })
}

// Function to handle the About section modal
async function setupAboutSection() {
  const aboutButton = document.getElementById('about')
  const aboutSection = document.getElementById('aboutSection')
  const closeButton = aboutSection.querySelector('.close')
  const closeAboutButton = document.getElementById('closeAbout')
  const gameVersionElement = aboutSection.querySelector('.version-info p')

  // Function to open the modal
  const openAboutModal = async () => {
    playClickSound()
    aboutSection.style.display = 'block'
    setTimeout(() => {
      aboutSection.classList.add('show')
    }, 20)

    // Fetch and display game version
    const version = await fetchGameVersion()
    if (version) {
      gameVersionElement.textContent = `v${version}`
    }
  }

  // Function to close the modal
  const closeAboutModal = () => {
    playCloseSound()
    aboutSection.classList.remove('show')
    setTimeout(() => {
      aboutSection.style.display = 'none'
    }, 600)
  }

  // Add event listeners
  aboutButton.addEventListener('click', openAboutModal)
  closeButton.addEventListener('click', closeAboutModal)
  closeAboutButton.addEventListener('click', closeAboutModal)

  // Close the modal if the user clicks outside of it
  window.addEventListener('click', (event) => {
    if (event.target === aboutSection) {
      closeAboutModal()
    }
  })

  // Escape key also closes the modal
  window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && aboutSection.classList.contains('show')) {
      closeAboutModal()
    }
  })
}

// Function to handle the Options section modal
async function setupOptionsSection() {
  const optionsButton = document.getElementById('options')
  const optionsSection = document.getElementById('optionsSection')
  const closeButton = optionsSection.querySelector('.close')
  const saveOptionsButton = document.getElementById('saveOptions')
  const closeOptionsButton = document.getElementById('closeOptions')

  // Get option buttons
  const debugToggle = document.getElementById('debugToggle')
  const healthBarsToggle = document.getElementById('healthBarsToggle')
  const extraParticlesToggle = document.getElementById('extraParticlesToggle')
  const lightEffectsToggle = document.getElementById('lightEffectsToggle')
  const fullscreenToggle = document.getElementById('fullscreenToggle')
  const antialiasingToggle = document.getElementById('antialiasingToggle')
  const antialiasingStatus = document.getElementById('antialiasingStatus')
  const fpsCapSelect = document.getElementById('fpsCapSelect')
  const sfxVolumeSlider = document.getElementById('sfxVolumeSlider')
  const musicVolumeSlider = document.getElementById('musicVolumeSlider')
  const languageSelect = document.getElementById('languageSelect')

  // Function to update antialiasing status text
  const updateAntialiasingStatus = () => {
    if (antialiasingToggle.checked) {
      antialiasingStatus.textContent = '(2x resolution)'
    } else {
      antialiasingStatus.textContent = ''
    }
  }

  // Function to open the modal
  const openOptionsModal = () => {
    playClickSound()

    // Set current values based on game settings or defaults
    debugToggle.checked = gameState.chosenSettings?.debugMode === true
    healthBarsToggle.checked = gameState.chosenSettings?.showHealthBars === true
    extraParticlesToggle.checked = gameState.chosenSettings?.extraParticles ?? true
    lightEffectsToggle.checked = gameState.chosenSettings?.lightEffects ?? true
    fullscreenToggle.checked = gameState.chosenSettings?.fullscreen ?? false
    antialiasingToggle.checked = gameState.chosenSettings?.antialiasing ?? false
    fpsCapSelect.value = gameState.chosenSettings?.fpsCap ?? 0
    sfxVolumeSlider.value = gameState.chosenSettings?.sfxVolume ?? 0.8
    musicVolumeSlider.value = gameState.chosenSettings?.musicVolume ?? 0.5
    languageSelect.value = getLanguage()

    // Update status texts
    updateAntialiasingStatus()

    optionsSection.style.display = 'block'
    setTimeout(() => {
        optionsSection.classList.add('show')
    }, 20)
  }

  // Resume game if options were opened from in-game (game menu is gone, game is still paused)
  const resumeIfInGame = () => {
    const gameMenuVisible = document.getElementById('gameMenuSection')?.classList.contains('show')
    if (!gameMenuVisible && gameState.gameStatus === 'paused') {
      gameState.gameStatus = 'playing'
    }
  }

  // Function to close the modal
  const closeOptionsModal = () => {
    playCloseSound()
    optionsSection.classList.remove('show')
    setTimeout(() => {
        optionsSection.style.display = 'none'
        resumeIfInGame()
    }, 600)
  }

  // Function to save options
  const saveOptions = async () => {
    playConfirmSound()

    const debugModeEnabled = debugToggle.checked
    const showHealthBarsEnabled = healthBarsToggle.checked
    const extraParticlesEnabled = extraParticlesToggle.checked
    const fullscreenEnabled = fullscreenToggle.checked
    const antialiasingEnabled = antialiasingToggle.checked
    const fpsCap = parseInt(fpsCapSelect.value)
    const sfxVolume = parseFloat(sfxVolumeSlider.value)
    const musicVolume = parseFloat(musicVolumeSlider.value)
    const selectedLanguage = languageSelect.value

    // Apply language change if needed
    if (selectedLanguage !== getLanguage()) {
      await setLanguage(selectedLanguage)
    }

    gameState.updateSettings({
        debugMode: debugModeEnabled,
        showHealthBars: showHealthBarsEnabled,
        extraParticles: extraParticlesEnabled,
        lightEffects: lightEffectsToggle.checked,
        fullscreen: fullscreenEnabled,
        antialiasing: antialiasingEnabled,
        fpsCap: fpsCap,
        sfxVolume: sfxVolume,
        musicVolume: musicVolume,
    })

    // Apply fullscreen setting immediately
    if (fullscreenEnabled && !document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(err => {
        console.error(`Error attempting to enable fullscreen: ${err.message}`)
      })
    } else if (!fullscreenEnabled && document.fullscreenElement) {
      document.exitFullscreen().catch(err => {
        console.error(`Error attempting to exit fullscreen: ${err.message}`)
      })
    }

    closeOptionsModal()
  }

  // Add event listeners
  optionsButton.addEventListener('click', openOptionsModal)
  closeButton.addEventListener('click', closeOptionsModal)
  closeOptionsButton.addEventListener('click', closeOptionsModal)
  saveOptionsButton.addEventListener('click', saveOptions)

  // Add click handlers for option buttons
  debugToggle.addEventListener('change', playClickSound)
  healthBarsToggle.addEventListener('change', playClickSound)
  extraParticlesToggle.addEventListener('change', playClickSound)
  lightEffectsToggle.addEventListener('change', playClickSound)
  fullscreenToggle.addEventListener('change', playClickSound)
  antialiasingToggle.addEventListener('change', () => {
    playClickSound()
    updateAntialiasingStatus()
  })
  fpsCapSelect.addEventListener('change', playClickSound)
  sfxVolumeSlider.addEventListener('change', playClickSound)
  musicVolumeSlider.addEventListener('change', playClickSound)

  // Close the modal if the user clicks outside of it
  window.addEventListener('click', (event) => {
      if (event.target === optionsSection) {
          closeOptionsModal()
      }
  })

  // Escape key also closes the modal
  window.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && optionsSection.classList.contains('show')) {
          closeOptionsModal()
      }
  })
}

// ── Campaign menu ──────────────────────────────────────────────

/** Back in the menu after a victory, show the level as completed, and the next one. Call once. */
function followCompletedLevels() {
  let completedId = null
  gameState.events.on('level-completed', ({ levelId }) => { completedId = levelId })
  gameState.events.on('game-status-changed', (status) => {
    if (status === 'menu' && completedId) openCampaignModal(completedId)
    if (status === 'menu' || status === 'initialize') completedId = null
  })
}

/** @param {string} [justCompletedId] - The level that the player has just won */
function openCampaignModal(justCompletedId = null) {
  const modal = document.getElementById('campaignSetupSection')
  if (!modal) return

  // Populate level list
  fetch('campaigns/manifest.json')
    .then(r => r.json())
    .then(manifest => _renderCampaignLevels(manifest.levels || [], justCompletedId))
    .catch(err => console.error('[campaign] Failed to load manifest:', err))

  modal.style.display = 'flex'
  setTimeout(() => modal.classList.add('show'), 20)

  document.getElementById('closeCampaignSetup')?.addEventListener('click', closeCampaignModal)
  document.getElementById('closeCampaignSetupBtn')?.addEventListener('click', closeCampaignModal)
}

function closeCampaignModal() {
  const modal = document.getElementById('campaignSetupSection')
  if (!modal) return
  modal.classList.remove('show')
  setTimeout(() => { modal.style.display = 'none' }, 600)
}

function _renderCampaignLevels(levels, justCompletedId) {
  const list = document.getElementById('campaignLevelsList')
  if (!list) return
  list.innerHTML = ''

  // Find index of the first locked level (the "next to unlock")
  let nextToUnlockIndex = -1
  for (let i = 0; i < levels.length; i++) {
    const isUnlocked = i === 0 || isLevelCompleted(levels[i - 1]?.id)
    if (!isUnlocked) {
      nextToUnlockIndex = i
      break
    }
  }

  const allCompleted = nextToUnlockIndex === -1 && levels.length > 0 && levels.every(l => isLevelCompleted(l.id))

  // Tell which level has just been won, or that all of them are completed
  const justCompleted = levels.find(({ id }) => id === justCompletedId)
  if (allCompleted || justCompleted) {
    const banner = document.createElement('div')
    banner.className = 'campaign-success-banner'
    banner.textContent = allCompleted ? t('campaign.allCompleted') : t('campaign.justCompleted', { title: t(justCompleted.title) })
    list.appendChild(banner)
  }

  // Display levels in reverse order (highest first)
  const reversed = [...levels].reverse()

  reversed.forEach((level) => {
    const originalIndex = levels.indexOf(level)
    const isUnlocked = originalIndex === 0 || isLevelCompleted(levels[originalIndex - 1]?.id)
    const isCompleted = isLevelCompleted(level.id)
    const isNextToUnlock = originalIndex === nextToUnlockIndex

    // Hide fully locked levels (only show the next one to unlock, grayed out)
    if (!isUnlocked && !isNextToUnlock) return

    const card = document.createElement('div')
    card.className = 'scenarii-item' + (isNextToUnlock ? ' scenarii-item-locked' : '')

    const header = document.createElement('div')
    header.className = 'scenarii-item-header'

    const titleEl = document.createElement('span')
    titleEl.className = 'scenarii-item-title'

    titleEl.appendChild(document.createTextNode(t(level.title)))

    const diffEl = document.createElement('span')
    diffEl.className = 'scenarii-item-difficulty'
    diffEl.textContent = t(`skirmish.difficulty.${level.difficulty}`)

    header.appendChild(titleEl)
    header.appendChild(diffEl)

    const desc = document.createElement('div')
    desc.className = 'scenarii-item-description'
    desc.textContent = isNextToUnlock ? t('campaign.lockedLevel') : t(level.description)

    card.appendChild(header)
    card.appendChild(desc)
    if (isCompleted) {
      const completed = document.createElement('div')
      completed.className = 'scenarii-item-completed'
      completed.textContent = `✓ ${t('campaign.completed')}`
      card.appendChild(completed)
    }

    if (isUnlocked) {
      card.addEventListener('click', () => {
        playConfirmSound()
        closeCampaignModal()
        startCampaignLevel(level.id)
      })
    }

    list.appendChild(card)
  })
}

async function startCampaignLevel(levelId) {
  try {
    const levelConfig = await fetch(`campaigns/${levelId}.json`).then(r => r.json())
    gameState.customMapId = levelConfig.mapId
    gameState.campaignLevelId = levelId
    gameState.pendingCampaignConfig = levelConfig
    gameState.updateSettings({
      gameMode: 'campaign',
      fogOfWar: true,
      aiCount: levelConfig.aiCount ?? 1,
      difficulty: levelConfig.difficulty ?? 'easy' // Of the AI
    })
    gameState.gameStatus = 'initialize'
  } catch (err) {
    console.error('[campaign] Failed to start level:', err)
  }
}

let mapEditor = null

/** Load the map editor, only once */
function loadMapEditor() {
  mapEditor ??= import('map-editor').then(module => {
    module.initMapEditor({ onPlay: playEditorMap })
    return module
  }).catch(error => {
    mapEditor = null // Try again next time
    throw error
  })
  return mapEditor
}

// Function to set up the buttons of the main menu (Options and About have their own function)
function setupMainMenu() {
  document.getElementById('skirmishButton').addEventListener('click', openSkirmishSetupModal)
  document.getElementById('campaignButton').addEventListener('click', () => {
    playClickSound()
    openCampaignModal()
  })
  followCompletedLevels()
  document.getElementById('mapEditorButton').addEventListener('click', async () => {
    const { openMapEditor } = await loadMapEditor()
    openMapEditor()
  })
}

// Function to set up the button that turns the sound on and off
function setupAudioButton() {
  document.getElementById('audioToggleButton').addEventListener('click', () => {
    if (!isMusicStarted) return startMusic()
    toggleMute()
    showSoundState()
  })
  gameState.events.on('game-status-changed', (status) => { if (status === 'initialize') startMusic() })
}

function showSoundState() {
  const button = document.getElementById('audioToggleButton')
  button.classList.toggle('on', !isMuted)
  setButtonLabel(button, isMuted ? 'menu.unmuteAudio' : 'menu.muteAudio')
}

let isMusicStarted = false

/**
 * Start the music, only once. It is long: call it when the scene behind the menu is there, not to delay it.
 * The player may be faster, with the button of the sound or by starting a game.
 */
function startMusic() {
  if (isMusicStarted) return
  isMusicStarted = true
  // Most browsers refuse to play the music before the first click: they answer right away
  musicManager()
  setTimeout(showSoundState, 250)
}

// Function to set up the fullscreen button
function setupFullscreenButton() {
  const button = document.getElementById('fullscreenToggleButton')

  button.addEventListener('click', () => {
    const change = document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()
    change.catch(err => console.error(`Error attempting to change fullscreen: ${err.message}`))
  })

  // Also when the user presses F11 or Escape
  document.addEventListener('fullscreenchange', () => {
    gameState.fullscreen = !!document.fullscreenElement
    setButtonLabel(button, gameState.fullscreen ? 'menu.windowed' : 'menu.fullscreen')
  })
}
