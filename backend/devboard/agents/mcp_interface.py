"""Abstract interface for MCP server operations via agent engine CLI."""

from abc import ABC, abstractmethod

import logfire

from devboard.api.schemas.claude_code import McpServerResponse, McpServerStatus, McpServerType
from devboard.integrations.shell import ShellCommandError, execute_shell_command


class AgentEngineMcpInterface(ABC):
    """Abstract base class for MCP server status operations."""

    @abstractmethod
    async def list_mcp_servers(self) -> list[McpServerResponse]:
        """List all configured MCP servers with their current status."""
        pass

    @abstractmethod
    async def get_mcp_server_status(self, name: str) -> McpServerStatus:
        """Get the current status of a specific MCP server."""
        pass

    @abstractmethod
    async def initiate_mcp_auth(self, name: str) -> None:
        """Run the MCP server login flow to completion (or until it times out)."""
        pass


class ClaudeCodeMcpInterface(AgentEngineMcpInterface):
    """MCP interface implementation using Claude Code CLI shell commands."""

    async def list_mcp_servers(self) -> list[McpServerResponse]:
        """List MCP servers via `claude mcp list` (60s timeout)."""
        try:
            result = await execute_shell_command(["claude", "mcp", "list"], timeout=60.0, raise_on_error=False)
        except ShellCommandError:
            return []

        if not result.success:
            return []

        return self._parse_mcp_servers(result.stdout)

    async def get_mcp_server_status(self, name: str) -> McpServerStatus:
        """Get MCP server status via `claude mcp get <name>`."""
        try:
            result = await execute_shell_command(["claude", "mcp", "get", name], raise_on_error=False)
        except ShellCommandError:
            return McpServerStatus.failed

        return self._parse_server_status(result.stdout)

    async def initiate_mcp_auth(self, name: str) -> None:
        """Run `claude mcp login <name>` to completion (up to 300s), e.g. through an OAuth redirect.

        Uses a pty: some login flows race a local OAuth callback against reading a pasted
        redirect URL from stdin, and treat a closed/piped stdin (EOF) as an immediate
        cancellation rather than something to wait on.
        """
        await execute_shell_command(["claude", "mcp", "login", name], timeout=300.0, raise_on_error=False, use_pty=True)

    @staticmethod
    def _parse_mcp_servers(output: str) -> list[McpServerResponse]:
        """Parse `claude mcp list` output into structured server data."""
        servers: list[McpServerResponse] = []

        for line in output.strip().split("\n"):
            line = line.strip()
            if not line:
                continue

            if ": " not in line:
                continue

            name, remainder = line.split(": ", 1)

            if " - " not in remainder:
                continue

            last_dash_idx = remainder.rfind(" - ")
            url_or_command = remainder[:last_dash_idx]
            status_text = remainder[last_dash_idx + 3 :]

            if "Connected" in status_text:
                status = McpServerStatus.connected
            elif "Needs authentication" in status_text:
                status = McpServerStatus.needs_auth
            elif "Failed" in status_text:
                status = McpServerStatus.failed
            else:
                logfire.warning("Unknown MCP server status in output", status_text=status_text, line=line)
                continue

            server_type = (
                McpServerType.remote
                if url_or_command.startswith("http://") or url_or_command.startswith("https://")
                else McpServerType.local
            )

            servers.append(
                McpServerResponse(
                    name=name,
                    url_or_command=url_or_command,
                    status=status,
                    type=server_type,
                )
            )

        return servers

    @staticmethod
    def _parse_server_status(output: str) -> McpServerStatus:
        """Parse `claude mcp get` output to extract the server status."""
        for line in output.splitlines():
            stripped = line.strip()
            if not stripped.startswith("Status:"):
                continue

            status_part = stripped[len("Status:") :].strip()
            if "Connected" in status_part:
                return McpServerStatus.connected
            elif "Needs authentication" in status_part:
                return McpServerStatus.needs_auth
            else:
                logfire.warning("Unknown MCP server status text in get output", status_text=status_part)
                return McpServerStatus.failed

        logfire.warning("No Status line found in claude mcp get output", output=output)
        return McpServerStatus.failed
