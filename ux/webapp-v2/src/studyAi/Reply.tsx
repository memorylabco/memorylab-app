import { withoutWebLinks } from '@memorylab/agent/answerText';
import { outsideCode, withoutBegun } from '@memorylab/core/formulas';

import { Formatted } from '../revision/Formatted';

/**
 * A reply's markdown, with no web links in its prose. Code is shown as written. While it is still `writing`, a formula
 * or a table's row shows once it is whole.
 */
export function Reply({ markdown, writing = false }: { markdown: string; writing?: boolean }) {
  return <Formatted answer markdown={outsideCode(writing ? withoutBegun(markdown) : markdown, withoutWebLinks)} className="study-ai-reply" />;
}
