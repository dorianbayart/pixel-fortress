export { GameState, EventSystem }

'use strict'

/**
 * Event system to handle state change subscriptions
 * Provides a publish/subscribe mechanism for game state changes
 * allowing components to react to state updates
 */
class EventSystem {
  constructor() {
    this.listeners = {}
  }

  /**
   * Subscribe to an event
   * @param {string} event - Event name
   * @param {Function} callback - Function to call when event is triggered
   * @returns {Function} Unsubscribe function
   */
  on(event, callback) {
    if (!this.listeners[event]) {
      this.listeners[event] = []
    }
    this.listeners[event].push(callback)

    // Return unsubscribe function
    return () => {
      this.listeners[event] = this.listeners[event].filter(cb => cb !== callback)
    }
  }

  /**
   * Emit an event
   * @param {string} event - Event name
   * @param {any} data - Data to pass to listeners
   */
  emit(event, data) {
    if (this.listeners[event]) {
      this.listeners[event].forEach(callback => callback(data))
    }
  }

  /**
   * Reset all listeners
   */
  removeAllListeners() {
    this.listeners = {}
  }
}

/**
 * Centralized game state management
 */
class GameState {
  constructor() {
    this.events = new EventSystem()
    
    // Rendering state
    this._isDrawBackRequested = true
    
    // Player state
    this._players = {
      human: null,
      ais: []
    }
    
    // Map state
    this._map = null
    this.customMapId = null // Custom map identifier (e.g., "twin_fords")
    this.customMapData = null // Custom map metadata
    this.startingPlaces = null // Place of each player on a skirmish map (see choosePlaces() in game.mjs). null: they will be drawn at random
    this.goldTiles = []     // Pre-computed list of {x, y} for GOLD tiles — used by renderer for sparkle effects

    // Campaign state (set by campaign.mjs; defaults ensure no skirmish behavior change)
    this.campaignLevelId = null           // e.g. '01_tutorial' — null in skirmish
    this.pendingCampaignConfig = null     // pre-fetched level JSON, consumed by campaign.mjs on init
    this.campaignAllowedBuildings = null  // string[] | null — whitelist of buildingType keys
    this.campaignRestrictSpecialization = false
    this.campaignTentProductionEnabled = true
    this.campaignMaxPeons = null          // number | null
    this.campaignPeonsMatchBuilding = null // string key | null — caps peons at count of that building type
    this.campaignNormalAiEnabled = false  // true after 'enable_normal_ai' script action
    this.campaignHour = null              // number | null — hour of the day chosen by the level (26 is 2 in the morning)
    this.campaignEliminatesAi = false     // whether an AI without a Tent loses everything, as in a skirmish

    // Game status
    this._gameStatus = 'menu' // 'menu', 'initialize', 'playing', 'paused', 'gameOver', 'win'
    
    // Game settings
    this._settings = {
      difficulty: 'easy',
      mapSeed: null,
      mapSize: 'medium',
      fogOfWar: true,
      sfxVolume: 0.8,
      musicVolume: 0.5,
      gameSpeedMultiplier: 1,
      showHealthBars: true,
      gameMode: 'classic',
      antialiasing: false,
      fpsCap: 0, // 0 = unlimited (monitor refresh rate), or specific cap: 30, 60, 120, 144, 240
      fullscreen: false,
      playerHue: 180,  // HSL hue (0–360) for the human player's color; default 180 = cyan
      language: 'en',
      extraParticles: true,
      lightEffects: true, // Light of the day, shadows, clouds, wind
      debugMode: false // FPS and debug info: see debug
    }

    // Settings of the game that runs behind the menu, null when there is none: see startDemo()
    this._demoSettings = null

    // UI references
    this.UI = null

    // Selected building
    this._selectedBuilding = null
  }

  /**
   * Get the debug state value
   * @returns {boolean} The debug state value
   */
  get debug() {
    return this._settings.debugMode
  }

  /**
   * Set the debug state value and emit event
   * @param {boolean} The debug state value
   */
  set debug(value) {
    const oldValue = this._settings.debugMode
    this._settings.debugMode = value
    if (oldValue !== value) {
      this.events.emit('debug-changed', value)
    }
  }

  /**
   * Toggle the debug state value
   * @returns {boolean} The new debug state value
   */
  toggleDebug() {
    this.debug = !this.debug
    return this.debug
  }

  /**
   * Get the drawing background request
   * Indicates if the background needs to be drawn
   * @returns {boolean} The request value value
   */
  get isDrawBackRequested() {
    return this._isDrawBackRequested
  }

  /**
   * Set the drawing background request and emit event
   * @param {boolean} The drawing background request value
   */
  set isDrawBackRequested(value) {
    const oldValue = this._isDrawBackRequested
    this._isDrawBackRequested = value
    if (oldValue !== value) {
      this.events.emit('draw-back-requested-changed', value)
    }
  }

  /**
   * Ask for a draw of the background
   */
  drawBack() {
    this.isDrawBackRequested = true
  }

  /**
   * The background has been drawn
   */
  backDrawn() {
    this.isDrawBackRequested = false
  }

  /**
   * Get the human player object
   * @returns {Player} The human player
   */
  get humanPlayer() {
    return this._players.human
  }

  /**
   * Set the human player object and emit event
   * @param {Player} The human player
   */
  set humanPlayer(player) {
    this._players.human = player
    this.events.emit('human-player-changed', player)
  }

  /**
   * Clear the human player object and all its children and emit event
   */
  clearHumanPlayer() {
    if(this._players.human) this._players.human.clear()
    this._players.human = null
    this.selectedBuilding = null // It belonged to this player
    this.events.emit('human-player-changed', this._players.human)
  }

  /**
   * Get all the players of the game: the human player, then the AIs
   * @returns {Player[]} An array of players
   */
  get players() {
    return [this._players.human, ...this._players.ais].filter(Boolean)
  }

  /**
   * Get the list of AI players objects
   * @returns {Player[]} An array of AI players
   */
  get aiPlayers() {
    return [...this._players.ais]
  }

  /**
   * Add an AI player to the list of AI players and emit event
   * @param {Player} The AI player to add
   */
  addAiPlayer(player) {
    this._players.ais.push(player)
    this.events.emit('ai-players-changed', this.aiPlayers)
  }

  /**
   * Clear the AI players list and emit event
   */
  clearAiPlayers() {
    this._players.ais.forEach(ai => ai.clear())
    this._players.ais = []
    this.events.emit('ai-players-changed', this.aiPlayers)
  }

  /**
   * Remove an AI player from the list of AI players and emit event
   * @param {Player} The AI player to remove
   */
  removeAiPlayer(player) {
    const index = this._players.ais.indexOf(player)
    if (index > -1) {
      this._players.ais.splice(index, 1)
      this.events.emit('ai-players-changed', this.aiPlayers)
    }
  }

  /* Map state getters/setters */
  get map() {
    return this._map
  }

  set map(newMap) {
    this._map = newMap
    this.events.emit('map-changed', newMap)
  }

  /* Game status getters/setters */
  get gameStatus() {
    return this._gameStatus
  }

  set gameStatus(status) {
    if (['menu', 'initialize', 'playing', 'paused', 'gameOver', 'win'].includes(status)) {
      console.log(status)
      const oldStatus = this._gameStatus
      this._gameStatus = status
      if (oldStatus !== status) {
        this.events.emit('game-status-changed', status)
      }
    } else {
      console.error(`Invalid game status: ${status}`)
    }
  }

  /** Whether a game runs, even if it is paused */
  get isRunning() {
    return this.isDemo || this._gameStatus === 'playing' || this._gameStatus === 'paused'
  }

  /** Whether the game that runs is the one behind the menu. Nobody plays it: the status stays 'menu' */
  get isDemo() {
    return this._demoSettings !== null
  }

  /**
   * A game starts behind the menu
   * @param {Object} settings - What it needs, instead of the choices of the player
   */
  startDemo(settings) {
    // Inherited, not copied: the options changed in the menu apply at once
    this._demoSettings = Object.assign(Object.create(this._settings), settings)
  }

  /** The game behind the menu stops */
  stopDemo() {
    this._demoSettings = null
  }

  /**
   * The settings of the current game themselves, not a copy: they are read many times per frame.
   * Never change them directly: use updateSettings(), or the setters below.
   */
  get settings() {
    return this._demoSettings ?? this._settings
  }

  /** The settings chosen by the player, even while a game with its own settings runs behind the menu */
  get chosenSettings() {
    return this._settings
  }

  updateSettings(newSettings) {
    const oldSettings = {...this._settings}
    this._settings = {...this._settings, ...newSettings}
    if (this.isDemo) this.startDemo({...this._demoSettings})
    this.events.emit('settings-changed', {
      oldSettings,
      newSettings: this._settings
    })

    if(oldSettings.sfxVolume !== newSettings.sfxVolume) {
      this.events.emit('sfx-volume-changed', this._settings.sfxVolume)
    }

    if(oldSettings.musicVolume !== newSettings.musicVolume) {
      this.events.emit('music-volume-changed', this._settings.musicVolume)
    }

    if(oldSettings.debugMode !== this._settings.debugMode) {
      this.events.emit('debug-changed', this._settings.debugMode)
    }
  }

  get mapSeed() {
    return this._settings.mapSeed
  }

  set mapSeed(seed) {
    this._settings.mapSeed = seed
    this.events.emit('map-seed-changed', seed)
  }

  /**
   * Get the SFX volume
   * @returns {number} The SFX volume
   */
  get sfxVolume() {
    return this._settings.sfxVolume
  }

  /**
   * Set the SFX volume and emit event
   * @param {number} value - The SFX volume
   */
  set sfxVolume(value) {
    const oldValue = this._settings.sfxVolume
    this._settings.sfxVolume = value
    if (oldValue !== value) {
      this.events.emit('sfx-volume-changed', value)
    }
  }

  /**
   * Get the music volume
   * @returns {number} The music volume
   */
  get musicVolume() {
    return this._settings.musicVolume
  }

  /**
   * Set the music volume and emit event
   * @param {number} value - The music volume
   */
  set musicVolume(value) {
    const oldValue = this._settings.musicVolume
    this._settings.musicVolume = value
    if (oldValue !== value) {
      this.events.emit('music-volume-changed', value)
    }
  }

  /**
   * Get the game speed multiplier
   * @returns {number} The game speed multiplier
   */
  get gameSpeedMultiplier() {
    return this._settings.gameSpeedMultiplier
  }

  /**
   * Set the game speed multiplier and emit event
   * @param {number} value - The game speed multiplier
   */
  set gameSpeedMultiplier(value) {
    const oldValue = this._settings.gameSpeedMultiplier
    this._settings.gameSpeedMultiplier = value
    if (oldValue !== value) {
      this.events.emit('game-speed-multiplier-changed', value)
    }
  }

  /**
   * Get the show health bars setting
   * @returns {boolean} The show health bars setting
   */
  get showHealthBars() {
    return this._settings.showHealthBars
  }

  /**
   * Set the show health bars setting and emit event
   * @param {boolean} value - The show health bars setting
   */
  set showHealthBars(value) {
    const oldValue = this._settings.showHealthBars
    this._settings.showHealthBars = value
    if (oldValue !== value) {
      this.events.emit('show-health-bars-changed', value)
    }
  }

  /**
   * Get the currently selected building
   * @returns {Building|null} The selected building or null
   */
  get selectedBuilding() {
    return this._selectedBuilding
  }

  /**
   * Set the selected building and emit event
   * @param {Building|null} building - The building to select or null to unselect
   */
  set selectedBuilding(building) {
    const oldSelectedBuilding = this._selectedBuilding
    this._selectedBuilding = building
    if (oldSelectedBuilding !== building) {
      this.events.emit('selected-building-changed', building)
      this.drawBack()
    }
  }

  /**
   * Get the fullscreen setting
   * @returns {boolean} The fullscreen setting
   */
  get fullscreen() {
    return this._settings.fullscreen
  }

  /**
   * Set the fullscreen setting and emit event
   * @param {boolean} value - The fullscreen setting
   */
  set fullscreen(value) {
    const oldValue = this._settings.fullscreen
    this._settings.fullscreen = value
    if (oldValue !== value) {
      this.events.emit('fullscreen-changed', value)
    }
  }
}

// Singleton instance
const gameState = new GameState()
export default gameState