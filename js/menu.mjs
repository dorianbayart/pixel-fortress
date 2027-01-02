export { initHomeMenu, loadMenuExtras, startMusic }

'use strict'

import gameState from 'state'
import CONSTANTS from 'constants'
import { isMuted, musicManager, playClickSound, playCloseSound, playConfirmSound, toggleMute } from 'audio'
import { t, setLanguage, getLanguage, getSupportedLanguages } from 'i18n'
import { getPredefinedMaps } from 'maps'
import { isLevelCompleted } from 'playerStats'
import { initSkirmish, loadScene as loadSkirmishScene, playEditorMap } from 'skirmish'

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
  initSkirmish()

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
  loadSkirmishScene()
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
