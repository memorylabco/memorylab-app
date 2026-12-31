const labels = /^(?:(?:the answer|answer|right|correct|wrong|incorrect|got it|missed|not quite|so)\s*:\s*)+(?=\S)/i;

// A word such as mRNA or pH keeps its small letter, as does a lone one but "a", such as x.
const plainWord = /^(?:a(?=\s)|\p{Ll}{2,}(?=[\s,.;:’'-]|$))/u;

/** What the model wrote, to follow a label of the quiz's own: without a label of its own, and starting with a capital. */
export const sentence = (text: string) =>
  text.replace(labels, '').replace(plainWord, (word) => word[0]!.toUpperCase() + word.slice(1));
