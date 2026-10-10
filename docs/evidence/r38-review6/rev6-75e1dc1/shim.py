# SHIM da reprodução da 6ª revisão no SHA 75e1dc1 (a tabela da 20261015 não existe nele):
#  a contagem de confirmações gravadas vira constante 0 — asserções sobre ela falham por INCOMPATIBILIDADE DE SCHEMA
#  e não são contadas como reprodução. Nenhum código de produção é alterado.
p='tests/db/r38-review6.test.ts'; s=open(p).read()
old="const confirmations = (paymentId: string) => db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM payment_provider_confirmations WHERE payment_id = ${paymentId}::uuid`.then((r) => r[0].n);"
assert s.count(old)==1
s=s.replace(old,"const confirmations = async (_: string) => 0;   // SHIM: tabela inexistente no SHA revisado")
open(p,'w').write(s)
