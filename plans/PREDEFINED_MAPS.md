# Predefined Maps

**Mostly done:** the skirmish menu lists the maps of `maps/seeds.json` with their previews, and the map editor creates new ones. Players can play their own maps, or open the file of somebody else. To add a map, see `docs/MAP_FORMAT.md`.

## Choices

- **Two kinds of maps:** a file with the whole terrain, or only a seed and a size, generated like a random map.
- **Previews drawn by the game** (`js/map-preview.mjs`), never images to keep up to date.
- **Terrain as a plain 2D array:** easy to read and to edit. Compression can wait until the files are too big.

## Left to do

- [ ] More maps made by hand: 5 to 10. Today there are one exported map and four seeds
- [ ] Keep the player's maps from one visit to the next: today they must be opened again from their file
- [ ] Filters by size and difficulty, once there are enough maps
- [ ] A script that checks the files of `maps/`, with `addOwnMap()`
