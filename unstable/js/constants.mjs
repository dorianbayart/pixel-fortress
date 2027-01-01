'use strict'

// Same condition in the stylesheets. Zooming in the browser also makes the page less high: only touch screens count
const MOBILE_QUERY = '(max-width: 600px), (max-height: 600px) and (pointer: coarse)'

export default {
    // ===== UI CONSTANTS =====
    UI: {
        TOP_BAR_HEIGHT: 32,
        BOTTOM_BAR_HEIGHT: 72,
        BOTTOM_BAR_HEIGHT_MOBILE: 56,
        MOBILE_QUERY,
        FONTS: {
            PRIMARY: "system-ui, 'Open Sans', Arial, sans-serif",
            MONOSPACE: "monospace, 'Courier New', Courier",
            DESIGN: "Jacquarda-Bastarda-9"
        }
    },

    // ===== DIMENSIONS =====
    DIMENSIONS: {
        SPRITE_SIZE: 16, // Base sprite size in pixels
        UNIT_SPRITE_SIZE: 32, // Unit sprite size (2x base sprite size)
        MAX_WEIGHT: 0x7FFFFFFF // Very large but safe value for pathfinding
    },

    // ===== ZOOM CONFIGURATION =====
    ZOOM: {
        // Game zoom (for overall game view)
        GAME: {
            FACTOR: 1.1,
            MAX: 1.4,
            MIN: 1,
            current: 1
        },
        // Mouse/Camera zoom (for viewport control)
        CAMERA: {
            TILES: globalThis.matchMedia?.(MOBILE_QUERY).matches ? 10 : 16,
            WHEEL_STEP: 100, // Turn of the wheel for one zoom level, in pixels: one notch of most mice
            WHEEL_PAUSE: 150, // ms without the wheel before its next turn is a new move
            EASING: 40, // ms: the longer, the more slowly the view joins its zoom level
            MAX: 6,
            MIN: 1,
            initial: null
        }
    },

    // ===== MAP SEED =====
    SEED: {
        MIN: 0,
        MAX: 999999999 // 999,999,999 (1 billion - 1)
    },

    // ===== MAP SIZES =====
    MAP_SIZES: {
        SMALL: {
            id: 'small',
            label: 'Small',
            width: 60,
            height: 60
        },
        MEDIUM: {
            id: 'medium',
            label: 'Medium',
            width: 90,
            height: 90
        },
        LARGE: {
            id: 'large',
            label: 'Large',
            width: 120,
            height: 120
        },
        HUGE: {
            id: 'huge',
            label: 'Huge',
            width: 150,
            height: 150
        },
        // Helper to get sizes as an array
        getAll() {
            return [this.SMALL, this.MEDIUM, this.LARGE, this.HUGE]
        },
        // Helper to get size by id
        getById(id) {
            const normalized = id?.toLowerCase()
            if (normalized === 'small') return this.SMALL
            if (normalized === 'large') return this.LARGE
            if (normalized === 'huge') return this.HUGE
            return this.MEDIUM // default to medium
        }
    },

    // Tiles on each side of a map made with the editor
    CUSTOM_MAP_SIDE: { MIN: 20, MAX: 400 },

    // ===== TERRAIN & MAP GENERATION =====
    TERRAIN: {
        // Terrain type definitions with sprite ranges and weights
        TYPES: {
            WATER: { type: 'WATER', weight: 0x7FFFFFFF / 4 | 0, spriteRange: { x: [0, 0], y: [17, 17] } },
            ROCK: { type: 'ROCK', weight: 0x7FFFFFFF, tiles: [[22, 41], [23, 41], [24, 41]] },
            GOLD: { type: 'GOLD', weight: 0x7FFFFFFF, spriteRange: { x: [1], y: [26] } },
            TREE: { type: 'TREE', weight: 1024, tiles: [[2, 26], [3, 26], [2, 27], [3, 27], [0, 29], [0, 30]] },
            DEPLETED_TREE: { type: 'DEPLETED_TREE', weight: 3, spriteRange: { x: [1], y: [27] } },
            GRASS: { type: 'GRASS', weight: 2, spriteRange: { x: [0, 2], y: [0, 2] } },
            SAND: { type: 'SAND', weight: 1, spriteRange: { x: [3, 3], y: [3, 3] } },
            BUILDING: { type: 'BUILDING', weight: 0x7FFFFFFF * 0.99999 | 0 }
        },
        NOISE_SCALE: 0.08, // Controls terrain smoothness
        THRESHOLD: {
            WATER: 0.33,
            ROCK: 0.34,
            TREE_NEXT_TO_WATER: 0.35,
            GRASS_NEXT_TO_WATER: 0.45,
            SAND: 0.5,
            GRASS: 0.56,
            GOLD: 0.8,
            TREE: 1,
        }
    },

    // ===== MINIMAP =====
    MINIMAP: {
        SIZE: 220, // Size in pixels
        PADDING: 1, // Distance from bottom-right corner
        CONTENT_ALPHA: 0.7, // Global alpha for all minimap content
        UPDATE_INTERVAL: 40, // Update minimap every 40ms (25fps)
        COLORS: {
            WATER: 0x66bce4,      // Blue
            GRASS: 0x27ae60,      // Green
            SAND: 0xf39c12,       // Orange/tan
            TREE: 0x1e8449,       // Dark green
            DEPLETED_TREE: 0x7d6608, // Brown
            ROCK: 0x7f8c8d,       // Gray
            GOLD: 0xf1c40f,       // Gold
            UNEXPLORED: 0x1a1a1a, // Very dark gray
            HUMAN_UNIT: 0x00ffff, // Cyan
            AI_UNIT: 0xff0000,    // Red
            HUMAN_BUILDING: 0x00ffff, // Blue
            AI_BUILDING: 0xff0000,  // Red
            CHEST: 0xffffff, // White
            HIDDEN_BUILDING: 0xd0d0d0 // Light grey: an enemy building now in the fog
        }
    },

    // ===== FOG OF WAR =====
    FOG_OF_WAR: {
        UPDATE_INTERVAL: 400, // ms between fog updates
        COLOR: 0x000000, // Black fog
        ALPHA_EXPLORED: 0.7 // Alpha for explored but not visible areas
    },

    // ===== UNITS =====
    UNITS: {
        TENT_REEVALUATION_COOLDOWN: 5000, // 5 seconds
        TREE_SEARCH_COOLDOWN: 1000 // ms before a lumberjack without a tree searches again
    },

    // ===== REPAIRS =====
    REPAIRS: {
        PRICE: 0.5, // Part of the price of a building that its entire repair costs
        SPEED: 0.01, // Part of its life given back per second
        CALM: 10000 // Time without being hit before a building can be repaired (ms)
    },

    // ===== RESEARCH =====
    // What a University improves for the whole side of its player
    RESEARCH: {
        BONUS: 0.1, // Added by each level
        MAX_LEVEL: 3,
        DURATION: 30000, // Of the first level (ms). The second one takes twice as long, the third one three times
        TOPICS: { // Price of the first level, multiplied like the duration
            tools: { wood: 15, water: 10, gold: 5 }, // Speed of the workers, when they walk and when they work
            blades: { wood: 10, stone: 15, gold: 8 }, // Damage of the melee units
            projectiles: { wood: 20, water: 5, gold: 8 }, // Damage of the arrows and fireballs, towers included
            walls: { wood: 10, stone: 25, gold: 5 } // Damage the buildings can take
        }
    },

    // ===== LOADS =====
    // What the buildings that gather a resource can find: all the workers of this resource then carry more of it
    LOADS: {
        START: 1, // Units of its resource that a worker brings back from each trip
        IMPROVED: 2, // The same, once it is found
        DURATION: 30000, // ms
        COSTS: {
            wood: { wood: 20, stone: 10 },
            stone: { wood: 20, water: 10 },
            water: { wood: 15, stone: 15 },
            gold: { wood: 25, stone: 20 }
        }
    },

    // ===== PATHFINDING =====
    PATHFINDING: {
        NUM_WORKERS: Math.max(1, Math.min(navigator.hardwareConcurrency - 1 || 2, 5)), // Dynamic: 1-5 workers based on CPU cores
        MAX_CONCURRENT_PER_WORKER: 4, // Max concurrent pathfinding requests per worker
        ANSWER_DELAY_TICKS: 1, // Ticks between a path request of the simulation and its answer. With 2, units often walk back when their path is refreshed
        MAP_UPDATE_INTERVAL: 2500 // ms between two updates of the units' positions in the workers
    },

    // ===== AUDIO =====
    AUDIO: {
        NOT_ALLOWED_ERROR: 'NotAllowedError'
    },

    // ===== GAME SPEED =====
    GAME_SPEED_MULTIPLIERS: {
        NORMAL: 1,
        ACCELERATED: 1.33,
        VERY_FAST: 2
    },

    // ===== BITMAP RENDERING =====
    BITMAP_RENDERING: {
        ENABLED: true,
        FOG_UPDATE_INTERVAL_MS: 100,         // Time between two updates of the fog image
        TILE_BITMAP_SIZE: 2048,              // For tiled fallback
        GOLD_TINT: 0xFFD73D
    },

    // ===== MATH CONSTANTS =====
    MATH: {
        PI: Math.PI
    },

    // ===== DEV MODE =====
    DEV_MODE: {
        // Dev mode is active only when served locally via HTTP/HTTPS.
        // Excluded: Electron/Steam (file: protocol), Itch.io, GitHub Pages (non-localhost hostname).
        isEnabled() {
            return typeof window !== 'undefined' &&
                   window.location.protocol !== 'file:' &&
                   (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')
        },
        STARTING_RESOURCES: 800
    }
}