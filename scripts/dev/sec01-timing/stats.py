# SEC-01 — estatística da medição de verify-timing.mjs (mediana, p10/p90, Mann-Whitney, bootstrap). Só leitura do JSON.
import json, sys, random, statistics as st
s = json.load(open(sys.argv[1])); NAMES = {"A":"inexistente","B":"existente/e-mail errado","C":"correto sem código ativo","D":"correto com código errado","E":"expirado","F":"consumido","G":"esgotado"}
q = lambda xs, p: sorted(xs)[int(p*(len(xs)-1))]
print(f"{'caso':28} {'n':>4} {'p10':>7} {'mediana':>8} {'p90':>7} {'média':>7}")
for c, xs in s.items(): print(f"{c} {NAMES[c]:26} {len(xs):4} {q(xs,.1):7.2f} {st.median(xs):8.2f} {q(xs,.9):7.2f} {st.mean(xs):7.2f}")
def mw(a, b):   # Mann-Whitney U → z (aprox. normal), sem scipy
    allv = sorted([(v,0) for v in a] + [(v,1) for v in b]); r = 0.0; i = 0
    while i < len(allv):
        j = i
        while j+1 < len(allv) and allv[j+1][0] == allv[i][0]: j += 1
        rank = (i + j)/2 + 1
        r += sum(rank for t in allv[i:j+1] if t[1] == 0); i = j+1
    n1, n2 = len(a), len(b); u = r - n1*(n1+1)/2; mu = n1*n2/2; sd = (n1*n2*(n1+n2+1)/12) ** .5
    return (u - mu)/sd, u/(n1*n2)   # z, probabilidade de A > B (AUC)
def boot(a, b, k=2000):
    d = sorted(st.median(random.choices(a, k=len(a))) - st.median(random.choices(b, k=len(b))) for _ in range(k)); return d[int(.025*k)], d[int(.975*k)]
print("\npar (o que vazaria)                                Δmediana  IC95% bootstrap      z(MW)   AUC")
for a, b, what in [("C","B","e-mail confere? (sem código ativo)"),("D","B","e-mail confere? (atacante pediu código antes)"),("A","B","número existe?"),("E","D","código expirado × ativo"),("F","D","consumido × ativo"),("G","D","esgotado × ativo")]:
    z, auc = mw(s[a], s[b]); lo, hi = boot(s[a], s[b])
    print(f"{a}×{b} {what:44} {st.median(s[a])-st.median(s[b]):+8.2f}  [{lo:+.2f}, {hi:+.2f}]  {z:+7.2f}  {auc:.3f}")
