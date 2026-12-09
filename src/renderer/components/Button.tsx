// Compatibility wrapper: older screens import this file, but every button is
// the design-system Button now, so there is one visual language in the app.
import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { Button as DsButton } from '../design-system';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'default' | 'ghost' | 'danger';
  children: ReactNode;
}

export default function Button({ variant = 'default', children, ...rest }: ButtonProps) {
  const mapped = variant === 'default' ? 'secondary' : variant;
  return (
    <DsButton variant={mapped} {...rest}>
      {children}
    </DsButton>
  );
}
