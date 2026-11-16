#!/bin/bash
# Manual redeploy on the VPS.
set -e

git pull
docker compose build
docker compose up -d --remove-orphans
