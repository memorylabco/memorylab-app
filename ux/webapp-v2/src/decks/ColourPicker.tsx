import { deckSwatches } from '@memorylab/core';

import { RadioGroup } from '../components/RadioGroup';

const options = deckSwatches.map((swatch) => ({ value: swatch.hex, label: swatch.name, color: swatch.hex }));

/** One of the six deck colours, as the hex the phone and v1 store. */
export function ColourPicker({ value, onChange }: { value: string; onChange: (hex: string) => void }) {
  // A colour another app stored in another case is still that swatch.
  const picked = options.find((option) => option.value.toLowerCase() === value.toLowerCase())?.value ?? '';
  return <RadioGroup label="Colour" variant="swatches" options={options} value={picked} onValueChange={onChange} />;
}
