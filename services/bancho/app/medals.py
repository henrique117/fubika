"""Download das imagens das medalhas, em segundo plano.

Roda depois do boot e nunca o bloqueia: com o osu! lento ou fora do ar, o
servidor funciona e só faltam as imagens. Cada rodada busca apenas o que ainda
não está no disco, então um download interrompido continua de onde parou.
"""

from __future__ import annotations

import asyncio
import os
from pathlib import Path

import httpx

from app.logging import Ansi
from app.logging import log

MEDALS_URL = "https://assets.ppy.sh/medals/client"
REQUEST_TIMEOUT = 15.0
RETRY_INTERVAL = 10 * 60
# Com o site fora do ar, não vale esperar o timeout de cada uma das imagens.
MAX_CONSECUTIVE_FAILURES = 5

PNG_SIGNATURE = b"\x89PNG\r\n\x1a\n"


def medal_filenames() -> list[str]:
    names: list[str] = []

    for resolution in ("", "@2x"):
        for mode in ("osu", "taiko", "fruits", "mania"):
            # only osu!std has 9 & 10 star pass/fc medals.
            for star_rating in range(1, 1 + (10 if mode == "osu" else 8)):
                names.append(f"{mode}-skill-pass-{star_rating}{resolution}.png")
                names.append(f"{mode}-skill-fc-{star_rating}{resolution}.png")

        for combo in (500, 750, 1000, 2000):
            names.append(f"osu-combo-{combo}{resolution}.png")

        for mod in (
            "suddendeath",
            "hidden",
            "perfect",
            "hardrock",
            "doubletime",
            "flashlight",
            "easy",
            "nofail",
            "nightcore",
            "halftime",
            "spunout",
        ):
            names.append(f"all-intro-{mod}{resolution}.png")

    return names


def _save(path: Path, content: bytes) -> None:
    # Troca atômica: uma queda no meio da escrita não deixa imagem cortada.
    partial = path.with_name(f"{path.name}.part")
    partial.write_bytes(content)
    os.replace(partial, path)


async def download_missing(
    client: httpx.AsyncClient,
    directory: Path,
    not_found: set[str],
) -> int:
    """Faz uma rodada e devolve quantas imagens ainda valem nova tentativa.

    Imagens que não existem no osu! (404) entram em `not_found` e saem da conta.
    """
    pending = [
        name
        for name in medal_filenames()
        if name not in not_found and not (directory / name).exists()
    ]
    remaining = len(pending)
    consecutive_failures = 0

    for name in pending:
        try:
            response = await client.get(f"{MEDALS_URL}/{name}")
            if response.status_code == 404:
                not_found.add(name)
                remaining -= 1
                continue

            response.raise_for_status()
            if not response.content.startswith(PNG_SIGNATURE):
                raise ValueError("a resposta não é um PNG")

            _save(directory / name, response.content)
        except (httpx.HTTPError, ValueError, OSError) as exc:
            log(f"Falha ao baixar a medalha {name}: {exc!r}", Ansi.LYELLOW)
            consecutive_failures += 1
            if consecutive_failures >= MAX_CONSECUTIVE_FAILURES:
                break
        else:
            remaining -= 1
            consecutive_failures = 0

    return remaining


async def download_medals(directory: Path) -> None:
    not_found: set[str] = set()

    async with httpx.AsyncClient(timeout=REQUEST_TIMEOUT) as client:
        while remaining := await download_missing(client, directory, not_found):
            log(
                f"Faltam {remaining} imagens de medalhas. "
                f"Nova tentativa em {RETRY_INTERVAL // 60} minutos.",
                Ansi.LYELLOW,
            )
            await asyncio.sleep(RETRY_INTERVAL)

    if not_found:
        log(f"Medalhas inexistentes no osu!: {sorted(not_found)}", Ansi.LYELLOW)
    log("Imagens das medalhas completas.", Ansi.LGREEN)
