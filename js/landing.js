// Pixel Fortress: landing page. Also loaded by the release notes page, where most of these elements do not exist.

'use strict'

// ── The title, built by the people of the game ─────────────────

// The two words in the font of the title, one character per block. The last three rows are in the ground.
const WORDS = [[
  '..###.###.....#................#',
  '.#..##...#....................#.',
  '.#...#....#...................#.',
  '..#..#....#..#.#..#.##....##..#.',
  '.##..#....#.#.#..#.#..#..#.##.#.',
  '.....#....#...#....##....####.#.',
  '.....#....#...#...##.....#....#.',
  '...####..#....#.#..#.#...#.##.#.',
  '.##..#.##....#.#.##.#...#.##.#.#',
  '.....#..........................',
  '.....#..........................',
  '.....#..........................'
], [
  '..####..##.............................................',
  '.#....#..#.................#...........................',
  '.#.....##.................#............................',
  '..#...#......##.#..#.##..####.#.##....##....##.#...##.#',
  '......#.##..#..#..#.#..#..#..#.#..#..#..#..#..#...#..#.',
  '...##.##....#..#....#.....#....#.....####..#.#....#.#..',
  '....#..##...#..#....#.....#....#.....#......#.#....#.#.',
  '...#....##..#..#....#.#...###..#.#...#..#..#..#...#..#.',
  '..#......#.#.##....#.#.....#..#.#...#.##..#.##...#.##..',
  '..#......#.............................................',
  '...#....#..............................................',
  '....####...............................................'
]]
const WORD_GAP = 5
const ABOVE_GROUND = 9 // Rows of the letters
const DEPTH = 4 // Rows of ground
const LOOKOUT = { column: 29.5, row: 1 } // Top of the "l"
const TITLE_COLORS = { sky: ['#17501b', '#2f8029'], trees: '#216622', grass: '#57a02f', ground: '#10310f', block: '#ffd700', top: '#fff0a0', side: '#8a6a00', missing: 'rgba(255, 236, 160, 0.34)' }

// In the images of the units: 32 pixels per frame, one row per direction, feet on the 23rd row
const FRAME = 32
const FEET = 23
const FACING = { down: 0, right: 2, left: 6 }
const FRAMES = { stand: [0, 1], walk: [1, 2, 1, 3], hammer: [12, 13, 14] }

/**
 * The title is a building site: nobody gives an order, and it gets built. A click breaks it, and they repair it.
 * Without this script, or if a picture is missing, it is an ordinary text.
 */
async function initTitle() {
  const title = document.querySelector('.hero-title')
  if (!title) return
  const root = document.querySelector('.nav-logo img').getAttribute('src').replace(/assets.*/, '')
  const canvas = document.createElement('canvas')
  const context = canvas.getContext('2d')
  const isStill = matchMedia('(prefers-reduced-motion: reduce)').matches
  const blocks = WORDS.flatMap((rows, word) => rows.flatMap((row, y) =>
    [...row].flatMap((cell, x) => cell === '#' ? [{ word, column: x, y, isBuilt: isStill, builtAt: 0 }] : [])))
  const people = [['Character-Base', 0], ['Human-Worker-Cyan', 1], ['Human-Worker-Cyan', 1], ['Soldier-Blue', 0]].map(([name, word], i) => {
    const image = new Image()
    image.src = `${root}assets/units/${name}.png`
    return { image, word, isBuilder: i < 3, x: null, height: 0, speedY: 0, pose: 'stand', facing: 'down', target: null, wait: 0, work: 0 }
  })
  const lookout = people[3]

  let size, unit, floors, scenery // Of a block and of a pixel of the units, in pixels of the page
  let falling = []
  let isFinished = isStill // Built once: then they take their time

  /** One floor for both words, or one each on a narrow screen */
  function arrange() {
    const width = document.documentElement.clientWidth
    const [first, second] = WORDS.map(rows => rows[0].length)
    const isWide = width >= 700
    size = isWide ? Math.floor(Math.min(width - 64, 1300) / (first + WORD_GAP + second + 8)) : Math.floor((width - 16) / second)
    unit = Math.max(2, Math.round(size / 3))
    const columns = width / size
    const words = isWide
      ? [(columns - first - WORD_GAP - second) / 2, (columns + first + WORD_GAP - second) / 2]
      : [(columns - first) / 2, (columns - second) / 2]
    const lefts = words.map(left => Math.round(left * size) / size)
    const ground = Math.ceil(FEET * unit / size) + 1 + ABOVE_GROUND
    floors = isWide
      ? [{ top: 0, ground, homes: [lefts[0] - 3, lefts[1] - WORD_GAP / 2, lefts[1] + second + 3] }]
      : [{ top: 0, ground, homes: [lefts[0] - 5, lefts[0] + first + 5] },
        { top: ground + DEPTH, ground: ground + DEPTH + 2 + ABOVE_GROUND, homes: [-5, columns + 5] }]
    const rows = floors.at(-1).ground + DEPTH
    for (const block of blocks) {
      block.floor = floors[block.word] ?? floors[0]
      block.x = lefts[block.word] + block.column
      block.row = block.floor.ground - ABOVE_GROUND + block.y
    }
    people.forEach((person, i) => {
      person.floor = floors[person.word] ?? floors[0]
      const { homes } = person.floor
      person.home = person.isBuilder ? homes[i % homes.length] : lefts[0] + LOOKOUT.column + 1
      person.x = isStill ? person.home : [-3, columns + 3, lefts[1] - WORD_GAP / 2, -8][i]
      person.target = null
      person.height = isStill && !person.isBuilder ? ABOVE_GROUND - LOOKOUT.row : 0
    })

    const ratio = devicePixelRatio || 1
    canvas.width = Math.round(width * ratio)
    canvas.height = Math.round(rows * size * ratio)
    canvas.style.aspectRatio = `${canvas.width} / ${canvas.height}`
    scenery = document.createElement('canvas')
    scenery.width = canvas.width
    scenery.height = canvas.height
    const paint = scenery.getContext('2d')
    paint.scale(ratio, ratio)
    for (const { top, ground } of floors) drawScenery(paint, top, ground, columns)
    context.setTransform(ratio, 0, 0, ratio, 0, 0)
    context.imageSmoothingEnabled = false
  }

  /** Sky, a row of fir trees far away, and the ground */
  function drawScenery(paint, top, ground, columns) {
    const sky = paint.createLinearGradient(0, top * size, 0, ground * size)
    TITLE_COLORS.sky.forEach((color, i) => sky.addColorStop(i, color))
    paint.fillStyle = sky
    paint.fillRect(0, top * size, columns * size, (ground - top) * size)
    paint.fillStyle = TITLE_COLORS.trees
    for (let x = -1, i = 0; x < columns; i++) {
      const height = 3 + (i * 7 + top) % 4
      for (let y = 0; y < height; y++) {
        const half = y % 2 + Math.floor(y / 2) * 0.5 + 0.5
        paint.fillRect(Math.round((x - half) * size), Math.round((ground - height + y) * size), Math.round(half * 2 * size), size)
      }
      x += 3 + (i * 5) % 4
    }
    paint.fillStyle = TITLE_COLORS.ground
    paint.fillRect(0, ground * size, columns * size, DEPTH * size)
    paint.fillStyle = TITLE_COLORS.grass
    for (let x = 0; x * unit < columns * size; x++) paint.fillRect(x * unit, ground * size, unit, unit * (2 + (x * x + 3 * x) % 5 % 3))
  }

  // ── What they do ──

  /** Walk to a column. Returns true once there. */
  function walk(person, x, speed, delay) {
    const distance = x - person.x
    const step = speed * delay
    if (Math.abs(distance) <= step) {
      person.x = x
      return true
    }
    person.x += Math.sign(distance) * step
    person.pose = 'walk'
    person.facing = distance > 0 ? 'right' : 'left'
    return false
  }

  function build(person, now, delay) {
    if (!person.target || person.target.isBuilt) {
      const others = people.filter(other => other !== person && other.target).map(({ target }) => target)
      const isFree = (block) => !block.isBuilt && block.floor === person.floor && !others.some(({ x, floor }) => floor === block.floor && Math.abs(x - block.x) < 4)
      person.target = blocks.filter(isFree).sort((a, b) => Math.abs(a.x - person.x) - Math.abs(b.x - person.x) || b.y - a.y)[0] ?? null
    }
    const { target } = person
    if (!target) return false
    const side = target.x + 0.5 > person.x ? -1.5 : 1.5
    if (Math.abs(target.x + 0.5 - person.x) > 2.5 && !walk(person, target.x + 0.5 + side, isFinished ? 9 : 14, delay)) return true

    person.pose = 'hammer'
    person.facing = target.x + 0.5 > person.x ? 'right' : 'left'
    person.work += delay / (isFinished ? 0.06 : 0.018) // Blocks to place
    const around = blocks.filter(block => !block.isBuilt && block.floor === person.floor && Math.abs(block.x - target.x) <= 1).sort((a, b) => b.y - a.y)
    for (const block of around.slice(0, person.work)) {
      block.isBuilt = true
      block.builtAt = now
    }
    person.work %= 1
    return true
  }

  /** Nothing to build: they go for a short walk from time to time */
  function rest(person, delay) {
    if (!walk(person, person.home, 5, delay)) return
    person.pose = 'stand'
    person.facing = 'down'
    person.wait -= delay
    if (person.wait > 0) return
    person.wait = 5 + Math.random() * 9
    const { homes } = person.floor
    person.home = homes[Math.floor(Math.random() * homes.length)] + Math.random() * 2 - 1
  }

  /** Once the title is built, a soldier jumps on the "l" to keep watch. He falls if it breaks. */
  function watch(person, delay) {
    const top = ABOVE_GROUND - LOOKOUT.row
    const isSolid = blocks.every(({ word, column, y, isBuilt }) => isBuilt || word || column !== 30 || y >= ABOVE_GROUND)
    if (person.height || person.speedY) {
      const isLanding = isSolid && person.speedY <= 0 && person.height >= top - 0.6
      if (isLanding && person.height + person.speedY * delay <= top) {
        Object.assign(person, { height: top, speedY: 0, pose: 'stand', facing: 'down' })
        return
      }
      person.speedY -= 60 * delay
      person.height = Math.max(0, person.height + person.speedY * delay)
      if (!person.height) person.speedY = 0
      return
    }
    person.pose = 'stand'
    if (!isFinished) return
    if (walk(person, person.home, 9, delay) && isSolid) {
      person.speedY = Math.sqrt(2 * 60 * (top + 1.2))
      person.height = 0.01
    }
  }

  function smash(event) {
    const { left, top } = canvas.getBoundingClientRect()
    const x = (event.clientX - left) / size, row = (event.clientY - top) / size
    for (const block of blocks) {
      if (!block.isBuilt || Math.hypot(block.x + 0.5 - x, block.row + 0.5 - row) > 2.6) continue
      block.isBuilt = false
      falling.push({ x: block.x, row: block.row, floor: block.floor, speedX: (block.x + 0.5 - x) * 3 + Math.random() * 4 - 2, speedY: -8 - Math.random() * 8 })
    }
  }

  // ── Drawing ──

  function drawPerson({ image, x, height, floor, pose, facing }, now) {
    const frames = FRAMES[pose]
    const frame = frames[Math.floor(now / (pose === 'stand' ? 600 : 110)) % frames.length]
    const left = Math.round(x * size - FRAME / 2 * unit), feet = Math.round((floor.ground - height) * size) + unit
    if (!height) {
      context.fillStyle = 'rgba(0, 0, 0, 0.3)'
      context.fillRect(left + 11 * unit, feet - unit, 10 * unit, 2 * unit)
    }
    context.drawImage(image, frame * FRAME, FACING[facing] * FRAME, FRAME, FRAME, left, feet - FEET * unit, FRAME * unit, FRAME * unit)
  }

  function draw(now) {
    context.drawImage(scenery, 0, 0, scenery.width, scenery.height, 0, 0, scenery.width / (devicePixelRatio || 1), scenery.height / (devicePixelRatio || 1))
    const isAtWork = ({ pose, height }) => pose === 'hammer' || height > 0
    for (const person of people) if (!isAtWork(person)) drawPerson(person, now)

    const depth = Math.max(2, Math.round(size / 3))
    context.fillStyle = TITLE_COLORS.missing
    for (const { x, row, isBuilt } of blocks) if (!isBuilt) context.fillRect(Math.round(x * size), row * size, size, size)
    context.fillStyle = TITLE_COLORS.side
    for (const { x, row, isBuilt } of blocks) if (isBuilt) context.fillRect(Math.round(x * size), row * size + depth, size, size)
    for (const { x, row, isBuilt, builtAt } of blocks) {
      if (!isBuilt) continue
      context.fillStyle = now - builtAt < 120 && builtAt ? '#ffffff' : TITLE_COLORS.block
      context.fillRect(Math.round(x * size), row * size, size, size)
    }
    context.fillStyle = TITLE_COLORS.block
    for (const { x, row } of falling) context.fillRect(Math.round(x * size), Math.round(row * size), size, size)
    for (const person of people) if (isAtWork(person)) drawPerson(person, now)
  }

  let previous = 0, request = null
  function animate(now) {
    const delay = Math.min(now - previous, 50) / 1000
    previous = now
    for (const person of people) {
      if (!person.isBuilder) watch(person, delay)
      else if (!build(person, now, delay)) rest(person, delay)
    }
    isFinished ||= blocks.every(({ isBuilt }) => isBuilt)
    for (const block of falling) {
      block.speedY += 60 * delay
      block.x += block.speedX * delay
      block.row += block.speedY * delay
    }
    falling = falling.filter(({ row, floor }) => row < floor.ground)
    draw(now)
    request = requestAnimationFrame(animate)
  }

  try {
    await Promise.all(people.map(({ image }) => image.decode()))
  } catch (e) {
    return
  }
  arrange()
  canvas.setAttribute('aria-hidden', 'true')
  title.append(canvas)
  title.classList.add('is-drawn')
  draw(0)

  let width = document.documentElement.clientWidth
  addEventListener('resize', () => {
    if (width === document.documentElement.clientWidth) return // The bars of a phone come and go
    width = document.documentElement.clientWidth
    arrange()
    draw(performance.now())
  })
  if (isStill) return
  canvas.addEventListener('click', smash)
  new IntersectionObserver(([{ isIntersecting }]) => {
    cancelAnimationFrame(request)
    previous = performance.now()
    if (isIntersecting) request = requestAnimationFrame(animate)
  }).observe(canvas)
}

// ── The rest of the page ───────────────────────────────────────

/** A button that opens and closes a menu: a click elsewhere or Escape closes it */
function initMenu(button, onChange = () => {}) {
  if (!button) return
  const setOpen = (isOpen) => {
    button.setAttribute('aria-expanded', String(isOpen))
    onChange(isOpen)
  }
  const isOpen = () => button.getAttribute('aria-expanded') === 'true'

  button.addEventListener('click', () => setOpen(!isOpen()))
  document.addEventListener('click', ({ target }) => {
    if (isOpen() && !button.contains(target)) setOpen(false)
  })
  document.addEventListener('keydown', ({ key }) => {
    if (key !== 'Escape' || !isOpen()) return
    setOpen(false)
    button.focus()
  })
}

function initMenus() {
  const links = document.getElementById('nav-links')
  initMenu(document.querySelector('.nav-toggle'), (isOpen) => links.classList.toggle('active', isOpen))
  initMenu(document.querySelector('.lang-btn'))
  document.querySelector(`.lang-dropdown a[lang="${document.documentElement.lang}"]`)?.setAttribute('aria-current', 'true')
}

/** The video plays while it is on the screen, unless the visitor stops it, prefers less motion or saves data */
function initTrailer() {
  const video = document.querySelector('.trailer video')
  const button = document.querySelector('.trailer-toggle')
  if (!video || !('IntersectionObserver' in window)) return // It keeps the controls of the browser

  let isWanted = !matchMedia('(prefers-reduced-motion: reduce)').matches && !navigator.connection?.saveData
  let isVisible = false
  const update = () => {
    if (isWanted && isVisible) video.play().catch(() => {}) // Refused by the browser: the button starts it
    else video.pause()
  }
  const showState = () => {
    button.classList.toggle('playing', !video.paused)
    button.setAttribute('aria-label', video.paused ? button.dataset.play : button.dataset.pause)
  }

  const captions = [...document.querySelectorAll('.trailer-captions li')]
  const showCaption = () => {
    const current = captions.findLast(({ dataset }) => video.currentTime >= Number(dataset.from))
    for (const caption of captions) caption.classList.toggle('current', caption === current)
  }
  video.addEventListener('timeupdate', showCaption)

  video.controls = false
  button.hidden = false
  button.addEventListener('click', () => {
    isWanted = video.paused
    update()
  })
  video.addEventListener('play', showState)
  video.addEventListener('pause', showState)
  showState()
  new IntersectionObserver(([entry]) => {
    isVisible = entry.isIntersecting
    update()
  }, { threshold: 0.25 }).observe(video)
}

/** Screenshots open in full size on the page. Without this, the link opens the picture. */
function initViewer() {
  const viewer = document.querySelector('.viewer')
  if (!viewer?.showModal) return
  const picture = viewer.querySelector('img')

  for (const link of document.querySelectorAll('.shot')) {
    link.addEventListener('click', (event) => {
      if (event.ctrlKey || event.metaKey || event.shiftKey) return // In another tab, as asked
      event.preventDefault()
      picture.src = link.href
      picture.alt = link.querySelector('img').alt
      viewer.showModal()
    })
  }
  viewer.addEventListener('click', ({ target }) => {
    if (target === viewer || target === picture) viewer.close()
  })
}

/**
 * Save the language of the page, so that the others (release notes, game) use the same.
 * The game reads the same key: pixelFortress.language
 */
function savePageLanguage() {
  // Only from the landing pages: the release notes must not overwrite the choice of the visitor
  const path = window.location.pathname
  if (!path.endsWith('/') && !path.endsWith('index.html')) return
  try {
    localStorage.setItem('pixelFortress.language', document.documentElement.lang.split('-')[0].toLowerCase())
  } catch (e) {
    // localStorage may be unavailable (private browsing, etc.)
  }
}

document.documentElement.classList.add('has-js')
savePageLanguage()
initTitle()
initMenus()
initTrailer()
initViewer()
