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
 * Tests for the translations of the game: a missing one shows its key to the player
 */

import { readdirSync, readFileSync } from 'node:fs'
import { test, assertEqual } from './testRunner.mjs'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
const languages = ['en', 'fr', 'de', 'es']
const getKeys = (texts, prefix = '') => Object.entries(texts).flatMap(([key, value]) => typeof value === 'object' ? getKeys(value, `${prefix}${key}.`) : [prefix + key])
const keys = Object.fromEntries(languages.map(language => [language, getKeys(JSON.parse(read(`locales/${language}.json`)))]))

test('Every text exists in the four languages', () => {
  const all = [...new Set(Object.values(keys).flat())]
  for (const language of languages) {
    assertEqual(all.filter(key => !keys[language].includes(key)).join(', '), '', `Missing in ${language}:`)
  }
})

test('Every text asked for by the game exists', () => {
  const sources = readdirSync(new URL('../js/', import.meta.url)).filter(file => file.endsWith('.mjs')).map(file => read(`js/${file}`)).join('\n')
  const asked = [...new Set([...sources.matchAll(/\bt\('([\w.-]+)'/g)].map(([, key]) => key))]
  assertEqual(asked.filter(key => !keys.en.includes(key)).join(', '), '', 'Unknown:')
})

test('The sentence of the skirmish page has all its words in each language', () => {
  for (const language of languages) {
    const { sentence } = JSON.parse(read(`locales/${language}.json`)).skirmish
    const words = [...sentence.matchAll(/\{(\w+)\}/g)].map(([, word]) => word)
    assertEqual(words.sort().join(' '), 'color difficulty fog map mode opponents speed', `${language}:`)
  }
  const { skirmish } = JSON.parse(read('locales/en.json'))
  const source = read('js/skirmish.mjs')
  for (const [list, texts] of Object.entries({ MODES: skirmish.modes, SPEEDS: skirmish.speed })) {
    const [, values] = source.match(new RegExp(`const ${list} = \\{([^}]*)\\}`))
    for (const [, key] of values.matchAll(/: '(\w+)'/g)) assertEqual(typeof texts[key], 'string', `${key}:`)
  }
})

test('Every resource has a name', () => {
  for (const resource of ['wood', 'water', 'stone', 'gold', 'money']) {
    assertEqual(keys.en.includes(`resources.${resource}`), true, `${resource}:`)
  }
})

test('The maps and the campaign levels of the menu are translated', () => {
  const { predefined_maps: maps } = JSON.parse(read('maps/seeds.json'))
  const { levels } = JSON.parse(read('campaigns/manifest.json'))
  const asked = [
    ...maps.flatMap(({ name, description, difficulty, size }) => [name, description, `skirmish.difficulty.${difficulty}`, `mapEditor.size.${size}`, `skirmish.mapSizes.${size}`]),
    ...levels.flatMap(({ title, description, difficulty }) => [title, description, `skirmish.difficulty.${difficulty}`])
  ]
  assertEqual(asked.filter(key => !keys.en.includes(key)).join(', '), '', 'Unknown:')
})
