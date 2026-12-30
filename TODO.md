# To do

Improvements found by reading and measuring the game on 2026-12-29. Bigger features are in [`plans/ROADMAP.md`](plans/ROADMAP.md).

## Balance

- [ ] **Elite Warriors:** The game says they beat mages, but they are only their equals: 4 Citadels beat 4 Arcanas 11 times out of 20. For about the same gold, 1 Citadel never beats 2 Arcanas. With a fifth of the damage of fireballs instead of a quarter, 4 Citadels always win.

## Performance

- [ ] **Settings:** `gameState.settings` copies all the settings each time it is read, up to several times per tile. Return the object itself, or read it once before a loop.
- [ ] **Map sent to the workers:** One object per tile, copied for each worker (up to 5), every 2.5 s and each time a building or a tree disappears. An `Int32Array` would do.
- [ ] **Path search:** It creates an object per tile visited and two arrays per search (`js/worker.mjs`). They can be reused.
- [ ] **Trees:** They are sorted again with the units each time one of them moves. Besides, `renderWorldObjects()` always does its full cleanup, because `lastViewportCheck` is never updated.
- [ ] **Memory:** The terrain is stored as 4 images of the whole map, one per frame of the water: about 92 MB on a huge map.
  Either only the water in the 3 other images, or images limited to what is around the screen.
- [ ] **Exploration goals:** The whole map is counted again for each tile explored (`_evalExplorePercent()` in `js/objectives.mjs`).

## Graphics

- [ ] **Levels:** Nothing shows the level of a unit (buildings have golden nails).
- [ ] **Hits:** A white flash on the unit that is hit (first image of the `death` animation), and smoke then fire on damaged buildings.
- [ ] **Range:** A circle around a tower, when placing it and when it is selected.
- [ ] **Enemy buildings already seen:** Keep them greyed out in the fog, as the player last saw them.
- [ ] **Zoom:** Pixels of uneven size at most zoom levels. Stop at levels where a pixel of the game is a whole number of pixels of the screen.
- [ ] **Atmosphere:** Shadows of clouds, trees moving in the wind, light changing with the time of day.

## Gameplay

- [ ] **Repair buildings:** Nothing gives them their health back. By a peon, or by paying from the building panel.
- [ ] **Look around during a pause:** The map cannot be moved while the game is paused.
