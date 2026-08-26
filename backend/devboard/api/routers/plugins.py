"""Plugin management API endpoints."""

import re

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from devboard.agents.plugin_interface import ClaudePluginInterface, PluginOperationError
from devboard.api.schemas.plugins import ClaudePlugin

router = APIRouter()

_PLUGIN_ID_PATTERN = re.compile(r"^[a-zA-Z0-9._-]+@[a-zA-Z0-9._-]+$")


class InstallPluginRequest(BaseModel):
    plugin_id: str


def _get_plugin_interface() -> ClaudePluginInterface:
    return ClaudePluginInterface()


@router.get("/", response_model=list[ClaudePlugin])
async def list_plugins(
    interface: ClaudePluginInterface = Depends(_get_plugin_interface),
) -> list[ClaudePlugin]:
    """List all installed plugins."""
    try:
        return await interface.list_plugins()
    except PluginOperationError as e:
        raise HTTPException(status_code=500, detail=e.message) from e


@router.get("/{plugin_id}/details")
async def get_plugin_details(
    plugin_id: str,
    interface: ClaudePluginInterface = Depends(_get_plugin_interface),
) -> dict[str, str]:
    """Get raw details for a plugin."""
    try:
        details = await interface.get_plugin_details(plugin_id)
    except PluginOperationError as e:
        raise HTTPException(status_code=500, detail=e.message) from e
    return {"details": details}


@router.post("/", response_model=ClaudePlugin)
async def install_plugin(
    body: InstallPluginRequest,
    interface: ClaudePluginInterface = Depends(_get_plugin_interface),
) -> ClaudePlugin:
    """Install a plugin by ID (format: name@marketplace)."""
    if not _PLUGIN_ID_PATTERN.match(body.plugin_id):
        raise HTTPException(
            status_code=422,
            detail="plugin_id must match format 'name@marketplace' (alphanumeric, dots, hyphens, underscores only)",
        )
    try:
        await interface.install_plugin(body.plugin_id)
    except PluginOperationError as e:
        raise HTTPException(status_code=400, detail=e.message) from e
    try:
        plugins = await interface.list_plugins()
    except PluginOperationError as e:
        raise HTTPException(status_code=500, detail=e.message) from e
    plugin = next((p for p in plugins if p.id == body.plugin_id), None)
    if plugin is None:
        raise HTTPException(status_code=500, detail="Plugin installed but not found in plugin list")
    return plugin


@router.post("/{plugin_id}/enable", status_code=204)
async def enable_plugin(
    plugin_id: str,
    interface: ClaudePluginInterface = Depends(_get_plugin_interface),
) -> None:
    """Enable a plugin."""
    try:
        await interface.enable_plugin(plugin_id)
    except PluginOperationError as e:
        raise HTTPException(status_code=400, detail=e.message) from e


@router.post("/{plugin_id}/disable", status_code=204)
async def disable_plugin(
    plugin_id: str,
    interface: ClaudePluginInterface = Depends(_get_plugin_interface),
) -> None:
    """Disable a plugin."""
    try:
        await interface.disable_plugin(plugin_id)
    except PluginOperationError as e:
        raise HTTPException(status_code=400, detail=e.message) from e


@router.delete("/{plugin_id}", status_code=204)
async def uninstall_plugin(
    plugin_id: str,
    interface: ClaudePluginInterface = Depends(_get_plugin_interface),
) -> None:
    """Uninstall a plugin."""
    try:
        await interface.uninstall_plugin(plugin_id)
    except PluginOperationError as e:
        raise HTTPException(status_code=400, detail=e.message) from e
