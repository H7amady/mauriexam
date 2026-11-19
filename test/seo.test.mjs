import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { canRememberLogin } from '../candidate-app/public/auth-storage.js';
const read = file => readFileSync(new URL(`../candidate-app/public/${file}`, import.meta.url), 'utf8');
test('original homepage UI retained with canonical and truthful linked website metadata', () => {
  const html = read('index.html');
  assert.equal((html.match(/<h1\b/g) || []).length, 0);
  assert.match(html, /rel="canonical" href="https:\/\/mauriexam.web.app\/"/);
  const data = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
  assert.deepEqual(data['@graph'].map(x => x['@type']), ['Organization','WebSite']);
  for (const entity of data['@graph']) assert.equal(entity.url,'https://mauriexam.web.app/');
  assert.doesNotMatch(JSON.stringify(data), /aggregateRating|review|SearchAction/);
  assert.doesNotMatch(html, /public-intro|id="how-it-works"|id="questions-about-platform"|id="account-area"/);
  assert.match(html, /id="loading-screen"[^>]*hidden/);
  assert.match(html, /id="signin-section"[^>]*hidden/);
  for (const id of ['signin-phone', 'signin-password']) assert.match(html, new RegExp(`id="${id}"[^>]*disabled`));
  assert.doesNotMatch(html, /name="robots" content="noindex/);
});
test('sitemap contains only public canonical page; crawlers can see private noindex', () => {
  const xml=read('sitemap.xml');
  assert.deepEqual([...xml.matchAll(/<loc>(.*?)<\/loc>/g)].map(x=>x[1]),['https://mauriexam.web.app/']);
  const robots=read('robots.txt');assert.match(robots,/Sitemap: https:\/\/mauriexam.web.app\/sitemap.xml/);
  assert.doesNotMatch(robots,/Disallow:\s*\S/);
  for (const page of ['exam.html','trial.html','results.html']) assert.match(read(page), /name="robots" content="noindex"/);
  const sw=read('sw.js');
  assert.match(sw,/const RELEASE = 'candidate-shell-\d{8}-[a-z0-9-]+';/);
  for (const asset of ['auth-storage.js', 'bank-coverage.js', 'track-language.js', 'track-language-core.js', 'candidate-session.js', 'candidate-session-core.js', 'session-guard.js']) {
    assert.match(sw, new RegExp(`'${asset}'`));
  }
});
test('auth capability warning handles restricted storage without handling credentials', async () => {
  const blocked={get localStorage(){throw Error('blocked');},get indexedDB(){throw Error('blocked');}};
  assert.equal(await canRememberLogin(blocked),false);
  const values=new Map();assert.equal(await canRememberLogin({localStorage:{setItem:(k,v)=>values.set(k,v),getItem:k=>values.get(k),removeItem:k=>values.delete(k)}}),true);
  assert.equal(values.size,0);
});
