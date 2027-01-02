import { useEffect, useRef, useState, type Ref } from 'react';
import { TextInput, type TextInputInstance, type TextInputProps } from 'react-native';

type Props = Omit<TextInputProps, 'multiline' | 'value' | 'onChangeText'> & { value: string; onChangeText(text: string): void; minHeight: number; ref?: Ref<TextInputInstance> };

/** A field as tall as its text, from `minHeight` up, whether that is typed or put there by the app. */
export function GrowingField({ value, onChangeText, minHeight, style, ...props }: Props) {
  const held = useRef(value);
  const [again, setAgain] = useState(false);

  // iOS measures text the app puts in a field before the field takes it, and measures again only once a prop changes.
  useEffect(() => {
    if (value === held.current) return;
    held.current = value;
    setAgain((current) => !current);
  }, [value]);

  return (
    <TextInput
      {...props}
      multiline
      value={value}
      onChangeText={(text) => {
        held.current = text;
        onChangeText(text);
      }}
      style={[style, { minHeight: again ? minHeight + 0.01 : minHeight }]}
    />
  );
}
