#!/usr/bin/env bash
# ==============================================================================
# Fubika — deploy (lado do SERVIDOR)
# ==============================================================================
#
# Este script NÃO é copiado para o servidor: ele é enviado pelo STDIN de um
# `bash -s` por .github/scripts/deploy.sh, que injeta estas variáveis como
# linhas de atribuição logo antes do corpo abaixo:
#
#   DEPLOY_PATH   diretório da stack no servidor
#   TAG           tag das imagens a subir
#   GHCR_USER     usuário do docker login
#   GHCR_TOKEN    token do docker login
#
# Não há `docker compose -f ...` em lugar nenhum de propósito: o .env do
# servidor define COMPOSE_FILE e COMPOSE_PATH_SEPARATOR, então basta rodar
# `docker compose` a partir do DEPLOY_PATH para pegar os arquivos certos
# (base + override do ambiente).
# ==============================================================================

# shellcheck disable=SC2154  # DEPLOY_PATH/TAG/GHCR_* são injetadas pelo deploy.sh
set -euo pipefail

: "${DEPLOY_PATH:?DEPLOY_PATH não injetado}"
: "${TAG:?TAG não injetado}"
: "${GHCR_USER:?GHCR_USER não injetado}"
: "${GHCR_TOKEN:?GHCR_TOKEN não injetado}"

# A TAG entra num `sed` e numa linha do .env: só aceita o alfabeto de tags de
# imagem do Docker, nada de barra, aspas, `$` ou nova linha.
case "$TAG" in
  '' | *[!A-Za-z0-9._-]*)
    echo "TAG inválida para uma tag de imagem Docker: '$TAG'" >&2
    exit 1
    ;;
esac

cd "$DEPLOY_PATH"

# Sai do GHCR em qualquer desfecho (sucesso, erro ou sinal): o credential store
# do servidor não deve guardar o token do runner depois do deploy.
limpar() {
  docker logout ghcr.io >/dev/null 2>&1 || true
}
trap limpar EXIT

# ------------------------------------------------------ 0. stack antiga ---
# A stack anterior (infra/docker-compose.yml, com container_name fixo) usa as
# mesmas portas e o mesmo datadir do MySQL. As duas não podem rodar juntas.
if [ -n "$(docker ps -q --filter 'name=^/?fubika_mysql$')" ]; then
  echo "a stack antiga (fubika_mysql) ainda está no ar neste servidor." >&2
  echo "Siga infra/README.md, seção 'Primeira subida em produção'." >&2
  exit 1
fi

# ------------------------------------------------------------ 1. imagens ---
# A variável exportada vence a TAG do .env, que só é gravada depois que as
# migrations passam: se algo falhar até lá, o .env continua na versão no ar.
export TAG

echo "==> Login no GHCR"
# printf é builtin: o token não passa por argv de processo nenhum.
printf '%s' "$GHCR_TOKEN" | docker login ghcr.io -u "$GHCR_USER" --password-stdin

echo "==> docker compose pull"
docker compose pull

# --------------------------------------------------------- 2. permissões ---
# bancho, API e backup rodam como uid 1000, mas uma pasta de volume criada pelo
# Docker (ou pela stack antiga) nasce do root, e o bancho não passa do boot.
# O acerto roda num container root que monta SÓ as pastas desses serviços:
# mysql, redis e caddy têm outros donos e não entram aqui. Dispensa sudo no host.
echo "==> Conferindo o dono das pastas de dados"
pastas() {
  docker compose run --rm --no-deps -T -v "$DEPLOY_PATH/backups:/backups" "$@"
}
# `|| true`: o bancho no ar pode apagar um arquivo no meio da varredura. O que
# decide é a checagem seguinte, feita como o usuário real do serviço.
pastas --user 0:0 bancho \
  find .data /backups ! -uid 1000 -exec chown -h 1000:1000 {} + || true

if ! sem_escrita="$(pastas bancho find .data /backups -type d ! -writable)" ||
  [ -n "$sem_escrita" ]; then
  echo "::error::o uid 1000 não consegue escrever nas pastas de dados:" >&2
  printf '%s\n' "$sem_escrita" >&2
  echo "Veja infra/README.md, 'permissão nos volumes'." >&2
  echo "deploy interrompido antes de trocar os containers da aplicação" >&2
  exit 1
fi

# --------------------------------------------------------- 3. migrations ---
# Antes de trocar os containers: se uma migration falhar, o deploy para aqui e
# a API antiga continua atendendo. O start.sh da API repete o comando no boot,
# e aí já não há nada a aplicar.
echo "==> Subindo MySQL e Redis"
docker compose up -d --wait --wait-timeout 180 mysql redis

echo "==> Aplicando migrations"
if ! migrate_log="$(docker compose run --rm --no-deps -T api npx prisma migrate deploy 2>&1)"; then
  printf '%s\n' "$migrate_log" >&2
  case "$migrate_log" in
    *P3005*)
      echo "::error::o banco existe mas não tem histórico de migrations (P3005)." >&2
      echo "Rode o baseline uma única vez: infra/README.md, seção 'Baseline'." >&2
      ;;
  esac
  echo "deploy interrompido antes de trocar os containers da aplicação" >&2
  exit 1
fi
printf '%s\n' "$migrate_log"

# ------------------------------------------------------- 4. TAG no .env ---
# O .env do servidor é a fonte dos segredos e é mantido à mão: aqui só a linha
# TAG= é tocada, de forma idempotente (substitui se existe, acrescenta se não).
echo "==> Gravando TAG=$TAG no .env"
umask 077
env_tmp="$(mktemp "$DEPLOY_PATH/.env.deploy.XXXXXX")"
# shellcheck disable=SC2064  # expandir $env_tmp agora é o comportamento desejado
trap "rm -f '$env_tmp'; limpar" EXIT

if grep -qE '^[[:space:]]*TAG=' .env; then
  sed -E "s|^[[:space:]]*TAG=.*|TAG=$TAG|" .env >"$env_tmp"
else
  {
    cat .env
    printf '\n# Tag das imagens em uso neste ambiente (gravada pelo deploy do CI).\n'
    printf 'TAG=%s\n' "$TAG"
  } >"$env_tmp"
fi

# Rede de segurança antes de sobrescrever um arquivo com segredos.
if [ ! -s "$env_tmp" ] || ! grep -qE "^TAG=$TAG\$" "$env_tmp"; then
  echo "a reescrita do .env saiu errada; o .env original foi preservado" >&2
  exit 1
fi

# `cat >` e não `mv`: preserva inode, dono e permissões do .env original.
cat "$env_tmp" >.env
rm -f "$env_tmp"

# ------------------------------------------------------------- 5. subida ---
echo "==> docker compose up -d --remove-orphans"
docker compose up -d --remove-orphans

echo "==> Limpando imagens órfãs"
docker image prune -f

# -------------------------------------------------------------- 6. saúde ---
# Todo serviço precisa estar `running` e, se a imagem tem health check (mysql,
# redis, bancho, api e bot), `healthy`. O prazo cobre o primeiro boot do bancho,
# que baixa as medalhas. Quem entra em loop de restart falha bem antes disso.
HEALTH_TIMEOUT="${HEALTH_TIMEOUT:-660}"
MAX_RESTARTS=5

# "<status> <health> <restarts>" do container do serviço.
estado() {
  local id
  id="$(docker compose ps -a -q "$1" | head -n 1)"
  if [ -z "$id" ]; then
    echo "ausente - 0"
    return
  fi
  docker inspect -f \
    '{{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{else}}-{{end}} {{.RestartCount}}' \
    "$id" 2>/dev/null || echo "ausente - 0"
}

falhar() {
  echo "::error::deploy com falha: $1" >&2
  docker compose ps -a >&2 || true
  shift
  for servico in "$@"; do
    echo "--- últimas linhas do log: $servico" >&2
    docker compose logs --no-color --tail 60 "$servico" >&2 || true
  done
  exit 1
}

mapfile -t servicos < <(docker compose config --services)
[ "${#servicos[@]}" -gt 0 ] || falhar "docker compose não listou nenhum serviço"

# O contador de restarts sobrevive em containers que não foram recriados, então
# o que vale é a diferença desde agora.
declare -A restarts_iniciais
for s in "${servicos[@]}"; do
  read -r _ _ restarts_iniciais["$s"] <<<"$(estado "$s")"
done

echo "==> Aguardando os serviços ficarem saudáveis (até ${HEALTH_TIMEOUT}s)"
inicio=$SECONDS
estaveis=0
anterior=""
while :; do
  pendentes=()
  retrato=""
  for s in "${servicos[@]}"; do
    read -r status health restarts <<<"$(estado "$s")"
    retrato+="$s=$restarts "
    if [ $((restarts - restarts_iniciais["$s"])) -ge "$MAX_RESTARTS" ]; then
      falhar "$s está reiniciando em loop" "$s"
    fi
    if [ "$health" = unhealthy ]; then
      falhar "$s está unhealthy" "$s"
    fi
    if [ "$status" != running ] || { [ "$health" != healthy ] && [ "$health" != - ]; }; then
      pendentes+=("$s")
    fi
  done

  # Serviço sem health check em loop de restart aparece como `running` entre uma
  # queda e outra: só vale depois de 4 leituras seguidas sem restart novo.
  if [ "${#pendentes[@]}" -eq 0 ] && { [ "$estaveis" -eq 0 ] || [ "$retrato" = "$anterior" ]; }; then
    estaveis=$((estaveis + 1))
    [ "$estaveis" -ge 4 ] && break
  else
    estaveis=0
  fi
  anterior="$retrato"

  if [ $((SECONDS - inicio)) -ge "$HEALTH_TIMEOUT" ]; then
    falhar "sem ficar saudável em ${HEALTH_TIMEOUT}s: ${pendentes[*]:-instável}" "${pendentes[@]}"
  fi
  sleep 5
done

docker compose ps
echo "==> Stack saudável com TAG=$TAG"
