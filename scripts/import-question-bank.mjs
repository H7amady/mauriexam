#!/usr/bin/env node
// Imports one or more real exam-bank JSON files (the
// "{chapters:[{title, questions:[{id,type,stem,options:{a..e},correct,n,weight}]}]}"
// shape) into a single Track's `questions` collection, merging by chapter
// title across files (e.g. a standard + a DIFFICILE bank for the same
// filière). Unlike scripts/seed-questions.mjs (original authored content
// for engine-testing), this is for real, ready exam content the operator
// supplies as files.
//
// Per ARCHITECTURE-SPINE.md AD-9 (updated): which languages are required
// for approval is a per-Track setting, not universal — pass --lang=ar for
// an Arabic-only Track (no `fr` fabricated), or omit for the default
// bilingual (ar+fr, duplicating source text into both, same convention
// scripts/seed-questions.mjs already uses) when only one source language
// exists but the Track still requires two.
//
// Run against the emulator only.
//
// Usage:
//   node scripts/import-question-bank.mjs <trackId> <trackNameAr> <jsonFile...> [--lang=ar|ar,fr] [--questionCount=N] [--timeLimitMinutes=N]

import { initializeApp } from 'firebase-admin/app';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';
import { readFileSync } from 'node:fs';
import { resolveTarget } from './lib/target-project.mjs';

const { projectId: PROJECT_ID, usingRealProject } = resolveTarget();

const args = process.argv.slice(2);
const positional = args.filter((a) => !a.startsWith('--'));
const flags = Object.fromEntries(
  args
    .filter((a) => a.startsWith('--'))
    .map((a) => a.slice(2).split('='))
);

const [trackId, trackNameAr, ...jsonFiles] = positional;
if (!trackId || !trackNameAr || jsonFiles.length === 0) {
  console.error(
    'Usage: node scripts/import-question-bank.mjs <trackId> <trackNameAr> <jsonFile...> [--lang=ar|ar,fr] [--questionCount=N] [--timeLimitMinutes=N]'
  );
  process.exit(1);
}

const requiredLanguages = (flags.lang || 'ar').split(',').map((s) => s.trim());
const questionCount = Number(flags.questionCount || 60);
const timeLimitMinutes = Number(flags.timeLimitMinutes || 120);

function bilingual(arText) {
  const doc = {};
  for (const lang of requiredLanguages) {
    // Only `ar` source text exists in these banks; if a Track requires `fr`
    // too but the source is Arabic-only, duplicate ar->fr as an explicit,
    // documented placeholder (same convention as seed-questions.mjs) rather
    // than silently leaving it blank and failing the Track's own approval
    // gate the moment it's checked.
    doc[lang] = arText;
  }
  return doc;
}

function loadChapters(file) {
  const data = JSON.parse(readFileSync(file, 'utf8'));
  return data.chapters;
}

/** Merges chapters with the same `title` across files into one question list per category. */
function mergeByCategory(files) {
  const byCategory = new Map();
  for (const file of files) {
    for (const chapter of loadChapters(file)) {
      if (!byCategory.has(chapter.title)) byCategory.set(chapter.title, []);
      byCategory.get(chapter.title).push(...chapter.questions);
    }
  }
  return byCategory;
}

/**
 * Proportional quota allocation across categories, summing to exactly
 * `total`, with every category guaranteed at least 1 slot.
 *
 * Bug found 2026-08-29 (muraqib-khazina-draft-a, after organic category
 * growth across several sessions took it to 62 categories against a fixed
 * 60-question exam): the previous version computed a plain largest-
 * remainder allocation first (summing to exactly `total`) and only *then*
 * applied `Math.max(1, quotas[i])` to guarantee a floor — but bumping an
 * under-allocated category up to 1 *after* the sum was already exactly
 * `total` pushes the real sum past `total`, silently inflating
 * `questionCount`. Nobody noticed until draws already looked wrong.
 * The fix: bake the minimum-1 guarantee into the allocation itself — give
 * every category 1 slot first, then distribute only the *remaining*
 * budget (`total - categories.length`) proportionally. That remaining
 * budget goes negative once categories.length exceeds total, which is a
 * real, mathematically unresolvable conflict (more categories than exam
 * slots — no algorithm can give every category ≥1 slot without exceeding
 * the total), so this throws instead of silently zeroing categories or
 * inflating the total. When it throws, merge or retire categories until
 * `categories.length <= total`, then re-run.
 */
function allocateQuotas(byCategory, total) {
  const categories = [...byCategory.keys()];
  const counts = categories.map((c) => byCategory.get(c).length);

  if (categories.length > total) {
    throw new Error(
      `${categories.length} categories but only ${total} exam slots — cannot guarantee ` +
      `1 slot per category. Merge or retire categories before allocating quotas.`
    );
  }

  const remaining = total - categories.length; // budget left after the guaranteed 1 each
  const grandTotal = counts.reduce((a, b) => a + b, 0);
  const raw = counts.map((c) => (remaining * c) / grandTotal);
  const floors = raw.map(Math.floor);
  let leftover = remaining - floors.reduce((a, b) => a + b, 0);
  // Distribute leftover quota to the categories with the largest fractional
  // remainder first, so the quotas sum to exactly `total`.
  const order = raw
    .map((v, i) => ({ i, frac: v - floors[i] }))
    .sort((a, b) => b.frac - a.frac);
  const extra = [...floors];
  for (let k = 0; k < leftover; k += 1) extra[order[k].i] += 1;

  const result = {};
  categories.forEach((c, i) => {
    result[c] = 1 + extra[i];
  });
  return result;
}

function buildQuestionDoc(category, source) {
  const optionEntries = Object.entries(source.options); // [['a', text], ...]
  return {
    trackId,
    category,
    weight: source.weight,
    case: source.type === 'case',
    status: 'approved',
    question: bilingual(source.stem),
    options: optionEntries.map(([optionId, text]) => ({
      optionId,
      text: bilingual(text),
    })),
    correctAnswers: source.correct,
    // Earlier banks had no authored explanation field, so this stayed empty
    // rather than fabricate one. muraqib-daraib-draft-a (2026-08-29) is the
    // first bank authored with a real, source-grounded explanation per
    // question (question-quality-rubric rule #12) -- pass it through when
    // present, and fall back to empty (not fabricated) when it isn't.
    explanation: bilingual(source.explanation || ''),
    createdAt: Timestamp.now(),
  };
}

async function main() {
  const app = initializeApp({ projectId: PROJECT_ID });
  const db = getFirestore(app);

  const byCategory = mergeByCategory(jsonFiles);
  const totalAvailable = [...byCategory.values()].reduce((a, arr) => a + arr.length, 0);
  const categoryQuotas = allocateQuotas(byCategory, questionCount);
  const quotaSum = Object.values(categoryQuotas).reduce((a, b) => a + b, 0);

  const trackFields = {
    name: { ar: trackNameAr, ...(requiredLanguages.includes('fr') ? { fr: trackNameAr } : {}) },
    published: true,
    questionCount: quotaSum,
    timeLimitMinutes,
    categoryQuotas,
    requiredLanguages,
  };

  // Bug found 2026-08-25: plain `{merge: true}` deep-merges nested map
  // fields key-by-key rather than replacing them — re-running this script
  // after a category/chapter title changed (e.g. the Arabic lam-alef fix)
  // left the *old* category names' quotas sitting alongside the new ones
  // in `categoryQuotas` forever, inflating every drawn Attempt's question
  // count well past the intended total (drawQuestions' shortfall-fill
  // silently pads the "phantom" categories' quota from the rest of the
  // pool instead of erroring). `mergeFields` replaces each named top-level
  // field wholesale instead of deep-merging into it, while still leaving
  // any other field on the document (e.g. `createdAt`) untouched.
  await db
    .collection('tracks')
    .doc(trackId)
    .set(trackFields, { mergeFields: Object.keys(trackFields) });

  // Idempotent-ish: clear this Track's previously-imported questions before
  // re-writing, so re-running doesn't accumulate duplicates.
  const existing = await db.collection('questions').where('trackId', '==', trackId).get();
  if (!existing.empty) {
    const deleteBatch = db.batch();
    existing.forEach((docSnap) => deleteBatch.delete(docSnap.ref));
    await deleteBatch.commit();
  }

  let writeBatch = db.batch();
  let opsInBatch = 0;
  let written = 0;
  for (const [category, questions] of byCategory) {
    for (const source of questions) {
      writeBatch.set(db.collection('questions').doc(), buildQuestionDoc(category, source));
      opsInBatch += 1;
      written += 1;
      if (opsInBatch >= 400) {
        // eslint-disable-next-line no-await-in-loop
        await writeBatch.commit();
        writeBatch = db.batch();
        opsInBatch = 0;
      }
    }
  }
  if (opsInBatch > 0) await writeBatch.commit();

  console.log(
    `Imported ${written} approved questions (from ${totalAvailable} available, across ${byCategory.size} categories) into tracks/${trackId}.\n` +
      `requiredLanguages=${JSON.stringify(requiredLanguages)}, questionCount=${quotaSum}, timeLimitMinutes=${timeLimitMinutes}\n` +
      `into ${usingRealProject ? `the REAL project "${PROJECT_ID}"` : 'the Firestore emulator'}.`
  );
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error('Question bank import failed:', error);
    process.exit(1);
  });
