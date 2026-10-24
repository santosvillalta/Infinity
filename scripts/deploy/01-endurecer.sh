#!/usr/bin/env bash
# Implantação no VPS (docs/07-lancamento/IMPLANTACAO_SERVIDOR.md §2) — passo 1: endurecer um Ubuntu novo.
# Rode como root, UMA vez, num servidor recém-criado: `sudo bash 01-endurecer.sh`.
# Faz: atualizações + unattended-upgrades; usuário `infinity` (sudo sem senha, só chave SSH — a chave do root é copiada);
# fuso America/Sao_Paulo + NTP (V-28); fail2ban no SSH; firewall (22 aberto; 80/443 só das faixas do Cloudflare).
# NÃO fecha o SSH do root nem a senha: isso é o 02-ssh-so-chave.sh, depois de provar que a chave entra no usuário novo.
# Idempotente: rodar de novo não duplica nada.
set -euo pipefail
[ "$(id -u)" -eq 0 ] || { echo "rode como root (sudo)"; exit 1; }
DIR="$(cd "$(dirname "$0")" && pwd)"
USUARIO="${USUARIO:-infinity}"
# nome de usuário Linux simples: vai para sudoers, AllowUsers e caminhos — nada de espaço, barra ou opção
[[ "$USUARIO" =~ ^[a-z_][a-z0-9_-]*$ ]] || { echo "USUARIO inválido (use ^[a-z_][a-z0-9_-]*$)"; exit 1; }
export DEBIAN_FRONTEND=noninteractive

echo "== atualizações"
apt-get update -q
apt-get -y -q -o Dpkg::Options::=--force-confdef -o Dpkg::Options::=--force-confold upgrade
apt-get -y -q install unattended-upgrades fail2ban ufw curl ca-certificates gnupg git openssl
# só atualizações de SEGURANÇA automáticas (padrão do Ubuntu); reinício automático DESLIGADO (o dono escolhe a hora)
cat > /etc/apt/apt.conf.d/20auto-upgrades <<'EOF'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
APT::Periodic::AutocleanInterval "7";
EOF

echo "== fuso e relógio (V-28)"
timedatectl set-timezone America/Sao_Paulo
timedatectl set-ntp true
# o cron guarda o fuso de quando subiu: sem reiniciar, "04:17" seria 04:17 UTC (provado no servidor em 23/10/2026)
systemctl restart cron

echo "== usuário $USUARIO"
id "$USUARIO" >/dev/null 2>&1 || adduser --disabled-password --gecos "" "$USUARIO"
usermod -aG sudo "$USUARIO"
# sudo sem senha: o usuário não TEM senha (só chave SSH). Quem tem a chave já é o administrador do servidor.
echo "$USUARIO ALL=(ALL) NOPASSWD:ALL" > /etc/sudoers.d/90-$USUARIO
chmod 440 /etc/sudoers.d/90-$USUARIO
visudo -cf /etc/sudoers.d/90-$USUARIO
install -d -m 700 -o "$USUARIO" -g "$USUARIO" /home/$USUARIO/.ssh
if [ -s /home/$USUARIO/.ssh/authorized_keys ]; then
  echo "chaves do $USUARIO já existem — mantidas (rodar de novo não as troca pelas do root)"
elif [ -s /root/.ssh/authorized_keys ]; then
  install -m 600 -o "$USUARIO" -g "$USUARIO" /root/.ssh/authorized_keys /home/$USUARIO/.ssh/authorized_keys
else
  echo "AVISO: /root/.ssh/authorized_keys vazio — cadastre a chave pública no hPanel antes"; exit 1
fi

echo "== fail2ban (SSH)"
cat > /etc/fail2ban/jail.d/infinity.local <<'EOF'
[DEFAULT]
backend = systemd
bantime = 1h
findtime = 10m
maxretry = 5

[sshd]
enabled = true
EOF
systemctl enable --now fail2ban
systemctl restart fail2ban

echo "== firewall"
ufw default deny incoming
ufw default allow outgoing
ufw allow 22/tcp comment 'ssh'
ufw --force enable
bash "$DIR/cloudflare-ips.sh"

echo "== pronto. Próximo: provar 'ssh $USUARIO@<servidor>' com a chave e só então rodar 02-ssh-so-chave.sh"
