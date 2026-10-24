#!/usr/bin/env bash
# Passo 3: Docker Engine pelo repositório OFICIAL (download.docker.com), não o `docker.io` da distribuição.
# Confere antes se o repositório tem a versão do Ubuntu (codinome em /etc/os-release); se não tiver, para sem mexer em nada.
# A chave do repositório é conferida pela impressão digital publicada pelo Docker antes de entrar no apt.
set -euo pipefail
[ "$(id -u)" -eq 0 ] || { echo "rode como root (sudo)"; exit 1; }
USUARIO="${USUARIO:-infinity}"
# nome de usuário Linux simples: vai para sudoers, AllowUsers e caminhos — nada de espaço, barra ou opção
[[ "$USUARIO" =~ ^[a-z_][a-z0-9_-]*$ ]] || { echo "USUARIO inválido (use ^[a-z_][a-z0-9_-]*$)"; exit 1; }
. /etc/os-release
CODINOME="${UBUNTU_CODENAME:-$VERSION_CODENAME}"
DOCKER_FPR="9DC858229FC7DD38854AE2D88D81803C0EBFCD88"   # docs.docker.com/engine/install/ubuntu

if ! curl -fsS --max-time 20 -o /dev/null "https://download.docker.com/linux/ubuntu/dists/$CODINOME/stable/binary-amd64/Packages"; then
  echo "O repositório oficial do Docker ainda não tem o Ubuntu '$CODINOME'. Nada foi instalado."
  echo "Saídas: (a) reinstalar o VPS com Ubuntu 24.04 LTS pelo hPanel; (b) aguardar o Docker publicar. Ver IMPLANTACAO_SERVIDOR.md §3."
  exit 2
fi
# pacotes da distribuição que conflitam com os oficiais
for p in docker.io docker-doc docker-compose docker-compose-v2 podman-docker containerd runc; do
  dpkg -s "$p" >/dev/null 2>&1 && apt-get -y remove "$p"
done
install -m 0755 -d /etc/apt/keyrings
tmp="$(mktemp)"; trap 'rm -f "$tmp"' EXIT
curl -fsSL --max-time 20 https://download.docker.com/linux/ubuntu/gpg -o "$tmp"
gpg --show-keys --with-colons "$tmp" | grep -q "^fpr:::::::::$DOCKER_FPR:\$" || { echo "impressão digital da chave do Docker NÃO confere; abortado"; exit 1; }
install -m 0644 "$tmp" /etc/apt/keyrings/docker.asc
cat > /etc/apt/sources.list.d/docker.sources <<EOF
Types: deb
URIs: https://download.docker.com/linux/ubuntu
Suites: $CODINOME
Components: stable
Signed-By: /etc/apt/keyrings/docker.asc
EOF
apt-get update -q
DEBIAN_FRONTEND=noninteractive apt-get -y -q install docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
# logs dos contêineres com tamanho máximo (sem isso o disco enche devagar)
cat > /etc/docker/daemon.json <<'EOF'
{ "log-driver": "json-file", "log-opts": { "max-size": "20m", "max-file": "5" }, "live-restore": true }
EOF
systemctl enable --now docker
systemctl restart docker
usermod -aG docker "$USUARIO"
docker version --format 'Docker {{.Server.Version}}'
docker compose version
