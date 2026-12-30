export { PerlinNoise, distance, neighborsOf, throttle }

'use strict'





/**
 * Apply throttle on a function
 * Prevent a function to be called many times
 * 
 * @param {function} func The function to throttle
 * @param {number} A millisecond time to wait
 * @returns 
 */
const throttle = (func, wait = 100) => {
    let timeout
    return (...args) => {
        if (!timeout) {
            timeout = setTimeout(() => {
                timeout = null
                func.apply(this, args)
            }, wait)
        }
    }
}

/**
 * Calculate the distance between 2 points (x,y)
 *
 * @param {{x:number,y:number}} Object a
 * @param {{x:number,y:number}} Object b
 * @returns {number|null} The distance between the points, or null if one of the points is missing
 */
const distance = (a, b) => {
    if(isNaN(a?.x) || isNaN(a?.y) || isNaN(b?.x) || isNaN(b?.y)) return null
    return Math.sqrt(Math.pow(b.x-a.x, 2) + Math.pow(b.y-a.y, 2))
}

/** The 4 tiles around a tile: north, south, west and east. They may be out of the map. */
const neighborsOf = ({ x, y }) => [{ x, y: y - 1 }, { x, y: y + 1 }, { x: x - 1, y }, { x: x + 1, y }]



/**
 * 2D Perlin Noise generator
 * 
 * @param {number} [seed] - Seed for the noise
 */
class PerlinNoise {
    constructor(seed = 0) {
        this.seed = seed
        this.p = new Array(512)
        this.permutation = new Array(256)
        const seededRandom = (seed) => {
            const x = Math.sin(seed) * 10000;
            return x - Math.floor(x);
        }
        const shuffledArray = Array.from({length: 256}, (_, i) => i)
        for (let i = shuffledArray.length - 1; i > 0; i--) {
            const j = Math.floor(seededRandom(this.seed + i) * (i + 1));
            [shuffledArray[i], shuffledArray[j]] = [shuffledArray[j], shuffledArray[i]]
        }
        this.permutation = shuffledArray
        
        // Duplicate the permutation to avoid overflow
        for(let i = 0; i < 512; i++) {
            this.p[i] = this.permutation[i % 256]
        }

        console.log('Map Seed: ' + this.seed)
    }

    noise(x, y, z = 0) {
        const X = Math.floor(x) & 255
        const Y = Math.floor(y) & 255
        const Z = Math.floor(z) & 255

        x -= Math.floor(x)
        y -= Math.floor(y)
        z -= Math.floor(z)

        const u = this.fade(x)
        const v = this.fade(y)
        const w = this.fade(z)

        const A = this.p[X  ]+Y, AA = this.p[A]+Z, AB = this.p[A+1]+Z
        const B = this.p[X+1]+Y, BA = this.p[B]+Z, BB = this.p[B+1]+Z

        return this.lerp(w, this.lerp(v, 
            this.lerp(u, this.grad(this.p[AA  ], x  , y  , z  ),
                      this.grad(this.p[BA  ], x-1, y  , z  )),
            this.lerp(u, this.grad(this.p[AB  ], x  , y-1, z  ),
                      this.grad(this.p[BB  ], x-1, y-1, z  ))),
            this.lerp(v, 
            this.lerp(u, this.grad(this.p[AA+1], x  , y  , z-1),
                      this.grad(this.p[BA+1], x-1, y  , z-1)),
            this.lerp(u, this.grad(this.p[AB+1], x  , y-1, z-1),
                      this.grad(this.p[BB+1], x-1, y-1, z-1))))
    }

    fade(t) { return t * t * t * (t * (t * 6 - 15) + 10) }
    lerp(t, a, b) { return a + t * (b - a) }
    grad(hash, x, y, z) {
        const h = hash & 15
        const u = h < 8 ? x : y
        const v = h < 4 ? y : h === 12 || h === 14 ? x : z
        return ((h & 1) === 0 ? u : -u) + ((h & 2) === 0 ? v : -v)
    }
}