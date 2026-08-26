"""Tests for ClaudeCodeMcpInterface MCP server operations."""

from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from devboard.agents.mcp_interface import ClaudeCodeMcpInterface
from devboard.api.schemas.claude_code import McpServerStatus, McpServerType
from devboard.integrations.shell import ShellCommandError, ShellCommandResult


def _make_result(stdout: str = "", stderr: str = "", returncode: int = 0) -> ShellCommandResult:
    return ShellCommandResult(stdout=stdout, stderr=stderr, returncode=returncode)


class TestListMcpServers:
    """Tests for ClaudeCodeMcpInterface.list_mcp_servers."""

    @pytest.mark.asyncio
    async def test_returns_parsed_servers_for_valid_output(self):
        output = (
            "my-server: https://example.com/mcp - Connected\nlocal-tool: /usr/bin/my-tool arg1 - Needs authentication\n"
        )
        with patch(
            "devboard.agents.mcp_interface.execute_shell_command",
            new=AsyncMock(return_value=_make_result(stdout=output)),
        ):
            result = await ClaudeCodeMcpInterface().list_mcp_servers()

        assert len(result) == 2

        remote = next(s for s in result if s.name == "my-server")
        assert remote.status == McpServerStatus.connected
        assert remote.type == McpServerType.remote
        assert remote.url_or_command == "https://example.com/mcp"

        local = next(s for s in result if s.name == "local-tool")
        assert local.status == McpServerStatus.needs_auth
        assert local.type == McpServerType.local

    @pytest.mark.asyncio
    async def test_returns_empty_list_for_empty_output(self):
        with patch(
            "devboard.agents.mcp_interface.execute_shell_command",
            new=AsyncMock(return_value=_make_result(stdout="")),
        ):
            result = await ClaudeCodeMcpInterface().list_mcp_servers()

        assert result == []

    @pytest.mark.asyncio
    async def test_returns_empty_list_on_command_failure(self):
        with patch(
            "devboard.agents.mcp_interface.execute_shell_command",
            new=AsyncMock(return_value=_make_result(stdout="", stderr="error", returncode=1)),
        ):
            result = await ClaudeCodeMcpInterface().list_mcp_servers()

        assert result == []

    @pytest.mark.asyncio
    async def test_returns_empty_list_on_shell_error(self):
        with patch(
            "devboard.agents.mcp_interface.execute_shell_command",
            new=AsyncMock(side_effect=ShellCommandError("command not found")),
        ):
            result = await ClaudeCodeMcpInterface().list_mcp_servers()

        assert result == []

    @pytest.mark.asyncio
    async def test_uses_60s_timeout(self):
        mock_cmd = AsyncMock(return_value=_make_result(stdout=""))
        with patch("devboard.agents.mcp_interface.execute_shell_command", new=mock_cmd):
            await ClaudeCodeMcpInterface().list_mcp_servers()

        mock_cmd.assert_called_once()
        _, kwargs = mock_cmd.call_args
        assert kwargs.get("timeout") == 60.0


class TestGetMcpServerStatus:
    """Tests for ClaudeCodeMcpInterface.get_mcp_server_status."""

    @pytest.mark.asyncio
    async def test_connected_symbol_returns_connected(self):
        output = "my-server:\n  Scope: local\n  Status: \u2714 Connected\n  Type: http\n"
        with patch(
            "devboard.agents.mcp_interface.execute_shell_command",
            new=AsyncMock(return_value=_make_result(stdout=output)),
        ):
            status = await ClaudeCodeMcpInterface().get_mcp_server_status("my-server")

        assert status == McpServerStatus.connected

    @pytest.mark.asyncio
    async def test_needs_auth_symbol_returns_needs_auth(self):
        output = "my-server:\n  Scope: local\n  Status: ! Needs authentication\n"
        with patch(
            "devboard.agents.mcp_interface.execute_shell_command",
            new=AsyncMock(return_value=_make_result(stdout=output)),
        ):
            status = await ClaudeCodeMcpInterface().get_mcp_server_status("my-server")

        assert status == McpServerStatus.needs_auth

    @pytest.mark.asyncio
    async def test_unknown_status_text_returns_failed(self):
        output = "my-server:\n  Status: ? Something unexpected\n"
        with patch(
            "devboard.agents.mcp_interface.execute_shell_command",
            new=AsyncMock(return_value=_make_result(stdout=output)),
        ):
            status = await ClaudeCodeMcpInterface().get_mcp_server_status("my-server")

        assert status == McpServerStatus.failed

    @pytest.mark.asyncio
    async def test_missing_status_line_returns_failed(self):
        output = "my-server:\n  Scope: local\n"
        with patch(
            "devboard.agents.mcp_interface.execute_shell_command",
            new=AsyncMock(return_value=_make_result(stdout=output)),
        ):
            status = await ClaudeCodeMcpInterface().get_mcp_server_status("my-server")

        assert status == McpServerStatus.failed

    @pytest.mark.asyncio
    async def test_shell_error_returns_failed(self):
        with patch(
            "devboard.agents.mcp_interface.execute_shell_command",
            new=AsyncMock(side_effect=ShellCommandError("timeout")),
        ):
            status = await ClaudeCodeMcpInterface().get_mcp_server_status("my-server")

        assert status == McpServerStatus.failed


class TestInitiateMcpAuth:
    """Tests for ClaudeCodeMcpInterface.initiate_mcp_auth."""

    @pytest.mark.asyncio
    async def test_fires_background_task_without_blocking(self):
        mock_task = MagicMock()
        shell_mock = AsyncMock(return_value=_make_result())

        with patch("devboard.agents.mcp_interface.execute_shell_command", new=shell_mock):
            with patch("devboard.agents.mcp_interface.asyncio.create_task", return_value=mock_task) as mock_create_task:
                ClaudeCodeMcpInterface().initiate_mcp_auth("my-server")

        mock_create_task.assert_called_once()
        # Shell command should NOT have been awaited directly — create_task wraps the coroutine
        shell_mock.assert_not_awaited()

    def test_returns_none_immediately(self):
        """initiate_mcp_auth is synchronous and returns None immediately."""
        with patch("devboard.agents.mcp_interface.asyncio.create_task"):
            result = ClaudeCodeMcpInterface().initiate_mcp_auth("my-server")

        assert result is None
