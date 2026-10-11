"""Numeração (decisão da coordenação, 11/10): a main segue no bloco 111–130; o "próximo trilho" passa para 131–140.
Uso: python numblock.py <scratchpad> [r101]  — roda na raiz do worktree."""
import sys; sys.path.insert(0, sys.argv[1]); from edhelp import rw
def fn(s):
    lines = s.split("\n")
    i = next(n for n, l in enumerate(lines) if l.startswith("| bloco 91–110 |"))
    old = "R-109 (PR #52), R-110 (PR #53: revisão independente); **próximo livre: R-111** |"
    assert old in lines[i], lines[i][-200:]
    lines[i] = lines[i].replace(old, "R-109 (PR #52), R-110 (PR #53: revisão independente); **bloco esgotado** |")
    j = next(n for n, l in enumerate(lines) if l.startswith("| bloco 111–120 | próximo trilho | livre |"))
    lines[j:j+1] = ["| bloco 111–130 | riscos da `main` (continuação da 91–110; decisão da coordenação, 11/10) | **próximo livre: R-111** |",
                    "| bloco 131–140 | próximo trilho | livre |"]
    if len(sys.argv) > 2 and sys.argv[2] == "r101":
        k = next(n for n, l in enumerate(lines) if l.startswith("| R-101 |"))
        o = "; resíduos no R-110 |"
        assert o in lines[k]
        lines[k] = lines[k].replace(o, "; conferência do delta (`7738bee`): exceção de pagamento aberta também conta como pendência (MÉDIA-A), retida só \"se estiver aprovada\" e com orientação para pendente/em análise (BAIXA-B e BAIXA-1 da conferência seguinte), disputa \"não devolva duas vezes\" (BAIXA-C); resíduos no R-110 |")
    return "\n".join(lines)
rw("docs/06-riscos-e-bugs/RISK_REGISTER.md", fn)
