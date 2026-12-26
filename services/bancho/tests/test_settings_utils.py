from __future__ import annotations

from app.settings_utils import read_list


def test_read_list_ignores_blank_items() -> None:
    assert read_list("") == []
    assert read_list("a, b,,") == ["a", "b"]
