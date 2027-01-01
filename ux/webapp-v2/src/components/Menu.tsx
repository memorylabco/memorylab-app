import { Menu as BaseMenu } from '@base-ui/react/menu';
import type { ReactElement, ReactNode } from 'react';
import { CheckIcon } from './icons';
import './popup.css';
import './Menu.css';

export type MenuProps = {
  trigger: ReactElement;
  children: ReactNode;
  side?: 'top' | 'bottom' | 'left' | 'right';
  align?: 'start' | 'center' | 'end';
};

export function Menu({ trigger, children, side = 'bottom', align = 'end' }: MenuProps) {
  return (
    <BaseMenu.Root>
      <BaseMenu.Trigger render={trigger} />
      <BaseMenu.Portal>
        <BaseMenu.Positioner side={side} align={align} sideOffset={8} collisionAvoidance={{ align: 'shift' }}>
          <BaseMenu.Popup className="ml-popup ml-menu">{children}</BaseMenu.Popup>
        </BaseMenu.Positioner>
      </BaseMenu.Portal>
    </BaseMenu.Root>
  );
}

export type MenuItemProps = {
  children: ReactNode;
  onClick?: () => void;
  icon?: ReactNode;
  danger?: boolean;
  disabled?: boolean;
  closeOnClick?: boolean;
};

export function MenuItem({ children, onClick, icon, danger, disabled, closeOnClick }: MenuItemProps) {
  return (
    <BaseMenu.Item
      className="ml-popup-item"
      data-danger={danger || undefined}
      onClick={onClick}
      disabled={disabled}
      closeOnClick={closeOnClick}
    >
      {icon}
      <span className="ml-menu-text">{children}</span>
    </BaseMenu.Item>
  );
}

export function MenuSeparator() {
  return <BaseMenu.Separator className="ml-popup-separator" />;
}

export type MenuRadioGroupProps = {
  label?: string;
  value: string;
  onValueChange: (value: string) => void;
  children: ReactNode;
};

export function MenuRadioGroup({ label, value, onValueChange, children }: MenuRadioGroupProps) {
  return (
    <BaseMenu.RadioGroup value={value} onValueChange={(next: string) => onValueChange(next)}>
      {label && <BaseMenu.GroupLabel className="ml-popup-label">{label}</BaseMenu.GroupLabel>}
      {children}
    </BaseMenu.RadioGroup>
  );
}

export function MenuRadioItem({ value, children }: { value: string; children: ReactNode }) {
  return (
    <BaseMenu.RadioItem value={value} className="ml-popup-item ml-menu-radio">
      <span className="ml-menu-text">{children}</span>
      <BaseMenu.RadioItemIndicator className="ml-menu-indicator">
        <CheckIcon size={16} />
      </BaseMenu.RadioItemIndicator>
    </BaseMenu.RadioItem>
  );
}

export type MenuCheckboxItemProps = {
  checked: boolean;
  onClick: () => void;
  icon?: ReactNode;
  children: ReactNode;
};

/** An item that turns something on or off, and closes the menu. */
export function MenuCheckboxItem({ checked, onClick, icon, children }: MenuCheckboxItemProps) {
  return (
    <BaseMenu.CheckboxItem checked={checked} onCheckedChange={onClick} closeOnClick className="ml-popup-item ml-menu-check">
      {icon}
      <span className="ml-menu-text">{children}</span>
      <BaseMenu.CheckboxItemIndicator className="ml-menu-indicator">
        <CheckIcon size={16} />
      </BaseMenu.CheckboxItemIndicator>
    </BaseMenu.CheckboxItem>
  );
}
