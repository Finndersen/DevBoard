"""Async shell command execution utility."""

import asyncio
import os
import pty
from pathlib import Path

import logfire


class ShellCommandError(Exception):
    """Base exception for shell command errors."""

    pass


class ShellCommandTimeoutError(ShellCommandError):
    """Shell command timeout error."""

    pass


class ShellCommandNotFoundError(ShellCommandError):
    """Shell command not found error."""

    pass


class ShellCommandExecutionError(ShellCommandError):
    """Shell command execution error."""

    pass


class RebaseConflictError(Exception):
    """Raised when a git rebase encounters conflicts."""

    pass


class ShellCommandResult:
    """Result of shell command execution."""

    def __init__(self, stdout: str, stderr: str, returncode: int):
        self.stdout = stdout
        self.stderr = stderr
        self.returncode = returncode

    @property
    def success(self) -> bool:
        """Check if command executed successfully."""
        return self.returncode == 0


async def _drain_pty(master_fd: int) -> bytes:
    """Read from a pty master fd until the slave side closes (EOF/EIO)."""
    loop = asyncio.get_running_loop()
    output = bytearray()
    done: asyncio.Future[None] = loop.create_future()

    def _on_readable() -> None:
        try:
            chunk = os.read(master_fd, 4096)
        except OSError:
            # BSD/macOS ptys raise EIO once the slave side has no more writers, rather
            # than returning b"" like a pipe would.
            chunk = b""
        if chunk:
            output.extend(chunk)
        elif not done.done():
            done.set_result(None)

    loop.add_reader(master_fd, _on_readable)
    try:
        await done
    finally:
        loop.remove_reader(master_fd)
    return bytes(output)


async def execute_shell_command(
    command: list[str],
    working_dir: str | Path | None = None,
    timeout: float = 30.0,
    raise_on_error: bool = True,
    env: dict[str, str] | None = None,
    use_pty: bool = False,
) -> ShellCommandResult:
    """Execute a shell command asynchronously.

    Args:
        command: Command and arguments as a list (e.g., ['ls', '-la']).
                If the list contains a single string with shell syntax (pipes, redirects),
                it will be executed through a shell.
        working_dir: Working directory for the command (default: current directory)
        timeout: Command timeout in seconds (default: 30)
        raise_on_error: Whether to raise exception on non-zero return code (default: True)
        env: Additional environment variables to set for the command (merged with current env)
        use_pty: Attach stdin/stdout/stderr to a pseudo-terminal instead of plain pipes.
                Some interactive CLIs behave differently under a real TTY — e.g. treating
                a closed/piped stdin as an immediate cancellation rather than something to
                wait on. Mutually exclusive with shell-syntax commands.

    Returns:
        ShellCommandResult with stdout, stderr, and return code

    Raises:
        ShellCommandNotFoundError: If command is not found
        ShellCommandTimeoutError: If the command times out
        ShellCommandExecutionError: If the command fails and raise_on_error is True
    """
    if not command:
        raise ValueError("Command cannot be empty")

    if working_dir:
        cwd = str(Path(working_dir).resolve())
        if not Path(cwd).is_dir():
            raise ValueError(f"Working directory does not exist: {cwd}")
    else:
        cwd = str(Path.cwd())

    # Build command environment (merge provided env with current environment)
    command_env: dict[str, str] | None = None
    if env:
        command_env = os.environ.copy()
        command_env.update(env)

    # Determine if we need shell execution (single string with shell syntax)
    use_shell = len(command) == 1 and ("|" in command[0] or ">" in command[0] or "<" in command[0])
    master_fd: int | None = None
    try:
        if use_pty:
            logfire.debug(f"Executing shell command in {cwd} with pty: {' '.join(command)}, timeout {timeout}s")
            master_fd, slave_fd = pty.openpty()
            try:
                process = await asyncio.create_subprocess_exec(
                    *command,
                    cwd=cwd,
                    stdout=slave_fd,
                    stderr=slave_fd,
                    stdin=slave_fd,
                    env=command_env,
                )
            finally:
                os.close(slave_fd)
        elif use_shell:
            logfire.debug(f"Executing shell command in {cwd}: {' '.join(command)}, timeout {timeout}s")
            process = await asyncio.create_subprocess_shell(
                command[0],
                cwd=cwd,
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.PIPE,
                stdin=asyncio.subprocess.DEVNULL,
                env=command_env,
            )
        else:
            logfire.debug(f"Executing shell command in {cwd}: {' '.join(command)}, timeout {timeout}s")
            process = await asyncio.create_subprocess_exec(
                *command,
                cwd=cwd,
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.PIPE,
                stdin=asyncio.subprocess.DEVNULL,
                env=command_env,
            )

        try:
            if master_fd is not None:
                _, stdout = await asyncio.wait_for(
                    asyncio.gather(process.wait(), _drain_pty(master_fd)), timeout=timeout
                )
                stderr = b""
            else:
                stdout, stderr = await asyncio.wait_for(process.communicate(), timeout=timeout)
        except TimeoutError as e:
            try:
                process.kill()
                await process.wait()
            except ProcessLookupError:
                pass

            raise ShellCommandTimeoutError(f"Command timed out after {timeout} seconds: {' '.join(command)}") from e
        finally:
            if master_fd is not None:
                os.close(master_fd)

        stdout_text = stdout.decode("utf-8", errors="replace")
        stderr_text = stderr.decode("utf-8", errors="replace")

        assert process.returncode is not None, "Process return code is None after communicate()"
        result = ShellCommandResult(stdout_text, stderr_text, process.returncode)

        if not result.success and raise_on_error:
            error_msg = stderr_text.strip() or f"Command failed with return code {process.returncode}"
            logfire.error(f"Shell command failed: {' '.join(command)} - {error_msg}")
            raise ShellCommandExecutionError(f"Command '{' '.join(command)}' failed: {error_msg}")

        logfire.debug(f"Shell command completed successfully: {' '.join(command)}")
        return result
    except FileNotFoundError as e:
        logfire.error(f"Shell command not found: {' '.join(command)}")
        raise ShellCommandNotFoundError(f"Command not found: {' '.join(command)}") from e
