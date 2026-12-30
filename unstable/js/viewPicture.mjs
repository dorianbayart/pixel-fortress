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

export { ViewPicture }

'use strict'

import { getCanvasDimensions } from 'dimensions'
import * as PIXI from 'pixijs'
import { app } from 'renderer'
import gameState from 'state'

const SIZE_STEP = 64 // The picture grows by this many pixels: it is not created again at each step of a zoom

/**
 * A picture of what the camera sees, drawn again at each frame then placed over the view.
 * What it shows is in `world`, positioned in pixels of the map.
 */
class ViewPicture {
  /**
   * @param {PIXI.Container} parent - Container that follows the camera
   * @param {Object} options
   * @param {number|null} options.texel - Size of its pixels, in pixels of the game. By default they are those of
   *   the screen: needed for what follows a unit, which moves by less than a pixel of the game at each frame
   * @param {string} options.scaleMode - 'nearest' or 'linear'
   */
  constructor(parent, { texel = null, scaleMode = 'nearest' } = {}) {
    this.texel = texel
    this.scene = new PIXI.Container()
    this.world = this.scene.addChild(new PIXI.Container())
    this.scaleMode = scaleMode
    this.texture = null
    this.sprite = parent.addChild(new PIXI.Sprite())
  }

  /** False once the containers have been emptied or replaced: new game, or new renderer */
  isUsable(parent) {
    return !this.sprite.destroyed && this.sprite.parent === parent
  }

  /** @param {number[]} clearColor - Red, green, blue and opacity where nothing is drawn (0 to 1) */
  render(clearColor = [0, 0, 0, 0]) {
    const { x, y, scale } = gameState.UI.mouse.getViewTransform()
    const { width, height, dpr } = getCanvasDimensions()
    const texel = this.texel ?? 1 / (scale * dpr)
    // On the pixels of the screen, same position as the camera: everything is rounded like the sprites
    const left = this.texel ? Math.floor(x / texel) * texel : x
    const top = this.texel ? Math.floor(y / texel) * texel : y
    const fit = (size) => Math.ceil((size / scale / texel + 2) / SIZE_STEP) * SIZE_STEP
    this.setSize(fit(width), fit(height))

    this.world.scale.set(1 / texel)
    this.world.position.set(-left / texel, -top / texel)
    app.renderer.render({ container: this.scene, target: this.texture, clear: true, clearColor })
    this.sprite.position.set(left, top)
    this.sprite.scale.set(texel)
  }

  /** A picture that changes size is replaced: resized by PixiJS, it would be stretched */
  setSize(width, height) {
    if (this.texture?.width === width && this.texture.height === height) return
    this.texture?.destroy(true)
    this.texture = PIXI.RenderTexture.create({ width, height, resolution: 1, scaleMode: this.scaleMode })
    this.sprite.texture = this.texture
  }

  destroy() {
    if (!this.sprite.destroyed) this.sprite.destroy()
    this.scene.destroy({ children: true })
    this.texture?.destroy(true)
  }
}
