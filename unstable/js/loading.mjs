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
 * What is loaded, and when: first the menu alone, then the game and the scene behind the menu, all at once.
 * The same loader goes from the first second to the moment the scene is visible.
 */

export { getPicture, initLoading, loadGame, loadMenuPictures, placeLoader, setSceneProgress, showLoaderInScene, stopWaitingForScene }

'use strict'

import { DATA, MENU_WEIGHT, MODULES, PICTURES } from 'gameFiles'
import { getLanguage, t } from 'i18n'
import gameState from 'state'

const DOWNLOAD_SHARE = 0.94 // Of the progress shown. The rest is for the preparation of the scene

const getLoader = () => document.getElementById('loader')

// ── Progress ───────────────────────────────────────────────────

const TOTAL_WEIGHT = [...MODULES, ...PICTURES, ...DATA].reduce((sum, [, weight]) => sum + weight, MENU_WEIGHT)
const finished = new Set() // Files downloaded
let received = MENU_WEIGHT // In KB
let rate = 0 // Highest speed seen so far (KB/ms)
let sceneProgress = 0 // How far the preparation of the scene is, from 0 to 1
let shownProgress = 0 // It never goes back
let timer = 0

/** @param {[string, number]} file - Path and weight, from gameFiles.mjs */
function finish([path, weight]) {
  if (finished.has(path)) return
  finished.add(path)
  received += weight
  rate = Math.max(rate, received / performance.now())
}

// The weights are rounded: their sum too
const isDownloaded = () => received >= TOTAL_WEIGHT - 0.5

/** From 0 to 1. The browser only tells when a file is complete: until then, count on the speed seen so far */
function getProgress() {
  const estimate = isDownloaded() ? TOTAL_WEIGHT
    : Math.min(Math.max(received, rate * performance.now()), received + (TOTAL_WEIGHT - received) * 0.9)
  shownProgress = Math.max(shownProgress, estimate / TOTAL_WEIGHT * DOWNLOAD_SHARE + sceneProgress * (1 - DOWNLOAD_SHARE))
  return shownProgress
}

// ── Loader ─────────────────────────────────────────────────────

/** The tiles light up one after the other, in the same steps as the fog. They only blink when nothing tells how long it will take */
function drawLoader() {
  const loader = getLoader()
  const [text, percentage] = loader.querySelectorAll('span')
  const isForGame = loader.classList.contains('for-game')
  const isCounting = isForGame ? !isDownloaded() : sceneProgress < 1
  const progress = getProgress()

  loader.classList.toggle('counts', isCounting)
  loader.querySelectorAll('.loader-tiles i').forEach((tile, i, { length }) => {
    const filled = Math.min(1, Math.max(0, progress * length - i))
    tile.style.opacity = isCounting ? 0.15 + Math.floor(filled * 5) / 5 * 0.85 : ''
  })

  const isPreparing = isDownloaded() && !isForGame
  const hasPercentage = isCounting && !isPreparing
  let message = t(isPreparing ? 'menu.preparingScene' : 'menu.loadingAssets')
  if (hasPercentage) message = message.replace(/\.+$/, '')
  if (text.textContent !== message) text.textContent = message // Read aloud by screen readers, unlike the percentage
  percentage.textContent = hasPercentage ? (Math.floor(progress * 100) / 100).toLocaleString(getLanguage(), { style: 'percent' }) : ''
}

function showLoader() {
  getLoader().hidden = false
  drawLoader()
  clearInterval(timer)
  timer = setInterval(drawLoader, 100)
}

function hideLoader() {
  getLoader().hidden = true
  clearInterval(timer)
}

/** Under the title while it is in the middle of the screen, then where the scene will be */
function placeLoader() {
  const title = document.getElementById('gameName')
  const isOpening = document.getElementById('homeMenu').classList.contains('opening')
  const middle = isOpening ? title.firstElementChild.getBoundingClientRect().bottom + 72
    : (title.offsetTop + title.offsetHeight + document.getElementById('mainMenuButtons').offsetTop) / 2
  getLoader().style.setProperty('--shift', `${Math.round(middle - innerHeight / 2)}px`)
}

/** The menu is there: the loader goes on over it */
function showLoaderInScene() {
  placeLoader()
  getLoader().classList.add('in-scene')
  showLoader()
}

/** @param {number} progress - How far the preparation of the scene is, from 0 to 1 */
function setSceneProgress(progress) {
  sceneProgress = progress
}

/** The scene is visible, or will never be */
function stopWaitingForScene() {
  sceneProgress = 1
  if (!getLoader().classList.contains('for-game')) hideLoader()
}

/**
 * Show the loader each time a game is being prepared
 */
function initLoading() {
  gameState.events.on('game-status-changed', async (status) => {
    if (status === 'menu') document.getElementById('homeMenu').style.display = ''
    if (status !== 'initialize') {
      getLoader().classList.remove('for-game')
      return hideLoader()
    }

    getLoader().classList.remove('in-scene')
    getLoader().classList.add('for-game')
    showLoader()
    // The player may be faster than the connection: the game starts once it is loaded
    if (!await loadGame()) gameState.gameStatus = 'menu'
  })
}

// ── Download ───────────────────────────────────────────────────

const pictures = new Map() // Path → promise of its address in memory, null if it could not be downloaded

/** Ask for all the files at once: otherwise the browser only knows about a file once it has the one that needs it */
function download() {
  const link = (file, attributes) => {
    const element = Object.assign(document.createElement('link'), attributes, { href: file[0] })
    element.onload = element.onerror = () => finish(file)
    document.head.append(element)
  }

  for (const file of PICTURES) {
    const [path] = file
    pictures.set(path, fetch(path)
      .then(response => response.ok ? response.blob() : Promise.reject(new Error(`HTTP ${response.status}`)))
      .then(blob => URL.createObjectURL(blob))
      .catch(() => null) // PixiJS will ask for it again
      .finally(() => finish(file)))
  }
  for (const file of DATA) link(file, { rel: 'preload', as: 'fetch', crossOrigin: 'anonymous' })
  for (const file of MODULES) link(file, { rel: 'modulepreload' })
}

/**
 * Address of a picture downloaded in advance
 * @param {string} path
 * @returns {Promise<string|null>|null} null if there is none
 */
const getPicture = (path) => pictures.get(path.replace(/^\.\//, '')) ?? null

/** The game being loaded, or already loaded */
let game = null

/**
 * Load the game itself (PixiJS, units, buildings...), only once
 * @returns {Promise<boolean>} false if it could not be loaded: the next call tries again
 */
function loadGame() {
  if (!pictures.size) download()
  game ??= import('init')
    .then(({ initializeGame }) => initializeGame())
    .then(() => {
      MODULES.forEach(finish) // Even if the browser did not tell
      return true
    }, (error) => {
      console.error('The game could not be loaded:', error)
      game = null
      return false
    })
  return game
}

/**
 * Wait for the pictures of the menu: its icons, and the ones play.html asks for in advance
 */
function loadMenuPictures() {
  const icons = [...document.querySelectorAll('#homeMenu img')]
  const backgrounds = [...document.querySelectorAll('link[rel="preload"][as="image"]')].map(link => {
    const image = new Image()
    image.crossOrigin = link.crossOrigin
    image.src = link.href
    return image
  })
  // A missing picture does not block the menu
  return Promise.allSettled([...icons, ...backgrounds].map(image => image.decode()))
}
