// Vite 5.x CJS bundle calls `require('node:crypto').getRandomValues`, which doesn't
// exist on the Node.js crypto module (only on crypto.webcrypto / globalThis.crypto).
// This preload patches the require cache before Vite loads so its resolveConfig works.
const crypto = require('node:crypto')
if (!crypto.getRandomValues && crypto.webcrypto) {
  crypto.getRandomValues = crypto.webcrypto.getRandomValues.bind(crypto.webcrypto)
}
