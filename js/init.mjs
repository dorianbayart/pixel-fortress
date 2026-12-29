export { handleWindowResize, initializeGame }

'use strict'

import { isMuted, musicManager, toggleMute } from 'audio'
import { initCampaign, resetCampaign } from 'campaign'
import { getTileSize, initMapDimensions } from 'dimensions'
import { initEffects } from 'effects'
import { initFogOfWar } from 'fogOfWar'
import { initGame } from 'game'
import { startGameLoop } from 'gameLoop'
import { init as initI18n } from 'i18n'
import { initMapEditor } from 'map-editor'
import { initHomeMenu, setButtonLabel } from 'menu'
import { initCampaignDisplay } from 'objectivesPanel'
import { initLevelStats, loadGameStats } from 'playerStats'
import { app, containers, initCanvases, resizeCanvases } from 'renderer'
import { resetNarratives } from 'narrative'
import { loadSprites } from 'sprites'
import gameState from 'state'
import { prepareTerrain } from 'terrainSprites'
import { initUI, showDebugMessage } from 'ui'
import { viewportChange } from 'viewport'

/**
 * Initialize the game
 * Sets up the core game components in the proper sequence:
 * 
 * This function is called when the page loads.
 */
async function initializeGame() {
  // Set initial game state
  gameState.gameStatus = 'menu'

  // Initialize i18n before the menu
  await initI18n()

  // Load persistent game stats (campaign progression, achievements foundation)
  await loadGameStats()

  // Initialize home menu
  initHomeMenu()

  // Initialize map editor
  initMapEditor()

  // Display what happens in the simulation
  initEffects()
  initCampaignDisplay()

  // Get audio toggle button
  const audioToggleButton = document.getElementById('audioToggleButton')

  // Attempt to play music immediately
  // try {
  //   musicManager()
  //   audioToggleButton.style.display = 'none' // Hide button if music plays
  // } catch (error) {
  //   console.log(error)
  //   if (error.name === 'NotAllowedError') {
  //     console.warn('Autoplay prevented. User interaction required to play audio.')
  //     if(!isMuted) toggleMute() // Set to muted if autoplay is prevented
  //     audioToggleButton.style.display = 'block' // Show button
  //     audioToggleButton.textContent = 'Unmute Audio'

  //     // Add event listener for the audio toggle button
  //     audioToggleButton.addEventListener('click', () => {
  //       toggleMute()
  //       audioToggleButton.textContent = isMuted ? 'Unmute Audio' : 'Mute Audio'
  //     })
  //   } else {
  //     console.error('Error playing audio:', error)
  //   }
  // }

  

  // Initialize music manager (sets up event listeners)
  musicManager()
  audioToggleButton.style.display = 'none'

  const showAudioState = () => {
    audioToggleButton.classList.toggle('on', !isMuted)
    setButtonLabel(audioToggleButton, isMuted ? 'menu.unmuteAudio' : 'menu.muteAudio')
  }

  setTimeout(async () => {
    if(isMuted) {
      audioToggleButton.style.display = 'block' // Show button
      showAudioState()

      // Add event listener for the audio toggle button
      audioToggleButton.addEventListener('click', () => {
        toggleMute()
        showAudioState()
      })
    }
  }, 250)

  // Get fullscreen toggle button
  const fullscreenToggleButton = document.getElementById('fullscreenToggleButton')

  // Function to toggle fullscreen
  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      // Enter fullscreen
      document.documentElement.requestFullscreen().then(() => {
        gameState.fullscreen = true
        setButtonLabel(fullscreenToggleButton, 'menu.windowed')
      }).catch(err => {
        console.error(`Error attempting to enable fullscreen: ${err.message}`)
      })
    } else {
      // Exit fullscreen
      document.exitFullscreen().then(() => {
        gameState.fullscreen = false
        setButtonLabel(fullscreenToggleButton, 'menu.fullscreen')
      }).catch(err => {
        console.error(`Error attempting to exit fullscreen: ${err.message}`)
      })
    }
  }

  // Add event listener for the fullscreen toggle button
  fullscreenToggleButton.addEventListener('click', toggleFullscreen)

  // Listen for fullscreen changes (e.g., user pressing F11 or Escape)
  document.addEventListener('fullscreenchange', () => {
    if (document.fullscreenElement) {
      gameState.fullscreen = true
      setButtonLabel(fullscreenToggleButton, 'menu.windowed')
    } else {
      gameState.fullscreen = false
      setButtonLabel(fullscreenToggleButton, 'menu.fullscreen')
    }
  })
  
  // Initialize mouse handling
  const mouseModule = await import('mouse')
  
  // Load the custom font
  const fontPromise = loadGameFont()

  // Listen for state changes
  gameState.events.on('game-status-changed', async (status) => {

    
    if (status === 'initialize') {
      // Close the narrative box immediately so it doesn't linger during loading
      resetNarratives()

      // Small delay before reinitialization
      setTimeout(async () => {
        
        // Load game sprites
        const assetsPromise = loadSprites()
        
        // Clear game stateif any
        gameState.map = null
        gameState.clearHumanPlayer()
        gameState.clearAiPlayers()
        
        // Initialize canvases
        await initCanvases()

        // Initialize map
        await initMapDimensions()

        // Initialize UI with mouse instance
        const mouseInstance = new mouseModule.Mouse()
        mouseInstance.initMouse(document.getElementById('canvas'), getTileSize())
        await initUI(mouseInstance)

        // Wait for essential assets to load
        await Promise.all([assetsPromise, fontPromise])

        // Campaign: get the level before the game starts, so that it applies from the first tick
        let campaignConfig = null
        if (gameState.settings.gameMode === 'campaign' && gameState.campaignLevelId) {
          // First launch: pre-fetched by menu.mjs. Restart after mission failed: re-fetch it
          campaignConfig = gameState.pendingCampaignConfig
            ?? await fetch(`campaigns/${gameState.campaignLevelId}.json`).then(r => r.json())
          gameState.pendingCampaignConfig = null
        }

        // Start game, then initialize campaign and stats (map exists after startGame resolves)
        startGame().then(() => {
          const mapWidth = gameState.map?.length || 0
          const mapHeight = gameState.map?.[0]?.length || 0
          initLevelStats(mapWidth * mapHeight)

          if (campaignConfig) initCampaign(campaignConfig)
        })
      }, 40)
    } else if (status === 'playing') {

      // Add the playing-mode class to the body
      document.body.classList.add('playing-mode')

      
    } else if (status === 'menu') {
      // Remove the playing-mode class when returning to menu
      document.body.classList.remove('playing-mode')

      // Clear the canvas renderer
      if (app?.renderer) {
        app.renderer.clear()
      }

      // Clear all containers to remove sprites
      if (containers) {
        Object.values(containers).forEach(container => {
          if (container) {
            container.removeChildren()
          }
        })
      }

      // Clear game state
      gameState.map = null
      gameState.clearHumanPlayer()
      gameState.clearAiPlayers()

      // If returning from a campaign, reset all campaign state (narrative,
      // objectives, flags) so nothing bleeds into a subsequent skirmish.
      if (gameState.campaignLevelId) {
        resetCampaign()
        resetNarratives()
        gameState.customMapId = null
        gameState.campaignLevelId = null
        gameState.pendingCampaignConfig = null
      }
    }

  })

}

// Start the game
async function startGame() {
  // Initialize game state
  const ready = await initGame()

  if(ready) {
    await prepareTerrain()

    // Perform initial resize
    await handleWindowResize()
    
    // Set initial camera position
    gameState.UI.mouse.setInitialCameraPosition()
    
    // Initialize the display of the fog of war
    if (gameState.settings.fogOfWar) {
      initFogOfWar()
    }
    
    showDebugMessage('New map generated !')

    // Set game state to playing
    gameState.gameStatus = 'playing'
    
    // Start game loop
    startGameLoop()

    
  } else {
    showDebugMessage('Cannot generate a valid map ... :(')
    // Set game state to menu
    gameState.gameStatus = 'menu'
  }
}

// Handle window resize
async function handleWindowResize() {
  // Update Mouse properties
  if (gameState.UI?.mouse) {
    gameState.UI.mouse._rectUpdateNeeded = true
  }

  viewportChange()
  
  // Resize all canvases
  resizeCanvases()
  
  return true
}

// Load the custom font
async function loadGameFont() {
  try {
    const font = await document.fonts.values().next().value.loaded
    console.log('Font loaded!')
    
    return font.family === 'Jacquarda-Bastarda-9'
  } catch (err) {
    console.error('Error loading font:', err)
    return false
  }
}
