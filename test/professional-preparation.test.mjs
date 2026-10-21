import assert from 'node:assert/strict';
import test from 'node:test';

import { getTrackExperience } from '../candidate-app/public/track-experience.js';
import { validateRevisionSheet } from '../candidate-app/public/revision-core.js';

test('professional-preparation tracks use training labels without changing normal exams', () => {
  assert.deepEqual(getTrackExperience({ productType: 'professional-preparation' }), {
    startKey: 'status.startTraining',
    reviewKey: 'status.knowledgeCheck',
    revisionKey: 'status.learningMaterials',
    badgeKey: 'status.professionalPreparation',
  });
  assert.deepEqual(getTrackExperience({}), {
    startKey: 'status.startExam',
    reviewKey: 'status.reviewLink',
    revisionKey: 'status.revisionLink',
    badgeKey: null,
  });
});

test('revision sheets preserve written and interview preparation safely', () => {
  const result = validateRevisionSheet({
    title: 'Programme',
    sections: [{ category: 'institution', bullets: ['Substantive lesson'] }],
    writtenPrompts: [{ prompt: 'Explain the role.', outline: ['Define', 'Apply'] }, { prompt: '', outline: ['drop'] }],
    interviewQuestions: [{ question: 'How do you handle a conflict?', criteria: ['Verify facts'], commonMistakes: ['Promise an outcome'] }],
  });
  assert.deepEqual(result.writtenPrompts, [{ prompt: 'Explain the role.', outline: ['Define', 'Apply'] }]);
  assert.deepEqual(result.interviewQuestions, [{ question: 'How do you handle a conflict?', criteria: ['Verify facts'], commonMistakes: ['Promise an outcome'] }]);
});
