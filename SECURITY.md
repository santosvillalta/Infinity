# Segurança — como avisar de uma falha

Se você achou uma falha de segurança na loja da Infinity Technology (acesso a dado de outra pessoa, pagamento, painel, login, arquivo
privado, segredo exposto), **avise em particular, sem publicar os detalhes**.

## Como avisar
1. **Pelo GitHub:** neste repositório, aba *Security* → *Report a vulnerability* (aviso privado), quando a opção aparecer.
2. **Pelo contato da loja:** use o WhatsApp ou o e-mail de contato que a própria loja publica (rodapé e páginas institucionais). Diga só que quer
   falar de segurança; os detalhes vão depois, em conversa direta.

## O que NÃO fazer
- Não abra *issue* nem PR público com a falha.
- Não coloque no aviso senha, chave, token, dado de cliente ou caminho do computador de ninguém. Descreva o caminho para reproduzir
  (tela, passo a passo, o que apareceu) com dados fictícios.
- Não teste em dado de cliente real nem derrube o servidor.

## O que acontece depois
O aviso vai para o dono do projeto e para a coordenação técnica. A falha é registrada como risco (`docs/06-riscos-e-bugs/RISK_REGISTER.md`),
corrigida com teste e revisão independente antes de entrar (`CLAUDE.md`), e quem avisou recebe a resposta pelo mesmo canal.
Se houver dado pessoal envolvido, o dono segue o [`PLANO_DE_EMERGENCIA.md`](docs/07-lancamento/PLANO_DE_EMERGENCIA.md) (inclui avisar
clientes e a ANPD quando a lei exigir).

## Onde está a base de segurança do projeto
[`docs/05-seguranca/SECURITY_BASELINE.md`](docs/05-seguranca/SECURITY_BASELINE.md) e
[`docs/05-seguranca/THREAT_MODEL_ADMIN.md`](docs/05-seguranca/THREAT_MODEL_ADMIN.md).
