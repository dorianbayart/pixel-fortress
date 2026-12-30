# Known bugs and issues

No known bug at the moment.

## Recently Fixed
- ✓ FPS cap: It really limits the images drawn; a pause draws 8 per second, and the menu none
- ✓ Particles: They go as far on every display (almost twice as far at 144 Hz before)
- ✓ Fog of war: Arrows are no longer visible where the player sees nothing
- ✓ Towers and starting Tent: They are ready to shoot when an enemy comes, instead of up to one cooldown later
- ✓ Workers: They no longer go on delivering to a Tent that is destroyed or specialized
- ✓ Wounded Tent: It is still shown as wounded once specialized
- ✓ Paths: A unit that has to swim crosses as little water as possible
- ✓ AI: It no longer places a building on a unit it sees
- ✓ Population: The number at the top always follows the units
- ✓ Building list: The costs are translated when the mouse is over a building
- ✓ Campaign: A level is saved as soon as it is won, even if the page is closed on the message
- ✓ Statistics: The time spent playing is counted
- ✓ Building selection: A click still opens and closes the panel of a building after restarting the map
- ✓ Camera: The map no longer follows the mouse after releasing the button over the bottom bar
- ✓ Health bars: Damaged buildings have one, and that of a unit leaving the screen no longer stays behind
- ✓ Balance: Archers and mages gain experience from the enemies they kill
- ✓ Workers: Those of a destroyed building are free again, instead of working without it or waiting forever
- ✓ Fog of war: Nobody can build in an unknown place, not even the AI
- ✓ Minimap: It no longer shows that a building is on a rock or gold hidden by the fog
- ✓ Offline play: The game starts without a connection once it has been opened (the service worker was never installed)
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
