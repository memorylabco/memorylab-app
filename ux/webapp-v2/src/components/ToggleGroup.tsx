import { Toggle } from '@base-ui/react/toggle';
import { ToggleGroup as BaseToggleGroup } from '@base-ui/react/toggle-group';
import type { ReactNode } from 'react';
import './ToggleGroup.css';

export type ToggleOption<Value extends string> = { value: Value; label: ReactNode; 'aria-label'?: string };

export type ToggleGroupProps<Value extends string> = {
  options: readonly ToggleOption<Value>[];
  value: Value;
  onValueChange: (value: Value) => void;
  'aria-label'?: string;
  'aria-labelledby'?: string;
};

// One option is always pressed: pressing the pressed one again keeps it.
export function ToggleGroup<Value extends string>({ options, value, onValueChange, ...labelling }: ToggleGroupProps<Value>) {
  return (
    <BaseToggleGroup
      {...labelling}
      className="ml-toggle-group"
      value={[value]}
      onValueChange={(pressed) => {
        const next = pressed[0] as Value | undefined;
        if (next !== undefined) onValueChange(next);
      }}
    >
      {options.map((option) => (
        <Toggle key={option.value} value={option.value} aria-label={option['aria-label']} className="ml-toggle">
          {option.label}
        </Toggle>
      ))}
    </BaseToggleGroup>
  );
}
