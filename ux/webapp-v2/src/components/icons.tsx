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
