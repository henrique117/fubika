#!/usr/bin/env bash
# ==============================================================================
# Prepara um Ubuntu/Debian novo para receber o Fubika. Roda uma vez, como root.
# ==============================================================================
#
#   preparar-servidor.sh "ssh-ed25519 AAAA... deploy" [PASTA]
#
# O primeiro argumento é a chave PÚBLICA do deploy; PASTA é o DEPLOY_PATH
# (padrão /opt/fubika). Instala Docker e rsync, cria o usuário `deploy`, 2 GB de
# swap e o firewall (22, 80, 443). Pode ser repetido sem efeito colateral.
#
# Não mexe na configuração do SSH: conferir o acesso por chave antes de desligar
# o login por senha é um passo manual, para ninguém ficar trancado para fora.
# ==============================================================================
set -euo pipefail

CHAVE="${1:-}"
PASTA="${2:-/opt/fubika}"
[ "$(id -u)" -eq 0 ] || { echo "rode como root" >&2; exit 1; }
case "$CHAVE" in
ssh-ed25519\ * | ssh-rsa\ * | ecdsa-*\ *) ;;
*) echo "uso: $0 \"<chave pública do deploy>\" [PASTA]" >&2; exit 1 ;;
esac

export DEBIAN_FRONTEND=noninteractive
apt-get update -q
apt-get install -yq ca-certificates curl git rsync ufw unattended-upgrades

if ! docker compose version >/dev/null 2>&1; then
    . /etc/os-release
    install -m 0755 -d /etc/apt/keyrings
    curl -fsSL "https://download.docker.com/linux/$ID/gpg" -o /etc/apt/keyrings/docker.asc
    chmod a+r /etc/apt/keyrings/docker.asc
    echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/$ID $VERSION_CODENAME stable" \
        >/etc/apt/sources.list.d/docker.list
    apt-get update -q
    apt-get install -yq docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
fi
systemctl enable --now docker

id deploy >/dev/null 2>&1 || useradd -m -s /bin/bash deploy
usermod -aG docker deploy # equivale a root na máquina: proteja a chave
install -d -m 700 -o deploy -g deploy /home/deploy/.ssh
touch /home/deploy/.ssh/authorized_keys
grep -qxF "$CHAVE" /home/deploy/.ssh/authorized_keys || echo "$CHAVE" >>/home/deploy/.ssh/authorized_keys
chown deploy:deploy /home/deploy/.ssh/authorized_keys
chmod 600 /home/deploy/.ssh/authorized_keys

install -d -o deploy -g deploy "$PASTA"

if [ -z "$(swapon --show --noheadings)" ]; then
    fallocate -l 2G /swapfile
    chmod 600 /swapfile
    mkswap /swapfile >/dev/null
    swapon /swapfile
    grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >>/etc/fstab
fi

ufw allow OpenSSH
ufw allow 80/tcp
ufw allow 443/tcp
ufw allow 443/udp
ufw --force enable

echo
echo "Pronto: $(docker --version), $(docker compose version)"
echo "Arquitetura: $(uname -m) (as imagens são publicadas para x86_64)"
echo "DEPLOY_PATH=$PASTA, SSH_USER=deploy"
