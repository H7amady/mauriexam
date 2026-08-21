// Form wiring for FR-1 registration: DOM event handling and messaging only.
// The actual business logic (Auth account creation, Firestore writes, Track
// loading) lives in registration-core.js so it can be imported and tested
// directly by the Node test suite without a browser/DOM.

import { auth, db } from './firebase-config.js';
import { registerCandidate, loadTracks } from './registration-core.js';

const form = document.getElementById('register-form');
const trackSelect = document.getElementById('track');
const phoneInput = document.getElementById('phone');
const passwordInput = document.getElementById('password');
const errorEl = document.getElementById('form-error');
const successEl = document.getElementById('form-success');
const submitButton = document.getElementById('submit-button');

function showError(message) {
  successEl.hidden = true;
  errorEl.textContent = message;
  errorEl.hidden = false;
}

function showSuccess(message) {
  errorEl.hidden = true;
  successEl.textContent = message;
  successEl.hidden = false;
}

function clearMessages() {
  errorEl.hidden = true;
  successEl.hidden = true;
}

async function renderTrackOptions() {
  trackSelect.innerHTML = '';
  const placeholder = document.createElement('option');
  placeholder.value = '';
  placeholder.textContent = 'اختر المسار...';
  placeholder.disabled = true;
  placeholder.selected = true;
  trackSelect.appendChild(placeholder);

  const tracks = await loadTracks(db);
  tracks.forEach((track) => {
    const option = document.createElement('option');
    option.value = track.id;
    option.textContent = track?.name?.ar || track?.name?.fr || track.id;
    trackSelect.appendChild(option);
  });

  if (tracks.length === 0) {
    placeholder.textContent = 'لا توجد مسارات متاحة حاليًا';
  }
}

function describeError(error) {
  switch (error?.code) {
    case 'auth/email-already-in-use':
      return 'رقم الهاتف هذا مسجل بالفعل.';
    case 'auth/weak-password':
      return 'كلمة المرور ضعيفة جدًا. الرجاء اختيار كلمة مرور أطول.';
    case 'auth/invalid-email':
      return 'رقم الهاتف غير صالح.';
    default:
      if (error?.message === 'invalid-phone') {
        return 'الرجاء إدخال رقم هاتف صالح.';
      }
      return 'حدث خطأ ما. الرجاء المحاولة مرة أخرى.';
  }
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  clearMessages();

  const phone = phoneInput.value.trim();
  const password = passwordInput.value;
  const trackId = trackSelect.value;

  if (!phone) {
    showError('الرجاء إدخال رقم الهاتف.');
    return;
  }
  if (!password) {
    showError('الرجاء إدخال كلمة المرور.');
    return;
  }
  if (!trackId) {
    showError('الرجاء اختيار مسار صالح.');
    return;
  }

  submitButton.disabled = true;
  try {
    await registerCandidate({ auth, db, phone, password, trackId });
    form.reset();
    showSuccess('تم إنشاء الحساب بنجاح. حالتك الآن قيد الانتظار (Pending) لهذا المسار.');
  } catch (error) {
    showError(describeError(error));
  } finally {
    submitButton.disabled = false;
  }
});

renderTrackOptions().catch(() => {
  showError('تعذر تحميل قائمة المسارات. الرجاء إعادة تحميل الصفحة.');
});
