// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2024 Pixel Fortress contributors

export { initCampaignDisplay }

'use strict'

import { t } from 'i18n'
import { initNarratives } from 'narrative'
import gameState from 'state'

/**
 * Displays the campaign: objectives panel, phase banner, story text.
 * The levels themselves run in campaign.mjs and objectives.mjs.
 */

let _objectivesMinimized = false
let _headerClickHandler = null

/** Follow the events of the campaign. Call once, when the page loads. */
function initCampaignDisplay() {
  gameState.events.on('objectives-changed', renderObjectivesPanel)
  gameState.events.on('campaign-phase-changed', ({ phase }) => {
    if (phase.bannerText) showPhaseBanner(t(phase.bannerText)) // bannerText is an i18n key
    initNarratives(phase.narratives || [])
  })
}

// ── Phase banner ───────────────────────────────────────────────

function showPhaseBanner(text) {
  const banner = document.getElementById('phase-banner')
  const bannerText = document.getElementById('phase-banner-text')
  if (!banner || !bannerText) return
  bannerText.textContent = text
  banner.classList.add('visible')
  setTimeout(() => banner.classList.remove('visible'), 4500)
}

// ── Objectives panel rendering ─────────────────────────────────

function renderObjectivesPanel(goals) {
  const panel = document.getElementById('objectives-panel')
  const list = document.getElementById('objectives-list')
  const header = document.getElementById('objectives-header')
  if (!panel || !list) return

  if (goals.length === 0) {
    panel.classList.remove('visible')
    _objectivesMinimized = false
    return
  }

  // Rebuild header with title + minimize/expand button
  if (header) {
    if (_headerClickHandler) header.removeEventListener('click', _headerClickHandler)
    header.innerHTML = ''

    const titleEl = document.createElement('span')
    titleEl.textContent = t('campaign.objectives')
    header.appendChild(titleEl)

    const toggleBtn = document.createElement('button')
    toggleBtn.className = 'objectives-toggle-btn'
    toggleBtn.textContent = _objectivesMinimized ? '⇓' : '⇑'
    toggleBtn.tabIndex = -1 // header handles the interaction
    header.appendChild(toggleBtn)

    // Click anywhere on header toggles minimized state
    _headerClickHandler = () => {
      _objectivesMinimized = !_objectivesMinimized
      panel.classList.toggle('minimized', _objectivesMinimized)
      toggleBtn.textContent = _objectivesMinimized ? '⇓' : '⇑'
    }
    header.addEventListener('click', _headerClickHandler)
  }

  // Apply current minimized state
  panel.classList.toggle('minimized', _objectivesMinimized)

  list.innerHTML = ''
  goals.forEach(goal => {
    const item = document.createElement('div')
    item.className = 'objective-item' + (goal.completed ? ' completed' : '')

    const check = document.createElement('span')
    check.className = 'objective-checkmark'
    check.textContent = goal.completed ? '✓' : '○'

    const textWrap = document.createElement('div')
    textWrap.style.flex = '1'

    const title = document.createElement('div')
    title.style.fontWeight = goal.completed ? 'normal' : 'bold'
    title.style.fontSize = '11px'
    title.textContent = goal.title ? t(goal.title) : goal.id

    const desc = document.createElement('div')
    desc.style.fontSize = '10px'
    desc.style.opacity = '0.8'
    desc.style.lineHeight = '1.3'
    desc.textContent = goal.description ? t(goal.description) : ''

    textWrap.appendChild(title)
    if (goal.description) textWrap.appendChild(desc)

    // Progress bar for incomplete goals with partial progress
    if (!goal.completed && goal.progress > 0) {
      const bar = document.createElement('div')
      bar.className = 'objective-progress'
      const fill = document.createElement('div')
      fill.className = 'objective-progress-fill'
      fill.style.width = `${Math.round(goal.progress * 100)}%`
      bar.appendChild(fill)
      textWrap.appendChild(bar)
    }

    item.appendChild(check)
    item.appendChild(textWrap)
    list.appendChild(item)
  })

  panel.classList.add('visible')
}
