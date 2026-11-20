export function optionLetter(index) {
  return String.fromCharCode(65 + index);
}

export function correctAnswerLabels(options, correctAnswers, resolveText) {
  const correct = new Set(correctAnswers ?? []);
  return (options ?? []).flatMap((option, index) => (
    correct.has(option.optionId)
      ? [`${optionLetter(index)} — ${resolveText(option.text)}`]
      : []
  ));
}

export function optionFeedbackLabels(options, optionFeedback, resolveText) {
  return (options ?? []).flatMap((option, index) => {
    const feedback = resolveText(optionFeedback?.[option.optionId]);
    if (!feedback) return [];
    return [`${optionLetter(index)} — ${resolveText(option.text)}: ${feedback}`];
  });
}
