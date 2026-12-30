// js/fogOfWar.js
export { initFogOfWar, renderFog }

'use strict'

import { clearFogBitmap, updateAndDisplayFog } from 'fogBitmaps'
import { drawBack } from 'globals'
import { containers } from 'renderer'
import gameState from 'state'
import { getHumanGrids } from 'visibility'

/**
 * Prepare the display of the fog: new game, or new renderer.
 * It never changes what the players see (see visibility.mjs).
 */
function initFogOfWar() {
  clearFogBitmap()
  renderFog()
}

/** Display what the fog of war hides from the human player, if it is enabled. Call every frame. */
function renderFog() {
  if (!gameState.settings.fogOfWar || !containers.fog || !gameState.humanPlayer) return
  const { fogGrid, exploredGrid } = getHumanGrids()
  updateAndDisplayFog(fogGrid, exploredGrid, containers.fog)
  drawBack()
}
