import { searchText } from './search';

/** The text as search compares it and without accents, so a search finds "Café" by "cafe". */
export const fold = (text: string) => searchText(text.normalize('NFD').replace(/\p{Diacritic}/gu, ''));
