import { doc, getDoc } from 'firebase/firestore';
import {
  counterpartTrackId,
  eligibleCounterpartUrl,
} from './track-language-core.js';

export async function resolveTrackLanguageUrl({ user, db, trackId, targetLang, currentUrl }) {
  if (!user?.uid || user.isAnonymous) return null;
  const targetTrackId = counterpartTrackId(trackId, targetLang);
  if (!targetTrackId || targetTrackId === trackId) return null;

  try {
    const [trackSnap, activationSnap] = await Promise.all([
      getDoc(doc(db, 'tracks', targetTrackId)),
      getDoc(doc(db, 'candidates', user.uid, 'activations', targetTrackId)),
    ]);
    return eligibleCounterpartUrl({
      trackId,
      targetLang,
      currentUrl,
      user,
      counterpartExists: trackSnap.exists(),
      activation: activationSnap.exists() ? activationSnap.data() : null,
    });
  } catch {
    return null;
  }
}

export function createTrackLanguageTargetResolver({ auth, db, trackId }) {
  return (targetLang) => resolveTrackLanguageUrl({
    user: auth.currentUser,
    db,
    trackId,
    targetLang,
    currentUrl: location.href,
  });
}
