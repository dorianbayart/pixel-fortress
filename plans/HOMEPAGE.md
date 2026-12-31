# Homepage

**Done and online**, in four languages. The game itself is in `play.html`. The page is generated: edit `index.template.html` and `locales/landing/`, never `index.html` (see `CLAUDE.md`).

## What to say about the game

- Tagline: "Build Smart. Let Them Fight."
- An **auto-battler** with base building. The strategy is what you build, and where.
- The units act **on their own**: never promise direct orders. It is not a classic RTS, nor a classic tower defense.
- **100% open source** (GPL v3): always say it.
- **Steam:** planned and in development, without a date. Never write that it is available.
- The free version has a selection of maps, the Steam version will have many more. See `LICENSING_BUSINESS_MODEL.md`.

## Choices

- The page **presents** the game: it must not look like its menu, nor like a game in progress. Keep it airy, each thing said once.
- Play first, then support: GitHub and Ko-fi are visible from the top.
- Everything about Steam is in the "Versions" section only.
- The video and the screenshots show the real game, in its next version (`/unstable/`). The video has no sound and stops when it leaves the screen.
- The title is a building site (`initTitle()` in `js/landing.js`): the people of the game build it while the visitor does nothing, and repair it when it is clicked. That is what "Laissez-Faire" means.
- The font of the title is only for the title and "Laissez-Faire": it is hard to read elsewhere.
- Each text must make people want to play. No list of settings (difficulties, map sizes), nothing obvious.
- The captions of the video are in `locales/landing/`, and the time of each in the template (`data-from`): check them when the video changes.

## Ideas

- [ ] Steam widget, once the Steam page is online
- [ ] Maps and screenshots from the players, reviews
- [ ] Roadmap shown on the site
