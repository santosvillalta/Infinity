"use client";
import { Button } from "./ui";

/** Botão de ação destrutiva: pede confirmação antes de enviar o formulário. */
export function ConfirmButton({ message, children, size = "sm", variant = "danger" }: { message: string; children: React.ReactNode; size?: "sm" | "md"; variant?: "danger" | "secondary" | "primary" }) {
  return (
    <Button type="submit" size={size} variant={variant} onClick={(e) => { if (!window.confirm(message)) e.preventDefault(); }}>
      {children}
    </Button>
  );
}
