import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

// SDK boundary only: actual page markup (except import-map destinations),
// exam/trial/core/session/controller and results/status modules run unchanged.
const fixtureSDK = `
const listeners = new Set();
function inflateUser(user) {
  if(!user) return null;
  return {...user, getIdTokenResult: async () => ({claims:user.isAnonymous
    ? {firebase:{sign_in_provider:'anonymous'}}
    : {candidateSession:true,sessionGeneration:1}})};
}
const auth = { currentUser: inflateUser(JSON.parse(localStorage.getItem('fixture-user') || 'null')), authStateReady: async () => {} };
function setUser(user) { auth.currentUser = inflateUser(user); localStorage.setItem('fixture-user', JSON.stringify(user)); for(const fn of listeners) fn(auth.currentUser); }
window.addEventListener('storage', e => { if(e.key === 'fixture-user') { auth.currentUser = inflateUser(JSON.parse(e.newValue)); for(const fn of listeners) fn(auth.currentUser); } });
async function rpc(op, payload) {
  const persistedUser = JSON.parse(localStorage.getItem('fixture-user') || 'null');
  const response = await fetch('/fixture-rpc', { method:'POST', body:JSON.stringify({op,payload,uid:persistedUser?.uid}) });
  const result = await response.json(); if(!response.ok) throw Object.assign(new Error(result.code), {code:result.code}); return result;
}
export const initializeApp = () => ({}), getAuth = () => auth, getFirestore = () => ({}), getFunctions = () => ({});
export const connectAuthEmulator = () => {}, connectFirestoreEmulator = () => {}, connectFunctionsEmulator = () => {};
export function onAuthStateChanged(_, fn) { listeners.add(fn); queueMicrotask(() => fn(auth.currentUser)); return () => listeners.delete(fn); }
export async function signOut() { setUser(null); }
export async function signInAnonymously() { setUser({uid:'anonymous',isAnonymous:true}); }
export async function signInWithEmailAndPassword() { setUser({uid:'owner',isAnonymous:false}); }
export async function signInWithCustomToken() { return {user:auth.currentUser}; }
export const inMemoryPersistence = {};
export async function setPersistence() {}
export const doc = (_, ...parts) => ({path:parts.join('/')}), collection = doc;
export const where = (...args) => args, orderBy = (...args) => args, query = (ref,...filters) => ({...ref,filters});
function snapshot(path, value) {
  if(value && typeof value.startedAt === 'number') { const n=value.startedAt; value.startedAt={toMillis:()=>n,toDate:()=>new Date(n)}; }
  return {id:path.split('/').pop(),exists:()=>!!value,data:()=>value,metadata:{hasPendingWrites:false}};
}
export async function getDoc(ref) { return snapshot(ref.path, await rpc('read',ref.path)); }
export async function getDocs(ref) { const rows=await rpc('query',ref); const docs=rows.map(row=>snapshot(row.path,row.data)); return {docs,empty:!docs.length,forEach:fn=>docs.forEach(fn)}; }
export const getDocsFromServer = getDocs;
export function onSnapshot(ref, fn, error) { let active=true; getDocs(ref).then(s=>{if(active)fn(s)},e=>{if(active)error(e)}); return ()=>{active=false}; }
export const serverTimestamp = () => ({serverTimestamp:true});
export async function updateDoc(ref, data) { await rpc('write',[{path:ref.path,data}]); }
export async function setDoc(ref, data) { await rpc('write',[{path:ref.path,data}]); }
export const increment = value => ({increment:value});
export async function runTransaction(_, fn) { const updates=[]; const value=await fn({get:getDoc,update:(ref,data)=>updates.push({path:ref.path,data}),set:(ref,data)=>updates.push({path:ref.path,data})}); if(updates.length) await rpc('write',updates); return value; }
export const httpsCallable = (_, name) => async params => {
  if(name === 'checkCandidateSession') return {data:{state:'current'}};
  if(name === 'claimCandidateSession') return {data:{customToken:'fixture-token',generation:1}};
  return {data:await rpc('trial',params)};
};
`;

test('actual exam and trial pages reconnect, confirm results and retain trial auth until expiry sync', { timeout: 180000 }, async t => {
  let playwright;
  try { playwright = await import('playwright'); }
  catch { playwright = await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE || 'C:/Users/medva/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')); }
  const question = { questionId:'q', question:{ar:'سؤال اختبار'}, weight:1.2, correctAnswers:['e'],
    options:['a','b','c','d','e'].map(optionId=>({optionId,text:{ar:optionId}})) };
  const docs = new Map([
    ['tracks/track',{name:{ar:'مسار اختبار'},published:true,questionCount:60,categoryQuotas:{category:1}}],
    ['candidates/owner/activations/track',{status:'active',inProgressAttemptId:'paid',attemptCreditsRemaining:1}],
    ['attempts/paid',{candidateUid:'owner',trackId:'track',status:'in_progress',startedAt:Date.now(),timeLimitMinutes:120,questions:[question],answers:{}}],
  ]);
  let gate = null, releaseGate, completionRequested = false, readError = null, queries = 0;
  const holdCompletion = () => { completionRequested = false; gate = new Promise(resolve => { releaseGate = resolve; }); };
  const server = createServer(async (req,res) => {
    if(req.url === '/fixture-rpc') {
      let body=''; for await(const chunk of req) body += chunk;
      const {op,payload,uid} = JSON.parse(body);
      const reply = (value,status=200) => { res.writeHead(status,{'Content-Type':'application/json'}).end(JSON.stringify(value)); };
      if(op === 'read') {
        if(payload.startsWith('attempts/') && readError) return reply({code:readError},503);
        const value=docs.get(payload);
        if(value?.candidateUid && value.candidateUid !== uid) return reply({code:'permission-denied'},403);
        return reply(value || null);
      }
      if(op === 'query') {
        queries++;
        return reply([...docs].filter(([path]) => path.startsWith(payload.path + '/') && path.split('/').length === payload.path.split('/').length+1)
          .filter(([,data]) => (payload.filters || []).every(([key,op,value]) => op !== '==' || data[key] === value))
          .map(([path,data])=>({path,data})));
      }
      if(op === 'trial') {
        const id='trial';
        if(!docs.has('attempts/trial')) docs.set('attempts/trial',{candidateUid:uid,trackId:'track',isTrial:true,status:'in_progress',startedAt:Date.now(),timeLimitMinutes:0.15,questions:[question],answers:{}});
        return reply({attemptId:id});
      }
      if(op === 'write') {
        if(payload.some(update=>update.data.status === 'completed')) { completionRequested=true; if(gate) await gate; }
        for(const {path,data} of payload) docs.set(path,{...docs.get(path),...data});
        return reply({ok:true});
      }
      return reply({code:'unknown'},400);
    }
    const file=new URL(req.url,'http://localhost').pathname.slice(1)||'index.html';
    try {
      let content=file === 'fixture-sdk.js' ? fixtureSDK : await readFile(new URL('../candidate-app/public/'+file,import.meta.url));
      if(file.endsWith('.html')) content=content.toString().replaceAll(/https:\/\/www.gstatic.com\/firebasejs\/10.14.1\/firebase-(app|auth|firestore|functions).js/g,'./fixture-sdk.js');
      // The mock SDK must be available on disconnected reload too. The
      // separate worker test above verifies the production CDN allowlist.
      if(file === 'sw.js') content=content.toString().replace("const LOCAL = [", "const LOCAL = ['fixture-sdk.js',").replace('...CDN.slice(0, 3)','...[]');
      res.writeHead(200,{'Content-Type':file.endsWith('.js')?'text/javascript':file.endsWith('.html')?'text/html':'image/png','Cache-Control':'no-store'}).end(content);
    } catch { res.writeHead(404).end(); }
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const origin='http://127.0.0.1:'+server.address().port;
  const browser=await playwright.chromium.launch({channel:process.env.OFFLINE_BROWSER_CHANNEL || 'msedge',headless:true,args:['--ignore-certificate-errors']});
  t.after(async()=>{releaseGate?.();await browser.close();await new Promise(resolve=>server.close(resolve));});
  const context=await browser.newContext({ignoreHTTPSErrors:true});
  await context.addInitScript(() => {
    const add = window.addEventListener.bind(window);
    const remove = window.removeEventListener.bind(window);
    window.__beforeUnloadListeners = new Set();
    window.addEventListener = (type, listener, options) => {
      if (type === 'beforeunload') window.__beforeUnloadListeners.add(listener);
      return add(type, listener, options);
    };
    window.removeEventListener = (type, listener, options) => {
      if (type === 'beforeunload') window.__beforeUnloadListeners.delete(listener);
      return remove(type, listener, options);
    };
  });
  await context.addInitScript(()=>{if(!localStorage.getItem('fixture-initialized')) {localStorage.setItem('fixture-user',JSON.stringify({uid:'owner',isAnonymous:false}));localStorage.setItem('fixture-initialized','true');}});
  const page=await context.newPage();
  const dialogTypes=[]; page.on('dialog',d=>{dialogTypes.push(`${d.type()}:${page.url()}`);d.accept();});
  await page.goto(origin+'/exam.html?track=track');
  await page.locator('#questions input').first().waitFor();
  // On-device durability now turns on by itself — there's no consent button
  // left to click.
  await page.waitForFunction(()=>document.documentElement.dataset.offlineReady === 'true');
  await page.evaluate(()=>{window.originalInput=document.querySelector('#questions input');originalInput.focus();});
  await page.keyboard.press('Space');
  await page.waitForFunction(async()=>{const {attemptStorage}=await import('./attempt-storage.js');return !!(await attemptStorage.list('owner'))[0]?.data.answers?.q;});
  assert.equal(await page.evaluate(()=>document.activeElement === originalInput && originalInput.isConnected),true);
  await context.setOffline(true);
  await page.locator('#questions input[value="e"]').check();
  await page.locator('#questions input[value="a"]').uncheck();
  await page.waitForFunction(async()=>{const {attemptStorage}=await import('./attempt-storage.js');return (await attemptStorage.list('owner'))[0]?.data.answers.q?.join() === 'e';});
  const deadline=await page.evaluate(async()=>{const {attemptStorage}=await import('./attempt-storage.js');return (await attemptStorage.list('owner'))[0].deadline;});
  await page.reload(); await page.locator('#questions input[value="e"]').waitFor();
  assert.equal(await page.locator('#questions input[value="e"]').isChecked(),true);
  assert.equal(await page.evaluate(async()=>{const {attemptStorage}=await import('./attempt-storage.js');return (await attemptStorage.list('owner'))[0].deadline;}),deadline);
  await page.locator('#submit-button').click(); await page.locator('#submit-button').click();
  holdCompletion(); await context.setOffline(false);
  // Edge can retain navigator.onLine=true on SW-served disconnected
  // navigations. Deliver the browser connectivity event explicitly; never
  // call the controller/session synchronization API from this test.
  await page.evaluate(()=>window.dispatchEvent(new Event('online')));
  await page.waitForFunction(()=>document.querySelector('#questions input')?.disabled);
  await new Promise(async resolve=>{while(!completionRequested) await new Promise(r=>setTimeout(r,20));resolve();});
  assert.match(page.url(),/exam.html/); assert.equal(docs.get('attempts/paid').status,'in_progress');
  dialogTypes.length = 0;
  const listenersBeforeCompletion = await page.evaluate(() => window.__beforeUnloadListeners.size);
  releaseGate(); gate=null;
  await page.waitForURL('**/results.html?attempt=paid'); await page.locator('.final-grade').waitFor();
  // Regression check (operator report, 2026-09-15): a candidate who just
  // finished must never see the browser's native "leave this page?" prompt
  // on the redirect to results.html — openAttemptSession's own beforeunload
  // guard has to be torn down before exam.js's onCompleted navigates away.
  assert.ok(!dialogTypes.some(item => item.startsWith('beforeunload:')), `no beforeunload prompt should fire on the completion redirect (listeners=${listenersBeforeCompletion}): ${dialogTypes.join(', ')}`);
  assert.deepEqual(docs.get('attempts/paid').answers.q,['e']);
  await page.waitForFunction(async()=>{const {attemptStorage}=await import('./attempt-storage.js');return (await attemptStorage.list('owner'))[0]?.resultsLoaded;});
  readError='unavailable'; await page.reload(); await page.locator('.final-grade').waitFor();
  readError='permission-denied'; await page.reload(); await page.locator('#load-error:not([hidden])').waitFor();
  assert.equal(await page.locator('.final-grade').count(),0); readError=null;
  // One malformed record does not suppress a valid owner-bound result.
  await page.evaluate(async()=>{await new Promise((resolve,reject)=>{const r=indexedDB.open('mauriexam-private-v1',1);r.onsuccess=()=>{const tx=r.result.transaction('attempts','readwrite');tx.objectStore('attempts').put({key:'broken',uid:'owner',version:1});tx.oncomplete=resolve;tx.onerror=reject;};});});
  assert.equal(await page.evaluate(async()=>{const {attemptStorage}=await import('./attempt-storage.js');return (await attemptStorage.list('owner')).length;}),1);
  await context.setOffline(true); await page.goto(origin+'/index.html');
  await page.locator('#status-section:not([hidden])').waitFor().catch(async error => {
    throw new Error(`${error.message}; auth=${await page.evaluate(() => ({uid: window.localStorage.getItem('fixture-user'), body: document.body.innerText}))}`);
  });
  const previousQueries=queries; await context.setOffline(false);
  await page.evaluate(()=>window.dispatchEvent(new Event('online')));
  await page.waitForFunction(()=>document.querySelector('.status-card') !== null, null, {timeout:5000}).catch(async error => {
    throw new Error(`${error.message}; queries=${queries}; UI=${await page.locator('body').innerText()}`);
  });
  assert.ok(queries > previousQueries);

  docs.set('attempts/conflict',{...docs.get('attempts/paid'),status:'in_progress',answers:{},startedAt:Date.now()});
  docs.set('candidates/owner/activations/track',{status:'active',inProgressAttemptId:'conflict',attemptCreditsRemaining:1});
  await page.goto(origin+'/exam.html?track=track');
  await page.locator('#questions input').first().waitFor();
  await context.setOffline(true); await page.locator('#questions input[value="e"]').check();
  await page.waitForFunction(async()=>{const {attemptStorage}=await import('./attempt-storage.js');return (await attemptStorage.list('owner')).find(s=>s.attemptId==='conflict')?.dirty;});
  docs.get('attempts/conflict').answers={q:['b']};
  await context.setOffline(false); await page.evaluate(()=>window.dispatchEvent(new Event('online')));
  // No recovery button anymore: a remote conflict just locks the attempt and
  // explains itself in the ordinary error banner, keeping the candidate's
  // own answers exactly as they were.
  await page.locator('#load-error:not([hidden])').waitFor();
  assert.match(await page.locator('#load-error').textContent(),/تعارض/);
  await page.waitForFunction(()=>document.querySelector('#questions input')?.disabled);
  assert.equal(await page.locator('#questions input[value="e"]').isChecked(),true);

  const trialContext=await browser.newContext({ignoreHTTPSErrors:true});
  const trial=await trialContext.newPage(); trial.on('dialog',d=>d.accept());
  await trial.goto(origin+'/trial.html?track=track'); await trial.locator('#questions input').first().waitFor();
  await trialContext.setOffline(true); await trial.locator('#questions input[value="e"]').check();
  await trial.locator('#lock-screen:not([hidden])').waitFor({timeout:20000});
  assert.equal(await trial.evaluate(async()=>{const {auth}=await import('./firebase-config.js');return auth.currentUser?.uid;}),'anonymous');
  assert.equal(await trial.locator('#questions input:enabled').count(),0);
  assert.equal(await trial.locator('.final-grade').count(),0);
  holdCompletion(); await trialContext.setOffline(false);
  await trial.evaluate(()=>window.dispatchEvent(new Event('online')));
  await new Promise(async resolve=>{while(!completionRequested) await new Promise(r=>setTimeout(r,20));resolve();});
  assert.equal(await trial.evaluate(async()=>{const {auth}=await import('./firebase-config.js');return auth.currentUser?.uid;}),'anonymous');
  // The real results page refuses trial corrections even for its owner.
  const corrections=await trialContext.newPage(); await corrections.goto(origin+'/results.html?attempt=trial');
  await corrections.locator('#load-error:not([hidden])').waitFor();
  assert.match(await corrections.locator('#load-error').textContent(),/التصحيح غير متاح/);
  assert.equal(await corrections.locator('.final-grade').count(),0);
  releaseGate(); gate=null;
  await trial.waitForFunction(async()=>{const {auth}=await import('./firebase-config.js');return auth.currentUser === null;});
  assert.equal(docs.get('attempts/trial').status,'completed');
  assert.equal(await trial.locator('#lock-screen').isVisible(),true);
  await trial.setViewportSize({width:360,height:480});
  const lockCard=trial.locator('.lock-card');
  assert.equal(await lockCard.evaluate(el=>el.scrollHeight>el.clientHeight),true);
  assert.equal(await lockCard.evaluate(el=>getComputedStyle(el).overflowY),'auto');
  const homeLink=trial.locator('#lock-screen .home-link');
  await homeLink.scrollIntoViewIfNeeded();
  const homeBox=await homeLink.boundingBox();
  assert.ok(homeBox.y>=0 && homeBox.y+homeBox.height<=480);
  await homeLink.click();
  await trial.waitForURL('**/index.html');
  t.diagnostic('Executed actual exam/trial/result/status HTML and production modules; only Firebase SDK transport/callable mocked. Reconnection events alone flushed both submissions.');
});

// Local-only fixture: real service worker, IndexedDB and production sync
// modules; the remote attempt transport is deterministic HTTP, not Firebase.
const html = `<!doctype html><html lang="ar" dir="rtl"><main><div id="state"></div></main><script type="module">
import { attemptStorage, snapshotOf } from './attempt-storage.js';
import { createAttemptSync } from './attempt-sync.js';
await attemptStorage.setOwner('owner');
let snapshot = (await attemptStorage.list('owner'))[0];
if (!snapshot) snapshot = snapshotOf('owner','attempt', { candidateUid:'owner', trackId:'track', status:'in_progress', startedAt:1700000000000, timeLimitMinutes:99999999, answers:{}, questions:[{questionId:'q',options:['a','b','c','d','e'].map(optionId=>({optionId}))}] });
window.storage = attemptStorage;
window.controller = createAttemptSync({snapshot, storage:attemptStorage, trusted:await attemptStorage.isTrusted('owner'),
commit: async s => { const response = await fetch('/fixture-api',{method:'POST',body:JSON.stringify(s)}); if(!response.ok) throw Error('transport'); return response.json(); },
onState: s => { document.getElementById('state').textContent = JSON.stringify(s.snapshot); }});
window.ready = true;
await navigator.serviceWorker.register('./sw.js');
await navigator.serviceWorker.ready;
window.shellReady = true;
</script></html>`;

test('real browser offline reload, reconnect, ownership, storage CAS and safe worker update', { timeout: 180000 }, async t => {
  let playwright;
  try { playwright = await import('playwright'); }
  catch { playwright = await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE || 'C:/Users/medva/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')); }
  let latest, release = '1', failInstall = false;
  const server = createServer(async (req, res) => {
    if (req.url === '/fixture-api') {
      let body = ''; for await (const chunk of req) body += chunk;
      const s = JSON.parse(body); latest = { ...s.data, status: s.pending ? 'completed' : s.data.status };
      res.setHeader('Content-Type','application/json'); res.end(JSON.stringify(latest)); return;
    }
    const file = new URL(req.url, 'http://localhost').pathname.slice(1) || 'index.html';
    if (file.includes('..')) { res.writeHead(403).end(); return; }
    try {
      let content = file === 'exam.html' ? html : await readFile(new URL(`../candidate-app/public/${file}`, import.meta.url));
      if (file === 'sw.js') content = content.toString().replace(/candidate-shell-\d{8}-\d+/, `candidate-shell-fixture-${release}`);
      if (failInstall && file === 'alias.js') { res.writeHead(503).end(); return; }
      res.setHeader('Content-Type', file.endsWith('.js') ? 'text/javascript' : file.endsWith('.html') ? 'text/html' : 'image/png');
      res.setHeader('Cache-Control','no-store'); res.end(content);
    } catch { res.writeHead(404).end(); }
  });
  await new Promise(resolve => server.listen(0,'127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const browser = await playwright.chromium.launch({ channel: process.env.OFFLINE_BROWSER_CHANNEL || 'msedge', headless: true, args: ['--ignore-certificate-errors'] });
  t.after(async () => { await browser.close(); await new Promise(resolve => server.close(resolve)); });
  const context = await browser.newContext({ ignoreHTTPSErrors: true });
  const benchmark = await browser.newContext({ ignoreHTTPSErrors: true });
  const benchPage = await benchmark.newPage();
  const cdp = await benchmark.newCDPSession(benchPage);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: 100000, uploadThroughput: 50000 });
  const measure = () => benchPage.evaluate(() => {
    const entries = [performance.getEntriesByType('navigation')[0], ...performance.getEntriesByType('resource')];
    return { requests: entries.length, transferredBytes: entries.reduce((n,e) => n + e.transferSize, 0), encodedBodyBytes: entries.reduce((n,e) => n + e.encodedBodySize, 0), loadMs: Math.round(entries[0].loadEventEnd), sources: entries.map(e => ({ name: e.name, transfer: e.transferSize })) };
  });
  await benchPage.goto(`${origin}/index.html`);
  const cold = await measure();
  await benchPage.waitForFunction(() => document.documentElement.dataset.offlineReady === 'true', { timeout: 90000 });
  await benchPage.reload();
  const warm = await measure();
  assert.equal(warm.transferredBytes, 0);
  await benchmark.setOffline(true);
  await benchPage.reload();
  assert.equal(await benchPage.evaluate(async () => {
    const { auth } = await import('./firebase-config.js'); await auth.authStateReady(); return !!auth;
  }), true);
  t.diagnostic(`Actual index.html shell benchmark at 150 ms / 100000 B/s: ${JSON.stringify({ cold, warm })}`);
  await benchmark.close();
  const page = await context.newPage();
  await page.goto(`${origin}/exam.html?track=track`);
  await page.waitForFunction(() => window.shellReady, { timeout: 90000 });
  await page.evaluate(() => controller.enableStorage());
  const deadline = await page.evaluate(() => controller.snapshot.deadline);
  await page.reload(); await page.waitForFunction(() => window.ready);
  await context.setOffline(true);
  await page.evaluate(async () => {
    await controller.edit('q',['a']); await controller.edit('q',['a','e']); await controller.edit('q',['e']);
  });
  await page.reload(); await page.waitForFunction(() => window.ready);
  assert.deepEqual(await page.evaluate(() => controller.snapshot.data.answers.q), ['e']);
  assert.equal(await page.evaluate(() => controller.snapshot.deadline), deadline);
  await page.evaluate(() => controller.submit().catch(() => {}));
  await page.reload(); await page.waitForFunction(() => window.ready);
  assert.equal(await page.evaluate(() => controller.snapshot.pending), true);
  await context.setOffline(false);
  await page.evaluate(() => controller.sync());
  assert.equal(latest.status, 'completed'); assert.deepEqual(latest.answers.q, ['e']);
  const cachedURLs = await page.evaluate(async () => (await Promise.all((await caches.keys()).map(async key => (await (await caches.open(key)).keys()).map(r => r.url)))).flat());
  assert.equal(cachedURLs.some(url => url.includes('fixture-api')), false);
  assert.equal(cachedURLs.filter(url => url.startsWith('https://www.gstatic.com/')).length, 3);
  const other = await context.newPage(); await other.goto(`${origin}/exam.html`); await other.waitForFunction(() => window.ready);
  await page.evaluate(() => storage.setOwner('other'));
  assert.deepEqual(await other.evaluate(() => storage.list('owner')), []);
  await assert.rejects(() => other.evaluate(() => controller.enableStorage()));
  // Access-denied IndexedDB does not break module evaluation.
  const denied = await browser.newContext();
  await denied.addInitScript(() => Object.defineProperty(window, 'indexedDB', { get() { throw new DOMException('denied', 'SecurityError'); } }));
  const deniedPage = await denied.newPage(); await deniedPage.goto(`${origin}/results.html`);
  assert.equal(await deniedPage.evaluate(async () => {
    const { createAttemptStorage } = await import('./attempt-storage.js');
    try { await createAttemptStorage().setOwner('owner'); return false; } catch { return true; }
  }), true);
  await denied.close();
  // A prepared update waits; it cannot take over an open attempt.
  release = '2';
  await page.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration(); await r.update(); });
  await page.waitForFunction(async () => !!(await navigator.serviceWorker.getRegistration()).waiting);
  assert.equal(await page.evaluate(() => navigator.serviceWorker.controller.state), 'activated');
  // A failed newer release leaves the active cached release usable.
  release = '3'; failInstall = true;
  await page.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration(); await r.update(); });
  await context.setOffline(true); await page.reload(); await page.waitForFunction(() => window.ready);
  assert.equal(await page.evaluate(() => !!navigator.serviceWorker.controller), true);
  t.diagnostic(`Actual worker cached ${cachedURLs.length} allowlisted requests; offline reload and pending submit reconnect passed in Edge.`);
});
