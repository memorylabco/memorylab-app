import type { ReactNode } from 'react';
import { LogoIcon } from 'webapp-v2/src/components/icons';

const Logo = ({ size }: { size: number }) => <LogoIcon className="tour-logo" size={size} viewBox="-28 -11 156 156" strokeWidth="11" />;

/** The side panel, drawn small beside what it is about. */
export function PanelPicture({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="tour-panel" role="img" aria-label={label}>
      <div className="tour-panel-header">
        <Logo size={22} /> Memory Lab
      </div>
      <div className="tour-panel-body">{children}</div>
    </div>
  );
}

/** Chrome's right-click menu. */
export function MenuPicture() {
  return (
    <div className="tour-menu" aria-hidden="true">
      <span>Copy</span>
      <span data-chosen>
        <Logo size={16} /> Save to Memory Lab
      </span>
    </div>
  );
}

/** An article, whose text is only lines. */
export function PageLines({ title }: { title: string }) {
  return (
    <div className="tour-article" aria-hidden="true">
      <strong>{title}</strong>
      {['92%', '100%', '84%', '96%', '70%'].map((width) => (
        <i key={width} style={{ width }} />
      ))}
    </div>
  );
}

/** Chrome's toolbar with its list of extensions open. */
export function PinPicture() {
  return (
    <div className="tour-toolbar" aria-hidden="true">
      <div className="tour-address">
        <span>en.wikipedia.org/wiki/Octopus</span>
        <span className="tour-puzzle">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round">
            <path d="M9 4h3a2 2 0 0 1 4 0h3v4a2 2 0 0 1 0 4v4h-4a2 2 0 0 0-4 0H5v-4a2 2 0 0 0 0-4V4h4z" />
          </svg>
        </span>
      </div>
      <div className="tour-extensions">
        <small>Extensions</small>
        <span className="tour-extension">
          <Logo size={20} />
          <span>Memory Lab</span>
          <span className="tour-pin">
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M12 17v5M8 3h8l-1 6 3 4H6l3-4-1-6z" />
            </svg>
          </span>
        </span>
      </div>
    </div>
  );
}
