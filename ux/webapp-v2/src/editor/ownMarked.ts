import { Lexer, Marked, type marked } from 'marked';

// TipTap adds its extensions to one marked for the whole page, where these would change how the note editor reads.
export function ownMarked() {
  const own = new Marked();
  class OwnLexer extends Lexer {
    constructor(options = own.defaults) {
      super(options);
    }
  }
  return Object.assign(own, { Lexer: OwnLexer }) as unknown as typeof marked;
}
