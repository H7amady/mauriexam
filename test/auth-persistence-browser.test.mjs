import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { initializeApp, deleteApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { buildAliasEmail } from '../candidate-app/public/alias.js';

test('real Firebase SDK restores same browser profile, respects logout and warns on storage denial', {timeout:240000}, async t => {
  process.env.FIREBASE_AUTH_EMULATOR_HOST ||= '127.0.0.1:9099';
  assert.match(process.env.FIREBASE_AUTH_EMULATOR_HOST,/^(127\.0\.0\.1|localhost):\d+$/);
  const admin=initializeApp({projectId:'demo-mauriexam'},`auth-persistence-${Date.now()}`);
  const adminAuth=getAuth(admin), adminDb=getFirestore(admin), phone='43049876', password='Test-only-password-987!';
  const email=buildAliasEmail(phone);
  const account=await adminAuth.createUser({email,password});
  await adminDb.collection('candidates').doc(account.uid).set({phone,sessionGeneration:0});
  let playwright;try{playwright=await import('playwright');}catch{playwright=await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE || 'C:/Users/medva/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs'));}
  const server=createServer(async(req,res)=>{
    const file=new URL(req.url,'http://localhost').pathname.slice(1)||'index.html';
    if(file.includes('..')){res.writeHead(403).end();return;}
    try{
      let bytes=await readFile(new URL(`../candidate-app/public/${file}`,import.meta.url));
      // Only project/key change for demo isolation; production imports and SDK remain real.
      if(file==='firebase-config.js') bytes=bytes.toString().replace("projectId: 'mauriexam'","projectId: 'demo-mauriexam'").replace(/apiKey: '[^']+'/,"apiKey: 'demo-api-key'");
      res.setHeader('Content-Type',file.endsWith('.js')?'text/javascript':file.endsWith('.html')?'text/html':file.endsWith('.xml')?'application/xml':file.endsWith('.txt')?'text/plain':'image/png');
      res.setHeader('Cache-Control','no-store');res.end(bytes);
    }catch{res.writeHead(404).end();}
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const origin=`http://127.0.0.1:${server.address().port}`;
  const profile=await mkdtemp(join(tmpdir(),'mauriexam-auth-profile-'));
  let browser;
  t.after(async()=>{await browser?.close();await new Promise(resolve=>server.close(resolve));await adminAuth.deleteUser(account.uid);await deleteApp(admin);});
  const launch=async(dir=profile)=>{
    browser=await playwright.chromium.launchPersistentContext(dir,{channel:process.env.OFFLINE_BROWSER_CHANNEL||'msedge',headless:true,ignoreHTTPSErrors:true,args:['--ignore-certificate-errors']});
    const page=browser.pages()[0]||await browser.newPage();
    page.setDefaultTimeout(20000);
    await page.goto(origin);await page.evaluate(async()=>{const {auth}=await import('./firebase-config.js');await auth.authStateReady();});return page;
  };
  const uid=page=>page.evaluate(async()=>{const {auth}=await import('./firebase-config.js');await auth.authStateReady();return auth.currentUser?.uid||null;});
  let page=await launch();
  await page.locator('#signin-phone').fill(phone);await page.locator('#signin-password').fill(password);
  await page.locator('#signin-form button[type=submit]').click();
  await page.waitForFunction(async()=>{const {auth}=await import('./firebase-config.js');return !!auth.currentUser&&!auth.currentUser.isAnonymous;});
  assert.equal(await uid(page),account.uid);await page.locator('#status-section').waitFor({state:'visible'});
  assert.deepEqual(await page.evaluate(async()=>{const {auth}=await import('./firebase-config.js');const token=await auth.currentUser.getIdTokenResult();return {candidateSession:token.claims.candidateSession,generation:token.claims.sessionGeneration};}),{candidateSession:true,generation:1});
  assert.equal(await page.locator('#signin-password').inputValue(),'');
  await browser.close();browser=null;
  page=await launch();assert.equal(await uid(page),account.uid);await page.locator('#status-section').waitFor({state:'visible'});
  assert.equal((await adminDb.collection('candidates').doc(account.uid).get()).data().sessionGeneration,1);
  assert.equal(await page.locator('#signin-password').inputValue(),'');
  await page.locator('#sign-out-button').click();await page.locator('#signin-section').waitFor({state:'visible'});
  await browser.close();browser=null;
  page=await launch();assert.equal(await uid(page),null);
  const anonymous=await page.evaluate(async()=>{const {auth}=await import('./firebase-config.js');const {signInAnonymously}=await import('firebase/auth');return (await signInAnonymously(auth)).user.uid;});
  await browser.close();browser=null;
  page=await launch();assert.equal(await uid(page),anonymous);
  await browser.close();browser=null;
  const fresh=await mkdtemp(join(tmpdir(),'mauriexam-auth-fresh-'));
  page=await launch(fresh);assert.equal(await uid(page),null);
  await browser.close();browser=null;
  browser=await playwright.chromium.launchPersistentContext(await mkdtemp(join(tmpdir(),'mauriexam-auth-blocked-')),{channel:process.env.OFFLINE_BROWSER_CHANNEL||'msedge',headless:true,ignoreHTTPSErrors:true,args:['--ignore-certificate-errors']});
  await browser.addInitScript(()=>{for(const name of ['localStorage','sessionStorage','indexedDB'])Object.defineProperty(window,name,{configurable:true,get(){throw new DOMException('Storage denied','SecurityError');}});});
  page=browser.pages()[0];await page.goto(origin);
  await page.getByText('قد تحتاج لتسجيل الدخول من جديد', {exact:false}).first().waitFor({state:'visible'});
  await page.locator('#signin-phone').fill(phone);await page.locator('#signin-password').fill(password);await page.locator('#signin-form button[type=submit]').click();
  try { await page.locator('#status-section').waitFor({state:'visible',timeout:15000}); }
  catch {
    const state=await page.evaluate(()=>({error:document.querySelector('#signin-error')?.textContent,auth:document.querySelector('#signin-section')?.hidden,status:document.querySelector('#status-section')?.hidden}));
    throw new Error(`blocked-storage login state: ${JSON.stringify(state)}`);
  }
  assert.equal(await uid(page),account.uid);
  await browser.close();browser=null;
  browser=await playwright.chromium.launch({channel:process.env.OFFLINE_BROWSER_CHANNEL||'msedge',headless:true});
  const noJS=await browser.newContext({javaScriptEnabled:false,viewport:{width:390,height:844}});page=await noJS.newPage();await page.goto(origin);
  assert.equal(await page.locator('h1').count(),0);assert.equal(await page.locator('#loading-screen').isVisible(),false);
  assert.equal(await page.locator('#how-it-works').count(),0);
  assert.equal(await page.locator('#signin-phone').isDisabled(),true);
  assert.equal(await page.locator('#signin-password').isDisabled(),true);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  const slow = await browser.newContext({viewport:{width:390,height:844},ignoreHTTPSErrors:true,serviceWorkers:'block'});
  await slow.route('**/status.js', async route => {
    const response = await route.fetch();
    const body = (await response.text()).replace(
      'onAuthStateChanged(auth, user => { void refreshStatusAfterSession(user); });',
      'onAuthStateChanged(auth, user => setTimeout(() => { void refreshStatusAfterSession(user); }, 8500));',
    );
    await route.fulfill({response,body});
  });
  const slowPage = await slow.newPage(); await slowPage.goto(origin);
  await slowPage.getByText('ما زلنا نتحقق من جلسة الدخول.',{exact:false}).waitFor({state:'visible'});
  assert.equal(await slowPage.locator('#signin-section').isVisible(),false);
  assert.equal(await slowPage.locator('#how-it-works').count(),0);
  assert.equal(await slowPage.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await slowPage.locator('#signin-section').waitFor({state:'visible'});
  const failed = await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'});
  await failed.route('**/status.js',route=>route.abort());
  const failedPage=await failed.newPage(); await failedPage.goto(origin);
  assert.equal(await failedPage.locator('#loading-screen').isVisible(),true);
  assert.equal(await failedPage.locator('#loading-screen').evaluate(el=>getComputedStyle(el).position),'fixed');
  await failedPage.locator('#loading-recovery button').waitFor({state:'visible',timeout:25000});
  assert.equal(await failedPage.locator('#signin-password').isDisabled(),true);
  assert.equal(await failedPage.locator('#signin-section').isVisible(),false);
  await failedPage.locator('#loading-recovery button').click();
  await failedPage.waitForLoadState('load');
  await failedPage.locator('#loading-screen img').waitFor({state:'visible'});
  await adminAuth.deleteUser(anonymous);
  t.diagnostic('Same-profile full close/relaunch, explicit logout, anonymous UID retention, fresh-profile isolation, real memory fallback, and JS-disabled mobile content passed. Test profiles are isolated temporary directories.');
});
