#!/usr/bin/env bash
# Senha da PORTA do site na fase 0 (fechado ao público): o navegador pede usuário `infinity` + esta senha antes de mostrar
# qualquer página. Quem escolhe é o DONO, com entrada escondida; o servidor guarda só o resumo (SHA-512 crypt).
# Uso (no PowerShell do PC do dono):  ssh -t -i $HOME\.ssh\infinity_vps infinity@<IP> sudo infinity-senha-porta
# Trocar = rodar de novo. Sem senha definida, ninguém entra (o arquivo vazio recusa todas).
set -euo pipefail
[ "$(id -u)" -eq 0 ] || { echo "rode com sudo"; exit 1; }
[ -t 0 ] || { echo "rode num terminal (ssh -t ...)"; exit 2; }
ARQ=/etc/nginx/infinity-porta.htpasswd
USUARIO=infinity
printf 'Nova senha da porta (mín. 16 caracteres; não aparece na tela): '; IFS= read -rs S1; echo
printf 'Repita a senha: '; IFS= read -rs S2; echo
[ "$S1" = "$S2" ] || { echo "as duas não batem — nada mudou"; exit 1; }
[ "${#S1}" -ge 16 ] || { echo "curta demais (mínimo 16) — nada mudou"; exit 1; }
case "$S1" in *:*) echo "não use ':' — nada mudou"; exit 1;; esac
H="$(printf '%s' "$S1" | openssl passwd -6 -stdin)"
unset S1 S2
tmp="$(mktemp /etc/nginx/.porta.XXXXXX)"
printf '%s:%s\n' "$USUARIO" "$H" > "$tmp"
chown root:www-data "$tmp"; chmod 640 "$tmp"; mv "$tmp" "$ARQ"
nginx -t -q && systemctl reload nginx
echo "senha da porta definida. No navegador: usuário '$USUARIO' e a senha que você escolheu."
