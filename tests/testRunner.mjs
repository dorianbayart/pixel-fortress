// tests/testRunner.mjs

// Tests run one after the other, in the order they are declared: they share the
// game state, and some of them are async.
let totalTests = 0
let finishedTests = 0
let passedTests = 0
let queue = Promise.resolve()

function test(name, fn) {
    totalTests++
    queue = queue.then(async () => {
        try {
            await fn()
            console.log(`✓ ${name}`)
            passedTests++
        } catch (error) {
            console.error(`✗ ${name}`)
            console.error(error)
        }
        finishedTests++
    })
}

function assertEqual(actual, expected, message) {
    if (actual !== expected) {
        throw new Error(`Assertion Failed: ${message || ''} Expected "${expected}", got "${actual}"`);
    }
}

function assertDeepEqual(actual, expected, message) {
    if (JSON.stringify(actual) !== JSON.stringify(expected)) {
        throw new Error(`Assertion Failed: ${message || ''} Expected deep equality for "${JSON.stringify(expected)}", got "${JSON.stringify(actual)}"`);
    }
}

function assertNotEqual(actual, expected, message) {
    if (actual === expected) {
        throw new Error(`Assertion Failed: ${message || ''} Expected "${actual}" not to equal "${expected}"`);
    }
}

function assertClose(actual, expected, tolerance, message) {
    if (!(Math.abs(actual - expected) <= tolerance)) {
        throw new Error(`Assertion Failed: ${message || ''} Expected ${expected} ± ${tolerance}, got ${actual}`);
    }
}

function assertThrows(fn, message) {
    let thrown = false;
    try {
        fn();
    } catch (e) {
        thrown = true;
    }
    if (!thrown) {
        throw new Error(`Assertion Failed: ${message || ''} Expected function to throw an error, but it did not.`);
    }
}

// A failed test, or one that never finished, makes the process fail
process.on('exit', (code) => {
    console.log('\n--- Test Summary ---')
    console.log(`Total: ${totalTests}, passed: ${passedTests}, failed: ${finishedTests - passedTests}, unfinished: ${totalTests - finishedTests}`)
    if (code === 0 && passedTests !== totalTests) process.exitCode = 1
})

// Export for use in test files
export { test, assertEqual, assertDeepEqual, assertNotEqual, assertClose, assertThrows }
