# To do

Improvements found by reading and measuring the game on 2026-12-29. Bigger features are in [`plans/ROADMAP.md`](plans/ROADMAP.md).

## Bugs

Seen in the game:

- [ ] **FPS cap:** It does not limit what is drawn. With a cap of 30, the game still draws 60 images per second, and just as many when it is paused or in the menu.
  PixiJS draws by itself at each refresh of the screen. Create the application with `autoStart: false` (twice in `js/renderer.mjs`) and call `app.render()` at the end of `gameLoop`. Check that the image is still right when the window is resized during a pause.
- [ ] **Tooltips:** The costs are always in English ("wood 18"). `showTooltip()` in `js/ui.mjs` does not translate the names, `getCostText()` does.
- [ ] **Paths over water:** When there is no way by land, a unit crosses 16 tiles of water instead of 3. The costs exceed 32 bits in `js/worker.mjs` and become negative.
- [ ] **Population:** The number at the top only changes when the resources do.

Read in the code, still to be checked in the game:

- [ ] **Particles:** They would go about twice as far at 144 Hz as at 60 Hz: they move at each image, without using `delay` (`updateAllParticles()` in `js/particles.mjs`).
- [ ] **Arrows:** They would be visible through the fog (`drawProjectiles()` in `js/renderer.mjs`).
- [ ] **Wounded Tent:** Once specialized, it would be shown with full health: `specializeInPlace()` lowers its maximum health to what is left.
- [ ] **Towers and starting Tent:** The first arrow may come up to one cooldown late, 4 s for a Farstrike: the timer goes on without an enemy (`shoot()` in `js/building.mjs`).
- [ ] **Destroyed Tent:** Workers would go on delivering to it for up to 5 s (`nearestTentCache` in `js/unit.mjs`).
- [ ] **Touch screens:** One finger may move the map twice as fast as it should: `touchmove` and `pointermove` both move it (`js/mouse.mjs`).
- [ ] **AI buildings:** The AI does not see the units standing on a tile, because it compares pixels with tiles (`isOccupied()` in `js/players.mjs`). Rare: 1 building out of 62.
- [ ] **Campaign:** A completed level is only saved when the victory window is closed.
- [ ] **Statistics:** `hoursPlayed` never changes.
- [ ] **Cursor:** Each new game starts one more endless loop to move it (`updateCursor()` in `js/ui.mjs`), and it could be missing if its image is not loaded in time.

## Balance

- [ ] **Archers and mages:** They now gain experience like the other units (+20% attack and +10% health per level). Play full games to see whether they became too strong. Lower their damage if so, not their range.

## Performance

- [ ] **Settings:** `gameState.settings` copies all the settings each time it is read, up to several times per tile. Return the object itself, or read it once before a loop.
- [ ] **Map sent to the workers:** One object per tile, copied for each worker (up to 5), every 2.5 s and each time a building or a tree disappears. An `Int32Array` would do.
- [ ] **Path search:** It creates an object per tile visited and two arrays per search (`js/worker.mjs`). They can be reused.
- [ ] **AI placement:** For each tile, `findBuildingPlacement()` goes through all the units and buildings. List the occupied tiles once before.
- [ ] **Trees:** They are sorted again with the units each time one of them moves. Besides, `renderWorldObjects()` always does its full cleanup, because `lastViewportCheck` is never updated.
- [ ] **Memory:** The terrain is stored as 4 images of the whole map, one per frame of the water: about 92 MB on a huge map.
  Either only the water in the 3 other images, or images limited to what is around the screen.
- [ ] **Exploration goals:** The whole map is counted again for each tile explored (`_evalExplorePercent()` in `js/objectives.mjs`).

## Graphics

- [ ] **Towers:** The Tower, Bullet, Rapidfire and Farstrike share the same image, and so do the Quarry and the Gold Mine.
  Either other images of the tileset, or a small badge on the building.
- [ ] **Levels:** Nothing shows the level of a unit or a building. Small stars or stripes.
- [ ] **Hits:** A white flash on the unit that is hit, and smoke then fire on damaged buildings.
- [ ] **Range:** A circle around a tower, when placing it and when it is selected.
- [ ] **Enemy buildings already seen:** Keep them greyed out in the fog, as the player last saw them.
- [ ] **Arrows:** They are brown rectangles, while `assets/attacks/` has images of arrows.
- [ ] **Zoom:** Pixels of uneven size at most zoom levels. Stop at levels where a pixel of the game is a whole number of pixels of the screen.
- [ ] **Atmosphere:** Bodies left for a while on the ground, shadows of clouds, trees moving in the wind, light changing with the time of day.

## Gameplay

- [ ] **Repair buildings:** Nothing gives them their health back. By a peon, or by paying from the building panel.
- [ ] **Look around during a pause:** The map cannot be moved while the game is paused.

## Cleanup

- [ ] `js/fogOfWar.mjs`: the old display of the fog, one sprite per tile, is never used.
- [ ] `js/mouse.mjs`: `_applyKeyboardMovement_OLD()` is never used. `js/sprites.mjs`: neither is `fireballTextures`.
- [ ] `js/pathfinding.mjs`: `workerCalculations` keeps growing, and the promise of `clearPathCache()` never ends.
- [ ] `js/particles.mjs`: about 13 functions are almost the same. A table of settings would replace them.
