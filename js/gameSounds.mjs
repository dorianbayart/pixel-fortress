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

export { GAME_SOUNDS, isOnScreen, loadGameSounds, playAlertSound, playSoundAt }

'use strict'

import { isMutedByPlayer } from 'audio'
import { getCanvasDimensions, getTileSize } from 'dimensions'
import gameState from 'state'

/**
 * Sounds of what happens on the map. Many can play at the same time, so they use the Web Audio API.
 * They are only heard near what the screen shows, and come from the left or the right.
 * Each one is a random choice among its files, at a slightly different pitch.
 * - volume: from 0 to 1, before the volume of the options
 * - interval: minimum time between two of them (ms), so that a big battle is not a din
 * - rate: playback speed, 1 by default (lower is deeper)
 */
const files = (path, count) => Array.from({ length: count }, (_, i) => `assets/sounds/${path} ${i + 1}.ogg`)
const GAME_SOUNDS = {
  melee: { files: [...files('attacks/Sword Impact Hit', 3), ...files('attacks/Sword Blocked', 3)], volume: 0.4, interval: 90 },
  arrow: { files: files('attacks/Sword Attack', 3), volume: 0.3, interval: 90, rate: 1.7 },
  fireball: { files: files('attacks/Fireball', 3), volume: 0.35, interval: 150 },
  chop: { files: files('gathering/chop', 4), volume: 0.2, interval: 700 },
  mine: { files: files('gathering/mine', 5), volume: 0.2, interval: 700 },
  repair: { files: files('gathering/chop', 4), volume: 0.2, interval: 600, rate: 1.35 },
  collapse: { files: files('gathering/mine', 5), volume: 0.9, interval: 200, rate: 0.5 },
  chest: { files: ['assets/sounds/Chest Close 2.ogg'], volume: 0.7, interval: 200, rate: 1.2 },
  alert: { files: ['assets/sounds/error_style_2_echo_001.ogg'], volume: 0.5, interval: 5000 }
}

const MAX_SOUNDS = 16 // Playing at the same time
const HEARING_MARGIN = 6 // Tiles around the screen where a sound fades out
const FULL_VOLUME_WIDTH = 40 // Tiles: beyond this width, the view is far from the ground and the sounds are weaker

let context = null
let output = null
const buffers = new Map() // file → decoded sound
const lastPlayed = {} // name → time of the last one (ms)
let playing = 0

/** Load the sounds, the first time. Call it once the player has clicked: browsers allow no sound before. */
async function loadGameSounds() {
  if (context) {
    if (context.state !== 'running') context.resume().catch(() => {}) // Suspended by the browser in the meantime
    return
  }
  const AudioContext = window.AudioContext ?? window.webkitAudioContext
  if (!AudioContext) return

  context = new AudioContext()
  output = context.createGain()
  output.gain.value = gameState.sfxVolume
  output.connect(context.destination)
  gameState.events.on('sfx-volume-changed', (volume) => { output.gain.value = volume })

  const paths = new Set(Object.values(GAME_SOUNDS).flatMap(sound => sound.files))
  await Promise.all([...paths].map(async (path) => {
    try {
      const response = await fetch(path)
      buffers.set(path, await context.decodeAudioData(await response.arrayBuffer()))
    } catch (error) {
      console.warn(`Sound not available: ${path}`, error) // The game goes on without it
    }
  }))
}

/** What the screen shows, in tiles */
function getView() {
  const { scale = 1, x = 0, y = 0 } = gameState.UI?.mouse?.getViewTransform() ?? {}
  const { width, height } = getCanvasDimensions()
  const tileSize = getTileSize()
  return { left: x / tileSize, top: y / tileSize, width: width / (tileSize * scale), height: height / (tileSize * scale) }
}

/** How far a tile is from the screen, in tiles: 0 if it is displayed */
function distanceToView({ left, top, width, height }, x, y) {
  return Math.max(0, left - x, x - left - width, top - y, y - top - height)
}

function isOnScreen(x, y) {
  return distanceToView(getView(), x, y) === 0
}

/**
 * Play a sound that comes from a place of the map
 * @param {string} name - Key of GAME_SOUNDS
 * @param {number} x - In tiles
 * @param {number} y - In tiles
 */
function playSoundAt(name, x, y) {
  const view = getView()
  const nearness = 1 - distanceToView(view, x, y) / HEARING_MARGIN
  if (nearness <= 0) return
  const height = Math.max(0.35, Math.min(1, FULL_VOLUME_WIDTH / view.width))
  const side = (x - view.left - view.width / 2) / (view.width / 2)
  play(name, nearness * height, Math.max(-1, Math.min(1, side)) * 0.6)
}

function playAlertSound() {
  play('alert', 1, 0)
}

function play(name, volume, pan) {
  if (gameState.isDemo) return // Only the music in the menu
  if (isMutedByPlayer || context?.state !== 'running' || playing >= MAX_SOUNDS) return
  const sound = GAME_SOUNDS[name]
  const now = performance.now()
  if (now - (lastPlayed[name] ?? -Infinity) < sound.interval) return
  const buffer = buffers.get(sound.files[Math.floor(Math.random() * sound.files.length)])
  if (!buffer) return // Not loaded yet
  lastPlayed[name] = now

  const source = context.createBufferSource()
  source.buffer = buffer
  source.playbackRate.value = (sound.rate ?? 1) * (name === 'alert' ? 1 : 0.94 + Math.random() * 0.12)
  const gain = context.createGain()
  gain.gain.value = sound.volume * volume
  const panner = context.createStereoPanner()
  panner.pan.value = pan
  source.connect(gain).connect(panner).connect(output)

  playing++
  source.onended = () => { playing-- }
  source.start()
}
