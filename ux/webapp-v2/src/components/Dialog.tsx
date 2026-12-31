import { Dialog as BaseDialog } from '@base-ui/react/dialog';
import { useLayoutEffect, useRef, useState, type FormEvent, type ReactElement, type ReactNode } from 'react';
import { Button, type ButtonProps } from './Button';
import { CloseIcon } from './icons';
import './dialog.css';

export type DialogProps = {
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  trigger?: ReactElement;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  size?: 'md' | 'lg';
  /** Keeps the title and the footer in the window as a long body scrolls between them, where all of it would scroll otherwise. */
  scrollsBody?: boolean;
  /** Makes the body and footer one form, so Enter in a field submits it, as the footer's submit button does. */
  onSubmit?: (event: FormEvent<HTMLFormElement>) => void;
  /** Asked first when Escape would close the dialog; returning true keeps it open, as when Escape cancelled a step in it. */
  onEscape?: () => boolean;
};

export function Dialog({ title, description, children, footer, trigger, open, onOpenChange, size = 'md', scrollsBody = false, onSubmit, onEscape }: DialogProps) {
  const popup = useRef<HTMLDivElement>(null);
  const content = (
    <>
      {children && (scrollsBody ? <ScrollingBody>{children}</ScrollingBody> : <div className="ml-dialog-body">{children}</div>)}
      {footer && <div className="ml-dialog-footer">{footer}</div>}
    </>
  );
  return (
    <BaseDialog.Root
      open={open}
      onOpenChange={(next, details) => {
        if (!next && details.reason === 'escape-key' && onEscape?.()) {
          details.cancel();
          return;
        }
        onOpenChange?.(next);
      }}
    >
      {trigger && <BaseDialog.Trigger render={trigger} />}
      <BaseDialog.Portal>
        <BaseDialog.Backdrop className="ml-dialog-backdrop" />
        <BaseDialog.Viewport className="ml-dialog-viewport">
          {/* The first button is Close, so with the focus there Enter would close it. */}
          <BaseDialog.Popup ref={popup} initialFocus={popup} className="ml-dialog" data-size={size} data-scrolls-body={scrollsBody || undefined}>
            <div className="ml-dialog-header">
              <div className="ml-dialog-heading">
                <BaseDialog.Title className="ml-dialog-title">{title}</BaseDialog.Title>
                {description && <BaseDialog.Description className="ml-dialog-subtitle">{description}</BaseDialog.Description>}
              </div>
              <BaseDialog.Close
                render={
                  <Button variant="ghost" size="lg" iconOnly aria-label="Close" className="ml-dialog-close">
                    <CloseIcon />
                  </Button>
                }
              />
            </div>
            {onSubmit ? (
              <form className="ml-dialog-form" onSubmit={onSubmit}>
                {content}
              </form>
            ) : (
              content
            )}
          </BaseDialog.Popup>
        </BaseDialog.Viewport>
      </BaseDialog.Portal>
    </BaseDialog.Root>
  );
}

/** A body the keyboard can scroll while some of it is out of sight, as it can hold nothing else to focus there. */
function ScrollingBody({ children }: { children: ReactNode }) {
  const body = useRef<HTMLDivElement>(null);
  const [scrolls, setScrolls] = useState(false);

  useLayoutEffect(() => {
    const element = body.current!;
    const measure = () => setScrolls(element.scrollHeight > element.clientHeight + 1);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    for (const child of element.children) observer.observe(child);
    return () => observer.disconnect();
  }, [children]);

  return (
    <div ref={body} className="ml-dialog-body" tabIndex={scrolls ? 0 : undefined}>
      {children}
    </div>
  );
}

export function DialogClose(props: ButtonProps) {
  return <BaseDialog.Close render={<Button {...props} />} />;
}
