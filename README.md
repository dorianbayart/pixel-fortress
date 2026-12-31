[![Pixel Fortress, a free base-building strategy game](assets/logo_banner.svg)](https://dorianbayart.github.io/pixel-fortress/)

# Pixel Fortress: free, open source base-building strategy game

**Laissez-Faire: build smart, let them fight.** Pixel Fortress is a 2D pixel art auto-battler you play in your browser. You choose what to build and where; your units gather resources, explore the map and fight on their own. Strategic depth without the micromanagement.

**[▶ Play now in your browser](https://dorianbayart.github.io/pixel-fortress/play.html)** (free, no download) · [Website](https://dorianbayart.github.io/pixel-fortress/) · [Release notes](https://dorianbayart.github.io/pixel-fortress/release-notes.html) · [Downloads for Windows and Linux](https://github.com/dorianbayart/pixel-fortress/releases)

Want to see what comes next? [Try the unstable version](https://dorianbayart.github.io/pixel-fortress/unstable/play.html), updated on every commit to `main`.

![Pixel art base with tents, workers and soldiers at the edge of a forest](assets/screenshots/InGame_Screenshot_01_building-placement-paths.png)

## Features

- **Base building:** choose what to build and where. Buildings produce workers and soldiers automatically.
- **Automated battles:** units move, explore, gather and fight by themselves. You never give them orders.
- **Resource management:** collect wood, stone, water and gold, sell them at the market for money, and buy the ones you lack.
- **1 to 3 AI opponents:** easy, normal or hard. Every player for itself: the AIs fight each other too.
- **Specialized buildings:** turn a tent into a Barracks, an Archery or an Arcana, then a Barracks into an Armory, a Citadel or a Stable.
- **Defensive towers:** they shoot approaching enemies, and specialize into Bullet, Rapidfire or Farstrike.
- **Many units:** workers, soldiers, archers, mages, heavy infantry, elite warriors and knights.
- **Procedural maps:** randomly generated maps in 4 sizes, plus a selection of predefined maps.
- **Fog of war:** your units reveal the map as they explore it.
- **Map editor:** create and export your own maps.
- **4 languages:** English, French, German and Spanish.
- **Plays anywhere:** in the browser, on small screens, installed as a web app (PWA), or on Windows and Linux.

## Game modes

- **Skirmish:** play against 1 to 3 AIs on a generated, predefined or custom map.
  - **Classic:** standard gameplay.
  - **One Shot:** every unit and building has a single life point.
  - **Turbo Gathering:** workers gather resources much faster.
- **Campaign:** a first tutorial mission is available. More missions are in progress.

Online multiplayer is an idea for later, not a planned release.

## Screenshots

![Large pixel art map with lakes, forests, paths and a base, partly hidden by the fog of war](assets/screenshots/InGame_Screenshot_02_big-maps.png)
*Huge generated maps hidden by the fog of war*

![Dozens of pixel art soldiers marching along a path between two lakes](assets/screenshots/InGame_Screenshot_03_lots-of-units-going-battle.png)
*Armies of units march and fight without any orders*

## How to play

1. **Start your economy.** Your first tent produces peons. Place a Wood Hut next to trees, a Quarry on rock, a Well next to water and a Gold Mine on gold ore: peons become workers and gather on their own.
2. **Raise an army.** Build another tent, then specialize it to train soldiers, archers or mages.
3. **Choose: upgrade or specialize.** Upgrading a tent or a Barracks makes it stronger, but it can no longer be specialized.
4. **Defend your base.** Towers attack the enemies within range.
5. **Win.** A player who has no tent left is eliminated. In a skirmish, eliminate every AI to win.

All the stats are in the [game reference](plans/GAME_REFERENCE.md).

## Run it locally

The game is written in vanilla JavaScript (ES modules) with no build step. It needs a web server, because browsers do not load modules from `file://`.

```bash
git clone https://github.com/dorianbayart/pixel-fortress.git
cd pixel-fortress
python3 -m http.server 8000
```

Then open `http://localhost:8000/play.html` for the game, or `http://localhost:8000/` for the website.

For the desktop version (Electron), use the Node version of `.nvmrc`:

```bash
nvm install && nvm use
npm install
npm run start
```

Run the tests with `npm run test`.

### Desktop builds

Each stable version is built by GitHub Actions and published on the [releases page](https://github.com/dorianbayart/pixel-fortress/releases):

- **Windows:** `.exe` installer
- **Linux:** `.AppImage`
- **macOS:** the `.dmg` does not work yet, because it is not signed with an Apple Developer account. Play in the browser instead.

## Technologies

- **JavaScript (ES modules)**, without framework or build tool
- **[PixiJS](https://pixijs.com/)** for the WebGL rendering
- **HTML and CSS** for the menus and the in-game interface
- **Web Workers** for the A* pathfinding
- **Electron** for the desktop version

Game sessions are measured with a self-hosted [Umami](https://umami.is/), without cookies.

## Contributing

Bug reports, ideas and pull requests are welcome.

1. Report a bug or suggest an idea in the [issues](https://github.com/dorianbayart/pixel-fortress/issues). The known bugs are in [KNOWN_BUGS.md](KNOWN_BUGS.md).
2. To change the code, fork the repository and read [CLAUDE.md](CLAUDE.md): it describes the architecture and the code style, for people as well as for AI assistants.
3. Run `npm run test`, then open a pull request.

The [roadmap](plans/ROADMAP.md) lists what is done, in progress and planned. To create a map, see the [map format](docs/MAP_FORMAT.md).

You can also support the game on [Ko-fi](https://ko-fi.com/0xdba) or star this repository.

## Credits

- Main game assets: [Puny World by Merchant-Shade](https://merchant-shade.itch.io/16x16-puny-world)
- Original game assets: [Mini World by Merchant-Shade](https://merchant-shade.itch.io/16x16-mini-world-sprites)
- SVG icons: [Pixel Icon Library](https://github.com/hackernoon/pixel-icon-library)
- Several icons of the buildings and resources: adapted from [Noto Emoji](https://github.com/googlefonts/noto-emoji) by Google ([Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0))

## License

This project is licensed under the **GNU General Public License v3.0 or later (GPL-3.0-or-later)**.

This means you are free to:

* **Use** — run the program for any purpose
* **Study** — examine how the program works and modify it
* **Share** — redistribute copies of the original program
* **Improve** — distribute copies of your modified versions to others

Under the following terms:

* **Copyleft** — If you distribute modified versions, you must also license them under GPL v3 and make the source code available
* **Attribution** — You must provide appropriate credit and indicate if changes were made
* **No Additional Restrictions** — You may not impose further restrictions on the recipients' exercise of the rights granted herein
* **Commercial Use Allowed** — You may use this software commercially, including selling it (e.g., on Steam), as long as you comply with the GPL v3 terms

**Full License Text:** See the [LICENSE](LICENSE) file in the repository root.

**Learn More:** [https://www.gnu.org/licenses/gpl-3.0.html](https://www.gnu.org/licenses/gpl-3.0.html)
