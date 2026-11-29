/**
 * Shared MUI sx styles for ProseMirror content inside Tiptap editors.
 * Spread into the `'& .ProseMirror'` sx key, then add editor-specific overrides.
 *
 * Includes: outline reset, heading typography, inline marks, list styles,
 * and the ai-suggestion decoration class.
 *
 * Does NOT include: paddingLeft, minHeight, placeholder styles, or `& p` rules
 * (those vary per editor and should be defined locally).
 */
export const proseMirrorContentSx = {
  outline: 'none',
  '& strong': { fontWeight: 'bold' },
  '& em': { fontStyle: 'italic' },
  '& .ai-suggestion': {
    backgroundColor: 'rgba(34, 197, 94, 0.15)',
    borderBottom: '2px solid rgba(34, 197, 94, 0.5)',
    borderRadius: '2px',
  },
  '& h1': (theme) => ({
    fontSize: theme.typography.h1.fontSize,
    fontWeight: theme.typography.h1.fontWeight,
    lineHeight: theme.typography.h1.lineHeight,
    marginTop: '1.5rem',
    marginBottom: '1.5rem',
  }),
  '& h2': (theme) => ({
    fontSize: theme.typography.h2.fontSize,
    fontWeight: theme.typography.h2.fontWeight,
    lineHeight: theme.typography.h2.lineHeight,
    marginTop: '1.25rem',
    marginBottom: '1.25rem',
  }),
  '& h3': (theme) => ({
    fontSize: theme.typography.h3.fontSize,
    fontWeight: theme.typography.h3.fontWeight,
    lineHeight: theme.typography.h3.lineHeight,
    marginTop: '0.75rem',
    marginBottom: '0.75rem',
  }),
  '& ul': {
    paddingLeft: '1.5rem',
    marginBottom: '1rem',
    '& li': { marginBottom: '0.25rem', listStyleType: 'disc' },
  },
  '& ol': {
    paddingLeft: '1.5rem',
    marginBottom: '1rem',
    '& li': { marginBottom: '0.25rem', listStyleType: 'decimal' },
  },
};
