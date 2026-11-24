import type { ContentDocument } from './contentDocument';

export const deckSwatches = [
  { hex: '#FBA73B', name: 'Orange' },
  { hex: '#E9C46A', name: 'Yellow' },
  { hex: '#9CC3A3', name: 'Green' },
  { hex: '#7FA7D9', name: 'Blue' },
  { hex: '#B9A3D1', name: 'Purple' },
  { hex: '#E8A0A0', name: 'Pink' },
] as const;

type Customized = ContentDocument | null | undefined;

export function deckColor(deck: Customized): string | undefined {
  const color = deck?.customization?.color;
  return typeof color === 'string' ? color : undefined;
}

export function deckColorName(hex: string | undefined) {
  return deckSwatches.find((swatch) => swatch.hex.toLowerCase() === hex?.toLowerCase())?.name;
}

// Another app may keep other settings beside the colour.
export function withDeckColor(deck: Customized, color: string) {
  return { ...deck?.customization, color };
}
