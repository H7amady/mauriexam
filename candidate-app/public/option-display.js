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
