#!/usr/bin/env bash
# Retry only a caller-supplied immutable/reviewed public image reference.
set -euo pipefail

image="${1:-}"
attempts="${YOSO_DOCKER_PULL_ATTEMPTS:-4}"
initial_delay="${YOSO_DOCKER_PULL_INITIAL_DELAY_SECONDS:-15}"

if [[ -z "$image" || "$image" == -* ]]; then
  echo "A Docker image reference is required." >&2
  exit 2
fi
if [[ ! "$attempts" =~ ^[1-9][0-9]*$ ]] || (( attempts > 10 )); then
  echo "YOSO_DOCKER_PULL_ATTEMPTS must be between 1 and 10." >&2
  exit 2
fi
if [[ ! "$initial_delay" =~ ^[0-9]+$ ]] || (( initial_delay > 300 )); then
  echo "YOSO_DOCKER_PULL_INITIAL_DELAY_SECONDS must be between 0 and 300." >&2
  exit 2
fi

for (( attempt = 1; attempt <= attempts; attempt++ )); do
  if docker pull "$image"; then
    exit 0
  fi
  if (( attempt == attempts )); then
    echo "Docker image pull failed after ${attempts} attempts: ${image}" >&2
    exit 1
  fi
  delay=$(( initial_delay * (2 ** (attempt - 1)) ))
  (( delay > 300 )) && delay=300
  echo "Docker image pull failed (${attempt}/${attempts}); retrying in ${delay}s: ${image}" >&2
  (( delay > 0 )) && sleep "$delay"
done
