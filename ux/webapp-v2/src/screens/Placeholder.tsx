import type { ReactNode } from 'react';
import './Placeholder.css';

// Stands in for a screen until its own issue builds it.
export function Placeholder({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="screen-placeholder">
      <h1>{title}</h1>
      {children}
    </div>
  );
}
