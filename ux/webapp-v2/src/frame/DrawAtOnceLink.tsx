import { Link, useNavigate, type LinkProps, type NavigateOptions } from 'react-router';

/** Draws the screen before the browser hands over the next key, which would otherwise go to the screen being left. */
export const drawAtOnce: NavigateOptions = { flushSync: true };

/** A link to a screen a person types in straight away. */
export function DrawAtOnceLink({ to, replace, ...props }: Omit<LinkProps, 'to' | 'onClick'> & { to: string }) {
  const navigate = useNavigate();
  return (
    <Link
      {...props}
      to={to}
      // A link has no such option of its own. A click that opens another tab is left to the browser.
      onClick={(event) => {
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        navigate(to, { ...drawAtOnce, replace });
      }}
    />
  );
}
