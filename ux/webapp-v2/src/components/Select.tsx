import { Select as BaseSelect } from '@base-ui/react/select';
import { CheckIcon, ChevronDownIcon } from './icons';
import './popup.css';
import './Select.css';

export type SelectItem<Value extends string> = { value: Value; label: string };

export type SelectProps<Value extends string> = {
  label: string;
  hideLabel?: boolean;
  items: readonly SelectItem<Value>[];
  value: Value;
  onValueChange: (value: Value) => void;
  disabled?: boolean;
  /** The id of text that describes the choice, beside the label. */
  describedBy?: string;
};

export function Select<Value extends string>({ label, hideLabel, items, value, onValueChange, disabled, describedBy }: SelectProps<Value>) {
  return (
    <BaseSelect.Root
      items={items as SelectItem<Value>[]}
      value={value}
      onValueChange={(next) => {
        if (next !== null) onValueChange(next as Value);
      }}
      disabled={disabled}
    >
      <BaseSelect.Label className={hideLabel ? 'ml-visually-hidden' : 'ml-select-label'}>{label}</BaseSelect.Label>
      <BaseSelect.Trigger className="ml-select" aria-describedby={describedBy}>
        <BaseSelect.Value />
        <BaseSelect.Icon className="ml-select-icon">
          <ChevronDownIcon />
        </BaseSelect.Icon>
      </BaseSelect.Trigger>
      <BaseSelect.Portal>
        <BaseSelect.Positioner sideOffset={6} alignItemWithTrigger={false} align="end">
          <BaseSelect.Popup className="ml-popup ml-select-popup">
            <BaseSelect.List>
              {items.map((item) => (
                <BaseSelect.Item key={item.value} value={item.value} className="ml-popup-item ml-select-item">
                  <BaseSelect.ItemText className="ml-select-item-text">{item.label}</BaseSelect.ItemText>
                  <BaseSelect.ItemIndicator className="ml-select-indicator">
                    <CheckIcon size={16} />
                  </BaseSelect.ItemIndicator>
                </BaseSelect.Item>
              ))}
            </BaseSelect.List>
          </BaseSelect.Popup>
        </BaseSelect.Positioner>
      </BaseSelect.Portal>
    </BaseSelect.Root>
  );
}
