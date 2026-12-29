/*
 * Pixel Fortress - A 2D real-time strategy game
 * Copyright (C) 2026 Dorian Bayart
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License
 * along with this program.  If not, see <https://www.gnu.org/licenses/>.
 */

/**
 * Lets the game modules run under Node, without a browser.
 * Loaded before the tests: node --import ./tests/setup.mjs tests/run-all.mjs
 *
 * - module names are resolved with the import map of play.html;
 * - PixiJS is replaced by a stand-in (the simulation does not need it, some display modules do);
 * - the pathfinding workers run in this process.
 */

import { readFileSync, readdirSync } from 'node:fs'
import { registerHooks } from 'node:module'

const root = new URL('../', import.meta.url)
const read = (path) => readFileSync(new URL(path, root), 'utf8')

const importMap = JSON.parse(read('play.html').match(/<script type="importmap">([\s\S]*?)<\/script>/)[1]).imports

// ── Stand-in ──────────────────────────────────────────────────

const pixiUrl = new URL(importMap.pixijs, root).href

/** Accepts any use (call, new, property...) and does nothing. */
const anything = new Proxy(function () {}, {
  get: (target, key) => {
    if (key === Symbol.toPrimitive) return () => 0
    if (key === Symbol.iterator) return () => [][Symbol.iterator]()
    if (key === 'then') return undefined // never mistaken for a promise
    return anything
  },
  set: () => true,
  apply: () => anything,
  construct: () => anything,
})
globalThis.__anything = anything

/** Keeps its options, so that they can be checked */
globalThis.__Filter = class {
  constructor(options) {
    Object.assign(this, options)
  }
}

/** What the game uses from PixiJS */
function pixiNames() {
  const sources = readdirSync(new URL('js/', root)).filter(file => file.endsWith('.mjs')).map(file => read(`js/${file}`))
  return new Set(sources.flatMap(source => [...source.matchAll(/\bPIXI\.([A-Za-z_]\w*)/g)].map(match => match[1])))
}

registerHooks({
  resolve(specifier, context, nextResolve) {
    // The import map wins over Node's built-in modules ('constants' is one of them)
    if (importMap[specifier]) return { url: new URL(importMap[specifier], root).href, shortCircuit: true }
    return nextResolve(specifier, context)
  },
  load(url, context, nextLoad) {
    if (url !== pixiUrl) return nextLoad(url, context)
    const source = [...pixiNames()].map(exported => `export const ${exported} = globalThis.${exported === 'Filter' ? '__Filter' : '__anything'}`).join('\n')
    return { format: 'module', source, shortCircuit: true }
  }
})

// ── Sounds ─────────────────────────────────────────────────────

// The sounds of the interface are created as soon as their module is loaded
globalThis.Audio = class {
  play() { return Promise.resolve() }
  pause() {}
  load() {}
}

// ── Messages ───────────────────────────────────────────────────

// Node's own MessageChannel would keep the process alive
globalThis.MessageChannel = class {
  constructor() {
    const port = () => ({ onmessage: null })
    this.port1 = port()
    this.port2 = port()
    this.port1.postMessage = (data) => setImmediate(() => this.port2.onmessage?.({ data }))
    this.port2.postMessage = (data) => setImmediate(() => this.port1.onmessage?.({ data }))
  }
}

// ── Pathfinding workers ────────────────────────────────────────

const workerSource = read('js/worker.mjs')

globalThis.Worker = class {
  constructor() {
    this.scope = { postMessage: (data) => this.answer(() => this.onmessage?.({ data: structuredClone(data) })) }
    new Function('self', workerSource)(this.scope)
  }

  /** Tests can replace it to make the workers slower */
  answer(callback) {
    setImmediate(callback)
  }

  postMessage(data) {
    const copy = structuredClone(data)
    setImmediate(() => this.scope.onmessage({ data: copy }))
  }
}

// ── Console ────────────────────────────────────────────────────

// The game logs a lot: keep only what the tests print
const log = console.log
console.log = (...args) => {
  if (/\/tests\//.test(new Error().stack.split('\n')[2])) log(...args)
}
