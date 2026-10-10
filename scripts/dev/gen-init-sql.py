#!/usr/bin/env python3
"""Gera prisma/migrations/<init>/migration.sql a partir do schema.prisma.
Usado só porque o sandbox não baixa o schema-engine do Prisma. Na máquina do desenvolvedor,
`pnpm prisma migrate diff --from-migrations prisma/migrations --to-schema-datamodel prisma/schema.prisma --shadow-database-url $SHADOW_URL`
deve retornar "No difference detected" (ver docs/02-arquitetura/banco.md)."""
import re, sys
s=open('prisma/schema.prisma').read()
enums={m.group(1):[v.strip() for v in m.group(2).split()] for m in re.finditer(r'enum (\w+)\s*\{([^}]*)\}', s)}
model_names=set(re.findall(r'model (\w+)\s*\{', s))
def pgtype(t, attrs):
    dbm=re.search(r'@db\.(\w+)(?:\(([^)]*)\))?', attrs)
    if dbm:
        k,a=dbm.group(1),dbm.group(2)
        return {'Uuid':'uuid','Timestamptz':'timestamptz','Char':f'char({a})','Decimal':f'numeric({a})'}[k]
    return {'String':'text','Int':'integer','BigInt':'bigint','Boolean':'boolean','DateTime':'timestamptz','Json':'jsonb','Bytes':'bytea','Decimal':'numeric'}[t]
models=[]
for m in re.finditer(r'model (\w+)\s*\{([^}]*)\}', s):
    name, body = m.group(1), m.group(2)
    table=re.search(r'@@map\("(\w+)"\)', body).group(1)
    cols=[]; fks=[]; uniques=[]; indexes=[]; pk=None
    for line in body.splitlines():
        line=line.split('///')[0].strip()
        if not line or line.startswith('//'): continue
        if line.startswith('@@'):
            lst=re.search(r'\[([^\]]*)\]',line)
            items=[c.strip().split('(')[0] for c in lst.group(1).split(',')] if lst else []
            if line.startswith('@@id'): pk=items
            elif line.startswith('@@unique'): uniques.append(items)
            elif line.startswith('@@index'): indexes.append(items)
            continue
        parts=line.split(None,2); fname, ftype = parts[0], parts[1]; attrs=parts[2] if len(parts)>2 else ''
        base=ftype.rstrip('?[]')
        if base in model_names:
            rm=re.search(r'fields:\s*\[(\w+)\],\s*references:\s*\[(\w+)\](?:,\s*onDelete:\s*(\w+))?', attrs)
            if rm: fks.append((rm.group(1), base, rm.group(3) or 'Restrict'))
            continue
        if ftype.endswith('[]'): col_t=('uuid[]' if '@db.Uuid' in attrs else 'text[]'); default=' DEFAULT ARRAY[]::'+col_t
        else: col_t = f'"{base}"' if base in enums else pgtype(base, attrs)
        cm=re.search(r'@map\("(\w+)"\)', attrs); cname=cm.group(1) if cm else fname
        nullable=ftype.endswith('?'); default=default if ftype.endswith('[]') else ''
        dm=re.search(r'@default\(([^)]*\)?)\)', attrs)
        if dm:
            d=dm.group(1)
            if d=='uuid()': default=' DEFAULT gen_random_uuid()'
            elif d=='now()': default=' DEFAULT now()'
            elif d=='autoincrement()': col_t='bigserial'
            elif base in enums or not (d in ('true','false') or re.match(r'^-?\d+$',d)): default=f" DEFAULT '{d}'"
            else: default=f' DEFAULT {d}'
        sql=f'  "{cname}" {col_t}{"" if nullable else " NOT NULL"}{default}'
        if re.search(r'(^|\s)@id(\s|$)', attrs): sql+=' PRIMARY KEY'
        if re.search(r'(^|\s)@unique(\s|$)', attrs): sql+=' UNIQUE'
        cols.append((fname,cname,sql))
    models.append((name,table,cols,fks,uniques,indexes,pk))
def colname(model, field):
    for n,t,cols,*_ in models:
        if n==model:
            for f,c,_ in cols:
                if f==field: return c
    raise KeyError((model,field))
tbl={n:t for n,t,*_ in models}
out=['-- GERADO por scripts/dev/gen-init-sql.py a partir de prisma/schema.prisma (Etapa 4).',
     '-- Regras de domínio (índices parciais, checks, triggers, views) estão na migration seguinte.',
     'CREATE EXTENSION IF NOT EXISTS pgcrypto;','CREATE EXTENSION IF NOT EXISTS pg_trgm;','CREATE EXTENSION IF NOT EXISTS unaccent;','']
for e,vals in enums.items(): out.append(f'CREATE TYPE "{e}" AS ENUM ({", ".join(chr(39)+v+chr(39) for v in vals)});')
out.append('')
for name,table,cols,fks,uniques,indexes,pk in models:
    lines=[c[2] for c in cols]
    if pk: lines.append('  PRIMARY KEY ('+", ".join(f'"{colname(name,c)}"' for c in pk)+')')
    for u in uniques: lines.append('  UNIQUE ('+", ".join(f'"{colname(name,c)}"' for c in u)+')')
    out.append(f'CREATE TABLE "{table}" (\n'+",\n".join(lines)+'\n);')
    for ix in indexes: out.append(f'CREATE INDEX "{table}_{"_".join(colname(name,c) for c in ix)}_idx" ON "{table}" ('+", ".join(f'"{colname(name,c)}"' for c in ix)+');')
    out.append('')
for name,table,cols,fks,uniques,indexes,pk in models:
    for field,target,ondel in fks:
        act={'Cascade':'CASCADE','SetNull':'SET NULL','Restrict':'RESTRICT'}[ondel]
        out.append(f'ALTER TABLE "{table}" ADD CONSTRAINT "{table}_{colname(name,field)}_fkey" FOREIGN KEY ("{colname(name,field)}") REFERENCES "{tbl[target]}"("id") ON DELETE {act} ON UPDATE CASCADE;')
open(sys.argv[1],'w').write("\n".join(out)+"\n")
print(len(models),'tabelas,',len(enums),'enums')
