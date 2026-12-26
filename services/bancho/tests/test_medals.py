from __future__ import annotations

from pathlib import Path

import httpx
import respx

from app import medals
from app.medals import PNG_SIGNATURE
from app.medals import download_missing
from app.medals import medal_filenames

PNG = PNG_SIGNATURE + b"imagem"


async def run_round(directory: Path, not_found: set[str] | None = None) -> int:
    async with httpx.AsyncClient() as client:
        return await download_missing(
            client,
            directory,
            set() if not_found is None else not_found,
        )


@respx.mock
async def test_downloads_every_medal(tmp_path: Path) -> None:
    respx.get(url__startswith=medals.MEDALS_URL).respond(content=PNG)

    assert await run_round(tmp_path) == 0
    assert {p.name for p in tmp_path.iterdir()} == set(medal_filenames())


@respx.mock
async def test_resumes_only_what_is_missing(tmp_path: Path) -> None:
    names = medal_filenames()
    for name in names[:-2]:
        (tmp_path / name).write_bytes(PNG)
    route = respx.get(url__startswith=medals.MEDALS_URL).respond(content=PNG)

    assert await run_round(tmp_path) == 0
    assert route.call_count == 2


@respx.mock
async def test_gives_up_the_round_when_site_is_down(tmp_path: Path) -> None:
    route = respx.get(url__startswith=medals.MEDALS_URL).mock(
        side_effect=httpx.ReadTimeout("lento"),
    )

    assert await run_round(tmp_path) == len(medal_filenames())
    assert route.call_count == medals.MAX_CONSECUTIVE_FAILURES
    assert list(tmp_path.iterdir()) == []


@respx.mock
async def test_single_failure_does_not_stop_the_others(tmp_path: Path) -> None:
    first = medal_filenames()[0]
    respx.get(f"{medals.MEDALS_URL}/{first}").respond(503)
    respx.get(url__startswith=medals.MEDALS_URL).respond(content=PNG)

    assert await run_round(tmp_path) == 1
    assert not (tmp_path / first).exists()


@respx.mock
async def test_missing_on_osu_is_not_retried(tmp_path: Path) -> None:
    respx.get(url__startswith=medals.MEDALS_URL).respond(404)
    not_found: set[str] = set()

    assert await run_round(tmp_path, not_found) == 0
    assert not_found == set(medal_filenames())


@respx.mock
async def test_rejects_content_that_is_not_an_image(tmp_path: Path) -> None:
    respx.get(url__startswith=medals.MEDALS_URL).respond(content=b"<html>")

    assert await run_round(tmp_path) == len(medal_filenames())
    assert list(tmp_path.iterdir()) == []
