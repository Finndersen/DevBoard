"""Tests for plugin manager router."""

from datetime import UTC, datetime
from unittest.mock import AsyncMock

from devboard.agents.plugin_interface import ClaudePluginInterface, PluginOperationError
from devboard.api.main import app
from devboard.api.routers.plugins import _get_plugin_interface
from devboard.api.schemas.plugins import ClaudePlugin


def _make_plugin(
    plugin_id: str = "engineering-core@perk",
    version: str = "1.8.4",
    scope: str = "user",
    enabled: bool = True,
) -> ClaudePlugin:
    return ClaudePlugin(
        id=plugin_id,
        version=version,
        scope=scope,
        enabled=enabled,
        install_path="~/.claude/plugins/cache/perk/engineering-core/1.8.4",
        installed_at=datetime(2026, 3, 18, tzinfo=UTC),
        last_updated=datetime(2026, 8, 21, tzinfo=UTC),
        mcp_servers={"incidentio": {"type": "http", "url": "http://localhost:3000"}},
    )


def _mock_interface(**overrides) -> ClaudePluginInterface:
    mock = AsyncMock(spec=ClaudePluginInterface)
    mock.list_plugins.return_value = overrides.get("list_plugins", [])
    mock.get_plugin_details.return_value = overrides.get("get_plugin_details", "Plugin details text")
    mock.enable_plugin.return_value = None
    mock.disable_plugin.return_value = None
    mock.install_plugin.return_value = None
    mock.uninstall_plugin.return_value = None
    return mock


class TestListPluginsEndpoint:
    """Tests for GET /api/plugins."""

    def test_returns_plugin_list(self, client):
        """Returns list of plugins from the CLI."""
        plugin = _make_plugin()
        mock = _mock_interface(list_plugins=[plugin])
        app.dependency_overrides[_get_plugin_interface] = lambda: mock

        try:
            response = client.get("/api/plugins/")
        finally:
            app.dependency_overrides.pop(_get_plugin_interface, None)

        assert response.status_code == 200
        data = response.json()
        assert len(data) == 1
        assert data[0]["id"] == "engineering-core@perk"
        assert data[0]["version"] == "1.8.4"
        assert data[0]["scope"] == "user"
        assert data[0]["enabled"] is True

    def test_response_uses_snake_case_field_names(self, client):
        """Response fields are snake_case (not camelCase aliases)."""
        plugin = _make_plugin()
        mock = _mock_interface(list_plugins=[plugin])
        app.dependency_overrides[_get_plugin_interface] = lambda: mock

        try:
            response = client.get("/api/plugins/")
        finally:
            app.dependency_overrides.pop(_get_plugin_interface, None)

        assert response.status_code == 200
        data = response.json()[0]
        assert "install_path" in data
        assert "installed_at" in data
        assert "last_updated" in data
        assert "mcp_servers" in data
        # Ensure camelCase variants are NOT present
        assert "installPath" not in data
        assert "installedAt" not in data
        assert "lastUpdated" not in data
        assert "mcpServers" not in data

    def test_returns_empty_list_when_no_plugins(self, client):
        """Returns empty list when no plugins installed."""
        mock = _mock_interface(list_plugins=[])
        app.dependency_overrides[_get_plugin_interface] = lambda: mock

        try:
            response = client.get("/api/plugins/")
        finally:
            app.dependency_overrides.pop(_get_plugin_interface, None)

        assert response.status_code == 200
        assert response.json() == []

    def test_returns_500_when_interface_raises(self, client):
        """A CLI/parsing failure must surface as an error, not look like an empty list."""
        mock = _mock_interface()
        mock.list_plugins.side_effect = PluginOperationError("Failed to parse plugin list output")
        app.dependency_overrides[_get_plugin_interface] = lambda: mock

        try:
            response = client.get("/api/plugins/")
        finally:
            app.dependency_overrides.pop(_get_plugin_interface, None)

        assert response.status_code == 500
        assert response.json()["detail"] == "Failed to parse plugin list output"

    def test_returns_disabled_badge_for_disabled_plugin(self, client):
        """Disabled plugin has enabled=False."""
        plugin = _make_plugin(enabled=False)
        mock = _mock_interface(list_plugins=[plugin])
        app.dependency_overrides[_get_plugin_interface] = lambda: mock

        try:
            response = client.get("/api/plugins/")
        finally:
            app.dependency_overrides.pop(_get_plugin_interface, None)

        assert response.status_code == 200
        assert response.json()[0]["enabled"] is False


class TestGetPluginDetailsEndpoint:
    """Tests for GET /api/plugins/{id}/details."""

    def test_returns_raw_details_text(self, client):
        """Returns details as raw text in a dict."""
        mock = _mock_interface(get_plugin_details="Plugin: engineering-core\nVersion: 1.8.4\n")
        app.dependency_overrides[_get_plugin_interface] = lambda: mock

        try:
            response = client.get("/api/plugins/engineering-core%40perk/details")
        finally:
            app.dependency_overrides.pop(_get_plugin_interface, None)

        assert response.status_code == 200
        data = response.json()
        assert "details" in data
        assert "engineering-core" in data["details"]


class TestInstallPluginEndpoint:
    """Tests for POST /api/plugins."""

    def test_installs_plugin_with_valid_id(self, client):
        """Calls install and returns the newly installed plugin."""
        plugin = _make_plugin()
        mock = _mock_interface(list_plugins=[plugin])
        app.dependency_overrides[_get_plugin_interface] = lambda: mock

        try:
            response = client.post("/api/plugins/", json={"plugin_id": "engineering-core@perk"})
        finally:
            app.dependency_overrides.pop(_get_plugin_interface, None)

        assert response.status_code == 200
        mock.install_plugin.assert_called_once_with("engineering-core@perk")
        data = response.json()
        assert data["id"] == "engineering-core@perk"

    def test_rejects_invalid_plugin_id_format(self, client):
        """Returns 422 for plugin_id that doesn't match name@marketplace format."""
        mock = _mock_interface()
        app.dependency_overrides[_get_plugin_interface] = lambda: mock

        try:
            response = client.post("/api/plugins/", json={"plugin_id": "invalid-format"})
        finally:
            app.dependency_overrides.pop(_get_plugin_interface, None)

        assert response.status_code == 422
        mock.install_plugin.assert_not_called()

    def test_rejects_plugin_id_with_slash(self, client):
        """Returns 422 for plugin_id containing path separators."""
        mock = _mock_interface()
        app.dependency_overrides[_get_plugin_interface] = lambda: mock

        try:
            response = client.post("/api/plugins/", json={"plugin_id": "bad/name@market"})
        finally:
            app.dependency_overrides.pop(_get_plugin_interface, None)

        assert response.status_code == 422
        mock.install_plugin.assert_not_called()


class TestEnablePluginEndpoint:
    """Tests for POST /api/plugins/{id}/enable."""

    def test_enables_plugin_and_returns_204(self, client):
        """Returns 204 and calls enable_plugin with the correct id."""
        mock = _mock_interface()
        app.dependency_overrides[_get_plugin_interface] = lambda: mock

        try:
            response = client.post("/api/plugins/engineering-core%40perk/enable")
        finally:
            app.dependency_overrides.pop(_get_plugin_interface, None)

        assert response.status_code == 204
        mock.enable_plugin.assert_called_once_with("engineering-core@perk")

    def test_returns_400_on_cli_failure(self, client):
        """Returns 400 when CLI reports failure."""
        mock = _mock_interface()
        mock.enable_plugin.side_effect = PluginOperationError("Plugin not found")
        app.dependency_overrides[_get_plugin_interface] = lambda: mock

        try:
            response = client.post("/api/plugins/nonexistent%40market/enable")
        finally:
            app.dependency_overrides.pop(_get_plugin_interface, None)

        assert response.status_code == 400


class TestDisablePluginEndpoint:
    """Tests for POST /api/plugins/{id}/disable."""

    def test_disables_plugin_and_returns_204(self, client):
        """Returns 204 and calls disable_plugin with the correct id."""
        mock = _mock_interface()
        app.dependency_overrides[_get_plugin_interface] = lambda: mock

        try:
            response = client.post("/api/plugins/engineering-core%40perk/disable")
        finally:
            app.dependency_overrides.pop(_get_plugin_interface, None)

        assert response.status_code == 204
        mock.disable_plugin.assert_called_once_with("engineering-core@perk")

    def test_returns_400_on_cli_failure(self, client):
        """Returns 400 when CLI reports failure."""
        mock = _mock_interface()
        mock.disable_plugin.side_effect = PluginOperationError("Plugin not found")
        app.dependency_overrides[_get_plugin_interface] = lambda: mock

        try:
            response = client.post("/api/plugins/nonexistent%40market/disable")
        finally:
            app.dependency_overrides.pop(_get_plugin_interface, None)

        assert response.status_code == 400


class TestUninstallPluginEndpoint:
    """Tests for DELETE /api/plugins/{id}."""

    def test_uninstalls_plugin_and_returns_204(self, client):
        """Returns 204 and calls uninstall_plugin with the correct id."""
        mock = _mock_interface()
        app.dependency_overrides[_get_plugin_interface] = lambda: mock

        try:
            response = client.delete("/api/plugins/engineering-core%40perk")
        finally:
            app.dependency_overrides.pop(_get_plugin_interface, None)

        assert response.status_code == 204
        mock.uninstall_plugin.assert_called_once_with("engineering-core@perk")

    def test_returns_400_on_cli_failure(self, client):
        """Returns 400 when CLI reports failure during uninstall."""
        mock = _mock_interface()
        mock.uninstall_plugin.side_effect = PluginOperationError("Plugin not found")
        app.dependency_overrides[_get_plugin_interface] = lambda: mock

        try:
            response = client.delete("/api/plugins/nonexistent%40market")
        finally:
            app.dependency_overrides.pop(_get_plugin_interface, None)

        assert response.status_code == 400
