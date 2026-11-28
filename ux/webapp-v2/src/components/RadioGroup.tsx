import { Radio } from '@base-ui/react/radio';
import { RadioGroup as BaseRadioGroup } from '@base-ui/react/radio-group';
import { useId, type ReactNode } from 'react';
import { CheckIcon } from './icons';
import './RadioGroup.css';

export type RadioOption<Value extends string> = {
  value: Value;
  label: string;
  description?: ReactNode;
  // A swatch's fill, which is data such as a deck's colour rather than a theme colour.
  color?: string;
};

export type RadioGroupProps<Value extends string> = {
  label: ReactNode;
  options: readonly RadioOption<Value>[];
  value: Value;
  onValueChange: (value: Value) => void;
  variant?: 'cards' | 'swatches';
  disabled?: boolean;
};

export function RadioGroup<Value extends string>({
  label,
  options,
  value,
  onValueChange,
  variant = 'cards',
  disabled,
}: RadioGroupProps<Value>) {
  const id = useId();
  return (
    <div className="ml-radio-field">
      <div id={`${id}-label`} className="ml-radio-legend" data-variant={variant}>
        {label}
      </div>
      <BaseRadioGroup
        aria-labelledby={`${id}-label`}
        className="ml-radio-group"
        data-variant={variant}
        value={value}
        disabled={disabled}
        onValueChange={(next) => onValueChange(next as Value)}
      >
        {options.map((option, index) =>
          variant === 'swatches' ? (
            <Radio.Root
              key={option.value}
              value={option.value}
              aria-label={option.label}
              className="ml-swatch"
              style={{ background: option.color }}
            >
              <Radio.Indicator className="ml-swatch-indicator">
                <CheckIcon />
              </Radio.Indicator>
            </Radio.Root>
          ) : (
            <label key={option.value} className="ml-radio-card">
              <Radio.Root
                value={option.value}
                aria-labelledby={`${id}-${index}`}
                aria-describedby={option.description ? `${id}-${index}-description` : undefined}
                className="ml-radio"
              >
                <Radio.Indicator className="ml-radio-dot" />
              </Radio.Root>
              <span className="ml-radio-text">
                <span id={`${id}-${index}`} className="ml-radio-label">
                  {option.label}
                </span>
                {option.description && (
                  <span id={`${id}-${index}-description`} className="ml-radio-description">
                    {option.description}
                  </span>
                )}
              </span>
            </label>
          ),
        )}
      </BaseRadioGroup>
    </div>
  );
}
