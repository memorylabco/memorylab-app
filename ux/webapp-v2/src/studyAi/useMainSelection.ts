import { useLayoutEffect, useState } from 'react';

const inMain = (node: Node | null) => (node instanceof Element ? node : node?.parentElement)?.closest('.frame-main') != null;

/**
 * The text last selected on the screen beside the panel, kept while the panel's own controls take the focus, and
 * forgotten once `screen` names another one.
 */
export function useMainSelection(screen: string): string | null {
  const [selected, setSelected] = useState<{ screen: string; text: string } | null>(null);

  useLayoutEffect(() => {
    const onChange = () => {
      const selection = document.getSelection();
      if (!selection || !inMain(selection.anchorNode)) return;
      const text = selection.isCollapsed ? '' : selection.toString().trim();
      setSelected(text ? { screen, text } : null);
    };
    onChange();
    document.addEventListener('selectionchange', onChange);
    return () => document.removeEventListener('selectionchange', onChange);
  }, [screen]);

  return selected?.screen === screen ? selected.text : null;
}
