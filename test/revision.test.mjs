// Verification for spec-track-revision-sheets.md: revision-core.js's pure
// validator (no emulator needed) plus the firestore.rules gate on
// trackRevisionSheets/{trackId} — the security boundary the whole feature's
// "gated behind activation" requirement (operator renegotiation, 2026-09-20)
// actually rests on.
//
// Requires `npm run emulators` (Auth + Firestore) to already be running for
// the rules-gating describe block; the validator block has no emulator
// dependency at all.

import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

import { validateRevisionSheet } from '../candidate-app/public/revision-core.js';

describe('revision-core.js validateRevisionSheet (pure, no emulator)', () => {
  const validSheet = {
    title: 'ورقة مراجعة كاتب ضبط',
    updatedLabel: '20 سبتمبر 2026',
    sections: [
      { category: 'القانون المدني', bullets: ['نقطة أولى', 'نقطة ثانية'],
        sources: [{ label: 'الجريدة الرسمية', url: 'https://example.mr/jo' }] },
      { category: 'الإجراءات', bullets: ['نقطة ثالثة'] },
    ],
  };

  it('passes a fully well-formed sheet through unchanged', () => {
    const result = validateRevisionSheet(validSheet);
    assert.deepEqual(result, {
      pdfEnabled: false,
      title: 'ورقة مراجعة كاتب ضبط',
      subtitle: '',
      updatedLabel: '20 سبتمبر 2026',
      disclaimer: '',
      howToUse: [],
      glossary: [],
      distinctionCards: [],
      writtenPrompts: [],
      interviewQuestions: [],
      sections: [
        { category: 'القانون المدني', title: '', bullets: ['نقطة أولى', 'نقطة ثانية'],
          sources: [{ label: 'الجريدة الرسمية', url: 'https://example.mr/jo' }] },
        { category: 'الإجراءات', title: '', bullets: ['نقطة ثالثة'], sources: [] },
      ],
      sources: [],
    });
  });

  it('validates the richer optional fields (subtitle, disclaimer, howToUse, glossary, distinctionCards, top-level sources, per-section title)', () => {
    const result = validateRevisionSheet({
      ...validSheet,
      subtitle: 'مراجعة مركزة',
      disclaimer: 'هذه الورقة وسيلة مراجعة وليست نصاً رسمياً.',
      howToUse: ['ابدأ بالمحور الأضعف', '', 42, 'راجع بعد كل محور'],
      glossary: [
        { term: 'الصفة', definition: 'الرابطة القانونية...' },
        { term: 'بلا تعريف' },
        { definition: 'بلا مصطلح' },
      ],
      distinctionCards: [
        { pair: 'أ / ب', rule: 'فرّق كذا', example: 'مثال' },
        { pair: 'بلا قاعدة' },
        { rule: 'بلا زوج' },
      ],
      sources: [{ label: 'إعلان المسابقة', url: 'https://example.mr/announcement' }],
      sections: [{ category: 'فئة', title: '1. عنوان القسم', bullets: ['نقطة'] }],
    });
    assert.equal(result.subtitle, 'مراجعة مركزة');
    assert.equal(result.disclaimer, 'هذه الورقة وسيلة مراجعة وليست نصاً رسمياً.');
    assert.deepEqual(result.howToUse, ['ابدأ بالمحور الأضعف', 'راجع بعد كل محور']);
    assert.deepEqual(result.glossary, [{ term: 'الصفة', definition: 'الرابطة القانونية...' }]);
    assert.deepEqual(result.distinctionCards, [{ pair: 'أ / ب', rule: 'فرّق كذا', example: 'مثال' }]);
    assert.deepEqual(result.sources, [{ label: 'إعلان المسابقة', url: 'https://example.mr/announcement' }]);
    assert.equal(result.sections[0].title, '1. عنوان القسم');
  });

  it('a distinction card with no example is kept (example is optional, unlike pair/rule)', () => {
    const result = validateRevisionSheet({
      ...validSheet,
      distinctionCards: [{ pair: 'أ / ب', rule: 'قاعدة بلا مثال' }],
    });
    assert.deepEqual(result.distinctionCards, [{ pair: 'أ / ب', rule: 'قاعدة بلا مثال', example: '' }]);
  });

  it('omitted optional fields default to empty rather than undefined', () => {
    const result = validateRevisionSheet(validSheet);
    assert.deepEqual(result.howToUse, []);
    assert.deepEqual(result.glossary, []);
    assert.deepEqual(result.distinctionCards, []);
    assert.deepEqual(result.sources, []);
    assert.equal(result.pdfEnabled, false);
    assert.equal(validateRevisionSheet({ ...validSheet, pdfEnabled: true }).pdfEnabled, true);
    assert.equal(validateRevisionSheet({ ...validSheet, pdfEnabled: 'true' }).pdfEnabled, false);
  });

  it('returns null for a missing/blank title', () => {
    assert.equal(validateRevisionSheet({ ...validSheet, title: '' }), null);
    assert.equal(validateRevisionSheet({ ...validSheet, title: '   ' }), null);
    assert.equal(validateRevisionSheet({ sections: validSheet.sections }), null);
  });

  it('returns null for non-object/absent input rather than throwing', () => {
    assert.equal(validateRevisionSheet(null), null);
    assert.equal(validateRevisionSheet(undefined), null);
    assert.equal(validateRevisionSheet('a string'), null);
  });

  it('drops a section missing a category or with no bullets, keeping the rest', () => {
    const result = validateRevisionSheet({
      title: 'عنوان',
      sections: [
        { category: '', bullets: ['x'] },
        { category: 'فئة', bullets: [] },
        { category: 'فئة صالحة', bullets: ['نقطة'] },
      ],
    });
    assert.equal(result.sections.length, 1);
    assert.equal(result.sections[0].category, 'فئة صالحة');
  });

  it('filters non-string/blank bullets out of an otherwise-valid section', () => {
    const result = validateRevisionSheet({
      title: 'عنوان',
      sections: [{ category: 'فئة', bullets: ['نقطة', '', null, 42, '  '] }],
    });
    assert.deepEqual(result.sections[0].bullets, ['نقطة']);
  });

  it('drops a source missing a label/url or using a non-http(s) scheme, keeping the section', () => {
    const result = validateRevisionSheet({
      title: 'عنوان',
      sections: [{
        category: 'فئة',
        bullets: ['نقطة'],
        sources: [
          { label: 'جيد', url: 'https://example.mr' },
          { label: '', url: 'https://example.mr' },
          { label: 'بدون رابط' },
          { label: 'خطير', url: 'javascript:alert(1)' },
        ],
      }],
    });
    assert.deepEqual(result.sections[0].sources, [{ label: 'جيد', url: 'https://example.mr' }]);
  });

  it('returns null when every section is malformed, even with a valid title', () => {
    assert.equal(validateRevisionSheet({ title: 'عنوان', sections: [{ category: '', bullets: [] }] }), null);
    assert.equal(validateRevisionSheet({ title: 'عنوان', sections: [] }), null);
    assert.equal(validateRevisionSheet({ title: 'عنوان', sections: 'not-an-array' }), null);
  });

  it('never reads or reproduces answer-key-shaped fields even if present on the input', () => {
    // Defense in depth (Boundaries: "Never expose question-bank documents,
    // correct answers, ... through this feature") — a malformed/mistaken
    // publish that includes exam-shaped fields must not have them survive
    // into what the renderer actually displays.
    const result = validateRevisionSheet({
      title: 'عنوان', correctAnswers: ['a'], questions: [{ questionId: 'q1' }],
      sections: [{ category: 'فئة', bullets: ['نقطة'], correctAnswers: ['a'] }],
    });
    assert.equal('correctAnswers' in result, false);
    assert.equal('questions' in result, false);
    assert.equal('correctAnswers' in result.sections[0], false);
  });
});

const PROJECT_ID = 'demo-mauriexam';
process.env.GCLOUD_PROJECT = PROJECT_ID;
process.env.FIRESTORE_EMULATOR_HOST = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080';
process.env.FIREBASE_AUTH_EMULATOR_HOST = process.env.FIREBASE_AUTH_EMULATOR_HOST || '127.0.0.1:9099';

const { initializeTestEnvironment, assertSucceeds, assertFails } = await import(
  '@firebase/rules-unit-testing'
);
const { doc, getDoc, setDoc } = await import('firebase/firestore');
const { initializeApp: initAdminApp, deleteApp: deleteAdminApp } = await import('firebase-admin/app');
const { getFirestore: getAdminFirestore, Timestamp } = await import('firebase-admin/firestore');

const RULES_PATH = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'firestore.rules');
const TRACK_ID = 'revision-test-track';

describe('firestore.rules: trackRevisionSheets/{trackId} is gated by active, non-expired activation', () => {
  let testEnv, adminApp, adminDb;

  before(async () => {
    await fetch(`http://127.0.0.1:9099/emulator/v1/projects/${PROJECT_ID}/accounts`, { method: 'DELETE' });
    await fetch(`http://127.0.0.1:8080/emulator/v1/projects/${PROJECT_ID}/databases/(default)/documents`, { method: 'DELETE' });

    testEnv = await initializeTestEnvironment({
      projectId: PROJECT_ID,
      firestore: { rules: readFileSync(RULES_PATH, 'utf8'), host: '127.0.0.1', port: 8080 },
    });

    adminApp = initAdminApp({ projectId: PROJECT_ID }, 'revision-test-admin');
    adminDb = getAdminFirestore(adminApp);

    await adminDb.collection('tracks').doc(TRACK_ID).set({
      name: { ar: 'مسار اختبار المراجعة', fr: 'Piste de test' },
      published: true,
      createdAt: Timestamp.now(),
    });
    await adminDb.collection('trackRevisionSheets').doc(TRACK_ID).set({
      title: 'ورقة اختبار', sections: [{ category: 'فئة', bullets: ['نقطة'] }],
    });
  });

  after(async () => {
    await testEnv.cleanup();
    await deleteAdminApp(adminApp);
  });

  async function seedActivation(uid, fields) {
    await adminDb.collection('candidates').doc(uid).set({ phone: `2222${uid}`.slice(0, 11), createdAt: Timestamp.now(), sessionGeneration: 1 });
    await adminDb.collection('candidates').doc(uid).collection('activations').doc(TRACK_ID).set({
      trackId: TRACK_ID, createdAt: Timestamp.now(), ...fields,
    });
  }

  const candidateDb = uid => testEnv.authenticatedContext(uid, {
    candidateSession: true, sessionGeneration: 1,
  }).firestore();

  it('an admin can read and write the sheet', async () => {
    const adminCtxDb = testEnv.authenticatedContext('revision-admin-1', { admin: true }).firestore();
    await assertSucceeds(getDoc(doc(adminCtxDb, 'trackRevisionSheets', TRACK_ID)));
    // A separate doc id for the write assertion — TRACK_ID's own seeded
    // content is relied on, unchanged, by the read tests below.
    await assertSucceeds(setDoc(doc(adminCtxDb, 'trackRevisionSheets', 'revision-admin-write-track'), { title: 't', sections: [] }));
  });

  it('a candidate with an active, non-expired activation can read the sheet', async () => {
    const uid = 'revision-active-candidate';
    await seedActivation(uid, { status: 'active' });
    const ctxDb = candidateDb(uid);
    const snap = await assertSucceeds(getDoc(doc(ctxDb, 'trackRevisionSheets', TRACK_ID)));
    assert.equal(snap.data().title, 'ورقة اختبار');
  });

  it('a candidate with no activation at all cannot read the sheet', async () => {
    const ctxDb = candidateDb('revision-no-activation-candidate');
    await assertFails(getDoc(doc(ctxDb, 'trackRevisionSheets', TRACK_ID)));
  });

  it('a candidate whose access window already expired cannot read the sheet', async () => {
    const uid = 'revision-expired-candidate';
    await seedActivation(uid, { status: 'active', accessWindowEnd: Timestamp.fromMillis(Date.now() - 60000) });
    const ctxDb = candidateDb(uid);
    await assertFails(getDoc(doc(ctxDb, 'trackRevisionSheets', TRACK_ID)));
  });

  it('a candidate whose activation was turned inactive cannot read the sheet', async () => {
    const uid = 'revision-inactive-candidate';
    await seedActivation(uid, { status: 'inactive' });
    const ctxDb = candidateDb(uid);
    await assertFails(getDoc(doc(ctxDb, 'trackRevisionSheets', TRACK_ID)));
  });

  it('an anonymous (free-trial) session cannot read the sheet', async () => {
    const ctxDb = testEnv.authenticatedContext('revision-anon', {
      firebase: { sign_in_provider: 'anonymous' },
    }).firestore();
    await assertFails(getDoc(doc(ctxDb, 'trackRevisionSheets', TRACK_ID)));
  });

  it('an activated (non-admin) candidate cannot write to the sheet', async () => {
    const uid = 'revision-write-denied-candidate';
    await seedActivation(uid, { status: 'active' });
    const ctxDb = candidateDb(uid);
    await assertFails(setDoc(doc(ctxDb, 'trackRevisionSheets', TRACK_ID), { title: 'forged', sections: [] }));
  });
});
