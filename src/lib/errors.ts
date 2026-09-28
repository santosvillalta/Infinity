/** Erros de domínio → mensagens claras no painel (nunca vazam detalhes internos ao público). */
export class DomainError extends Error {
  constructor(message: string, public readonly code: string, public readonly field?: string) { super(message); this.name = "DomainError"; }
}
export class NotFoundError extends DomainError { constructor(what: string) { super(`${what} não encontrado(a)`, "not_found"); } }
export class ConflictError extends DomainError { constructor(message: string, field?: string) { super(message, "conflict", field); } }
export class ValidationError extends DomainError { constructor(message: string, field?: string) { super(message, "validation", field); } }
