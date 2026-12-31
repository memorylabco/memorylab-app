import { useEffect, useMemo, useState } from 'react';

import { Scroller } from './Scroller';

type Tex = typeof import('./tex');

let loaded: Tex | undefined;
let loading: Promise<Tex> | undefined;

// KaTeX is large, so it loads with the first formula shown.
const load = () =>
  (loading ??= import('./tex').then(
    (tex) => (loaded = tex),
    (error: unknown) => {
      loading = undefined;
      throw error;
    },
  ));

function html(tex: string, display: boolean): string | undefined {
  try {
    return loaded?.texHtml(tex, display);
  } catch {
    return undefined;
  }
}

/** A formula drawn from its TeX, or the TeX itself when it can't be read or KaTeX doesn't load. */
export function Formula({ tex, display }: { tex: string; display: boolean }) {
  const [state, setState] = useState<'waiting' | 'done'>(loaded ? 'done' : 'waiting');

  useEffect(() => {
    if (state === 'done') return;
    let stopped = false;
    const done = () => {
      if (!stopped) setState('done');
    };
    load().then(done, done);
    return () => {
      stopped = true;
    };
  }, [state]);

  const drawn = useMemo(() => (state === 'done' ? html(tex, display) : undefined), [state, tex, display]);
  const shown = drawn ? (
    // KaTeX escapes the TeX's own text, and `trust` is off, so this holds only its markup.
    <span dangerouslySetInnerHTML={{ __html: drawn }} />
  ) : (
    <code className="formula-source" data-waiting={state === 'waiting' || undefined}>
      {tex}
    </code>
  );
  return (
    <Scroller as="span" className={display ? 'formula' : 'formula-inline'}>
      {shown}
    </Scroller>
  );
}
