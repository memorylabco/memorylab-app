const modules = import.meta.glob('./content/*.jsx', { eager: true });

const SECTION_ORDER = ['Capture', 'Revise', 'Organize', 'Tools'];

const itemsBySection = {};
Object.values(modules).forEach(({ meta }) => {
  if (!meta) return;
  (itemsBySection[meta.section] ??= []).push(meta);
});

Object.values(itemsBySection).forEach((items) => items.sort((a, b) => a.order - b.order));

export const DOCS_NAV = SECTION_ORDER
  .filter((section) => itemsBySection[section])
  .map((section) => ({ section, items: itemsBySection[section] }));
