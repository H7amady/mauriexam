import { getFunctions, connectFunctionsEmulator } from 'firebase/functions';
import { app } from './firebase-config.js';
export const functions = getFunctions(app, 'us-central1');
if (location.hostname === 'localhost' || location.hostname === '127.0.0.1') {
  connectFunctionsEmulator(functions, '127.0.0.1', 5001);
}
