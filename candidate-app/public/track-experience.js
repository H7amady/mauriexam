export function getTrackExperience(track = {}) {
  if (track.productType === 'professional-preparation') {
    return {
      startKey: 'status.startTraining',
      reviewKey: 'status.knowledgeCheck',
      revisionKey: 'status.learningMaterials',
      badgeKey: 'status.professionalPreparation',
    };
  }
  return {
    startKey: 'status.startExam',
    reviewKey: 'status.reviewLink',
    revisionKey: 'status.revisionLink',
    badgeKey: null,
  };
}
