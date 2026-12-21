import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function parseEnv(text) {
  const values = {};
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const separator = line.indexOf('=');
    if (separator < 1) continue;
    const name = line.slice(0, separator).trim();
    const value = line.slice(separator + 1).trim().replace(/^(['"])(.*)\1$/, '$2');
    values[name] = value;
  }
  return values;
}

let env;
try {
  env = parseEnv(readFileSync(resolve(root, '.env'), 'utf8'));
} catch {
  throw new Error('Missing .env. Copy .env.example to .env and set FIREBASE_API_KEY.');
}

const required = ['FIREBASE_API_KEY', 'FIREBASE_AUTH_DOMAIN', 'FIREBASE_PROJECT_ID', 'FIREBASE_STORAGE_BUCKET', 'FIREBASE_MESSAGING_SENDER_ID', 'FIREBASE_APP_ID'];
const missing = required.filter((name) => !env[name]);
if (missing.length) throw new Error(`Missing required .env values: ${missing.join(', ')}`);

const config = {
  apiKey: env.FIREBASE_API_KEY,
  authDomain: env.FIREBASE_AUTH_DOMAIN,
  projectId: env.FIREBASE_PROJECT_ID,
  storageBucket: env.FIREBASE_STORAGE_BUCKET,
  messagingSenderId: env.FIREBASE_MESSAGING_SENDER_ID,
  appId: env.FIREBASE_APP_ID,
};
const output = `// Generated from the ignored root .env file. Do not edit or commit.\nexport const firebaseConfig = Object.freeze(${JSON.stringify(config, null, 2)});\n`;

for (const target of ['admin-app/public/firebase-config.generated.js', 'candidate-app/public/firebase-config.generated.js']) {
  writeFileSync(resolve(root, target), output, 'utf8');
}

console.log('Generated Firebase browser configuration for admin and candidate hosting targets.');
