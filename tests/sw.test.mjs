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
 * Tests for sw.js: one wrong address in its list, and the game is not installed at all
 */

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { test, assertEqual } from './testRunner.mjs'

const root = new URL('../', import.meta.url)
const read = (path) => readFileSync(new URL(path, root), 'utf8')

const [, list] = read('sw.js').match(/CACHED_URLS = \[([\s\S]*?)\n\]/)
// As the browser does: relative to sw.js
const urls = [...list.matchAll(/^\s*'([^']*)'/gm)].map(([, url]) => new URL(url, new URL('sw.js', root)).href)
const missing = (paths) => paths.filter(path => !urls.includes(new URL(path, root).href)).join(', ')

test('Every file to cache exists, and is listed once', () => {
  assertEqual(urls.filter((url, index) => urls.indexOf(url) !== index).join(', '), '', 'Listed twice:')
  const isFile = (url) => existsSync(new URL(url)) && statSync(new URL(url)).isFile()
  assertEqual(urls.filter(url => !isFile(url.endsWith('/') ? `${url}index.html` : url)).join(', '), '', 'Not found:')
})

test('The game can be played offline: its modules, maps and levels are cached', () => {
  const [, importMap] = read('play.html').match(/<script type="importmap">([\s\S]*?)<\/script>/)
  assertEqual(missing(Object.values(JSON.parse(importMap).imports)), '', 'Modules not cached:')

  const { predefined_maps: maps } = JSON.parse(read('maps/seeds.json'))
  assertEqual(missing(maps.filter(map => map.type === 'custom').map(map => map.data_file)), '', 'Maps not cached:')
  assertEqual(missing(readdirSync(new URL('campaigns/', root)).filter(file => file.endsWith('.json')).map(file => `campaigns/${file}`)), '', 'Levels not cached:')
  assertEqual(missing(readdirSync(new URL('maps/campaigns/', root)).map(file => `maps/campaigns/${file}`)), '', 'Maps of the levels not cached:')
})

/** Run sw.js with a fake browser, and return its listeners */
function startServiceWorker({ cache, fetch }) {
  const listeners = {}
  const scope = { addEventListener: (type, listener) => { listeners[type] = listener }, skipWaiting: async () => {}, location: new URL('https://game.test/sw.js') }
  const caches = { open: async () => cache, match: async ({ url }, { ignoreSearch } = {}) => cache.match(ignoreSearch ? url.split('?')[0] : url) }
  const Request = class { constructor(url, options) { Object.assign(this, { url }, options) } }
  const soon = (callback, delay, ...args) => setTimeout(callback, delay / 100, ...args)
  new Function('self', 'caches', 'Request', 'fetch', 'setTimeout', read('sw.js'))(scope, caches, Request, fetch, soon)
  return listeners
}

test('Everything is cached even when the browser only has a part of a sound', async () => {
  const kept = []
  const cache = {
    addAll: async (requests) => {
      // What GitHub Pages and Chrome do while the menu loads its sounds
      if (requests.some(({ url, cache }) => url.endsWith('.wav') && cache !== 'reload')) throw new TypeError('Partial response (status code 206) is unsupported')
      kept.push(...requests)
    }
  }

  let installed
  startServiceWorker({ cache }).install({ waitUntil: (promise) => { installed = promise } })
  await installed
  assertEqual(kept.length, urls.length, 'Files kept:')
})

test('A page never mixes two versions: the cache only answers when the network does not', async () => {
  const url = 'https://game.test/locales/fr.json'
  const files = new Map([[url, new Response('old')]])
  const cache = { match: (url) => files.get(url)?.clone(), put: async ({ url }, response) => { files.set(url, response) } }
  let network
  const listeners = startServiceWorker({ cache, fetch: (request, options) => network(options) })
  const ask = async (url) => {
    let answer, kept
    listeners.fetch({ request: { url, method: 'GET', mode: 'cors' }, respondWith: (promise) => { answer = promise }, waitUntil: (promise) => { kept = promise } })
    const response = await answer
    await kept
    return response && `${response.status} ${await response.text()}`
  }

  // The cache is always faster
  let options
  network = (received) => new Promise(resolve => { options = received; setTimeout(() => resolve(new Response('new')), 20) })
  assertEqual(await ask(url), '200 new', 'After a deployment:')
  assertEqual(options.cache, 'no-cache', 'Cache of the browser:')
  network = async () => new Response('error', { status: 503 })
  await ask(url)
  network = async () => { throw new TypeError('Failed to fetch') }
  assertEqual(await ask(url), '200 new', 'Offline, with what was last received:')
  assertEqual(await ask('https://game.test/unknown.json'), '404 Offline', 'Offline, never received:')
  assertEqual(await ask('https://elsewhere.test/script.js'), undefined, 'Another site:')
})

test('The game starts offline even when the network does not say so', async () => {
  const site = 'https://game.test/'
  const start = (network) => {
    const files = new Map([['play.html', 'page'], ['js/index.mjs', 'module']].map(([path, text]) => [site + path, new Response(text)]))
    const cache = { match: (url) => files.get(url)?.clone(), put: async (request, response) => { files.set(request.url ?? request, response) } }
    const asked = []
    const listeners = startServiceWorker({ cache, fetch: (request, options) => { asked.push(request.url ?? request); return network(options) } })
    const ask = async (path, mode = 'cors') => {
      let response
      listeners.fetch({ request: { url: site + path, method: 'GET', mode }, respondWith: (promise) => { response = promise }, waitUntil: () => {} })
      response = await response
      return `${response.status} ${await response.text()}`
    }
    return { ask, asked, files }
  }

  // A phone in a tunnel: the requests never end
  let aborted = 0
  const silent = start(({ signal }) => new Promise((_, reject) => signal.addEventListener('abort', () => { aborted++; reject(signal.reason) })))
  assertEqual(await silent.ask('play.html', 'navigate'), '200 page', 'Page, without any answer:')
  assertEqual(aborted, 1, 'Requests given up:')
  assertEqual(await silent.ask('js/index.mjs'), '200 module', 'Module, without any answer:')
  assertEqual(silent.asked.length, 1, 'Only the page waits for the network, requests:')

  const broken = start(async () => new Response('error', { status: 503 }))
  assertEqual(await broken.ask('play.html', 'navigate'), '200 page', 'Page, when the site is down:')
  assertEqual(await broken.ask('js/index.mjs'), '200 module', 'Module, when the site is down:')
  assertEqual(await broken.ask('unknown.json'), '503 error', 'Never received, when the site is down:')

  const offline = start(async () => { throw new TypeError('Failed to fetch') })
  assertEqual(await offline.ask('play.html?from=link', 'navigate'), '200 page', 'Page with parameters:')

  // Slow, but it works: nothing may come from the cache once the page is new
  let delay = 0
  const slow = start(() => new Promise(resolve => setTimeout(() => resolve(new Response('new')), delay)))
  assertEqual(await slow.ask('play.html?from=link', 'navigate'), '200 new', 'Page, slow network:')
  assertEqual([...slow.files.keys()].join(', '), `${site}play.html, ${site}js/index.mjs`, 'The page is kept once:')
  delay = 120 // More than the patience
  assertEqual(await slow.ask('js/index.mjs'), '200 new', 'Module, slow network:')
})
