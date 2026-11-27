#!/usr/bin/env bash
# One-time setup for a fresh Ubuntu server (Oracle Always Free ARM or any VPS).
# Usage on the server:  bash setup-server.sh git@github.com:<you>/esplora.git
set -euo pipefail
REPO="${1:?Pass your repo SSH URL, e.g. git@github.com:you/esplora.git}"

echo "== Updating system and enabling automatic security updates"
sudo apt-get update -y && sudo DEBIAN_FRONTEND=noninteractive apt-get upgrade -y
sudo DEBIAN_FRONTEND=noninteractive apt-get install -y git unattended-upgrades
sudo dpkg-reconfigure -f noninteractive unattended-upgrades

echo "== Installing Docker"
if ! command -v docker >/dev/null; then curl -fsSL https://get.docker.com | sudo sh; fi
sudo usermod -aG docker "$USER"
sudo systemctl enable --now docker

echo "== 2 GB swap (keeps builds from running out of memory)"
if ! swapon --show | grep -q /swapfile; then
  sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile
  echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab >/dev/null
fi

echo "== Deploy key so the server can pull your private repo"
if [ ! -f ~/.ssh/esplora_deploy ]; then
  ssh-keygen -t ed25519 -N "" -C "esplora-server" -f ~/.ssh/esplora_deploy >/dev/null
  printf 'Host github.com\n  IdentityFile ~/.ssh/esplora_deploy\n  IdentitiesOnly yes\n' >> ~/.ssh/config
  ssh-keyscan github.com >> ~/.ssh/known_hosts 2>/dev/null
fi
echo
echo "---------------------------------------------------------------"
echo "Add this as a READ-ONLY deploy key in GitHub:"
echo "  repo → Settings → Deploy keys → Add deploy key"
echo
cat ~/.ssh/esplora_deploy.pub
echo "---------------------------------------------------------------"
read -rp "Press Enter once the deploy key is added… "

if [ ! -d ~/esplora ]; then git clone "$REPO" ~/esplora; fi
cd ~/esplora
[ -f .env ] || cp .env.example .env
echo
echo "Done. Next: edit ~/esplora/.env (nano ~/esplora/.env), then run:"
echo "  newgrp docker   # or log out and back in"
echo "  cd ~/esplora && docker compose -f docker-compose.prod.yml up -d --build"
