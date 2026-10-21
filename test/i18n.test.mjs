// Pure unit tests for i18n-core.js (spec-candidate-french-toggle.md) — no
// emulator, no DOM. The DOM-facing wrapper (i18n.js: localStorage, the
// toggle widget, applyTranslations) is manually verified in-browser per
// this project's established convention (see status.js/exam.js etc., none
// of which have automated DOM tests either).

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { translations, t, resolveBilingual, resolveDir, DEFAULT_LANG } from '../candidate-app/public/i18n-core.js';
import {
  counterpartTrackId,
  eligibleCounterpartUrl,
  isActiveNonExpiredActivation,
  rewriteTrackUrl,
} from '../candidate-app/public/track-language-core.js';

describe('i18n-core.js t()', () => {
  it('returns the requested language when present', () => {
    assert.equal(t('common.signIn', 'fr'), 'Connexion');
    assert.equal(t('common.signIn', 'ar'), 'تسجيل الدخول');
  });

  it('falls back to Arabic for an unknown language', () => {
    assert.equal(t('common.signIn', 'es'), translations['common.signIn'].ar);
  });

  it('falls back to the raw key for an unknown key', () => {
    assert.equal(t('nonexistent.key', 'fr'), 'nonexistent.key');
  });

  it('interpolates {{vars}}', () => {
    const result = t('status.validUntil', 'fr', { date: '2026-09-20' });
    assert.match(result, /2026-09-20/);
    assert.doesNotMatch(result, /\{\{date\}\}/);
  });

  it('every translation entry has both ar and fr keys, non-empty', () => {
    for (const [key, entry] of Object.entries(translations)) {
      assert.equal(typeof entry.ar, 'string', `${key}.ar should be a string`);
      assert.equal(typeof entry.fr, 'string', `${key}.fr should be a string`);
      assert.ok(entry.ar.length > 0, `${key}.ar should not be empty`);
      assert.ok(entry.fr.length > 0, `${key}.fr should not be empty`);
    }
  });
});

describe('i18n-core.js resolveBilingual()', () => {
  it('prefers the requested language', () => {
    assert.equal(resolveBilingual({ ar: 'أ', fr: 'F' }, 'fr'), 'F');
    assert.equal(resolveBilingual({ ar: 'أ', fr: 'F' }, 'ar'), 'أ');
  });

  it('falls back to ar then fr when the requested language is missing', () => {
    assert.equal(resolveBilingual({ ar: 'أ' }, 'fr'), 'أ');
    assert.equal(resolveBilingual({ fr: 'F' }, 'ar'), 'F');
  });

  it('returns an empty string for a null/undefined map', () => {
    assert.equal(resolveBilingual(null, 'ar'), '');
    assert.equal(resolveBilingual(undefined, 'fr'), '');
  });
});

describe('i18n-core.js resolveDir()', () => {
  it('is rtl for Arabic and ltr otherwise', () => {
    assert.equal(resolveDir('ar'), 'rtl');
    assert.equal(resolveDir('fr'), 'ltr');
    assert.equal(resolveDir(DEFAULT_LANG), 'rtl');
  });
});

describe('track-language-core.js counterpart routing', () => {
  it('derives the French counterpart without hardcoding a Track', () => {
    assert.equal(counterpartTrackId('cnss-cadre-economique', 'fr'), 'cnss-cadre-economique-fr');
  });

  it('derives the Arabic counterpart from a French Track', () => {
    assert.equal(counterpartTrackId('cnss-cadre-economique-fr', 'ar'), 'cnss-cadre-economique');
  });

  it('requires an active activation whose access window has not expired', () => {
    const now = new Date('2026-10-21T12:00:00Z');
    assert.equal(isActiveNonExpiredActivation({ status: 'active' }, now), true);
    assert.equal(isActiveNonExpiredActivation({ status: 'active', attemptCreditsRemaining: 0 }, now), true);
    assert.equal(isActiveNonExpiredActivation({ status: 'inactive' }, now), false);
    assert.equal(isActiveNonExpiredActivation({ status: 'active', accessWindowEnd: new Date('2026-10-21T11:59:59Z') }, now), false);
    assert.equal(isActiveNonExpiredActivation({ status: 'active', accessWindowEnd: new Date('2026-10-21T12:00:01Z') }, now), true);
  });

  it('preserves unrelated query parameters and the hash while replacing only track', () => {
    assert.equal(
      rewriteTrackUrl('https://mauriexam.web.app/revision.html?track=cnss-cadre-economique&source=account#glossary', 'cnss-cadre-economique-fr'),
      'https://mauriexam.web.app/revision.html?track=cnss-cadre-economique-fr&source=account#glossary'
    );
  });

  it('returns a counterpart URL only for a signed-in candidate with an eligible Track and activation', () => {
    const input = {
      trackId: 'cnss-cadre-economique',
      targetLang: 'fr',
      currentUrl: 'https://mauriexam.web.app/revision.html?track=cnss-cadre-economique',
      user: { uid: 'candidate-1', isAnonymous: false },
      counterpartExists: true,
      activation: { status: 'active', attemptCreditsRemaining: 0 },
      now: new Date('2026-10-21T12:00:00Z'),
    };
    assert.equal(
      eligibleCounterpartUrl(input),
      'https://mauriexam.web.app/revision.html?track=cnss-cadre-economique-fr'
    );
    assert.equal(eligibleCounterpartUrl({ ...input, user: { uid: 'candidate-1', isAnonymous: true } }), null);
    assert.equal(eligibleCounterpartUrl({ ...input, counterpartExists: false }), null);
    assert.equal(eligibleCounterpartUrl({ ...input, activation: { status: 'inactive' } }), null);
    assert.equal(eligibleCounterpartUrl({
      ...input,
      activation: { status: 'active', accessWindowEnd: new Date('2026-10-21T12:00:00Z') },
    }), null);
  });
});
