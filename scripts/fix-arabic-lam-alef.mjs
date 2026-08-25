#!/usr/bin/env node
// One-off diagnostic/fixer for a specific, mechanical Arabic text corruption
// found in the katib-dabt source question banks (2026-08-25): Arabic has
// exactly four mandatory lam-alef ligatures — lam followed by plain alef
// (لا), alef-with-hamza-above (لأ), alef-with-hamza-below (لإ), or
// alef-with-madda (لآ) — each rendered as a single glyph. Every one of
// these four pairs had its two characters swapped by whatever process
// produced this content: "لا" -> "ال" (e.g. "لا يحق" -> "ال يحق"), and
// "ال" + a hamza/madda-alef-initial word -> the boundary pair reversed
// (e.g. "الأحكام" -> "األحكام", "الإدارية" -> "اإلدارية",
// "الاستئناف" -> "االستئناف"). Plain "ال" (alef-lam, the definite
// article) is not itself a ligature-forming pair and is unaffected, which
// is what makes this mechanically reversible instead of ambiguous with
// the (extremely common) definite article.
//
// Two safe, high-confidence patterns, neither of which occurs in
// correctly spelled Arabic:
//   1. An isolated word "ال" (whitespace/punctuation on both sides) is
//      never valid standalone Arabic (the definite article is always a
//      glued prefix, never its own word) -> must have been "لا". Scoped
//      to whitespace/punctuation boundaries specifically because plain
//      alef-then-lam is a completely ordinary ending inside real words
//      (قال، مال، بال، حال...) — only the *isolated* two-letter word is
//      unambiguous.
//   2. The substring "ا" + {ا|أ|إ|آ} + "ل" (e.g. "اال", "األ", "اإل",
//      "اآل") appearing anywhere — a leading alef immediately followed by
//      a lam-alef-variant ligature pair — is the "ال" (definite article,
//      or a word-initial alef) + swapped-ligament-boundary signature;
//      unswapping restores "الا"/"الأ"/"الإ"/"الآ". This one is NOT
//      restricted to isolated words (it fires correctly word-initially,
//      e.g. "االستئناف" -> "الاستئناف") because, unlike plain "ال", this
//      exact 3-letter run does not occur in ordinarily spelled Arabic.
//   3. The isolated word "إال" (same word-boundary reasoning as #1) ->
//      must have been "إلا" ("except/but").
//
// These three rules do NOT catch every instance: the same لا->ال swap
// also happens mid-root after an ordinary consonant (e.g. "استقلالية"
// (independence) -> "استقاللية", "علاقة" (relationship) -> "عالقة"),
// where it is genuinely ambiguous by regex alone — "خالد"/"جالس"/"قال"
// are unrelated, correctly-spelled words with the exact same
// consonant+"ال" shape. Those cases were found by manually diffing every
// distinct word containing a "لا" bigram across both source files
// (2026-08-25 review) and are listed explicitly below as verified,
// whole-word/substring fixes — deliberately NOT generalized into a regex,
// since a wrong guess here would silently corrupt a correct word instead
// of fixing a broken one. This list is not proven exhaustive; a future
// pass may find more.
//
// A second, unrelated corruption found in the same follow-up review
// (still 2026-08-25, after a user report that some wording still looked
// wrong post-fix): a handful of combining diacritics (tanween/damma/kasra
// etc.) are detached from the base letter they belong to and land, with a
// stray space, in front of the *next* word instead — e.g. "من ُيتهم"
// ("who [الديكريتك] is-charged...") instead of the correctly undiacritized
// "من يتهم". A diacritic can never validly begin a word (it's a combining
// mark over a preceding base letter), and — since this corpus otherwise
// writes essentially undiacritized Arabic throughout (of ~1600 diacritics
// total across both files, only these ~69 are orphaned like this; the
// rest sit correctly at the end of a handful of accusative words like
// "دليلاً"/"حاصلاً"/"مجالاً") — the safe fix is simply to delete the
// orphaned mark rather than guess which neighboring letter it was meant
// to attach to, matching the plain, diacritic-free style the rest of the
// text already uses.
//
// Usage:
//   node scripts/fix-arabic-lam-alef.mjs <jsonFile> [--apply]
// Without --apply: prints counts + a sample of matches (dry run, no write).
// With --apply: rewrites the file in place with fixes applied.

import { readFileSync, writeFileSync } from 'node:fs';

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith('--'));
const apply = args.includes('--apply');

if (!file) {
  console.error('Usage: node scripts/fix-arabic-lam-alef.mjs <jsonFile> [--apply]');
  process.exit(1);
}

const ISOLATED_AL = /(^|[\s،,.؟!:؛"'(«])ال(?=[\s،,.؟!:؛"')»]|$)/gu;
const ISOLATED_ILAA = /(^|[\s،,.؟!:؛"'(«])إال(?=[\s،,.؟!:؛"')»]|$)/gu;
const LIGATURE_BOUNDARY = /ا([اأإآ])ل/gu;
// Any combining diacritic (tanween/damma/kasra/fatha/sukun/shadda, U+064B
// through U+0652) immediately after whitespace — never valid Arabic, since
// a diacritic always modifies a preceding base letter within the same
// word. Deleted outright rather than reattached (see header comment).
const ORPHANED_DIACRITIC = /(^|\s)[ً-ْ](?=\S)/gu;

// Verified whole-word/substring fixes for the mid-root case (see header
// comment) — each entry confirmed against standard legal-Arabic
// vocabulary, ordered so a longer/prefixed form isn't needed once its
// bare substring is covered (e.g. "استدالالت" also fixes "الاستدالالت"
// and "باستقاللية" is covered by "استقاللية").
const KNOWN_WORD_FIXES = [
  ['عالنية', 'علانية'], // "علانية الجلسات" — public/open hearings
  ['عالقة', 'علاقة'], // relationship
  ['الاطالع', 'الاطلاع'], // access/viewing (a case file, etc.)
  ['الالحقة', 'اللاحقة'], // the subsequent (fem.)
  ['الالزمة', 'اللازمة'], // the necessary (fem.)
  ['استقاللية', 'استقلالية'], // independence/autonomy
  ['استدالالت', 'استدلالات'], // inferences / investigative findings
  ['دالالت', 'دلالات'], // connotations/indications
  ['دالئل', 'دلائل'], // evidences/indications
];

function fixText(text, samples) {
  if (typeof text !== 'string' || !text) return text;
  let fixed = text;
  let changed = false;

  fixed = fixed.replace(ISOLATED_AL, (match, before) => {
    changed = true;
    samples.isolatedAl.push(text);
    return `${before}لا`;
  });
  fixed = fixed.replace(ISOLATED_ILAA, (match, before) => {
    changed = true;
    samples.isolatedIlaa.push(text);
    return `${before}إلا`;
  });
  fixed = fixed.replace(LIGATURE_BOUNDARY, (match, alefVariant) => {
    changed = true;
    samples.ligatureBoundary.push(text);
    return `ال${alefVariant}`;
  });
  fixed = fixed.replace(ORPHANED_DIACRITIC, (match, before) => {
    changed = true;
    samples.orphanedDiacritic.push(text);
    return before;
  });
  for (const [bad, good] of KNOWN_WORD_FIXES) {
    if (fixed.includes(bad)) {
      changed = true;
      samples.knownWords.push(`[${bad} -> ${good}] ${text}`);
      fixed = fixed.split(bad).join(good);
    }
  }

  return { fixed, changed };
}

function walkQuestion(question, samples, stats) {
  const fields = ['stem', 'explanation'];
  for (const field of fields) {
    if (typeof question[field] === 'string') {
      const result = fixText(question[field], samples);
      if (result?.changed) {
        question[field] = result.fixed;
        stats.fieldsFixed += 1;
      }
    }
  }
  if (question.options && typeof question.options === 'object') {
    for (const key of Object.keys(question.options)) {
      const result = fixText(question.options[key], samples);
      if (result?.changed) {
        question.options[key] = result.fixed;
        stats.fieldsFixed += 1;
      }
    }
  }
}

const data = JSON.parse(readFileSync(file, 'utf8'));
const samples = { isolatedAl: [], isolatedIlaa: [], ligatureBoundary: [], orphanedDiacritic: [], knownWords: [] };
const stats = { fieldsFixed: 0 };

for (const chapter of data.chapters || []) {
  // The chapter/category title (imported as every one of its questions'
  // `category` field, scripts/import-question-bank.mjs) is a separate
  // field from the question bodies below — missed on the first pass of
  // this fix, which cost every question in an affected category a
  // corrupted category badge even though the question text itself was
  // clean.
  if (typeof chapter.title === 'string') {
    const result = fixText(chapter.title, samples);
    if (result?.changed) {
      chapter.title = result.fixed;
      stats.fieldsFixed += 1;
    }
  }
  for (const question of chapter.questions || []) {
    walkQuestion(question, samples, stats);
  }
}

console.log(`File: ${file}`);
console.log(`Fields with at least one fix: ${stats.fieldsFixed}`);
console.log(`  isolated "ال" -> "لا": ${samples.isolatedAl.length} matches`);
console.log(`  isolated "إال" -> "إلا": ${samples.isolatedIlaa.length} matches`);
console.log(`  ligature-boundary (اال/األ/اإل/اآل) -> (الا/الأ/الإ/الآ): ${samples.ligatureBoundary.length} matches`);
console.log(`  orphaned diacritic deleted: ${samples.orphanedDiacritic.length} matches`);
console.log(`  known-word mid-root fixes: ${samples.knownWords.length} matches`);

console.log('\nSample fixes (up to 5 per category):');
for (const [label, list] of Object.entries(samples)) {
  for (const original of list.slice(0, 5)) {
    console.log(`  [${label}] before: ${original}`);
  }
}

if (apply) {
  writeFileSync(file, JSON.stringify(data, null, 2), 'utf8');
  console.log(`\nApplied and saved: ${file}`);
} else {
  console.log('\nDry run only — no file written. Re-run with --apply to save.');
}
