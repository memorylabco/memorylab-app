import { Popover as BasePopover } from '@base-ui/react/popover';
import type { ReactElement, ReactNode } from 'react';
import './popup.css';
import './Popover.css';

export type PopoverProps = {
  trigger: ReactElement;
  title: ReactNode;
  children: ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  side?: 'top' | 'bottom' | 'left' | 'right';
  align?: 'start' | 'center' | 'end';
};

export function Popover({ trigger, title, children, open, onOpenChange, side = 'bottom', align = 'end' }: PopoverProps) {
  return (
    <BasePopover.Root open={open} onOpenChange={onOpenChange ? (next) => onOpenChange(next) : undefined}>
      <BasePopover.Trigger render={trigger} />
      <BasePopover.Portal>
        {/* A popover may move from below its button to above it, but not beside it, where it would cover the buttons there. */}
        <BasePopover.Positioner side={side} align={align} sideOffset={8} collisionAvoidance={{ fallbackAxisSide: 'none' }}>
          <BasePopover.Popup className="ml-popup ml-popover">
            <BasePopover.Title className="ml-popover-title">{title}</BasePopover.Title>
            {children}
          </BasePopover.Popup>
        </BasePopover.Positioner>
      </BasePopover.Portal>
    </BasePopover.Root>
  );
}
