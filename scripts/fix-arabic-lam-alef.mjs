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
import { fileURLToPath } from 'node:url';

// This file doubles as a CLI (operating on a local JSON bank file) and as a
// module other scripts import fixText() from to apply the exact same rules
// directly against Firestore documents (see scripts/_tmp-fix-lamalef-*.mjs,
// 2026-08-29) — the CLI body below only runs when this file is executed
// directly, not when imported.
const isMain = process.argv[1] && import.meta.url === `file://${process.argv[1].replace(/\\/g, '/')}`
  || (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]);

// Isolated (whitespace/punctuation-bounded) whole-word fixes: each of these
// "words" is never valid standalone Arabic, so replacing them wherever they
// stand alone is unambiguous regardless of what precedes/follows. "ال" and
// "إال" are the original (first review pass) rules; "وال"/"ألي"/"ألن" were
// found in a second, more rigorous pass (2026-08-25) after a user report
// that wording issues remained — e.g. "وال" (و + swapped "لا") needs its
// own entry because it's glued to the "و" conjunction with no space, so a
// rule scoped to whitespace-then-"ال" alone can't see it as a candidate.
const ISOLATED_WORD_FIXES = [
  ['ال', 'لا'],
  ['إال', 'إلا'],
  ['وال', 'ولا'], // "وال يجوز" -> "ولا يجوز", "وال علاقة" -> "ولا علاقة", etc.
  ['ألي', 'لأي'], // "يحق ألي شخص" -> "يحق لأي شخص"
  ['ألن', 'لأن'], // "ألن الحكم" -> "لأن الحكم" (because)
  ['فال', 'فلا'], // "فال تُفرض ضريبة" -> "فلا تُفرض ضريبة" (found in mufattish-daraib, 2026-08-27)
];
const LIGATURE_BOUNDARY = /ا([اأإآ])ل/gu;

function buildIsolatedWordRegex(word) {
  const boundary = '[\\s،,.؟!:؛"\'(«]';
  return new RegExp(`(^|${boundary})${word}(?=${boundary}|$)`, 'gu');
}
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
  // Second review pass (2026-08-25):
  ['لألطراف', 'للأطراف'], // "لا يجوز لألطراف" -> "للأطراف" (to/for the parties)
  ['لإلجراءات', 'للإجراءات'], // "فهمه لإلجراءات" -> "للإجراءات" (of/for the procedures)
  ['إلعادة', 'لإعادة'], // "إحالته إلعادة سماع" -> "لإعادة سماع" (for re-hearing)
  ['معامالت', 'معاملات'], // transactions
  // muraqib-khazina-draft-a round-2 economics/finance content, written
  // directly to Firestore bypassing this script (2026-08-28 review):
  ['لألسعار', 'للأسعار'], // "المستوى العام لألسعار" -> "للأسعار" (price level)
  ['لآلمر', 'للآمر'], // -> "للآمر" (to/for the ordering officer)
  ['لالقتراض', 'للاقتراض'], // -> "للاقتراض" (for borrowing)
  ['لألفراد', 'للأفراد'], // -> "للأفراد" (for individuals)
  ['لألوقية', 'للأوقية'], // -> "للأوقية" (for the Ouguiya, MRU)
  ['لالحتياجات', 'للاحتياجات'], // -> "للاحتياجات" (for the needs)
  ['لألهداف', 'للأهداف'], // -> "للأهداف" (for the goals)
  ['لألمر', 'للأمر'], // -> "للأمر" (to/for the order)
  ['لالعتمادات', 'للاعتمادات'], // -> "للاعتمادات" (for the appropriations)
  ['لالقتصادات', 'للاقتصادات'], // -> "للاقتصادات" (for the economies)
  ['لألجيال', 'للأجيال'], // -> "للأجيال" (for the generations)
  ['لالنتقال', 'للانتقال'], // -> "للانتقال" (for the transition)
  ['لالقتصاد', 'للاقتصاد'], // -> "للاقتصاد" (for the economy)
  ['الالزم', 'اللازم'], // "الوقت الالزم" -> "اللازم" (the necessary/required)
  ['مستقبالً', 'مستقبلاً'], // "سداده مستقبالً" -> "مستقبلاً" (in the future)
  ['إطالقًا', 'إطلاقًا'], // "لا يؤثر إطالقًا" -> "إطلاقًا" (at all/absolutely)
  ['بطالن', 'بطلان'], // nullity/invalidity — substring also covers بطالنه/ببطالن/بالبطالن
  ['الانطالق', 'الانطلاق'], // "نقطة الانطالق" -> "الانطلاق" (the starting point) — root ط-ل-ق, a
  // *different* derived form from the الاطالع/عالقة-style fixes above, not
  // covered by them; found by checking every distinct طال-containing word
  // in the corpus after the first review pass missed this one.
  ['والطالق', 'والطلاق'], // "الزواج والطالق" -> "والطلاق" (marriage and divorce) — scoped to
  // this exact compound token, not a blanket طالق->طلاق substitution:
  // "طالق" is *also* a genuine standalone Arabic word (divorced, adj.), so
  // a bare substring rule would risk corrupting a correct use of it.
  // Third review pass (2026-08-25): the "لا-containing word" candidate list
  // above only surfaces a word when it *happens* to still contain a
  // coincidental "لا" elsewhere (e.g. from a definite-article boundary) —
  // it's blind to a word where the swap is the *only* لا/ال in the word and
  // nothing else survives to trigger that filter. Found the rest of these
  // by re-scanning for "ال" preceded by any non-prefix consonant instead
  // (a broader, noisier net — most hits were legitimate root syllables
  // like حالة/غالبًا/العدالة — manually confirmed each one below by context).
  ['الإخالل', 'الإخلال'], // violation — substring also covers إخالل/والإخالل
  ['استقالليته', 'استقلاليته'], // his independence — a possessive-suffixed form استقلالية's own fix didn't cover
  ['دليًال', 'دليلاً'], // "conclusive evidence" — combines an orphaned diacritic with the same swap in one word
  ['فعالً', 'فعلاً'], // "an act" (accusative) — do NOT confuse with the unrelated, correctly-spelled adjective "فعال" (effective)
  ['إعالن', 'إعلان'], // notification/announcement
  ['وتالوته', 'وتلاوته'], // "and its recitation" (of a judgment)
  ['والإصالح', 'والإصلاح'], // "and the reform/repair"
  ['سجالت', 'سجلات'], // records — substring also covers السجالت
  ['لسالمة', 'لسلامة'], // "for the soundness/safety of"
  ['حامالً', 'حاملاً'], // "carrying" (accusative)
  ['لإلحالة', 'للإحالة'], // "for the referral"
  ['استدالل', 'استدلال'], // inference/reasoning (singular form استدلالات's own fix didn't cover)
  ['استالمه', 'استلامه'], // "his receipt of"
  ['إتالف', 'إتلاف'], // destruction/damage (a second, still-corrupted set of occurrences alongside the already-correct ones)
  // Fourth review pass (2026-08-27, mufattish-daraib bank — a different
  // source document from katib-dabt, so this corruption process isn't
  // unique to one file): same mid-root لا->ال swap, new set of affected
  // words found by re-running the "distinct mid-word ال" scan against this
  // file specifically.
  ['خالل', 'خلال'], // "من خالل" / "أداء خالل فترة" -> "خلال" (through/during) — do NOT confuse with the unrelated word "خلال" already spelled correctly elsewhere in the same file
  ['لألموال', 'للأموال'], // "مصدرًا لألموال غير المشروعة" -> "للأموال" (a source for/of funds)
  ['لالتجاهين', 'للاتجاهين'], // "تبديل لالتجاهين الصحيحين" -> "للاتجاهين" (a swap of the two directions)
  ['لالستثمار', 'للاستثمار'], // "تدفع الشركات لالستثمار" -> "للاستثمار" (to invest)
  ['إعالمي', 'إعلامي'], // media/press — substring also covers إعالميًا -> إعلاميًا
  ['المالحقة', 'الملاحقة'], // pursuit/prosecution — substring also covers بالمالحقة
  ['لوالها', 'لولاها'], // "لم يكن ليحدث لوالها" -> "لولاها" (were it not for it)
  ['لالحتيال', 'للاحتيال'], // "نية مسبقة لالحتيال" -> "للاحتيال" (intent to defraud)
  ['مالذات', 'ملاذات'], // tax havens (مالذات ضريبية -> ملاذات ضريبية)
  ['مقابالت', 'مقابلات'], // interviews
  ['لإلهالك', 'للإهلاك'], // "أصل خاضع لإلهالك" -> "للإهلاك" (subject to depreciation)
  ['إهالك', 'إهلاك'], // depreciation (bare root, not just the الإهالك prefixed form) — substring also covers الإهالك/بالإهالك/وإهالك
  ['الآالت', 'الآلات'], // machines (وإهالك الآالت -> وإهلاك الآلات)
  ['لإلنتاج', 'للإنتاج'], // "ضرورية لإلنتاج" -> "للإنتاج" (necessary for production)
  ['لإلضراب', 'للإضراب'], // "اللجوء الفوري لإلضراب" -> "للإضراب" (resorting to a strike)
  ['لالمتثال', 'للامتثال'], // "يكفي أحدهما فقط لالمتثال" -> "للامتثال" (for compliance)
  ['أخالقي', 'أخلاقي'], // ethical — substring also covers أخالقيات -> أخلاقيات
  ['الالمركزية', 'اللامركزية'], // decentralization
  // Fifth review pass (2026-08-27, mufattish-daraib's 336-question expanded
  // bank — same corruption process, more volume surfaced a few more words):
  ['لالستخدام', 'للاستخدام'], // "قابلة لالستخدام" -> "للاستخدام" (usable)
  ['لإلخفاء', 'للإخفاء'], // "أدوات معقدة لإلخفاء المصدر" -> "للإخفاء" (to conceal)
  ['لإلدارة', 'للإدارة'], // "تحديث مستمر لإلدارة الضريبية" -> "للإدارة" (for the administration)
  ['لإلعفاءات', 'للإعفاءات'], // "الأثر الاقتصادي لإلعفاءات" -> "للإعفاءات" (of the exemptions)
  ['لإليرادات', 'للإيرادات'], // "التقدير الدقيق لإليرادات" -> "للإيرادات" (of the revenues)
  // Sixth review pass (2026-08-28, muraqib-khazina-draft-a's finance-content
  // expansion + new economics domain): the same لا->ال mid-root swap, but a
  // *different* recurring shape from anything above — accusative-tanwin
  // nouns/adjectives ending in the pattern [root]+لاً (e.g. "مسؤولاً"،
  // "مؤهلاً"، "مستقبلاً") got typed with the ل and ا swapped at that exact
  // ending (-الً instead of -لاً) throughout this bank's own newly-authored
  // content. None of the patterns above catch a bare "-الً" word-ending, so
  // this needed its own dedicated fix per confirmed word (each one verified
  // against its sentence context — these are all real, common Arabic
  // accusative forms, not coincidental spellings):
  ['مسؤوالً', 'مسؤولاً'], // "مسؤولاً" (accusative: responsible/liable)
  ['مؤهالً', 'مؤهلاً'], // "مؤهلاً قانونًا" (accusative: legally qualified)
  ['مستقبالً', 'مستقبلاً'], // "مستقبلاً" (in the future)
  ['ممثالً', 'ممثلاً'], // "ممثلاً قانونيًا" (accusative: [legal] representative)
  ['أوالً', 'أولاً'], // "أولاً" (firstly) — do not confuse with the unrelated correct word "أوَّلاً" spelled the same once fixed
  ['أصالً', 'أصلاً'], // "أصلاً" (originally/at all)
  ['بدالً', 'بدلاً'], // "بدلاً من" (instead of)
  ['تفصيالً', 'تفصيلاً'], // "تفصيلاً" (in detail)
  ['دليالً', 'دليلاً'], // "دليلاً على" (accusative: evidence/proof) — distinct from the existing "دليًال" fix above (a different corruption combining an orphaned diacritic)
  ['طويالً', 'طويلاً'], // "طويلاً" (accusative: long)
  ['عادالً', 'عادلاً'], // "عادلاً" (accusative: just/fair)
  ['عمالً', 'عملاً'], // "عملاً" (accusative: [as] a practice/act) — do NOT confuse with the unrelated correct word "عمال" (workers)
  // Same sixth pass: a second, unrelated recurring corruption shape in this
  // bank's content — "صلاحية/صلاحيات" (authority/powers) consistently typed
  // with the swap as "صالحي..." (e.g. "صالحيات الآمر بالصرف"). Bare-substring
  // fix, scoped to this exact 5-letter run so it can't collide with the
  // unrelated, correctly-spelled adjective "صالح" (valid/suitable) — "صالحي"
  // (with a ي immediately after) never occurs in genuinely correct Arabic.
  ['صالحي', 'صلاحي'],
  // Third shape: لـ (the "for/to" preposition) + ال + noun merges to "لل" in
  // correct Arabic, but got left as the unswapped "لال" instead — same root
  // cause as the existing لألطراف/لإلجراءات-style fixes above, different
  // affected words:
  ['لالحتياجات', 'للاحتياجات'], // "تقدير دقيق لالحتياجات" -> "للاحتياجات" (of the needs)
  ['لالعتمادات', 'للاعتمادات'], // "طرق لالعتمادات" -> "للاعتمادات" (for the appropriations)
  ['لالقتراض', 'للاقتراض'], // "سقف لالقتراض" -> "للاقتراض" (for borrowing)
  ['لالقتصادات', 'للاقتصادات'], // "بالنسبة لالقتصادات" -> "للاقتصادات" (for economies, plural — must come before the next, singular, entry)
  ['لالقتصاد', 'للاقتصاد'], // "بالنسبة لالقتصاد" -> "للاقتصاد" (for the economy)
  ['لالنتقال', 'للانتقال'], // "الوقت الالزم لالنتقال" -> "للانتقال" (for moving/transitioning)
  ['الالزم', 'اللازم'], // "الالزم" (the necessary, masc.) — must run AFTER the existing "الالزمة" (fem.) fix above so it only catches the masc. form, not a substring hit inside the fem. one
  // Same sixth pass: a scattered set of ordinary mid-root لا->ال swaps found
  // by re-running the "distinct mid-word ال/إل" scan a second time after the
  // above fixes were applied — same corruption process, more words revealed
  // once the first layer of fixes stopped masking them:
  ['اختالسها', 'اختلاسها'], // "استرداد الأموال ... أو اختلاسها" (embezzlement, + possessive ها)
  ['استالم', 'استلام'], // "عند استلام أمر التحصيل" (receipt/receiving)
  ['استغالل', 'استغلال'], // "سبل استغلال الفائض" (exploitation/utilization)
  ['تعديالت', 'تعديلات'], // amendments (plural) — substring also covers التعديالت
  ['استقاللها', 'استقلالها'], // "منذ استقلالها" (its independence, + possessive ها) — the existing "استقلالية"/"استقلاليته" fixes above don't cover this suffixed form
  ['جوالت', 'جولات'], // "جولات الإنفاق" (rounds, as in successive rounds of spending)
  ['مؤهالته', 'مؤهلاته'], // "تناسب مؤهلاته" (his qualifications)
  ['استهالك', 'استهلاك'], // consumption — a common macroeconomics term (substring also covers الاستهالك)
  ['سالمة', 'سلامة'], // soundness/safety ("سلامة الأموال"، "سلامة إجراءاتها")
  ['عمالت', 'عملات'], // currencies (plural of عملة) — do NOT confuse with the unrelated correct word "عمالة" (labor/workforce), which is unaffected
  ['مالحق', 'ملاحق'], // annexes/appendices ("ملاحق وجداول")
  ['محاوالت', 'محاولات'], // attempts (plural) — substring also covers أي محاوالت
  ['معدالت', 'معدلات'], // rates (plural of معدل) — a very common macroeconomics term (inflation/growth rates)
  ['لألجيال', 'للأجيال'], // "طويلة الأجل لألجيال القادمة" -> "للأجيال" (for [future] generations)
  // Seventh review pass (2026-08-29, full manual read-through of every
  // question/option in muraqib-khazina-draft-a per operator request — the
  // sixth pass above was catalogued from a review but, it turns out, never
  // actually applied against this track's live Firestore data; this pass
  // both adds newly-found words AND is the one that finally runs the whole
  // registry against Firestore directly, see scripts/_tmp-fix-lamalef-*.mjs):
  ['الإصالحات', 'الإصلاحات'], // "تأجيل الإصلاحات الهيكلية" (reforms, plural)
  ['الإفالس', 'الإفلاس'], // "حالات الإفلاس" (bankruptcy)
  ['الاختالس', 'الاختلاس'], // "قضايا الاختلاس" (embezzlement, bare/non-suffixed form — اختالسها above only covers the possessive-suffixed one)
  ['الحمالت', 'الحملات'], // "تمويل الحملات الانتخابية" (campaigns)
  ['ألوامره', 'لأوامره'], // "تنفيذ المحاسب لأوامره" (to/for his orders)
  ['إغالق', 'إغلاق'], // "بعد إغلاق الحسابات" (closing, of accounts) — substring also covers الإغالق
  ['ميالد', 'ميلاد'], // birth (e.g. تاريخ الميلاد)
  ['الأمالك', 'الأملاك'], // "عائدات استغلال الأملاك الجماعية" (properties/estates)
  ['المدخالت', 'المدخلات'], // inputs (e.g. Input indicators)
  ['ألحد', 'لأحد'], // "...لأحد..." (for/to someone) — a specific attached-suffix shape, not the bare isolated "أحد"
  ['ألجهزة', 'لأجهزة'], // "الوجود المستمر لأجهزة التفتيش" (for/of the [inspection] bodies)
  ['إلحدى', 'لإحدى'], // "بمراجعة ... لإحدى مديرياتها" (for/of one of its...)
  ['ألساس', 'لأساس'], // "مرجعًا مهمًا لأساس إعداد الميزانيات" (as a basis for)
  ['ألنها', 'لأنها'], // "مهمة لأنها..." (because it/she)
  ['ألسعار', 'لأسعار'], // "الرقم القياسي لأسعار المستهلك" (of/for prices) — bare form; the existing لألسعار->للأسعار fix above covers the لـ+ال-prefixed variant separately
  // Eighth pass (2026-08-29): a full read of the *entire* live bank for the
  // operator's question-quality-rubric review turned up several words the
  // seventh pass's own read-through missed (it was reading a static text
  // dump generated mid-session and evidently didn't catch every instance,
  // or these simply weren't in the portion read) — confirms this kind of
  // full read needs to be re-run occasionally rather than assumed complete
  // once a prior pass reports zero.
  ['إللغاء', 'لإلغاء'], // "ضغط ... إللغاء دور المحاسب" -> "لإلغاء دور المحاسب" (to eliminate) — the bare, single-ل form; the earlier "إلللغاء" (extra ل) one-off fix was a *different*, oddly-doubled corruption in a different question, not this one
  ['تحويالت', 'تحويلات'], // transfers — substring also covers التحويالت/والتحويالت
  ['الإطالق', 'الإطلاق'], // "على الإطالق" -> "على الإطلاق" (at all) — bare, non-tanween form; the existing "إطالقًا"->"إطلاقًا" fix only covers the accusative-tanween ending
  ['إلقرار', 'لإقرار'], // "تخضع عادة إلقرار السلطة التشريعية" -> "لإقرار" (to the approval of)
  ['الكتفاء', 'لاكتفاء'], // "إلغاء الرقابة القبلية نهائيًا لاكتفاء البعدية بالمهمة" (due to the sufficiency of...) — لـ + اكتفاء fused, "الكتفاء" isn't a real word (كتفاء isn't a root)
  ['إصالح', 'إصلاح'], // reform (bare singular, no "ال" prefix) — substring also covers bare "إصالحات" (plural); the existing "الإصالحات"->"الإصلاحات" fix above only covered the ال-prefixed form
  // Confirmed post-seventh-pass (2026-08-29, on request): re-grepped
  // Firestore directly for the word flagged-but-not-relocated during the
  // read-through, and found the one occurrence — "من الآثار المتوقعة
  // النخفاض قيمة العملة الوطنية" -> "...لانخفاض قيمة..." (the effects OF
  // THE DECLINE in the currency's value). Same لـ-preposition + swapped-لا
  // shape as the لالقتصاد/لالحتياجات-style fixes above (لـ + انخفاض, fused
  // with no space, internal لا swapped to ال) — not a dropped letter as
  // first guessed. "النخفاض" isn't a real word under any reading (نخفاض is
  // not an Arabic root), so this is unambiguous and safe as a blind fix.
  ['النخفاض', 'لانخفاض'],
  // NOT included here (deliberately left unfixed, same pass): a bare
  // "خالفات"/"خالفًا" substring IS the same لا->ال swap when it stands for
  // "خلافات"/"خلافًا" (disputes/contrary-to) on its own — but that exact
  // substring also occurs, correctly spelled, inside "مخالفات" (violations,
  // a genuinely different, far more common word in this content). A blanket
  // substring rule here would silently corrupt every correct "مخالفات" into
  // "مخلافات". Fixed by hand this time (with a "not preceded by م" check);
  // if this shows up again, use the same targeted, non-blanket check rather
  // than adding it to this substring list.
  // Ninth pass (2026-08-29, full katib-dabt bank-wide Firestore scan while
  // fixing the n=5/missing-option defects): resolves the previously
  // unfixed "أو أال وجه إلقامة الدعوى" case below — reading the full
  // sentence in situ makes the intended meaning unambiguous: a third
  // possible outcome of a judicial investigation, alongside referral to
  // trial or closing the file, is a decision that there are no grounds to
  // prosecute (non-lieu). Confirmed against all 7 occurrences found.
  ['أو أال وجه إلقامة الدعوى', 'أو صدور قرار بألا وجه لإقامة الدعوى'],
  // Same ninth pass, more mid-root/fused-preposition swaps found via a full
  // "distinct mid-word ال/إل" re-scan of katib-dabt (the oldest bank in
  // this project, apparently never fully scanned directly against its live
  // Firestore data before):
  ['لالستئناف', 'للاستئناف'], // حكم ابتدائي قابل لالستئناف -> للاستئناف (لـ + الاستئناف fused)
  ['لالستدعاء', 'للاستدعاء'], // لا يوجد أجل قانوني محدد لالستدعاء -> للاستدعاء
  ['لالختصاص', 'للاختصاص'], // ثلاثة أنواع رئيسية لالختصاص -> للاختصاص
  ['لإلعداد', 'للإعداد'], // وقت كافٍ لإلعداد -> للإعداد (same لإلX->للX shape as لإلجراءات/لإلحالة above)
  ['والبالغات', 'والبلاغات'], // تتلقى المحاضر والبالغات الواردة -> والبلاغات (reports/complaints, not بالغات)
  ['تلقت الشرطة بالغًا', 'تلقت الشرطة بلاغًا'], // scoped, not blanket بالغًا->بلاغًا (بالغًا is also a real word meaning severe/significant elsewhere) — here unambiguously a report (بلاغ)
  ['ألقوال', 'لأقوال'], // يستمع ألقوال الأطراف -> لأقوال (same ألX->لأX shape as ألنها/ألجهزة above)
  ['بالمللكية', 'بالملكية'], // بالمللكية الفكرية الصناعية -> بالملكية (doubled ل typo, not a لا/ال swap)
  ['الإللكترونية', 'الإلكترونية'], // الوثائق الإللكترونية -> الإلكترونية (doubled ل typo)
  ['ثالث وظائف', 'ثلاث وظائف'], // له ثالث وظائف رئيسية -> ثلاث وظائف (cardinal three, not ordinal third)
  ['ثالثة قضاة', 'ثلاثة قضاة'], // تتكون هيئتها من ثالثة قضاة -> ثلاثة قضاة (cardinal three judges)
  ['ثالثة أنواع', 'ثلاثة أنواع'], // يوجد ثالثة أنواع رئيسية -> ثلاثة أنواع (cardinal three types)
  ['ثالث محاكم', 'ثلاث محاكم'], // تعرض على ثالث محاكم إلزاميًا -> ثلاث محاكم (cardinal three courts)
  // NOT touched (same ninth pass, confirmed correct as-is): every other
  // "ثالث"/"ثالثة" occurrence in katib-dabt is a genuine ordinal ("طرف
  // ثالث" = a third party) or the idiomatic "سنّ الثالثة عشرة" (age
  // thirteen) construction — do not blanket-replace ثالث/ثالثة generally.
  //
  // Also NOT included here (seventh pass), each fixed by hand as a one-off
  // instead, because a blanket substring rule would risk collateral damage
  // or because the exact intended word is a judgment call, not a mechanical
  // reconstruction:
  //   - "خالفًا" -> "خلافًا" (contrary to): the same swap, but a blind
  //     substring rule would also corrupt the unrelated, correctly-spelled
  //     "مخالفًا" (acting in violation of, an active participle actually
  //     used elsewhere in this bank) — same collision shape as the existing
  //     خالفات/مخالفات note above. Only one confirmed occurrence found
  //     (muraqib-khazina-draft-a, "الرقابة الإدارية الداخلية تتميز عن
  //     الرقابة القضائية..."); fixed by hand for that specific question.
  //   - "إلللغاء" -> "لإلغاء" ("محكمة الحسابات إلللغاء تقاريره"): a
  //     one-off, oddly-shaped corruption (an extra ل, not a clean
  //     transposition) found in exactly one question; fixed by hand rather
  //     than generalized.
  //   - "الحظ" -> likely "لاحظ" ("تسلّم الآمر بالصرف ... لكنه الحظ عدم
  //     اكتمالها"): a *different* corruption pattern (a dropped ل, not a
  //     لا/ال swap) found in exactly one question; fixed by hand as a
  //     content/grammar correction, not added to this lam-alef registry
  //     since it isn't the same mechanical bug.
  // Tenth pass (2026-08-30, katib-dabt full question-quality-rubric
  // explanation-authoring pass — every option's text was read closely while
  // writing its explanation, which is what surfaced this one; it had
  // survived all nine prior passes because "الحقة" alone doesn't match any
  // of the isolated-word or ligature-boundary regexes above): "قضائية
  // الحقة" -> "قضائية لاحقة" ("subsequent/later judicial review") across 3
  // occurrences in the "التلبس بالجريمة" (in-flagrante-delicto) category.
  // "الحقة" is not a standalone Arabic word under any reading here (it does
  // not mean "a small box" in this legal-procedure context), so this is a
  // safe, unambiguous mechanical fix.
  ['قضائية الحقة', 'قضائية لاحقة'],
  // Eleventh pass (2026-08-31, mufattish-daraib question-quality-rubric pass
  // over 9 categories: الرقابة الميدانية والتحقيق المالي، الرقابة والتدقيق
  // الضريبي على الشركات، التهرب والغش الضريبي، الجرائم المالية وغسيل
  // الأموال، التحصيل الضريبي، المحاسبة التحليلية، المبادئ الأساسية للمحاسبة
  // العامة، تقييم الأصول والخصوم، قراءة وتحليل القوائم المالية): same
  // mechanical لا/ال-swap and لـ+hamza-word fusion bugs, new words surfaced
  // by this bank's specific accounting/AML vocabulary.
  ['إلخفاء', 'لإخفاء'], // "تحتاج غسيلاً إلخفاء مصدرها" -> "لإخفاء مصدرها"؛ "كوسيلة إلخفاء دخول" -> "لإخفاء دخول" (لـ + إخفاء fused, swapped)
  ['للإخفاء المصدر', 'لإخفاء المصدر'], // "أدوات مالية معقدة للإخفاء المصدر" -> "لإخفاء المصدر" (to conceal the source — direct object, not "for-the-concealment")
  ['لألصل', 'للأصل'], // "القيمة السوقية الجديدة لألصل" -> "للأصل" (لـ + الأصل fused, swapped)
  ['ألكثر', 'لأكثر'], // "آلات ألكثر من سنة" -> "آلات لأكثر من سنة" (machinery for more than a year)
  ['المالحظات', 'الملاحظات'], // "عبر المالحظات الإيضاحية" -> "الملاحظات الإيضاحية" (explanatory notes)
  ['العالقات', 'العلاقات'], // "حسب العالقات الشخصية" -> "العلاقات الشخصية" (personal relationships) — plural form, not covered by the existing singular "عالقة"->"علاقة" fix
  ['لألصول', 'للأصول'], // "وأقل قيمة لألصول عند وجود شك" -> "للأصول" (لـ + الأصول fused, swapped)
  ['الحقًا', 'لاحقًا'], // "تسجيل المعاملات الحقًا" / "تعديلها الحقًا" -> "لاحقًا" (later/subsequently)
  // Twelfth pass (2026-08-31, mufattish-daraib question-quality-rubric pass
  // over a different 9-category slice: الرسوم الجمركية، المنازعات الضريبية،
  // الازدواج الضريبي، TVA، IR، IS، الضرائب العقارية ورسوم التسجيل والتمبر،
  // خصائص وهيكلة النظام الضريبي الموريتاني، الإعفاءات الضريبية): same
  // mechanical لا/ال-swap, a root not covered by any existing entry above.
  ['البالد', 'البلاد'], // "الشركات الأجنبية العاملة في البالد" -> "في البلاد" (the country) — root ب-ل-ا-د, distinct from all previously listed roots
  ['تمامًا بال أي فارق', 'تمامًا بلا أي فارق'], // "مصطلحان مترادفان تمامًا بال أي فارق في النطاق" -> "بلا أي فارق" (without any difference) — scoped to this exact phrase, NOT a blanket "بال"->"بلا" rule, since "بال" is also a genuine standalone Arabic word (mind/state, e.g. "على باله")
  ['إلضفاء الصفة الرسمية', 'لإضفاء الصفة الرسمية'], // "وثائق ... إلضفاء الصفة الرسمية عليها" -> "لإضفاء الصفة الرسمية" (to confer official status) — "إلضفاء" is not a real word under any reading; here the لـ+إضفاء fusion got its initial ل and إ swapped, a different shape from the لإلX->للX fusions above but the same root cause
  // Thirteenth pass (2026-09-05, mufattish-daraib's الحوكمة والنزاهة والتحول
  // الرقمي category — this content was written straight to Firestore, not
  // through this file's own JSON pipeline, so it had never been scanned
  // against this registry before; found via fixText/newSamples imported
  // directly, per this file's own header comment for that case):
  ['إلبداء', 'لإبداء'], // "حرمان المكلف من أي فرصة إلبداء رأيه" -> "لإبداء رأيه" (to express his opinion) — same لـ+hamza-word fusion-swap shape as إلعادة/إلقرار/إلضفاء above, "إلبداء" is not a real word under any reading
  // Fourteenth pass (2026-09-05, mufattish-daraib's المحاسبة والتحليل المالي
  // category, length-bias/anti-clue review): same ألX->لأX word-initial swap
  // family as ألوامره/ألسعار/ألجهزة/ألحد/ألنها/ألساس/ألقوال/ألكثر above, a root
  // not covered by any existing entry — found via manual read-through of the
  // finished bank, not the automated scan (this shape isn't caught by
  // LIGATURE_BOUNDARY since there's no leading "ا" before the word-initial "أل").
  ['ألغراض', 'لأغراض'], // "وسيلة للتلاعب في ربحية المنتجات ألغراض ضريبية" -> "لأغراض ضريبية" (for tax purposes)
];

// Loop-built from ISOLATED_WORD_FIXES (see its own comment above) rather
// than one hardcoded regex per word.
const ISOLATED_WORD_REGEXES = ISOLATED_WORD_FIXES.map(([bad, good]) => [
  buildIsolatedWordRegex(bad),
  good,
]);

export function fixText(text, samples) {
  if (typeof text !== 'string' || !text) return text;
  let fixed = text;
  let changed = false;

  for (const [regex, good] of ISOLATED_WORD_REGEXES) {
    fixed = fixed.replace(regex, (match, before) => {
      changed = true;
      samples.isolatedWord.push(text);
      return `${before}${good}`;
    });
  }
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

// Helper for callers (e.g. a Firestore-targeting script) that just want a
// blank samples accumulator without reaching into this file's internals.
export function newSamples() {
  return { isolatedWord: [], ligatureBoundary: [], orphanedDiacritic: [], knownWords: [] };
}

if (!isMain) {
  // Imported as a module (e.g. by scripts/_tmp-fix-lamalef-*.mjs) — skip the
  // CLI body below, which assumes a local JSON file and process.argv.
} else {

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith('--'));
const apply = args.includes('--apply');

if (!file) {
  console.error('Usage: node scripts/fix-arabic-lam-alef.mjs <jsonFile> [--apply]');
  process.exit(1);
}

const data = JSON.parse(readFileSync(file, 'utf8'));
const samples = newSamples();
const stats = { fieldsFixed: 0 };

// Two source-bank shapes seen so far: katib-dabt's nested
// `{chapters:[{title, questions:[...]}]}`, and the newer flat
// `{questions:[{chapter_title, stem, options}]}` shape (muraqib-khazina,
// mufattish-jamarik, mufattish-daraib). Detect and walk whichever is
// present rather than assuming one — a flat-shape file silently produces
// zero fixes if only the nested branch runs.
if (Array.isArray(data.chapters) && data.chapters.length > 0 && typeof data.chapters[0] === 'object') {
  for (const chapter of data.chapters) {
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
} else if (Array.isArray(data.questions)) {
  for (const question of data.questions) {
    if (typeof question.chapter_title === 'string') {
      const result = fixText(question.chapter_title, samples);
      if (result?.changed) {
        question.chapter_title = result.fixed;
        stats.fieldsFixed += 1;
      }
    }
    walkQuestion(question, samples, stats);
  }
}

console.log(`File: ${file}`);
console.log(`Fields with at least one fix: ${stats.fieldsFixed}`);
console.log(`  isolated-word fixes (ال/إال/وال/ألي/ألن): ${samples.isolatedWord.length} matches`);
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

} // end isMain CLI body
