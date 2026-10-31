-- SOMENTE LEITURA — rode no banco de PRODUÇÃO antes do deploy do R-184 (com a autorização do dono) e anote o resultado em docs/evidence/slug-redirect/.
-- A tabela slug_redirects só aceita endereço antigo no formato ^[a-z0-9-]+$ (até 120 caracteres). Slug de produto/categoria gravado antes da validação
-- (maiúscula, sublinhado, acento) não entra no histórico — o código NÃO falha por isso (normaliza para minúsculas ou pula), mas esse item não terá
-- redirecionamento do endereço antigo. Esta consulta conta/lista quem seria afetado.
SELECT 'produto' AS tipo, slug, length(slug) AS tamanho, (slug = lower(slug)) AS so_falta_minuscula
  FROM products WHERE slug !~ '^[a-z0-9-]+$' OR length(slug) > 120
UNION ALL
SELECT 'categoria', slug, length(slug), (slug = lower(slug))
  FROM categories WHERE slug !~ '^[a-z0-9-]+$' OR length(slug) > 120
ORDER BY 1, 2;
-- resultado vazio = nenhum slug legado fora do padrão: todo item novo-trocado terá histórico.
--
-- RESULTADO EM PRODUÇÃO: AINDA NÃO RODOU (pendente: Arq 19, com a autorização do dono, antes/no deploy do #187). Anote aqui a data e o resultado.
