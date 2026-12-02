import type { ButtonHTMLAttributes, ReactNode } from "react";

type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "ghost" | "danger";
  children: ReactNode;
};

export function Button({ variant = "ghost", className = "", children, type, ...rest }: Props) {
  const kind = variant === "primary" ? "btn-primary" : variant === "danger" ? "btn-danger" : "btn-ghost";
  return (
    <button type={type ?? "button"} className={`btn ${kind} ${className}`} {...rest}>
      {children}
    </button>
  );
}
