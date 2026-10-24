#!/usr/bin/env bash
# Passo 2: SSH só por chave, sem senha e sem root. Rode SÓ depois de provar, numa conexão NOVA, que
# `ssh infinity@<servidor>` entra com a chave e que `sudo -n true` funciona (senão você se tranca para fora).
# Socorro se trancar: hPanel → VPS → "redefinir a configuração do SSH" (volta o sshd_config padrão).
set -euo pipefail
[ "$(id -u)" -eq 0 ] || { echo "rode como root (sudo)"; exit 1; }
USUARIO="${USUARIO:-infinity}"
# nome de usuário Linux simples: vai para sudoers, AllowUsers e caminhos — nada de espaço, barra ou opção
[[ "$USUARIO" =~ ^[a-z_][a-z0-9_-]*$ ]] || { echo "USUARIO inválido (use ^[a-z_][a-z0-9_-]*$)"; exit 1; }
[ -s /home/$USUARIO/.ssh/authorized_keys ] || { echo "sem chave em /home/$USUARIO/.ssh/authorized_keys — abortado"; exit 1; }
# 00- = lido primeiro; no sshd a 1ª ocorrência vale, então nada de 50-cloud-init etc. reabre a senha
cat > /etc/ssh/sshd_config.d/00-infinity.conf <<EOF
PermitRootLogin no
PasswordAuthentication no
KbdInteractiveAuthentication no
PubkeyAuthentication yes
AuthenticationMethods publickey
PermitEmptyPasswords no
X11Forwarding no
MaxAuthTries 3
AllowUsers $USUARIO
EOF
sshd -t
systemctl reload ssh
sshd -T | grep -E '^(permitrootlogin|passwordauthentication|kbdinteractiveauthentication|allowusers) '
