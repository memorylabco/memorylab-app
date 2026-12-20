/** The text without accents and in lower case, so a search finds "Café" by "cafe". */
export const fold = (text: string) => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase();
