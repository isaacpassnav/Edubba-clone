import { clsx } from "clsx";
import type { ButtonHTMLAttributes } from "react";

/** Variantes visuales del botón. */
export type ButtonVariant = "primary" | "secondary" | "ghost";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
}

const variantClasses: Record<ButtonVariant, string> = {
  primary: "bg-teal-600 text-white hover:bg-teal-500",
  secondary: "bg-slate-700 text-white hover:bg-slate-600",
  ghost: "bg-transparent text-slate-200 hover:bg-slate-800",
};

/**
 * Botón base de MEDEX. Componente de ejemplo del scaffold; el subagente
 * `frontend` extenderá esta librería con la base de shadcn/ui.
 *
 * @param variant estilo visual del botón
 * @returns elemento button accesible con clases Tailwind
 */
export function Button({
  variant = "primary",
  className,
  type = "button",
  ...props
}: ButtonProps): JSX.Element {
  return (
    <button
      type={type}
      className={clsx(
        "inline-flex items-center justify-center rounded-md px-4 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400 disabled:pointer-events-none disabled:opacity-50",
        variantClasses[variant],
        className,
      )}
      {...props}
    />
  );
}
