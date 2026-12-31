import StarterKit from '@tiptap/starter-kit';

import { PastedText } from '../editor/pastedText';
import { TypedMarkdown } from '../editor/typedMarkdown';

// v1's page editor reads and writes this schema, so whatever is written here opens there.
export const pageExtensions = [StarterKit, PastedText, TypedMarkdown];
