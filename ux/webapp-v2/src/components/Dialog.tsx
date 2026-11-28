import { Dialog as BaseDialog } from '@base-ui/react/dialog';
import type { ReactElement, ReactNode } from 'react';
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
};

export function Dialog({ title, description, children, footer, trigger, open, onOpenChange, size = 'md' }: DialogProps) {
  return (
    <BaseDialog.Root open={open} onOpenChange={onOpenChange ? (next) => onOpenChange(next) : undefined}>
      {trigger && <BaseDialog.Trigger render={trigger} />}
      <BaseDialog.Portal>
        <BaseDialog.Backdrop className="ml-dialog-backdrop" />
        <BaseDialog.Viewport className="ml-dialog-viewport">
          <BaseDialog.Popup className="ml-dialog" data-size={size}>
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
            {children && <div className="ml-dialog-body">{children}</div>}
            {footer && <div className="ml-dialog-footer">{footer}</div>}
          </BaseDialog.Popup>
        </BaseDialog.Viewport>
      </BaseDialog.Portal>
    </BaseDialog.Root>
  );
}

export function DialogClose(props: ButtonProps) {
  return <BaseDialog.Close render={<Button {...props} />} />;
}
