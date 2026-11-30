// Prints a VAPID key pair for Web Push. Run once per deployment and paste the
// two values into the backend environment (Render > Environment, or .env).
//   node scripts/gen-vapid.mjs
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
// Resolves from the backend, where web-push is installed.
const webpush = require('../backend/node_modules/web-push');

const { publicKey, privateKey } = webpush.generateVAPIDKeys();

console.log('');
console.log('Add these two variables to your backend environment, then restart:');
console.log('');
console.log(`VAPID_PUBLIC_KEY=${publicKey}`);
console.log(`VAPID_PRIVATE_KEY=${privateKey}`);
console.log('');
console.log('Keep the private key secret. Changing the pair invalidates phones that');
console.log('already agreed to notifications; they simply have to turn them on again.');
console.log('');
