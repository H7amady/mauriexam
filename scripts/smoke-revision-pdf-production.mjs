#!/usr/bin/env node
import { applicationDefault, cert, deleteApp, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import { randomUUID } from 'node:crypto';
import { writeFileSync, unlinkSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { firebaseConfig } from '../candidate-app/public/firebase-config.generated.js';

let credentialsPath = process.env.GOOGLE_APPLICATION_CREDENTIALS;
let temporaryCredentialPath;
if (!credentialsPath) {
  const require = createRequire(import.meta.url);
  const firebaseToolsRoot = path.join(process.env.APPDATA || '', 'npm', 'node_modules', 'firebase-tools', 'lib');
  const authCli = require(path.join(firebaseToolsRoot, 'auth.js'));
  const api = require(path.join(firebaseToolsRoot, 'api.js'));
  const account = authCli.getProjectDefaultAccount(process.cwd()) || authCli.getGlobalDefaultAccount();
  if (!account?.tokens?.refresh_token) throw new Error('Firebase CLI login required.');
  temporaryCredentialPath = path.join(os.tmpdir(), `mauriexam-pdf-smoke-${randomUUID()}.json`);
  writeFileSync(temporaryCredentialPath, JSON.stringify({ type: 'authorized_user', client_id: api.clientId(), client_secret: api.clientSecret(), refresh_token: account.tokens.refresh_token }), { mode: 0o600 });
  process.env.GOOGLE_APPLICATION_CREDENTIALS = temporaryCredentialPath;
  credentialsPath = temporaryCredentialPath;
}

const { readFile } = await import('node:fs/promises');
const credentials = JSON.parse(await readFile(credentialsPath, 'utf8'));
const credential = credentials.type === 'service_account' ? cert(credentials) : applicationDefault();
const app = initializeApp({ credential, projectId: firebaseConfig.projectId, storageBucket: firebaseConfig.storageBucket }, `revision-pdf-smoke-${Date.now()}`);
const auth = getAuth(app);
const db = getFirestore(app);
const bucket = getStorage(app).bucket();
const trackArg = process.argv.indexOf('--track');
const trackId = trackArg >= 0 ? process.argv[trackArg + 1] : 'cnss-gestionnaire-rh';
if (!/^[A-Za-z0-9][A-Za-z0-9_-]{1,119}$/.test(trackId)) throw new Error('invalid --track');
const uid = `pdf-smoke-${Date.now()}`;

async function callable(name, idToken, data) {
  const response = await fetch(`https://us-central1-${firebaseConfig.projectId}.cloudfunctions.net/${name}`, { method: 'POST', headers: { Authorization: `Bearer ${idToken}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ data }) });
  const payload = await response.json();
  if (!response.ok || payload.error) throw new Error(`${name}: ${JSON.stringify(payload.error ?? payload)}`);
  return payload.result;
}
async function signIn(customToken) {
  const response = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=${firebaseConfig.apiKey}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: customToken, returnSecureToken: true }) });
  if (!response.ok) throw new Error(`custom-token-sign-in: ${await response.text()}`);
  return response.json();
}
async function refresh(refreshToken) {
  const response = await fetch(`https://securetoken.googleapis.com/v1/token?key=${firebaseConfig.apiKey}`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: refreshToken }) });
  if (!response.ok) throw new Error(`token-refresh: ${await response.text()}`);
  return response.json();
}

try {
  await auth.createUser({ uid });
  await db.collection('candidates').doc(uid).set({ phone: '00000000', sessionGeneration: 0, smokeTest: true });
  await db.collection('candidates').doc(uid).collection('activations').doc(trackId).set({ trackId, status: 'active', accessWindowEnd: new Date(Date.now() + 24 * 60 * 60 * 1000) });
  const session = await signIn(await auth.createCustomToken(uid));
  await callable('claimCandidateSession', session.idToken, { deviceId: `smoke-${uid}`, deviceLabel: 'Production PDF smoke test' });
  const refreshed = await refresh(session.refreshToken);
  const first = await callable('createRevisionPdf', refreshed.id_token, { trackId });
  const download = await fetch(first.downloadUrl);
  const bytes = Buffer.from(await download.arrayBuffer());
  if (!download.ok || bytes.subarray(0, 4).toString() !== '%PDF') throw new Error('downloaded artifact is not a valid PDF');
  const second = await callable('createRevisionPdf', refreshed.id_token, { trackId });
  if (first.cached !== false || second.cached !== true) throw new Error('cache contract failed');
  console.log(JSON.stringify({ ok: true, bytes: bytes.length, firstCached: first.cached, secondCached: second.cached }, null, 2));
} finally {
  const [files] = await bucket.getFiles({ prefix: `revision-pdfs/${uid}/` }).catch(() => [[]]);
  await Promise.all(files.map((file) => file.delete({ ignoreNotFound: true }).catch(() => undefined)));
  const artifacts = await db.collection('revisionPdfArtifacts').where('uid', '==', uid).get().catch(() => null);
  if (artifacts) await Promise.all(artifacts.docs.map((doc) => doc.ref.delete()));
  await db.collection('candidates').doc(uid).collection('activations').doc(trackId).delete().catch(() => undefined);
  await db.collection('candidates').doc(uid).delete().catch(() => undefined);
  await auth.deleteUser(uid).catch(() => undefined);
  await deleteApp(app);
  if (temporaryCredentialPath) try { unlinkSync(temporaryCredentialPath); } catch { /* already removed */ }
}
