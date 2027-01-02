import type { ReactNode } from 'react';
import { CheckIcon } from 'webapp-v2/src/components/icons';
import './saving.css';

/** Says what was saved, and the site it is from. */
export const SavedStatus = ({ title, host, children }: { title: string; host?: string; children?: ReactNode }) => (
  <div className="saved-status">
    <span className="saved-check">
      <CheckIcon size={14} />
    </span>
    <div className="saved-where" role="status">
      <strong>{title}</strong>
      {host && <span>From {host}</span>}
    </div>
    {children}
  </div>
);
