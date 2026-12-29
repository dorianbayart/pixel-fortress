# Known bugs and issues

- **Offline play:** The game does not start without a connection: `sw.js` lists `favicon.ico`, which does not exist, so the service worker is never installed

## Recently Fixed
- ✓ Player colours: No more wrong colours on units and buildings partly out of the screen
- ✓ Predefined maps: "Landscapes", "Roads", "Paths" and "Long Path" no longer start a random map
- ✓ Building panel: It closes when the building is destroyed, and at the end of the game
- ✓ Big armies: The game no longer freezes when the target of many units dies (they kept going for the dead enemy, all at the same tick)
- ✓ Building selection: The square around the selected building is back (lost with the new renderer)
- ✓ Building panel: The production time, life and workers are updated continuously, not only when the resources change
- ✓ Building panel: A click is no longer lost when the resources change at the same moment
- ✓ Building panel: The specialization choices no longer close when the resources change
- ✓ Debug info: The FPS are the images really displayed, and the simulation ticks are shown separately
- ✓ Statistics: Enemy peons turning into soldiers no longer count as units killed by the player
- ✓ Display: A destroyed tent no longer leaves its image on the ground
- ✓ Display: Changing the antialiasing while an arrow is in flight no longer stops the game
- ✓ Freeze: The game no longer stops when a unit looks for a path to a place that cannot be reached
- ✓ AI: No longer stuck with a single tent when the best spot is on the edge of the map
- ✓ AI: Skips a building that has no valid spot instead of waiting for it forever
- ✓ AI: The easy AI can build more than 3 gold mines
- ✓ Game speed: The same on every display, thanks to the fixed tick (it was 2.6 % too slow at 60 FPS and 6.6 % at 144 FPS)
- ✓ Game speed: Units no longer walk too slowly at 30 FPS and 2x speed
- ✓ Balance: Levelling up a wounded unit no longer lowers its maximum health
- ✓ Balance: Upgrading a Quarry or a Gold Mine speeds up mining
- ✓ Tests: `npm run test` works again, and runs on GitHub
- ✓ Mobile UI: Bottom bar adapted to 2-row layout for screens < 600px (commit 218f3d4)
- ✓ Performance: Gold sparkle effect optimization (commit 800ca81)
- ✓ Viewport buffer: Optimized for large maps (commit 4d90f49)
