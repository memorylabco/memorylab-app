import { AlertDialog as BaseAlertDialog } from '@base-ui/react/alert-dialog';
import type { ReactElement, ReactNode } from 'react';
import { Button, type ButtonProps } from './Button';
import './dialog.css';

export type AlertDialogProps = {
  title: ReactNode;
  description: ReactNode;
  children?: ReactNode;
  actions: ReactNode;
  trigger?: ReactElement;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Whether what had the focus before takes it back once it closes; whoever opened it moves the focus otherwise. */
  finalFocus?: () => boolean;
  /** Wider, for actions too long to fit side by side at the usual width. */
  wide?: boolean;
};

export function AlertDialog({
  title,
  description,
  children,
  actions,
  trigger,
  open,
  onOpenChange,
  finalFocus,
  wide = false,
}: AlertDialogProps) {
  return (
    <BaseAlertDialog.Root open={open} onOpenChange={onOpenChange ? (next) => onOpenChange(next) : undefined}>
      {trigger && <BaseAlertDialog.Trigger render={trigger} />}
      <BaseAlertDialog.Portal>
        <BaseAlertDialog.Backdrop className="ml-dialog-backdrop" />
        <BaseAlertDialog.Viewport className="ml-dialog-viewport ml-alert-dialog-viewport">
          <BaseAlertDialog.Popup
            finalFocus={finalFocus}
            className={wide ? 'ml-dialog ml-alert-dialog ml-alert-dialog-wide' : 'ml-dialog ml-alert-dialog'}
          >
            <BaseAlertDialog.Title className="ml-alert-dialog-title">{title}</BaseAlertDialog.Title>
            <BaseAlertDialog.Description className="ml-alert-dialog-description">{description}</BaseAlertDialog.Description>
            {children}
            <div className="ml-alert-dialog-actions">{actions}</div>
          </BaseAlertDialog.Popup>
        </BaseAlertDialog.Viewport>
      </BaseAlertDialog.Portal>
    </BaseAlertDialog.Root>
  );
}

export function AlertDialogClose({ size = 'lg', ...props }: ButtonProps) {
  return <BaseAlertDialog.Close render={<Button size={size} {...props} />} />;
}
