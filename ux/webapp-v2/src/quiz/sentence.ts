const labels = /^(?:(?:the answer|answer|right|correct|wrong|incorrect|got it|missed|not quite|so)\s*:\s*)+(?=\S)/i;

const firstWord = /^\p{Ll}+(?=[\s,.;:’'-])/u;

// A short word is as likely a unit, a function or a gene, such as mg, sin or ras, so only these take a capital.
const shortWords = new Set(
  'all an and any as at but by can few for he her his how if in is it its may new no nor not now of old on one or our out she so the to too two up we who why yes yet you'.split(' '),
);
const longUnits = new Set(['mmol', 'nmol', 'pmol', 'fmol', 'kmol', 'kcal', 'mbar', 'mmhg', 'sinh', 'cosh', 'tanh']);
const article = /^a (?!(?:is|was|and|or|equals|to)\b)\p{L}{2,}/u;

const takesCapital = (text: string) => {
  const word = firstWord.exec(text)?.[0];
  if (!word) return false;
  if (!/[.!?…][”’")]?$/.test(text) && text.split(/\s+/).length < 4) return false;
  if (word === 'a') return article.test(text);
  return word.length > 3 ? !longUnits.has(word) : shortWords.has(word);
};

/** What the model wrote, to follow a label of the quiz's own: without a label of its own, and a sentence with a capital. */
export function sentence(text: string) {
  const own = text.replace(labels, '');
  return takesCapital(own) ? own[0]!.toUpperCase() + own.slice(1) : own;
}
