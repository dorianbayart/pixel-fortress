export { handleWindowResize, initializeGame }

'use strict'

import { initCampaign, resetCampaign } from 'campaign'
import { stopDemo } from 'demo'
import { getTileSize, initMapDimensions } from 'dimensions'
import { initEffects } from 'effects'
import { initFogOfWar } from 'fogOfWar'
import { initGame } from 'game'
import { startGameLoop } from 'gameLoop'
import { t } from 'i18n'
import { Mouse } from 'mouse'
import { initCampaignDisplay } from 'objectivesPanel'
import { initLevelStats } from 'playerStats'
import { app, containers, initCanvases, resizeCanvases } from 'renderer'
import { resetNarratives } from 'narrative'
import { loadSprites } from 'sprites'
import gameState from 'state'
import { prepareTerrain } from 'terrainSprites'
import { initUI, setupEventListeners, showDebugMessage } from 'ui'
import { setupViewportHandling, viewportChange } from 'viewport'

/**
 * Prepare everything a game needs. Called once, while the menu is displayed (see index.mjs)
 */
async function initializeGame() {
  // Keyboard shortcuts and in-game menu
  setupEventListeners()

  // Display what happens in the simulation
  initEffects()
  initCampaignDisplay()

  // Follow the size of the window
  window.addEventListener('rotate', handleWindowResize)
  window.addEventListener('resize', handleWindowResize)
  window.visualViewport?.addEventListener('resize', handleWindowResize)
  window.visualViewport?.addEventListener('scroll', handleWindowResize)
  setupViewportHandling()

  // Listen for state changes
  gameState.events.on('game-status-changed', async (status) => {
    if (status === 'initialize') {
      prepareGame()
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

  // The player did not wait
  if (gameState.gameStatus === 'initialize') prepareGame()
}

/**
 * Create a new game with the current settings, then start it
 */
function prepareGame() {
  // The game behind the menu gives way to the real one
  const demoStopped = stopDemo()

  // Close the narrative box immediately so it doesn't linger during loading
  resetNarratives()

  // Small delay before reinitialization
  setTimeout(() => demoStopped.then(createGame).catch(error => {
    console.error('The game could not be prepared:', error) // Connection lost, for example
    gameState.gameStatus = 'menu'
  }), 40)
}

async function createGame() {
  // Load game sprites
  const assetsPromise = loadSprites()

  // Clear game state if any
  gameState.map = null
  gameState.clearHumanPlayer()
  gameState.clearAiPlayers()

  // Initialize canvases
  await initCanvases()

  // Initialize map
  await initMapDimensions()

  // Initialize UI with mouse instance
  const mouseInstance = new Mouse()
  mouseInstance.initMouse(document.getElementById('canvas'))
  await initUI(mouseInstance)

  // Wait for essential assets to load
  await assetsPromise

  // Campaign: get the level before the game starts, so that it applies from the first tick
  let campaignConfig = null
  if (gameState.settings.gameMode === 'campaign' && gameState.campaignLevelId) {
    // First launch: pre-fetched by menu.mjs. Restart after mission failed: re-fetch it
    campaignConfig = gameState.pendingCampaignConfig
      ?? await fetch(`campaigns/${gameState.campaignLevelId}.json`).then(r => r.json())
    gameState.pendingCampaignConfig = null
  }

  // Start game, then initialize campaign and stats (the map exists after startGame)
  await startGame()
  const mapWidth = gameState.map?.length || 0
  const mapHeight = gameState.map?.[0]?.length || 0
  initLevelStats(mapWidth * mapHeight)

  if (campaignConfig) initCampaign(campaignConfig)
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
    
    showDebugMessage(t('ui.mapGenerated'))

    // Set game state to playing
    gameState.gameStatus = 'playing'
    
    // Start game loop
    startGameLoop()

    
  } else {
    showDebugMessage(t('ui.mapNotGenerated'))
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
