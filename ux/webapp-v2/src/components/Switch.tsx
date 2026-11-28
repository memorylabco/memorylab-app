import { Field } from '@base-ui/react/field';
import { Switch as BaseSwitch } from '@base-ui/react/switch';
import type { ReactNode } from 'react';
import './Switch.css';

export type SwitchProps = {
  label: ReactNode;
  description?: ReactNode;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
};

export function Switch({ label, description, checked, onCheckedChange, disabled }: SwitchProps) {
  return (
    <Field.Root className="ml-switch-row" disabled={disabled}>
      <span className="ml-switch-text">
        <Field.Label className="ml-switch-label">{label}</Field.Label>
        {description && <Field.Description className="ml-switch-description">{description}</Field.Description>}
      </span>
      <BaseSwitch.Root
        className="ml-switch"
        checked={checked}
        onCheckedChange={(next) => onCheckedChange(next)}
        nativeButton
        render={<button type="button" />}
      >
        <BaseSwitch.Thumb className="ml-switch-thumb" />
      </BaseSwitch.Root>
    </Field.Root>
  );
}
