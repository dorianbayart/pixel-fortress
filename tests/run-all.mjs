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
 * Main test entry point
 * Add/remove test imports here to control which tests run
 */

import './utils.test.mjs'
import './seed.test.mjs'
import './playerColors.test.mjs'
import './worker.test.mjs'
import './map-generation.test.mjs'
import './maps.test.mjs'
import './ownMaps.test.mjs'
import './tick.test.mjs'
import './particles.test.mjs'
import './atmosphere.test.mjs'
import './separation.test.mjs'
import './sw.test.mjs'
import './loading.test.mjs'
import './styles.test.mjs'
import './locales.test.mjs'
import './options.test.mjs'
import './audio.test.mjs'
import './desktop.test.mjs'
import './gameplay.test.mjs'
import './campaign.test.mjs'
import './campaignPlayers.test.mjs'
import './demoGame.test.mjs'
import './feedback.test.mjs'
import './camera.test.mjs'
import './mouse.test.mjs'
import './playerStats.test.mjs'
import './fog.test.mjs'
import './ui.test.mjs' // Then only what does not mind it: the interface keeps listening to the game
import './pauseMenu.test.mjs'
