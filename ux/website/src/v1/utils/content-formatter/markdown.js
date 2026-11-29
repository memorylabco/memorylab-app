import { Marked } from 'marked';
import { noteLinkExtension, sourceCitationExtension, mentionExtension } from './extensions';

const EXTENSION_DEFS = {
  noteLink: noteLinkExtension,
  sourceCitation: sourceCitationExtension,
  mention: mentionExtension,
};

const DEFAULT_EXTENSIONS = ['noteLink', 'sourceCitation'];

// ─── Cached Marked instances (one per unique extension combination) ───────────

const instanceCache = new Map();

function getMarked(extensions) {
  const key = [...extensions].sort().join(',');
  if (!instanceCache.has(key)) {
    const instance = new Marked();
    for (const ext of extensions) {
      if (EXTENSION_DEFS[ext]) instance.use(EXTENSION_DEFS[ext]);
    }
    instanceCache.set(key, instance);
  }
  return instanceCache.get(key);
}

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Renders markdown to HTML.
 * @param {string}   content
 * @param {string[]} [extensions] - Syntax extensions to activate. Defaults to ['noteLink', 'sourceCitation'].
 */
export const formatMarkdown = (content, extensions = DEFAULT_EXTENSIONS) => {
  if (!content) return '';
  return getMarked(extensions).parse(content, { async: false, breaks: true });
};

/**
 * Renders inline markdown only (no block-level wrappers).
 * @param {string}   content
 * @param {string[]} [extensions] - Syntax extensions to activate. Defaults to ['noteLink', 'sourceCitation'].
 */
export const formatInlineMarkdown = (content, extensions = DEFAULT_EXTENSIONS) => {
  if (!content) return '';
  return getMarked(extensions).parseInline(content, { async: false });
};

/**
 * MUI sx styles for containers rendering marked HTML output.
 */
export const markdownSx = (theme) => ({
  wordBreak: 'break-word',
  counterReset: 'source-counter',
  '& p': {
    margin: '0 0 8px 0',
    '&:last-child': { marginBottom: 0 },
  },
  '& h1': { ...theme.typography.h1, marginTop: '16px', marginBottom: '16px'},
  '& h2': { ...theme.typography.h2, marginTop: '16px', marginBottom: '16px'},
  '& h3': { ...theme.typography.h3, marginTop: '16px', marginBottom: '16px'},
  '& h4': { ...theme.typography.h4, marginTop: '8px', marginBottom: '8px'},
  '& h5': { ...theme.typography.h5, marginTop: '8px', marginBottom: '8px'},
  '& h6': { ...theme.typography.h6, marginTop: '8px', marginBottom: '8px'},
  '& a': {
    color: theme.palette.primary.main,
    textDecoration: 'none',
  },
  '& code': {
    backgroundColor: 'rgba(0, 0, 0, 0.05)',
    padding: '2px 6px',
    borderRadius: '3px',
    fontFamily: 'monospace',
    fontSize: '0.9em',
  },
  '& pre': {
    backgroundColor: 'rgba(0, 0, 0, 0.05)',
    padding: '12px',
    borderRadius: '4px',
    overflow: 'auto',
    margin: '8px 0',
    '& code': {
      backgroundColor: 'transparent',
      padding: 0,
    },
  },
  '& blockquote': {
    borderLeft: `4px solid ${theme.palette.primary.main}`,
    paddingLeft: '12px',
    margin: '8px 0',
    color: theme.palette.text.secondary,
    fontStyle: 'italic',
  },
  '& ul, & ol': {
    paddingLeft: '24px',
    margin: '8px 0',
  },
  '& ul li': {
    marginBottom: '4px',
    display: 'list-item',
    listStyleType: 'disc',
  },
  '& ol li': {
    marginBottom: '4px',
    display: 'list-item',
    listStyleType: 'decimal',
  },
  '& hr': {
    border: 'none',
    borderTop: `1px solid ${theme.palette.divider}`,
    margin: '16px 0',
  },
  '& img': {
    maxWidth: '100%',
    height: 'auto',
    borderRadius: '4px',
  },
  '& table': {
    borderCollapse: 'collapse',
    width: '100%',
    margin: '8px 0',
  },
  '& th, & td': {
    border: `1px solid ${theme.palette.divider}`,
    padding: '8px',
    textAlign: 'left',
  },
  '& th': {
    fontWeight: 600,
    backgroundColor: 'rgba(0, 0, 0, 0.04)',
  },
  '& .note-link': {
    color: theme.palette.primary.dark,
    cursor: 'pointer',
    '&:hover': { opacity: 0.75 },
  },
  '& .note-link-pending': {
    color: theme.palette.text.disabled,
    cursor: 'pointer',
    '&:hover': { color: theme.palette.text.secondary },
  },
  '& .source-citation': {
    counterIncrement: 'source-counter',
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    height: '20px',
    minWidth: '20px',
    fontSize: '11px',
    backgroundColor: theme.palette.action.selected,
    color: theme.palette.text.primary,
    borderRadius: '16px',
    padding: '0 6px',
    margin: '0 2px',
    cursor: 'pointer',
    verticalAlign: 'middle',
    '&::before': {
      content: 'counter(source-counter)',
    },
    '&:hover': {
      backgroundColor: theme.palette.action.hover,
    },
  },
  // ─── Mention chips ────────────────────────────────────────────────────────
  '& .mention': {
    display: 'inline-block',
    borderRadius: '8px',
    padding: '2px 8px',
    fontSize: '0.875em',
    fontWeight: 500,
    lineHeight: '1.2',
    cursor: 'pointer',
    userSelect: 'none',
    verticalAlign: 'middle',
    whiteSpace: 'nowrap',
    // Default style (note) — overridden below by data-content-type
    backgroundColor: 'rgba(25, 118, 210, 0.10)',
    color: '#1565c0',
  },
  '& .mention[data-content-type="page"]': {
    backgroundColor: 'rgba(46, 125, 50, 0.10)',
    color: '#1b5e20',
  },
  '& .mention[data-content-type="topic"]': {
    backgroundColor: 'rgba(230, 81, 0, 0.10)',
    color: '#bf360c',
  },
  '& .mention[data-content-type="thread"]': {
    backgroundColor: 'rgba(106, 27, 154, 0.10)',
    color: '#4a148c',
  },
});
