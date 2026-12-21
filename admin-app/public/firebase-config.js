// Admin Firebase initialization. Public browser configuration is generated
// locally from the ignored root `.env` file before deployment.
import { initializeApp } from 'firebase/app';
import { getAuth, connectAuthEmulator } from 'firebase/auth';
import { getFirestore, connectFirestoreEmulator } from 'firebase/firestore';
import { getFunctions, connectFunctionsEmulator } from 'firebase/functions';
import { firebaseConfig } from './firebase-config.generated.js';

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);
export const functions = getFunctions(app);
export const provisioningApp = initializeApp(firebaseConfig, 'candidate-provisioning');
export const provisioningAuth = getAuth(provisioningApp);

const isLocalEmulatorHost = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
if (isLocalEmulatorHost) {
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  connectFirestoreEmulator(db, '127.0.0.1', 8080);
  connectFunctionsEmulator(functions, '127.0.0.1', 5001);
  connectAuthEmulator(provisioningAuth, 'http://127.0.0.1:9099', { disableWarnings: true });
}
