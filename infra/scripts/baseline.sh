#!/usr/bin/env bash
# ==============================================================================
# Baseline das migrations do Prisma — uso ÚNICO por banco
# ==============================================================================
#
# Bancos criados com `prisma db push` (como o de produção) não têm a tabela
# _prisma_migrations, e o `migrate deploy` se recusa a rodar neles (P3005). Este
# script confere se o banco já está igual ao resultado das migrations abaixo e,
# só nesse caso, as registra como aplicadas. Nenhuma tabela do Fubika é alterada.
#
#   infra/scripts/baseline.sh            só confere (somente leitura)
#   infra/scripts/baseline.sh --aplicar  confere, pede confirmação e registra
#
# Funciona com a stack antiga no ar: entra na rede do container do MySQL, sem
# depender do compose. Variáveis opcionais:
#   ENV_FILE         .env com DB_NAME/DB_USER/DB_PASS   (padrão: .env da raiz)
#   MYSQL_CONTAINER  container do MySQL                 (padrão: detectado)
#   API_IMAGE        imagem da API com o Prisma         (padrão: a da TAG do .env)
#
# Passo a passo em infra/README.md, seção "Baseline".
# ==============================================================================
set -euo pipefail

ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)"
. "$ROOT/infra/scripts/lib.sh"

# Lista FIXA: são as migrations que descrevem um banco criado pela versão
# antiga, e infra/baseline/schema.prisma é o schema dela. Não acrescente
# migrations novas aqui: elas precisam rodar de verdade, pelo `migrate deploy`.
MIGRATIONS=(20260217194145_init_db 20261120025028_sync_schema)
SCHEMA="$ROOT/infra/baseline/schema.prisma"

APLICAR=0
case "${1:-}" in
"") ;;
--aplicar) APLICAR=1 ;;
*)
    erro "uso: $0 [--aplicar]"
    exit 1
    ;;
esac

exigir_env_file
DB_NAME="$(exigir_env DB_NAME)"
DB_USER="$(exigir_env DB_USER)"
DB_PASS="$(exigir_env DB_PASS)"
API_IMAGE="${API_IMAGE:-ghcr.io/henrique117/fubika-api:$(env_get TAG latest)}"

if [ -z "${MYSQL_CONTAINER:-}" ]; then
    if [ -n "$(docker ps -q --filter 'name=^/?fubika_mysql$')" ]; then
        MYSQL_CONTAINER=fubika_mysql # stack antiga
    else
        MYSQL_CONTAINER="$(cd "$ROOT" && docker compose ps -q mysql)"
    fi
fi
[ -n "$MYSQL_CONTAINER" ] || {
    erro "nenhum container do MySQL no ar (defina MYSQL_CONTAINER se tiver outro nome)"
    exit 1
}

# Exportadas e passadas só pelo nome: a senha não aparece no `ps`.
export DATABASE_URL="mysql://$DB_USER:$DB_PASS@127.0.0.1:3306/$DB_NAME"
export MYSQL_PWD="$DB_PASS"

prisma() {
    docker run --rm --network "container:$MYSQL_CONTAINER" \
        -e DATABASE_URL -e NPM_CONFIG_UPDATE_NOTIFIER=false -v "$SCHEMA:/baseline/schema.prisma:ro" \
        "$API_IMAGE" npx prisma "$@"
}

consulta() {
    docker exec -e MYSQL_PWD "$MYSQL_CONTAINER" \
        mysql -h 127.0.0.1 -u "$DB_USER" -N -B "$DB_NAME" -e "$1"
}

info "banco: $DB_NAME em $MYSQL_CONTAINER"
info "imagem: $API_IMAGE"

tabelas="$(consulta "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name <> '_prisma_migrations'")"
if [ "$tabelas" -eq 0 ]; then
    ok "banco vazio: não precisa de baseline, o migrate deploy cria tudo"
    exit 0
fi

registradas=""
tem_historico="$(consulta "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = '_prisma_migrations'")"
if [ "$tem_historico" -ne 0 ]; then
    registradas="$(consulta "SELECT migration_name FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL")"
fi

faltando=()
for m in "${MIGRATIONS[@]}"; do
    grep -qx "$m" <<<"$registradas" || faltando+=("$m")
done
if [ "${#faltando[@]}" -eq 0 ]; then
    ok "baseline já feito: nada a fazer"
    exit 0
fi

info "comparando o banco com o schema do baseline..."
rc=0
diferenca="$(prisma migrate diff --from-schema-datasource /baseline/schema.prisma \
    --to-schema-datamodel /baseline/schema.prisma --script --exit-code)" || rc=$?
case "$rc" in
0) ok "o banco está idêntico ao resultado das migrations" ;;
2)
    erro "o banco NÃO está igual ao schema do baseline. Nada foi alterado."
    info "SQL que levaria o banco até ele (revise, não rode às cegas):"
    printf '%s\n' "$diferenca"
    exit 1
    ;;
*)
    erro "o prisma migrate diff falhou:"
    printf '%s\n' "$diferenca" >&2
    exit 1
    ;;
esac

if [ "$APLICAR" -eq 0 ]; then
    info "pronto para o baseline. Para registrar: $0 --aplicar"
    exit 0
fi

aviso "serão registradas como já aplicadas em $DB_NAME: ${faltando[*]}"
read -r -p "Tem um backup recente? Digite o nome do banco para continuar: " resposta
[ "$resposta" = "$DB_NAME" ] || {
    erro "cancelado: nada foi alterado"
    exit 1
}

for m in "${faltando[@]}"; do
    prisma migrate resolve --applied "$m"
done
ok "baseline feito. O próximo deploy aplica só as migrations novas."
