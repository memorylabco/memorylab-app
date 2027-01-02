import type { SVGProps } from 'react';

function Icon({ size = 18, ...props }: SVGProps<SVGSVGElement> & { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
    />
  );
}

export function CloseIcon(props: SVGProps<SVGSVGElement> & { size?: number }) {
  return (
    <Icon {...props}>
      <path d="M6 6l12 12M18 6L6 18" />
    </Icon>
  );
}

export function CheckIcon(props: SVGProps<SVGSVGElement> & { size?: number }) {
  return (
    <Icon strokeWidth="3" {...props}>
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </Icon>
  );
}

export function ChevronDownIcon(props: SVGProps<SVGSVGElement> & { size?: number }) {
  return (
    <Icon size={16} {...props}>
      <path d="M6 9l6 6 6-6" />
    </Icon>
  );
}

export function CardsIcon(props: SVGProps<SVGSVGElement> & { size?: number }) {
  return (
    <Icon size={14} strokeWidth="2" {...props}>
      <rect x="4" y="7" width="12" height="14" rx="2" />
      <path d="M8 3h10a2 2 0 0 1 2 2v12" />
    </Icon>
  );
}

export function SearchIcon(props: SVGProps<SVGSVGElement> & { size?: number }) {
  return (
    <Icon size={16} strokeWidth="2" {...props}>
      <circle cx="11" cy="11" r="7" />
      <path d="M20 20l-3.5-3.5" />
    </Icon>
  );
}

export function PlusIcon(props: SVGProps<SVGSVGElement> & { size?: number }) {
  return (
    <Icon size={16} {...props}>
      <path d="M12 5v14M5 12h14" />
    </Icon>
  );
}

type IconProps = SVGProps<SVGSVGElement> & { size?: number };

export function LogoIcon(props: IconProps) {
  return (
    <Icon size={22} viewBox="0 0 100 100" strokeWidth="10" {...props}>
      <path d="M14 64 A36 36 0 0 1 86 58 Q86 76 76 88" />
      <path d="M27 64 A23 23 0 0 1 73 60 Q73 76 76 88" />
      <path d="M40 64 A10 10 0 0 1 60 62 Q62 76 76 88" />
    </Icon>
  );
}

export function HideSidebarIcon(props: IconProps) {
  return (
    <Icon strokeWidth="2" {...props}>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M9 4v16M15 10l-2 2 2 2" />
    </Icon>
  );
}

export function ShowSidebarIcon(props: IconProps) {
  return (
    <Icon strokeWidth="2" {...props}>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M9 4v16M13 10l2 2-2 2" />
    </Icon>
  );
}

export function HomeIcon(props: IconProps) {
  return (
    <Icon strokeWidth="2" {...props}>
      <path d="M4 11l8-7 8 7v9a1 1 0 0 1-1 1h-5v-6h-4v6H5a1 1 0 0 1-1-1z" />
    </Icon>
  );
}

export function ReviseIcon(props: IconProps) {
  return (
    <Icon strokeWidth="2" {...props}>
      <rect x="4" y="7" width="12" height="14" rx="2" />
      <path d="M8 3h10a2 2 0 0 1 2 2v12" />
    </Icon>
  );
}

export function NotesIcon(props: IconProps) {
  return (
    <Icon strokeWidth="2" {...props}>
      <path d="M6 3h9l4 4v14H6z" />
      <path d="M14 3v5h5M9 13h7M9 17h5" />
    </Icon>
  );
}

export function ConnectionsIcon(props: IconProps) {
  return (
    <Icon strokeWidth="2" {...props}>
      <circle cx="6" cy="6" r="2.5" />
      <circle cx="18" cy="8" r="2.5" />
      <circle cx="10" cy="18" r="2.5" />
      <path d="M8.4 6.4l7.1 1.2M6.8 8.4l2.3 7.2M16.4 10l-4.6 6.1" />
    </Icon>
  );
}

export function ArchiveIcon(props: IconProps) {
  return (
    <Icon strokeWidth="2" {...props}>
      <rect x="3" y="4" width="18" height="5" rx="1" />
      <path d="M5 9v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9M10 13h4" />
    </Icon>
  );
}

export function PageIcon(props: IconProps) {
  return (
    <Icon size={16} strokeWidth="2" {...props}>
      <path d="M6 3h9l4 4v14H6z" />
      <path d="M14 3v5h5" />
    </Icon>
  );
}

export function ChevronRightIcon(props: IconProps) {
  return (
    <Icon size={12} strokeWidth="2.6" {...props}>
      <path d="M9 6l6 6-6 6" />
    </Icon>
  );
}

export function ChevronLeftIcon(props: IconProps) {
  return (
    <Icon size={12} strokeWidth="2.6" {...props}>
      <path d="M15 6l-6 6 6 6" />
    </Icon>
  );
}

export function SyncedIcon(props: IconProps) {
  return (
    <Icon strokeWidth="2" {...props}>
      <path d="M7 18a4.5 4.5 0 0 1-.6-9A6 6 0 0 1 18 9.5a4.3 4.3 0 0 1-.5 8.5z" />
      <path d="M9.5 13.5l2 2 3.5-3.5" />
    </Icon>
  );
}

export function OfflineIcon(props: IconProps) {
  return (
    <Icon size={16} strokeWidth="2" {...props}>
      <path d="M7 18a4.5 4.5 0 0 1-.6-9A6 6 0 0 1 18 9.5a4.3 4.3 0 0 1-.5 8.5z" />
      <path d="M3 3l18 18" />
    </Icon>
  );
}

export function StudyAIIcon(props: IconProps) {
  return (
    <Icon strokeWidth="2" {...props}>
      <path d="M4 5h16v11H10l-5 4v-4H4z" />
      <path d="M8.5 10.5h.01M12 10.5h.01M15.5 10.5h.01" />
    </Icon>
  );
}

export function ProfileIcon(props: IconProps) {
  return (
    <Icon strokeWidth="2" {...props}>
      <circle cx="12" cy="8" r="4" />
      <path d="M4 20c1.5-4 4.5-6 8-6s6.5 2 8 6" />
    </Icon>
  );
}
