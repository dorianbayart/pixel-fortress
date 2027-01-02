'use strict'

const CACHE_PREFIX = 'PixelFortress_Cache_'
const CACHE_NAME = 'PixelFortress_Cache_0.0.8'

// All of them must exist, and only once: otherwise nothing is installed (see tests/sw.test.mjs)
const CACHED_URLS = [
  './',
  'index.html',
  'play.html',
  'manifest.json',
  'sw.js',
  'favicon.png',

  // Styles
  'css/game-ui.css',
  'css/landing.css',
  'css/mapEditor.css',
  'css/menu.css',
  'css/modal.css',
  'css/skirmish.css',

  // JavaScript modules
  'js/actions.mjs',
  'js/analytics.mjs',
  'js/attackAlerts.mjs',
  'js/audio.mjs',
  'js/building.mjs',
  'js/campaign.mjs',
  'js/chests.mjs',
  'js/chestSprites.mjs',
  'js/constants.mjs',
  'js/daylight.mjs',
  'js/demo.mjs',
  'js/demoGame.mjs',
  'js/dimensions.mjs',
  'js/effects.mjs',
  'js/fogBitmaps.mjs',
  'js/fogOfWar.mjs',
  'js/game.mjs',
  'js/gameFiles.mjs',
  'js/gameLoop.mjs',
  'js/gameSounds.mjs',
  'js/globals.mjs',
  'js/groundMarks.mjs',
  'js/i18n.mjs',
  'js/index.mjs',
  'js/init.mjs',
  'js/mapEditor.mjs',
  'js/mapGeneration.mjs',
  'js/lastSeen.mjs',
  'js/lighting.mjs',
  'js/loading.mjs',
  'js/maps.mjs',
  'js/menu.mjs',
  'js/menuScene.mjs',
  'js/minimap.mjs',
  'js/mouse.mjs',
  'js/narrative.mjs',
  'js/objectives.mjs',
  'js/objectivesPanel.mjs',
  'js/options.mjs',
  'js/particles.mjs',
  'js/pathfinding.mjs',
  'js/pauseMenu.mjs',
  'js/playerColors.mjs',
  'js/players.mjs',
  'js/playerStats.mjs',
  'js/projectile.mjs',
  'js/remains.mjs',
  'js/renderer.mjs',
  'js/shadows.mjs',
  'js/simulation.mjs',
  'js/skirmish.mjs',
  'js/skirmishScene.mjs',
  'js/sprites.mjs',
  'js/state.mjs',
  'js/terrainBitmaps.mjs',
  'js/terrainSprites.mjs',
  'js/tick.mjs',
  'js/ui.mjs',
  'js/unit.mjs',
  'js/unitLevels.mjs',
  'js/unitSprites.mjs',
  'js/utils.mjs',
  'js/viewport.mjs',
  'js/viewPicture.mjs',
  'js/visibility.mjs',
  'js/wear.mjs',
  'js/wind.mjs',
  'js/worker.mjs',

  // Libraries
  'lib/pixi.mjs',
  'lib/pixi.min.mjs',

  // Locales
  'locales/de.json',
  'locales/en.json',
  'locales/es.json',
  'locales/fr.json',

  // Map data
  'maps/seeds.json',
  'maps/duel.json',
  'maps/hourglass.json',
  'maps/ponds.json',
  'maps/orchard.json',
  'maps/little_wood.json',
  'maps/twin_fords.json',
  'maps/old_bridge.json',
  'maps/three_hills.json',
  'maps/arena.json',
  'maps/coast.json',
  'maps/the_pass.json',
  'maps/twin_peaks.json',
  'maps/two_lakes.json',
  'maps/horseshoe.json',
  'maps/serpent.json',
  'maps/hedgerows.json',
  'maps/great_wall.json',
  'maps/clearings.json',
  'maps/delta.json',
  'maps/marsh.json',
  'maps/star.json',
  'maps/crossroads.json',
  'maps/volcano.json',
  'maps/ruins.json',
  'maps/encircled.json',
  'maps/royal_road.json',
  'maps/twin_islands.json',
  'maps/fjords.json',
  'maps/crescent.json',
  'maps/three_kingdoms.json',
  'maps/great_lake.json',
  'maps/dunes.json',
  'maps/chessboard.json',
  'maps/canyons.json',
  'maps/spiral.json',
  'maps/oasis.json',
  'maps/honeycomb.json',
  'maps/plateau.json',
  'maps/steppe.json',
  'maps/backbone.json',
  'maps/great_river.json',
  'maps/continents.json',
  'maps/thousand_lakes.json',
  'maps/archipelago.json',
  'maps/deep_forest.json',
  'maps/menu_scene.json',
  'maps/campaigns/01_tutorial.json',
  'maps/campaigns/02_tutorial.json',
  'maps/campaigns/03_counters.json',
  'maps/campaigns/04_knights.json',
  'maps/campaigns/05_two_fronts.json',
  'maps/campaigns/06_until_dawn.json',
  'maps/campaigns/07_into_the_fog.json',
  'maps/campaigns/08_against_all.json',

  // Campaigns
  'campaigns/manifest.json',
  'campaigns/01_tutorial.json',
  'campaigns/02_tutorial.json',
  'campaigns/03_counters.json',
  'campaigns/04_knights.json',
  'campaigns/05_two_fronts.json',
  'campaigns/06_until_dawn.json',
  'campaigns/07_into_the_fog.json',
  'campaigns/08_against_all.json',

  // Assets - General
  'assets/logo.png',
  'assets/logo.svg',
  'assets/logo_banner.svg',
  'assets/base_16.png',
  'assets/base_512_pixelated.png',
  'assets/punyworld-overworld-tileset.png',
  'assets/punyworld-overworld-tileset-Mask.png',
  'assets/unitsSpritesDescription.json',

  // Assets - Fonts
  'assets/fonts/Jacquarda-Bastarda-9.woff2',

  // Assets - Icons
  'assets/icons/external-link.svg',
  'assets/icons/fullscreen.svg',
  'assets/icons/github.svg',
  'assets/icons/kofi_symbol.png',
  'assets/icons/music.svg',
  'assets/icons/music-solid.svg',
  'assets/icons/pause.svg',
  'assets/icons/play.svg',
  'assets/icons/shuffle.svg',
  'assets/icons/sound-mute.svg',
  'assets/icons/sound-mute-solid.svg',
  'assets/icons/sound-on.svg',
  'assets/icons/sound-on-solid.svg',

  // Assets - Building sprites
  'assets/buildings/axe.png',
  'assets/buildings/balance.png',
  'assets/buildings/university.png',
  'assets/buildings/horse.png',
  'assets/buildings/bow-and-arrow.png',
  'assets/buildings/busts-in-silhouette.png',
  'assets/buildings/coin.png',
  'assets/buildings/crossed-swords.png',
  'assets/buildings/cristal-ball.png',
  'assets/buildings/droplet.png',
  'assets/buildings/fleur-de-lis.png',
  'assets/buildings/gold-mine.png',
  'assets/buildings/gold-ore.png',
  'assets/buildings/pick.png',
  'assets/buildings/rock.png',
  'assets/buildings/shield.png',
  'assets/buildings/tent.png',
  'assets/buildings/tower.png',
  'assets/buildings/tower-2.png',
  'assets/buildings/well-1.png',
  'assets/buildings/wood.png',

  // Assets - Unit sprites
  'assets/units/Archer-Green.png',
  'assets/units/Archer-Mask.png',
  'assets/units/Archer-Purple.png',
  'assets/units/Character-Base.png',
  'assets/units/Character-Base-Mask.png',
  'assets/units/Human-Soldier-Cyan.png',
  'assets/units/Human-Soldier-Red.png',
  'assets/units/Human-Soldier-Mask.png',
  'assets/units/Human-Worker-Cyan.png',
  'assets/units/Human-Worker-Red.png',
  'assets/units/Human-Worker-Mask.png',
  'assets/units/Knight-Cyan.png',
  'assets/units/Knight-Mask.png',
  'assets/units/Mage-Cyan.png',
  'assets/units/Mage-Red.png',
  'assets/units/Mage-Mask.png',
  'assets/units/Orc-Grunt.png',
  'assets/units/Orc-Grunt-Mask.png',
  'assets/units/Orc-Peon-Cyan.png',
  'assets/units/Orc-Peon-Red.png',
  'assets/units/Orc-Peon-Mask.png',
  'assets/units/Orc-Soldier-Cyan.png',
  'assets/units/Orc-Soldier-Red.png',
  'assets/units/Orc-Soldier-Mask.png',
  'assets/units/Slime.png',
  'assets/units/Slime-Mask.png',
  'assets/units/Soldier-Blue.png',
  'assets/units/Soldier-Red.png',
  'assets/units/Soldier-Mask.png',
  'assets/units/Soldier-Yellow.png',
  'assets/units/Warrior-Blue.png',
  'assets/units/Warrior-Red.png',
  'assets/units/Warrior-Mask.png',

  // Assets - UI
  'assets/ui/menu-scene.webp',
  'assets/ui/upgrade.png',

  // Assets - Sounds
  'assets/sounds/attacks/Fireball 1.ogg',
  'assets/sounds/attacks/Fireball 2.ogg',
  'assets/sounds/attacks/Fireball 3.ogg',
  'assets/sounds/attacks/Sword Attack 1.ogg',
  'assets/sounds/attacks/Sword Attack 2.ogg',
  'assets/sounds/attacks/Sword Attack 3.ogg',
  'assets/sounds/attacks/Sword Blocked 1.ogg',
  'assets/sounds/attacks/Sword Blocked 2.ogg',
  'assets/sounds/attacks/Sword Blocked 3.ogg',
  'assets/sounds/attacks/Sword Impact Hit 1.ogg',
  'assets/sounds/attacks/Sword Impact Hit 2.ogg',
  'assets/sounds/attacks/Sword Impact Hit 3.ogg',
  'assets/sounds/button_fx_mid_002_01_cc0_avr.wav',
  'assets/sounds/button_fx_mid_002_02_cc0_avr.wav',
  'assets/sounds/Chest Close 2.ogg',
  'assets/sounds/confirm_style_2_001.ogg',
  'assets/sounds/error_style_2_echo_001.ogg',
  'assets/sounds/Forest Day.ogg',
  'assets/sounds/gathering/chop 1.ogg',
  'assets/sounds/gathering/chop 2.ogg',
  'assets/sounds/gathering/chop 3.ogg',
  'assets/sounds/gathering/chop 4.ogg',
  'assets/sounds/gathering/mine 1.ogg',
  'assets/sounds/gathering/mine 2.ogg',
  'assets/sounds/gathering/mine 3.ogg',
  'assets/sounds/gathering/mine 4.ogg',
  'assets/sounds/gathering/mine 5.ogg',

  // Assets - Music
  'assets/music/sonatina_letsadventure_3ToArms.ogg',
]

// Install Service Worker
self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME)
    // Not from the cache of the browser: it may only have a part of a sound the menu is loading, and nothing would be installed
    await cache.addAll(CACHED_URLS.map(url => new Request(url, { cache: 'reload' })))
    await self.skipWaiting() // Otherwise the previous one answers until all the pages of the game are closed
    console.log('Service Worker installed')
  })())
})

const PATIENCE = 4000 // How long the network has to answer before the cache does (ms)
const CHECK_INTERVAL = 60000 // How long what is known of the network is trusted (ms)

let network = null // Promise: whether the network answers
let checkedAt = -Infinity

/** A page is the same whatever the parameters of its address */
const findInCache = (request) => caches.match(request, { ignoreSearch: request.mode === 'navigate' })

async function keepInCache(request, download) {
  try {
    const response = await download
    if (response.status !== 200) return // Neither an error, nor a part of a sound
    const copy = response.clone() // Before the page reads it
    const cache = await caches.open(CACHE_NAME)
    await cache.put(request.mode === 'navigate' ? request.url.split('?')[0] : request, copy)
  } catch (error) {
    console.warn('Not cached:', request.url, error)
  }
}

async function answer(event) {
  const { request } = event
  // Only one request tells whether the network answers, and the others follow it: with a slow connection, those of a page being loaded may all wait for long
  const isCheck = request.mode === 'navigate' || Date.now() - checkedAt > CHECK_INTERVAL
  if (!isCheck && !await network) {
    const cached = await findInCache(request)
    if (cached) return cached
  }

  // The browser keeps the files for 10 minutes without asking: it must ask, but a file that has not changed is not downloaded again
  // A page is asked by its address: some browsers refuse options on its request
  const controller = new AbortController()
  const download = fetch(request.mode === 'navigate' ? request.url : request, { cache: 'no-cache', redirect: request.redirect, signal: controller.signal })
  event.waitUntil(keepInCache(request, download))

  if (isCheck) {
    checkedAt = Date.now()
    network = Promise.race([
      download.then(response => response.status < 500, () => false),
      new Promise(resolve => setTimeout(resolve, PATIENCE, false))
    ])
    const cached = !await network && await findInCache(request)
    if (cached) {
      controller.abort() // Received later, it would be kept with the files of another version
      return cached
    }
  }

  const response = await download.catch(() => null)
  if (response && response.status < 500) return response
  return await findInCache(request) || response || new Response('Offline', { status: 404 })
}

// Listen for requests - Network first, the cache is only for when it does not answer
// Never the fastest of both: a page would mix the files of two versions, such as a new menu with translations that do not have its texts yet
self.addEventListener('fetch', event => {
  const { request } = event
  if (request.method !== 'GET' || !request.url.startsWith(self.location.origin)) return
  event.respondWith(answer(event))
})

// Clean up the caches of the other versions (other projects of the same site have their own)
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const cacheNames = await caches.keys()
    await Promise.all(cacheNames
      .filter((cacheName) => cacheName.startsWith(CACHE_PREFIX) && cacheName !== CACHE_NAME)
      .map(cacheName => caches.delete(cacheName))
    )
  })())
})
