/**
 * Custom marked inline extensions for the shared content formatter.
 * Each entry is a marked extension object suitable for `instance.use()`.
 */

export const noteLinkExtension = {
  extensions: [{
    name: 'noteLink',
    level: 'inline',
    start(src) { return src.indexOf('[['); },
    tokenizer(src) {
      // Resolved: [[noteId|text]]
      const resolved = /^\[\[([^\]|]+)\|([^\]]+)\]\]/.exec(src);
      if (resolved) return { type: 'noteLink', raw: resolved[0], noteId: resolved[1], text: resolved[2], pending: false };
      // Pending: [[title]] (no pipe — not yet linked to a real note)
      const pending = /^\[\[([^\]|]+)\]\]/.exec(src);
      if (pending) return { type: 'noteLink', raw: pending[0], noteId: null, text: pending[1], pending: true };
    },
    renderer(token) {
      if (token.pending) {
        return `<span class="note-link note-link-pending">${token.text}</span>`;
      }
      return `<span class="note-link" data-note-id="${token.noteId}">${token.text}</span>`;
    },
  }],
};

export const sourceCitationExtension = {
  extensions: [{
    name: 'sourceCitation',
    level: 'inline',
    start(src) { return src.indexOf('[source:'); },
    tokenizer(src) {
      const match = /^\[source:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\]/i.exec(src);
      if (match) return { type: 'sourceCitation', raw: match[0], chunkId: match[1] };
    },
    renderer(token) {
      return `<span class="source-citation" data-chunk-id="${token.chunkId}"></span>`;
    },
  }],
};

export const mentionExtension = {
  extensions: [{
    name: 'mention',
    level: 'inline',
    start(src) { return src.indexOf('[@'); },
    tokenizer(src) {
      const match = /^\[@([^\]|]+)\|([^\]]+)\]/.exec(src);
      if (match) return { type: 'mention', raw: match[0], contentId: match[1], contentTitle: match[2] };
    },
    renderer(token) {
      return `<span class="mention" data-mention-id="${token.contentId}" data-mention-title="${token.contentTitle}">@${token.contentTitle}</span>`;
    },
  }],
};
