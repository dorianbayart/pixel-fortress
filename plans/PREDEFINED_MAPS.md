# Predefined Maps

**Mostly done:** the skirmish menu lists the 45 maps of `maps/seeds.json`, all made by hand, with their previews, and the map editor creates new ones. Players can play their own maps, or open the file of somebody else. To add a map, see `docs/MAP_FORMAT.md`.

## Choices

- **Two kinds of maps:** a file with the whole terrain, or only a seed and a size, generated like a random map.
- **One idea per map:** a river with two fords, a narrow pass, a spiral... said in its description.
- **Same chances for everybody:** the camps are symmetric, with the same resources at the same distance. Only the edges of the woods and lakes differ, to look natural.
- **Previews drawn by the game** (`js/skirmishScene.mjs`), never images to keep up to date. Each one is loaded when it comes on the screen. It is the whole map, with a white square on each possible start: who starts where is drawn at random.
- **Terrain as a plain 2D array:** easy to read and to edit. Compression can wait until the files are too big.

## Left to do

- [ ] Keep the player's maps from one visit to the next: today they must be opened again from their file
- [ ] Filter by difficulty
