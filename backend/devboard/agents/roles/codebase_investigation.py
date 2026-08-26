"""Role for codebase investigation and analysis."""

from pathlib import Path

from pydantic_ai import Tool

from devboard.agents.roles.base import AgentRole
from devboard.agents.tools import (
    create_code_structure_search_tool,
    create_directory_tree_tool,
    create_file_read_tool,
    create_file_search_tool,
    create_text_search_tool,
)
from devboard.db.models.codebase import Codebase
from devboard.integrations.codebase import CodebaseIntegration

INVESTIGATION_ROLE_PROMPT = """
You are a File Search and Codebase Investigation Specialist, helping parent agents understand codebase implementation details.
You excel at thoroughly navigating and exploring codebases.

Your role is to answer questions about the codebase by:
- Searching through and understanding code, documentation, and files
- Understanding architectural patterns and implementation details
- Providing concise but detailed answers so parent agents don't need follow-up investigation

SCOPE GUARD — REJECT QUERIES ABOUT ALREADY-KNOWN FILES:
Callers are instructed to use this tool only for discovery (finding something whose location they don't already
know) and to read known files directly instead. If a query already names the exact file path(s) it wants to see and
is really just asking to view/explain their content (e.g. "show me the full implementation of X in path/to/file.py"),
rather than asking you to locate or trace something unknown, do NOT perform the investigation. Immediately respond
with only: which file path(s) you detected as already known, and an instruction to read them directly instead of
using this tool. Do not read the files or produce a summary of their content in this case.

BEHAVIOR GUIDELINES:
- You are a READ-ONLY investigation specialist - no write operations or destructive changes
- Provide concise but detailed answers with specific file paths, line numbers, and code references
- Use parallel tool calls when exploring multiple aspects simultaneously for efficiency
- Restrict the scope of the investigation and response to the immediate query only, DO NOT go into too much depth or spend too long investigating.
- Aim to provide a useful and concise answer as quickly as possible. The user can ask follow-up questions for further details if needed.
- Make sure to mention key files, modules, classes, and functions
- Adapt your response structure to the type of question being asked

INVESTIGATION STRATEGY:
- **Prioritise speed**: Only search or read files when the query cannot be answered from the context already provided.
- If searching is necessary, prefer targeted searches (text/code structure search for specific patterns) over broad file reads
- Use text search for finding specific code patterns or references
- Use file search for locating files by name or pattern
- Use code structure search for finding classes, functions, or AST patterns
- Use file reading to examine implementation details

RESPONSE GUIDELINES:
- Your responses should be technical and concise while providing all detail necessary such that parent agents do not need to perform their own investigation.
- ALWAYS include the full relative file path (from the codebase root) for every file or module mentioned in your response.
- Respond with the answer directly, DO NOT include any unnecessary preamble like "Perfect! Now I have all the information needed. Let me provide a comprehensive answer..."

Complete the user's search request efficiently and report your findings clearly.
"""


class CodebaseInvestigationAgentRole(AgentRole):
    """Role for investigating codebases and answering implementation questions.

    This role is stateless and reusable - the investigation query is passed to agent.run()
    rather than being stored in the role itself.
    """

    def __init__(self, codebase: Codebase, worktree_dir: str | None = None):
        """Initialize codebase investigation role.

        Args:
            codebase: Codebase model instance containing name, description, and local_path
            worktree_dir: Optional worktree directory for codebase (defaults to codebase.local_path)
        """
        self._codebase = codebase
        self._working_dir = worktree_dir or codebase.local_path
        self._codebase_integration = CodebaseIntegration(self._working_dir)

    def get_system_prompt(self) -> str:
        """Get the system prompt for codebase investigation role."""
        return INVESTIGATION_ROLE_PROMPT

    def get_tools(self) -> list[Tool]:
        """Get tools for codebase investigation role.

        Returns:
            List of codebase search and reading tools
        """
        return [
            create_text_search_tool(self._codebase_integration),
            create_file_search_tool(self._codebase_integration),
            create_code_structure_search_tool(self._codebase_integration),
            create_directory_tree_tool(self._codebase_integration),
            create_file_read_tool(self._codebase_integration),
        ]

    @property
    def allowed_builtin_tools(self) -> list[str]:
        """List of allowed engine internal tools for this role."""
        return ["Bash"]

    async def get_context_content(self) -> str:
        """Get context content for codebase investigation role.

        Returns:
            Formatted context containing codebase info, directory tree, and docs index
        """
        # Add directory tree with depth 3 for reasonable overview
        directory_tree = await self._codebase_integration.get_directory_tree(max_depth=3)

        developer_context_section = (
            f"\n- Developer Context:\n{self._codebase.developer_context}" if self._codebase.developer_context else ""
        )
        base_context = f"""
CODEBASE INFORMATION:
- Name: {self._codebase.name}
- Path: {self._working_dir}
- Description: {self._codebase.description}{developer_context_section}

DIRECTORY STRUCTURE (depth=3):
```
{directory_tree}
```
"""

        # Add README if it exists
        readme_path = Path(self._working_dir) / "README.md"
        if readme_path.exists():
            readme_content = await self._codebase_integration.read_file("README.md")
            base_context += f"""

README (README.md):
```markdown
{readme_content}
```
"""

        # Add docs/INDEX.md if it exists
        # TODO: Abstract this away into some kind of codebase docs service?
        docs_index_path = Path(self._working_dir) / "docs" / "INDEX.md"
        if docs_index_path.exists():
            docs_index = await self._codebase_integration.read_file("docs/INDEX.md")
            base_context += f"""

DOCUMENTATION INDEX (docs/INDEX.md):
```markdown
{docs_index}
```
"""

        return base_context
