"""Configuração mínima para importar o app sem .env, banco nem Redis."""

from __future__ import annotations

import os

TEST_ENV = {
    "APP_HOST": "127.0.0.1",
    "APP_PORT": "10000",
    "DB_HOST": "127.0.0.1",
    "DB_PORT": "3306",
    "DB_USER": "test",
    "DB_PASS": "test",
    "DB_NAME": "test",
    "REDIS_HOST": "127.0.0.1",
    "REDIS_PORT": "6379",
    "REDIS_USER": "default",
    "REDIS_PASS": "test",
    "REDIS_DB": "0",
    "DOMAIN": "test.local",
    "MIRROR_SEARCH_ENDPOINT": "http://mirror.invalid/search",
    "MIRROR_DOWNLOAD_ENDPOINT": "http://mirror.invalid/d",
    "COMMAND_PREFIX": "!",
    "SEASONAL_BGS": "",
    "MENU_ICON_URL": "",
    "MENU_ONCLICK_URL": "",
    "DATADOG_API_KEY": "",
    "DATADOG_APP_KEY": "",
    "DEBUG": "False",
    "REDIRECT_OSU_URLS": "False",
    "PP_CACHED_ACCS": "100",
    "DISALLOWED_NAMES": "",
    "DISALLOWED_PASSWORDS": "",
    "DISALLOW_OLD_CLIENTS": "False",
    "DISALLOW_INGAME_REGISTRATION": "True",
    "DISCORD_AUDIT_LOG_WEBHOOK": "",
    "AUTOMATICALLY_REPORT_PROBLEMS": "False",
    "LOG_WITH_COLORS": "False",
    "DEVELOPER_MODE": "False",
}
# sobrescreve em vez de completar: os testes nunca devem usar um .env real
os.environ.update(TEST_ENV)
