// Pixel Fortress Landing Page JavaScript

'use strict'

// ============================================
// Mobile Navigation Toggle
// ============================================
function initMobileNav() {
  const navToggle = document.querySelector('.nav-toggle')
  const navLinks = document.querySelector('.nav-links')

  if (navToggle && navLinks) {
    navToggle.addEventListener('click', () => {
      navLinks.classList.toggle('active')
      navToggle.classList.toggle('active')
      navToggle.setAttribute('aria-expanded', String(navToggle.classList.contains('active')))

      // Animate hamburger icon
      const spans = navToggle.querySelectorAll('span')
      if (navToggle.classList.contains('active')) {
        spans[0].style.transform = 'rotate(45deg) translateY(5px) translateX(5px)'
        spans[1].style.opacity = '0'
        spans[2].style.transform = 'rotate(-45deg) translateY(-5px) translateX(5px)'
      } else {
        spans[0].style.transform = 'none'
        spans[1].style.opacity = '1'
        spans[2].style.transform = 'none'
      }
    })

    // Close mobile menu when clicking a link
    const navLinkItems = navLinks.querySelectorAll('a')
    navLinkItems.forEach(link => {
      link.addEventListener('click', () => {
        navLinks.classList.remove('active')
        navToggle.classList.remove('active')
        navToggle.setAttribute('aria-expanded', 'false')

        const spans = navToggle.querySelectorAll('span')
        spans[0].style.transform = 'none'
        spans[1].style.opacity = '1'
        spans[2].style.transform = 'none'
      })
    })

    // Close menu when clicking outside
    document.addEventListener('click', (e) => {
      if (!navToggle.contains(e.target) && !navLinks.contains(e.target)) {
        navLinks.classList.remove('active')
        navToggle.classList.remove('active')
        navToggle.setAttribute('aria-expanded', 'false')

        const spans = navToggle.querySelectorAll('span')
        spans[0].style.transform = 'none'
        spans[1].style.opacity = '1'
        spans[2].style.transform = 'none'
      }
    })
  }
}

// ============================================
// Smooth Scrolling
// ============================================
function initSmoothScroll() {
  const links = document.querySelectorAll('a[href^="#"]')

  links.forEach(link => {
    link.addEventListener('click', (e) => {
      const href = link.getAttribute('href')

      // Only smooth scroll for internal hash links
      if (href && href !== '#' && href.startsWith('#')) {
        const targetId = href.substring(1)
        const targetElement = document.getElementById(targetId)

        if (targetElement) {
          e.preventDefault()

          // Get navbar height for offset
          const navbar = document.querySelector('.navbar')
          const navbarHeight = navbar ? navbar.offsetHeight : 0

          // Calculate position
          const targetPosition = targetElement.getBoundingClientRect().top + window.pageYOffset - navbarHeight - 20

          // Smooth scroll
          window.scrollTo({
            top: targetPosition,
            behavior: 'smooth'
          })
        }
      }
    })
  })
}

// ============================================
// Navbar Scroll Effects
// ============================================
function initNavbarScroll() {
  const navbar = document.querySelector('.navbar')

  if (navbar) {
    let lastScroll = 0

    window.addEventListener('scroll', () => {
      const currentScroll = window.pageYOffset

      // Add shadow when scrolled
      if (currentScroll > 50) {
        navbar.style.boxShadow = '0 4px 20px rgba(0, 0, 0, 0.7)'
      } else {
        navbar.style.boxShadow = '0 2px 10px rgba(0, 0, 0, 0.5)'
      }

      lastScroll = currentScroll
    })
  }
}

// ============================================
// Hero Logo Animation
// ============================================
function initHeroAnimation() {
  const heroLogo = document.querySelector('.hero-logo')

  if (heroLogo) {
    // Add random floating particles effect (optional enhancement)
    const hero = document.querySelector('.hero')

    if (hero && window.innerWidth > 768 && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      // Create particle container
      const particleContainer = document.createElement('div')
      particleContainer.style.position = 'absolute'
      particleContainer.style.top = '0'
      particleContainer.style.left = '0'
      particleContainer.style.width = '100%'
      particleContainer.style.height = '100%'
      particleContainer.style.pointerEvents = 'none'
      particleContainer.style.overflow = 'hidden'
      hero.appendChild(particleContainer)

      // Create particles
      const particleCount = 20
      for (let i = 0; i < particleCount; i++) {
        createParticle(particleContainer)
      }
    }
  }
}

function createParticle(container) {
  const particle = document.createElement('div')
  particle.textContent = ['🌲', '⚔️', '🏰', '✨'][Math.floor(Math.random() * 4)]
  particle.style.position = 'absolute'
  particle.style.fontSize = Math.random() * 20 + 10 + 'px'
  particle.style.opacity = Math.random() * 0.3 + 0.1
  particle.style.left = Math.random() * 100 + '%'
  particle.style.top = Math.random() * 100 + '%'
  particle.style.filter = 'drop-shadow(0 0 5px rgba(255, 215, 0, 0.3))'

  container.appendChild(particle)

  // Animate particle
  const duration = Math.random() * 10 + 10
  const distance = Math.random() * 100 + 50

  particle.animate([
    { transform: 'translateY(0px) rotate(0deg)' },
    { transform: `translateY(-${distance}px) rotate(360deg)` }
  ], {
    duration: duration * 1000,
    iterations: Infinity,
    easing: 'ease-in-out'
  })
}

// ============================================
// Button Ripple Effect
// ============================================
function initButtonRipple() {
  const buttons = document.querySelectorAll('.btn')

  buttons.forEach(button => {
    button.addEventListener('click', function(e) {
      const ripple = document.createElement('span')
      const rect = this.getBoundingClientRect()
      const size = Math.max(rect.width, rect.height)
      const x = e.clientX - rect.left - size / 2
      const y = e.clientY - rect.top - size / 2

      ripple.style.width = ripple.style.height = size + 'px'
      ripple.style.left = x + 'px'
      ripple.style.top = y + 'px'
      ripple.style.position = 'absolute'
      ripple.style.borderRadius = '50%'
      ripple.style.background = 'rgba(255, 255, 255, 0.3)'
      ripple.style.pointerEvents = 'none'
      ripple.style.transform = 'scale(0)'
      ripple.style.animation = 'ripple 0.6s ease-out'

      this.style.position = 'relative'
      this.style.overflow = 'hidden'
      this.appendChild(ripple)

      setTimeout(() => {
        ripple.remove()
      }, 600)
    })
  })

  // Add ripple animation to stylesheet dynamically
  if (!document.querySelector('#ripple-animation')) {
    const style = document.createElement('style')
    style.id = 'ripple-animation'
    style.textContent = `
      @keyframes ripple {
        to {
          transform: scale(2);
          opacity: 0;
        }
      }
    `
    document.head.appendChild(style)
  }
}

// ============================================
// Lazy Load Images (Future Enhancement)
// ============================================
function initLazyLoad() {
  if ('IntersectionObserver' in window) {
    const images = document.querySelectorAll('img[data-src]')

    const imageObserver = new IntersectionObserver((entries, observer) => {
      entries.forEach(entry => {
        if (entry.isIntersecting) {
          const img = entry.target
          img.src = img.dataset.src
          img.removeAttribute('data-src')
          observer.unobserve(img)
        }
      })
    })

    images.forEach(img => imageObserver.observe(img))
  }
}

// ============================================
// Language Dropdown
// convertIsoCodeToEmoji: https://github.com/dorianbayart/sandbox
// ============================================
function convertIsoCodeToEmoji(code) {
  return code
    .split('')
    .map(letter => letter.charCodeAt(0) % 32 + 0x1F1E5)
    .map(n => String.fromCodePoint(n))
    .join('')
}

// Maps language codes that differ from their country codes
const LANG_TO_COUNTRY = { en: 'gb' }

function initLangDropdown() {
  const navLang = document.querySelector('.nav-lang')
  const langBtn = document.querySelector('.lang-btn')
  const langDropdown = document.querySelector('.lang-dropdown')
  if (!navLang || !langBtn || !langDropdown) return

  const currentLang = (langBtn.dataset.lang || document.documentElement.lang || 'en').split('-')[0].toLowerCase()

  // Populate dropdown options with emoji flags
  const options = langDropdown.querySelectorAll('a[data-lang]')
  options.forEach(opt => {
    const code = opt.dataset.lang
    const countryCode = LANG_TO_COUNTRY[code] || code
    opt.textContent = `${convertIsoCodeToEmoji(countryCode)} ${code.toUpperCase()}`
    if (code === currentLang) opt.classList.add('active')
  })

  // Update button label with current language flag
  const currentSpan = langBtn.querySelector('.lang-current')
  if (currentSpan) {
    const currentCountry = LANG_TO_COUNTRY[currentLang] || currentLang
    currentSpan.textContent = `${convertIsoCodeToEmoji(currentCountry)} ${currentLang.toUpperCase()}`
  }

  // Toggle on button click
  langBtn.addEventListener('click', (e) => {
    e.stopPropagation()
    const isOpen = navLang.classList.toggle('open')
    langBtn.setAttribute('aria-expanded', String(isOpen))
  })

  // Close when clicking outside
  document.addEventListener('click', () => {
    navLang.classList.remove('open')
    langBtn.setAttribute('aria-expanded', 'false')
  })
}

// ============================================
// Language Persistence
// Saves the current page language to localStorage so other pages
// (e.g. release-notes.html) can link back to the right locale.
// The in-game i18n system uses the same key: pixelFortress.language
// ============================================
function savePageLanguage() {
  // Only persist language from actual landing pages (URLs ending in / or index.html).
  // Other pages that load landing.js (e.g. release-notes.html) must not overwrite
  // the preference that was set by the localized landing page.
  const path = window.location.pathname
  if (!path.endsWith('/') && !path.endsWith('index.html')) return
  try {
    const lang = document.documentElement.lang
    if (lang && lang !== '') {
      // Normalise "fr-FR" → "fr" etc.
      const code = lang.split('-')[0].toLowerCase()
      localStorage.setItem('pixelFortress.language', code)
    }
  } catch (e) {
    // localStorage may be unavailable (private browsing, etc.)
  }
}

// ============================================
// Initialize on Page Load
// ============================================
function init() {
  savePageLanguage()

  // Core functionality
  initLangDropdown()
  initMobileNav()
  initSmoothScroll()
  initNavbarScroll()

  // Visual enhancements
  initHeroAnimation()
  initButtonRipple()

  // Optional features
  initLazyLoad()

}

// Run initialization when DOM is ready
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init)
} else {
  init()
}

// Export functions for testing (optional)
if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    initMobileNav,
    initFAQ,
    initSmoothScroll,
    initNavbarScroll,
    initScrollReveal,
    trackEvent
  }
}
