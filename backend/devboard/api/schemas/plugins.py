"""Pydantic schemas for plugin API responses."""

from datetime import datetime
from typing import Any

from pydantic import BaseModel


class ClaudePlugin(BaseModel):
    id: str
    version: str
    scope: str
    enabled: bool
    install_path: str
    installed_at: datetime | None = None
    last_updated: datetime | None = None
    mcp_servers: dict[str, Any] | None = None
