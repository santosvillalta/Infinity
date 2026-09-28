import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
/** Junta classes resolvendo conflitos do Tailwind (padrão shadcn/ui). */
export const cn = (...inputs: ClassValue[]) => twMerge(clsx(inputs));
