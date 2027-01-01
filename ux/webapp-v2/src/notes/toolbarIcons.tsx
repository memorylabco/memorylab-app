import type { ReactNode, SVGProps } from 'react';

function Icon({ children, strokeWidth = '2.2', ...props }: SVGProps<SVGSVGElement> & { children: ReactNode }) {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
    >
      {children}
    </svg>
  );
}

export const BoldIcon = () => (
  <Icon>
    <path d="M7 4h6a4 4 0 0 1 0 8H7z" />
    <path d="M7 12h7a4 4 0 0 1 0 8H7z" />
  </Icon>
);

export const ItalicIcon = () => (
  <Icon>
    <path d="M14 4h-4M14 20h-4M14 4l-4 16" />
  </Icon>
);

export const BulletListIcon = () => (
  <Icon>
    <path d="M9 6h11M9 12h11M9 18h11" />
    <path d="M4 6h.01M4 12h.01M4 18h.01" />
  </Icon>
);

export const NumberedListIcon = () => (
  <Icon>
    <path d="M10 6h10M10 12h10M10 18h10" />
    <path d="M4 5l1.5-1v5M3.5 14.5a1.5 1.5 0 1 1 2.5 1.2L3.5 19h3" />
  </Icon>
);

export const TableIcon = () => (
  <Icon>
    <path d="M4 5h16v14H4zM4 10h16M4 14.5h16M12 5v14" />
  </Icon>
);

export const CodeIcon = () => (
  <Icon>
    <path d="M8 8l-4 4 4 4M16 8l4 4-4 4" />
  </Icon>
);

// Upright, as the note's own options have the level dots beside it.
export const MoreToolsIcon = () => (
  <Icon strokeWidth="3.6">
    <path d="M12 5h.01M12 12h.01M12 19h.01" />
  </Icon>
);

export const NoteLinkIcon = ({ size = 18 }: { size?: number }) => (
  <Icon strokeWidth="2" width={size} height={size}>
    <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" />
    <path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />
  </Icon>
);

// The speech bubble the ⌘J prompt shows.
export const AskAiIcon = () => (
  <Icon width="16" height="16" strokeWidth="2">
    <path d="M4 5h16v11H10l-5 4v-4H4z" />
  </Icon>
);
