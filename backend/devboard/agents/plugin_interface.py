"""Claude plugin CLI interface."""

import json
from datetime import datetime
from typing import Any

from pydantic import BaseModel, ConfigDict, Field, ValidationError

from devboard.api.schemas.plugins import ClaudePlugin
from devboard.integrations.shell import ShellCommandError, execute_shell_command


class PluginOperationError(Exception):
    """Raised when a plugin CLI operation fails."""

    def __init__(self, message: str) -> None:
        super().__init__(message)
        self.message = message


class _PluginCLIData(BaseModel):
    """Internal model for parsing camelCase JSON output from `claude plugin list --json`."""

    model_config = ConfigDict(populate_by_name=True)

    id: str
    version: str
    scope: str
    enabled: bool
    install_path: str = Field(alias="installPath")
    installed_at: datetime | None = Field(default=None, alias="installedAt")
    last_updated: datetime | None = Field(default=None, alias="lastUpdated")
    mcp_servers: dict[str, Any] | None = Field(default=None, alias="mcpServers")

    def to_plugin(self) -> ClaudePlugin:
        return ClaudePlugin(
            id=self.id,
            version=self.version,
            scope=self.scope,
            enabled=self.enabled,
            install_path=self.install_path,
            installed_at=self.installed_at,
            last_updated=self.last_updated,
            mcp_servers=self.mcp_servers,
        )


class ClaudePluginInterface:
    """Interface to the claude plugin CLI."""

    async def list_plugins(self) -> list[ClaudePlugin]:
        """List all installed plugins."""
        try:
            result = await execute_shell_command(
                ["claude", "plugin", "list", "--json"],
                raise_on_error=False,
            )
        except ShellCommandError as e:
            raise PluginOperationError(f"claude CLI not found or unavailable: {e}") from e

        if not result.success:
            raise PluginOperationError(result.stderr or "Failed to list plugins")

        try:
            data = json.loads(result.stdout)
        except json.JSONDecodeError as e:
            raise PluginOperationError(f"Failed to parse plugin list output: {e}") from e

        try:
            return [_PluginCLIData.model_validate(item).to_plugin() for item in data]
        except ValidationError as e:
            # Surface this loudly rather than silently dropping plugins — it means our
            # schema no longer matches what `claude plugin list --json` actually outputs.
            raise PluginOperationError(f"Failed to validate plugin list data: {e}") from e

    async def get_plugin_details(self, plugin_id: str) -> str:
        """Get raw details text for a plugin."""
        try:
            result = await execute_shell_command(
                ["claude", "plugin", "details", plugin_id],
                raise_on_error=False,
            )
        except ShellCommandError as e:
            raise PluginOperationError(f"claude CLI not found or unavailable: {e}") from e
        if not result.success:
            raise PluginOperationError(result.stderr or "Failed to get plugin details")
        return result.stdout

    async def enable_plugin(self, plugin_id: str) -> None:
        """Enable a plugin at user scope."""
        try:
            result = await execute_shell_command(
                ["claude", "plugin", "enable", plugin_id, "--scope", "user"],
                raise_on_error=False,
            )
        except ShellCommandError as e:
            raise PluginOperationError(f"claude CLI not found or unavailable: {e}") from e
        if not result.success:
            raise PluginOperationError(result.stderr or "Failed to enable plugin")

    async def disable_plugin(self, plugin_id: str) -> None:
        """Disable a plugin at user scope."""
        try:
            result = await execute_shell_command(
                ["claude", "plugin", "disable", plugin_id, "--scope", "user"],
                raise_on_error=False,
            )
        except ShellCommandError as e:
            raise PluginOperationError(f"claude CLI not found or unavailable: {e}") from e
        if not result.success:
            raise PluginOperationError(result.stderr or "Failed to disable plugin")

    async def install_plugin(self, plugin_id: str) -> None:
        """Install a plugin at user scope."""
        try:
            result = await execute_shell_command(
                ["claude", "plugin", "install", plugin_id, "--scope", "user", "--yes"],
                raise_on_error=False,
            )
        except ShellCommandError as e:
            raise PluginOperationError(f"claude CLI not found or unavailable: {e}") from e
        if not result.success:
            raise PluginOperationError(result.stderr or "Failed to install plugin")

    async def uninstall_plugin(self, plugin_id: str) -> None:
        """Uninstall a plugin at user scope."""
        try:
            result = await execute_shell_command(
                ["claude", "plugin", "uninstall", plugin_id, "--scope", "user", "--yes"],
                raise_on_error=False,
            )
        except ShellCommandError as e:
            raise PluginOperationError(f"claude CLI not found or unavailable: {e}") from e
        if not result.success:
            raise PluginOperationError(result.stderr or "Failed to uninstall plugin")
