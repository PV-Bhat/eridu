"""Slow tests (the random harness, mutants and long games) run only with --slow.

Run them when the engine's mechanics change: eridu/machine.py, engine.py, automation.py, rules.py or traders.py.
For other changes (manual text, viewer, docs, tools), the default run is enough."""

import pytest


def pytest_addoption(parser):
    parser.addoption("--slow", action="store_true", help="also run the slow tests (engine mechanics changed)")


def pytest_configure(config):
    config.addinivalue_line("markers", "slow: a slow test; it runs only with --slow")


def pytest_collection_modifyitems(config, items):
    if config.getoption("--slow"):
        return
    skip = pytest.mark.skip(reason="slow: run with --slow when the engine's mechanics change")
    for item in items:
        if "slow" in item.keywords:
            item.add_marker(skip)
