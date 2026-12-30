# To do

Improvements found by reading and measuring the game on 2026-12-29. Bigger features are in [`plans/ROADMAP.md`](plans/ROADMAP.md).

## Balance

- [ ] **Archers and mages:** They now gain experience like the other units (+20% attack and +10% health per level). Play full games to see whether they became too strong. Lower their damage if so, not their range.

## Performance

- [ ] **Settings:** `gameState.settings` copies all the settings each time it is read, up to several times per tile. Return the object itself, or read it once before a loop.
- [ ] **Map sent to the workers:** One object per tile, copied for each worker (up to 5), every 2.5 s and each time a building or a tree disappears. An `Int32Array` would do.
- [ ] **Path search:** It creates an object per tile visited and two arrays per search (`js/worker.mjs`). They can be reused.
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
