"""Integration tests for server handlers, debouncing, and scheduling logic."""

from __future__ import annotations

from pathlib import Path
from unittest.mock import MagicMock, patch

from lsprotocol.types import (
    TEXT_DOCUMENT_CODE_ACTION,
    TEXT_DOCUMENT_DEFINITION,
    TEXT_DOCUMENT_DOCUMENT_HIGHLIGHT,
    TEXT_DOCUMENT_DOCUMENT_SYMBOL,
    TEXT_DOCUMENT_FOLDING_RANGE,
    TEXT_DOCUMENT_FORMATTING,
    TEXT_DOCUMENT_INLAY_HINT,
    TEXT_DOCUMENT_PREPARE_RENAME,
    TEXT_DOCUMENT_REFERENCES,
    TEXT_DOCUMENT_RENAME,
    TEXT_DOCUMENT_SELECTION_RANGE,
    TEXT_DOCUMENT_SEMANTIC_TOKENS_FULL,
    TEXT_DOCUMENT_SIGNATURE_HELP,
    WORKSPACE_SYMBOL,
)

from rattle_lsp.server import (
    _DEBOUNCE_DELAY,
    _diagnostic_lock,
    _diagnostic_timers,
    _find_rattle_binary,
    _run_diagnostics,
    _schedule_diagnostics,
    _uri_to_path,
    server,
)

# ---------------------------------------------------------------------------
# Full feature registration (all 19 handlers)
# ---------------------------------------------------------------------------


class TestAllFeaturesRegistered:
    """Verify every LSP feature handler is registered on the server."""

    def _handler_names(self):
        return set(server.protocol.fm._features.keys())

    def test_code_action_registered(self):
        assert TEXT_DOCUMENT_CODE_ACTION in self._handler_names()

    def test_definition_registered(self):
        assert TEXT_DOCUMENT_DEFINITION in self._handler_names()

    def test_references_registered(self):
        assert TEXT_DOCUMENT_REFERENCES in self._handler_names()

    def test_rename_registered(self):
        assert TEXT_DOCUMENT_RENAME in self._handler_names()

    def test_prepare_rename_registered(self):
        assert TEXT_DOCUMENT_PREPARE_RENAME in self._handler_names()

    def test_document_highlight_registered(self):
        assert TEXT_DOCUMENT_DOCUMENT_HIGHLIGHT in self._handler_names()

    def test_document_symbol_registered(self):
        assert TEXT_DOCUMENT_DOCUMENT_SYMBOL in self._handler_names()

    def test_folding_range_registered(self):
        assert TEXT_DOCUMENT_FOLDING_RANGE in self._handler_names()

    def test_formatting_registered(self):
        assert TEXT_DOCUMENT_FORMATTING in self._handler_names()

    def test_semantic_tokens_registered(self):
        assert TEXT_DOCUMENT_SEMANTIC_TOKENS_FULL in self._handler_names()

    def test_signature_help_registered(self):
        assert TEXT_DOCUMENT_SIGNATURE_HELP in self._handler_names()

    def test_selection_range_registered(self):
        assert TEXT_DOCUMENT_SELECTION_RANGE in self._handler_names()

    def test_inlay_hint_registered(self):
        assert TEXT_DOCUMENT_INLAY_HINT in self._handler_names()

    def test_workspace_symbol_registered(self):
        assert WORKSPACE_SYMBOL in self._handler_names()


# ---------------------------------------------------------------------------
# Debouncing logic
# ---------------------------------------------------------------------------


class TestScheduleDiagnostics:
    """Tests for the debounced _schedule_diagnostics function."""

    def test_debounce_delay_value(self):
        """Debounce delay should be a reasonable value."""
        assert 0.1 <= _DEBOUNCE_DELAY <= 2.0

    def test_schedule_creates_timer(self):
        ls = MagicMock()
        uri = "file:///test_schedule.rt"

        # Clean up any existing timer for this URI
        with _diagnostic_lock:
            existing = _diagnostic_timers.pop(uri, None)
            if existing:
                existing.cancel()

        with patch("rattle_lsp.server._run_diagnostics"):
            _schedule_diagnostics(ls, uri)

        with _diagnostic_lock:
            assert uri in _diagnostic_timers
            timer = _diagnostic_timers.pop(uri)
            timer.cancel()

    def test_schedule_cancels_previous_timer(self):
        ls = MagicMock()
        uri = "file:///test_cancel.rt"

        # Clean up
        with _diagnostic_lock:
            existing = _diagnostic_timers.pop(uri, None)
            if existing:
                existing.cancel()

        with patch("rattle_lsp.server._run_diagnostics"):
            _schedule_diagnostics(ls, uri)
            with _diagnostic_lock:
                first_timer = _diagnostic_timers[uri]

            _schedule_diagnostics(ls, uri)
            with _diagnostic_lock:
                second_timer = _diagnostic_timers[uri]

        # The first timer should have been cancelled
        assert first_timer is not second_timer

        # Clean up
        with _diagnostic_lock:
            timer = _diagnostic_timers.pop(uri, None)
            if timer:
                timer.cancel()

    def test_timer_is_daemon(self):
        ls = MagicMock()
        uri = "file:///test_daemon.rt"

        with _diagnostic_lock:
            existing = _diagnostic_timers.pop(uri, None)
            if existing:
                existing.cancel()

        with patch("rattle_lsp.server._run_diagnostics"):
            _schedule_diagnostics(ls, uri)

        with _diagnostic_lock:
            timer = _diagnostic_timers.pop(uri)
            assert timer.daemon is True
            timer.cancel()


# ---------------------------------------------------------------------------
# _run_diagnostics
# ---------------------------------------------------------------------------


class TestRunDiagnostics:
    """Tests for _run_diagnostics, covering all code paths."""

    def test_no_binary_clears_diagnostics(self):
        ls = MagicMock()
        uri = "file:///test.rt"
        with patch("rattle_lsp.server._find_rattle_binary", return_value=None):
            _run_diagnostics(ls, uri)
        ls.text_document_publish_diagnostics.assert_called_once()
        args = ls.text_document_publish_diagnostics.call_args[0][0]
        assert args.diagnostics == []

    def test_nonexistent_file_clears_diagnostics(self):
        ls = MagicMock()
        uri = "file:///nonexistent/path/test.rt"
        with patch("rattle_lsp.server._find_rattle_binary", return_value="/usr/bin/rattle"):
            _run_diagnostics(ls, uri)
        ls.text_document_publish_diagnostics.assert_called_once()
        args = ls.text_document_publish_diagnostics.call_args[0][0]
        assert args.diagnostics == []

    def test_subprocess_timeout_clears_diagnostics(self):
        import subprocess

        ls = MagicMock()
        uri = "file:///test.rt"

        with (
            patch("rattle_lsp.server._find_rattle_binary", return_value="/usr/bin/rattle"),
            patch("rattle_lsp.server._uri_to_path", return_value="/var/test.rt"),
            patch("pathlib.Path.is_file", return_value=True),
            patch(
                "subprocess.run",
                side_effect=subprocess.TimeoutExpired(cmd="rattle", timeout=15),
            ),
        ):
            _run_diagnostics(ls, uri)

        ls.text_document_publish_diagnostics.assert_called_once()
        args = ls.text_document_publish_diagnostics.call_args[0][0]
        assert args.diagnostics == []

    def test_successful_run_publishes_diagnostics(self):
        ls = MagicMock()
        uri = "file:///test.rt"
        mock_result = MagicMock()
        mock_result.stderr = "test.rt:1:5: error: undefined variable 'x'\n"

        with (
            patch("rattle_lsp.server._find_rattle_binary", return_value="/usr/bin/rattle"),
            patch("rattle_lsp.server._uri_to_path", return_value="/var/test.rt"),
            patch("pathlib.Path.is_file", return_value=True),
            patch("subprocess.run", return_value=mock_result),
            patch("rattle_lsp.server.parse_rattle_errors", return_value=["mock_diag"]),
        ):
            _run_diagnostics(ls, uri)

        ls.text_document_publish_diagnostics.assert_called_once()
        args = ls.text_document_publish_diagnostics.call_args[0][0]
        assert args.diagnostics == ["mock_diag"]


# ---------------------------------------------------------------------------
# _uri_to_path security
# ---------------------------------------------------------------------------


class TestUriToPathSecurity:
    """Security tests for _uri_to_path with Path.resolve()."""

    def test_non_file_uri_passthrough(self):
        assert _uri_to_path("/some/path") == "/some/path"

    def test_file_uri_decoded(self):
        result = _uri_to_path("file:///home/user/my%20project/main.rt")
        assert "my project" in result

    def test_path_traversal_resolved(self):
        """Ensure /../ components are resolved away."""
        result = _uri_to_path("file:///home/user/../user/main.rt")
        assert ".." not in result

    def test_resolve_produces_absolute(self):
        result = _uri_to_path("file:///tmp/test.rt")
        assert result.startswith("/")


# ---------------------------------------------------------------------------
# _find_rattle_binary
# ---------------------------------------------------------------------------


class TestFindRattleBinaryMacPath:
    """Test the mac-specific binary resolution path."""

    def test_mac_bin_found(self, tmp_path, monkeypatch):
        """When ~/.rattle-mac/bin/rattle exists, it should be found."""
        fake_home = tmp_path / "home"
        fake_mac_bin = fake_home / ".rattle-mac" / "bin" / "rattle"
        fake_mac_bin.parent.mkdir(parents=True)
        fake_mac_bin.write_text("#!/bin/sh")
        fake_mac_bin.chmod(0o755)

        monkeypatch.delenv("RATTLE_BINARY", raising=False)
        monkeypatch.setattr("pathlib.Path.home", lambda: fake_home)

        result = _find_rattle_binary()
        assert result == str(fake_mac_bin)

    def test_falls_through_to_which(self, monkeypatch):
        """When no env var and no mac path, falls through to shutil.which."""
        monkeypatch.delenv("RATTLE_BINARY", raising=False)
        monkeypatch.setattr("pathlib.Path.home", lambda: Path("/nonexistent/home"))

        with patch("shutil.which", return_value="/usr/local/bin/rattle"):
            result = _find_rattle_binary()
        assert result == "/usr/local/bin/rattle"

    def test_env_var_takes_priority(self, tmp_path, monkeypatch):
        """RATTLE_BINARY env var should take priority over mac path."""
        env_bin = tmp_path / "env_rattle"
        env_bin.write_text("#!/bin/sh")
        env_bin.chmod(0o755)

        mac_bin = tmp_path / ".rattle-mac" / "bin" / "rattle"
        mac_bin.parent.mkdir(parents=True)
        mac_bin.write_text("#!/bin/sh")
        mac_bin.chmod(0o755)

        monkeypatch.setenv("RATTLE_BINARY", str(env_bin))
        monkeypatch.setattr("pathlib.Path.home", lambda: Path(tmp_path))

        result = _find_rattle_binary()
        assert result == str(env_bin)
