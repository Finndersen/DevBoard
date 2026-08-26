"""Tests for ClaudePluginInterface CLI operations."""

import json
from unittest.mock import AsyncMock, patch

import pytest

from devboard.agents.plugin_interface import ClaudePluginInterface, PluginOperationError
from devboard.integrations.shell import ShellCommandError, ShellCommandResult


def _make_result(stdout: str = "", stderr: str = "", returncode: int = 0) -> ShellCommandResult:
    return ShellCommandResult(stdout=stdout, stderr=stderr, returncode=returncode)


VALID_PLUGIN = {
    "id": "engineering-core@perk",
    "version": "1.8.4",
    "scope": "user",
    "enabled": True,
    "installPath": "/Users/dev/.claude/plugins/cache/perk/engineering-core/1.8.4",
    "installedAt": "2026-03-18T00:37:07.290Z",
    "lastUpdated": "2026-08-21T11:34:32.151Z",
}

# Real-world entry from `claude plugin list --json`: a skill installed outside the plugin
# marketplace has no installedAt/lastUpdated at all. These are legitimately optional, not
# an error.
SKILL_WITHOUT_TIMESTAMPS = {
    "id": "superset@skills-dir",
    "version": "0.3.0",
    "scope": "user",
    "enabled": True,
    "installPath": "/Users/dev/.claude/skills/superset",
}

# Missing a genuinely required field (installPath) — a real schema mismatch.
MALFORMED_ENTRY = {
    "id": "broken@perk",
    "version": "1.0.0",
    "scope": "user",
    "enabled": True,
}


class TestListPlugins:
    """Tests for ClaudePluginInterface.list_plugins."""

    @pytest.mark.asyncio
    async def test_returns_parsed_plugins_for_valid_output(self):
        output = json.dumps([VALID_PLUGIN])
        with patch(
            "devboard.agents.plugin_interface.execute_shell_command",
            new=AsyncMock(return_value=_make_result(stdout=output)),
        ):
            result = await ClaudePluginInterface().list_plugins()

        assert len(result) == 1
        assert result[0].id == "engineering-core@perk"
        assert result[0].installed_at is not None

    @pytest.mark.asyncio
    async def test_entry_missing_timestamps_does_not_hide_other_plugins(self):
        """A plugin/skill entry with no installedAt/lastUpdated must not wipe the whole list."""
        output = json.dumps([VALID_PLUGIN, SKILL_WITHOUT_TIMESTAMPS])
        with patch(
            "devboard.agents.plugin_interface.execute_shell_command",
            new=AsyncMock(return_value=_make_result(stdout=output)),
        ):
            result = await ClaudePluginInterface().list_plugins()

        ids = {p.id for p in result}
        assert ids == {"engineering-core@perk", "superset@skills-dir"}
        skill = next(p for p in result if p.id == "superset@skills-dir")
        assert skill.installed_at is None
        assert skill.last_updated is None

    @pytest.mark.asyncio
    async def test_raises_on_invalid_json(self):
        """A malformed CLI output must not silently look like 'no plugins installed'."""
        with patch(
            "devboard.agents.plugin_interface.execute_shell_command",
            new=AsyncMock(return_value=_make_result(stdout="not json")),
        ):
            with pytest.raises(PluginOperationError):
                await ClaudePluginInterface().list_plugins()

    @pytest.mark.asyncio
    async def test_raises_on_shell_command_error(self):
        with patch(
            "devboard.agents.plugin_interface.execute_shell_command",
            new=AsyncMock(side_effect=ShellCommandError("claude not found")),
        ):
            with pytest.raises(PluginOperationError, match="claude not found"):
                await ClaudePluginInterface().list_plugins()

    @pytest.mark.asyncio
    async def test_raises_when_command_fails(self):
        with patch(
            "devboard.agents.plugin_interface.execute_shell_command",
            new=AsyncMock(return_value=_make_result(stderr="error", returncode=1)),
        ):
            with pytest.raises(PluginOperationError, match="error"):
                await ClaudePluginInterface().list_plugins()

    @pytest.mark.asyncio
    async def test_raises_on_genuinely_malformed_entry(self):
        """A real schema mismatch (missing a required field) must surface, not vanish."""
        output = json.dumps([VALID_PLUGIN, MALFORMED_ENTRY])
        with patch(
            "devboard.agents.plugin_interface.execute_shell_command",
            new=AsyncMock(return_value=_make_result(stdout=output)),
        ):
            with pytest.raises(PluginOperationError):
                await ClaudePluginInterface().list_plugins()


class TestGetPluginDetails:
    """Tests for ClaudePluginInterface.get_plugin_details."""

    @pytest.mark.asyncio
    async def test_returns_stdout_on_success(self):
        with patch(
            "devboard.agents.plugin_interface.execute_shell_command",
            new=AsyncMock(return_value=_make_result(stdout="details text")),
        ):
            result = await ClaudePluginInterface().get_plugin_details("engineering-core@perk")

        assert result == "details text"

    @pytest.mark.asyncio
    async def test_raises_on_command_failure(self):
        with patch(
            "devboard.agents.plugin_interface.execute_shell_command",
            new=AsyncMock(return_value=_make_result(stderr="not found", returncode=1)),
        ):
            with pytest.raises(PluginOperationError, match="not found"):
                await ClaudePluginInterface().get_plugin_details("missing@perk")
