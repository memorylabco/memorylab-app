import { Button as BaseButton } from '@base-ui/react/button';
import type { ComponentProps } from 'react';
import './Button.css';

export type ButtonVariant = 'primary' | 'accent' | 'secondary' | 'danger' | 'danger-outline' | 'ghost';
export type ButtonSize = 'sm' | 'md' | 'lg';

export type ButtonProps = ComponentProps<typeof BaseButton> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
  iconOnly?: boolean;
};

export function Button({ variant = 'secondary', size = 'md', iconOnly = false, className, ...props }: ButtonProps) {
  return (
    <BaseButton
      {...props}
      className={(state) =>
        ['ml-button', typeof className === 'function' ? className(state) : className].filter(Boolean).join(' ')
      }
      data-variant={variant}
      data-size={size}
      data-icon-only={iconOnly || undefined}
    />
  );
}
