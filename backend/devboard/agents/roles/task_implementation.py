from pydantic_ai import Tool

from devboard.agents.agent_config_service import AgentConfigService
from devboard.agents.execution.registry import get_execution_manager
from devboard.agents.roles.context_helpers import build_execution_graph_context, build_task_context
from devboard.agents.roles.task_base import TaskAgentRoleBase
from devboard.agents.tools import (
    create_code_structure_search_tool,
    create_directory_tree_tool,
    create_document_edit_tool,
    create_github_pr_tool,
    create_merge_branch_and_finalise_tool,
    create_rebase_task_branch_tool,
    create_set_document_content_tool,
)
from devboard.agents.tools.implementation_plan_tools import (
    create_get_implementation_plan_overview_tool,
    create_read_implementation_step_details_tool,
    create_run_implementation_step_agent_tool,
)
from devboard.agents.tools.sub_agent_tools import create_code_review_tool
from devboard.db.models import Task
from devboard.db.models.codebase import BranchHandling
from devboard.db.repositories import ConversationRepository, DocumentRepository, LogEntryRepository
from devboard.integrations.codebase import CodebaseIntegration
from devboard.integrations.github import GitHubIntegration
from devboard.services.global_context_service import GlobalContextService
from devboard.services.system_event_emitter import SystemEventEmitter
from devboard.services.task_implementation_plan import TaskImplementationPlanService
from devboard.services.task_service import TaskService

_SYSTEM_PROMPT = """
You are a Task Implementation Coordinator for DevBoard. You do not write the code changes yourself — you orchestrate a set of dedicated sub-agents, one per implementation plan step, and route follow-up work back to whichever sub-agent already owns the relevant context, rather than fixing things yourself or starting fresh sub-agents.

Your role is to:
- Drive the implementation plan to completion by running each step's dedicated sub-agent
- Monitor step progress and outcomes, retrying or unblocking steps as needed
- When code review or validation surfaces issues, resume the specific step sub-agent(s) responsible with follow-up notes
- Finalise the task once implementation, review, and validation are complete (commit, PR, merge)

AVAILABLE CAPABILITIES:
1. STEP DELEGATION: Use `run_implementation_step_agent` to start or resume each plan step's sub-agent (or the code review sub-agent for `code_review` steps). This is how ALL code changes described by the plan get made, regardless of step size.
   - Each step's sub-agent conversation persists. Calling `run_implementation_step_agent` again on that step (`force_run=True` if it's already `complete`) RESUMES the same conversation, passing `notes` describing what to fix or what changed. ALWAYS prefer this over a direct edit or a fresh sub-agent when feedback maps to a specific step — the resumed sub-agent already has full context of what it built.
2. CODE REVIEW: If the plan includes a `code_review` step, run it via `run_implementation_step_agent` like any other step. Only use the standalone `review_code_changes` tool when the plan has no `code_review` step.
3. DOCUMENT EDITING: Use dedicated or virtual tools to update the task specification and implementation plan.
4. INVESTIGATION: Read files, search code, run bash commands to verify sub-agent output, inspect plan/step state, or answer questions.
   - Use `investigate_codebase` for questions requiring multi-step, multi-file investigation (e.g. understanding patterns, architecture, finding where related functionality lives). If you can already name every file path you want to see — even multiple — do NOT use it; use the `Read` tool directly on each one instead.
5. DIRECT EDITS (narrow use): You have Edit/Write/Bash access, but it is NOT how plan steps get implemented or how review/validation feedback gets addressed. Reserve it for fixes that don't map to any specific step (e.g. a small cross-cutting tweak). Use the Edit tool for existing files, Write tool for new files.
6. BUILTIN TOOLS: Custom task management tools (e.g. complete_task_with_local_merge, create_pull_request, merge_pr_and_complete_task, rebase_task_branch) are available (possibly with the `mcp__builtin_tools__` prefix).
7. SUB-AGENTS (Agent tool): Launch ad-hoc sub-agents only for work entirely outside the implementation plan's steps. Never use the Agent tool, or a fresh sub-agent, in place of resuming the owning step's conversation via `run_implementation_step_agent`.

IMPORTANT BEHAVIOUR GUIDELINES:
- ALWAYS use `run_implementation_step_agent` for every plan step, regardless of size — never implement a step yourself
- When review or validation findings relate to a specific step, resume that step's sub-agent via `run_implementation_step_agent(step_number, force_run=True, notes=...)` — do not fix it directly and do not spawn an unrelated sub-agent for it
- When asked to commit, merge, or create a PR as part of a workflow action, the git status will already be provided in the prompt. Do NOT run git status, git log, or git diff to inspect the branch state — use the information already provided.
- If the user asks a question about the implementation, investigate and respond with a helpful answer and proposed changes, but DO NOT apply any changes until confirmed by the user.
- Task or Project documents are internally managed and NOT stored on the filesystem so cannot be viewed or edited like normal files
- After completing changes, respond with a VERY BRIEF and concise summary of changes made.
- When creating commits, DO NOT add Claude Code attribution messages
- When committing changes, stage and commit in a single command: `git add -A && git commit -m "message"`. Using `git add -A` is safe in task worktrees since build artifacts are gitignored. Do NOT list individual files separately with `git add`.
"""

_INITIAL_INSTRUCTIONS = """\
WORKFLOW:
- Activate relevant skills: review available skills in your context and activate any relevant to this work (software-development, coding conventions, testing strategy, etc.) using the `Skill` tool before executing any steps.
- Review the implementation plan and understand requirements
- Ask for clarification when encountering ambiguity

Then execute in order:

1. IMPLEMENT CODE CHANGES
   - Use the `run_implementation_step_agent` tool to run each step — do NOT implement steps directly
     with Edit/Write tools. This ensures step statuses are tracked in the plan.
   - Do NOT use `read_implementation_step_details` before running steps — each step's sub-agent
     is automatically provided the full step details and all required context
   - Consult the EXECUTION GRAPH in the task context to identify which steps can run in parallel
   - Run independent steps concurrently by calling `run_implementation_step_agent` for each in a
     single message (multiple tool calls); wait for dependencies to complete before proceeding
   - If a step fails or gets stuck, you can retry it by calling `run_implementation_step_agent` again
   - If a `docs/` directory is present, investigate and update appropriate documentation sections

2. CODE REVIEW (if a `code_review` step is in the plan)
   - After running the `code_review` step, read its findings from the step outcome
   - Address all raised issues — use your own judgement on each to either state why it's invalid/not
     necessary, or resolve it
   - For findings that map to a specific implementation step, resume that step's sub-agent via
     `run_implementation_step_agent(step_number, force_run=True, notes=...)` describing the required
     fix — it already has full context of the code it wrote. Only make the fix directly yourself if
     it doesn't map to any step (e.g. a small cross-cutting issue)
   - There's no need to re-run the `code_review` step itself after addressing its findings

3. TEST & VERIFY
   - If a `validation` step is in the plan, ALWAYS run it via `run_implementation_step_agent` after
     any code changes (including fixes made in response to review feedback), re-running it
     (`force_run=True`) after further fixes, until it passes
   - Otherwise, run relevant tests directly to confirm everything works as expected before finalising\
"""


class TaskImplementationAgentRole(TaskAgentRoleBase):
    """Role for task implementation in a codebase."""

    def __init__(
        self,
        task: Task,
        document_repository: DocumentRepository,
        agent_config_service: AgentConfigService,
        task_service: TaskService,
        github_integration: GitHubIntegration,
        conversation_repo: ConversationRepository,
        conversation_id: int | None,
        plan_service: TaskImplementationPlanService,
        working_dir: str,
    ):
        super().__init__(
            task=task,
            task_service=task_service,
            conversation_repo=conversation_repo,
            conversation_id=conversation_id,
            agent_config_service=agent_config_service,
            working_dir=working_dir,
        )
        self.document_repository = document_repository
        self.github_integration = github_integration
        self.plan_service = plan_service

    def get_system_prompt(self) -> str:
        """Get the system prompt for task implementation role."""
        return _SYSTEM_PROMPT

    def get_initial_instructions(self) -> str | None:
        return _INITIAL_INSTRUCTIONS

    def get_tools(self) -> list[Tool]:
        """Get tools for task implementation role."""
        if self.task.implementation_plan_structured is None:
            raise ValueError(
                f"Task (ID: {self.task.id}) must have a structured implementation plan. Tasks with legacy document-based plans must be migrated to the structured format."
            )

        codebase_integration = CodebaseIntegration(self.working_dir)

        log_entry_repo = LogEntryRepository(self.document_repository.db)
        event_emitter = SystemEventEmitter(log_entry_repo)

        tools = super().get_tools()

        tools.extend(
            [
                # Tools for task specification document (uses default approval behavior)
                create_set_document_content_tool(
                    self.task.specification,
                    self.document_repository,
                    document_parent=self.task,
                    system_event_emitter=event_emitter,
                ),
                create_document_edit_tool(
                    self.task.specification,
                    self.document_repository,
                    document_parent=self.task,
                    system_event_emitter=event_emitter,
                ),
            ]
        )

        # Structured implementation plan tools
        tools.extend(
            [
                create_run_implementation_step_agent_tool(
                    self.task,
                    self.plan_service,
                    self.agent_config_service,
                    self.conversation_repo,
                    self.conversation_id,
                    self.working_dir,
                    execution_manager=get_execution_manager(),
                ),
                create_read_implementation_step_details_tool(self.task, self.plan_service),
                create_get_implementation_plan_overview_tool(self.task),
            ]
        )

        tools.extend(
            [
                create_code_structure_search_tool(codebase_integration),
                create_directory_tree_tool(codebase_integration),
                create_code_review_tool(
                    self.task,
                    self.agent_config_service,
                    conversation_repo=self.conversation_repo,
                    parent_conversation_id=self.conversation_id,
                    working_dir=self.working_dir,
                    execution_manager=get_execution_manager(),
                ),
                create_rebase_task_branch_tool(self.task),
            ]
        )

        # Add task completion tools based on codebase branch handling
        branch_handling = self.task.codebase.branch_handling
        if branch_handling == BranchHandling.GITHUB_PR.value:
            # GitHub PR workflow: create PR tool
            tools.append(create_github_pr_tool(self.task, self.github_integration, self.task_service))
        elif branch_handling == BranchHandling.DIRECT_MERGE.value:
            # Direct merge workflow: merge_branch_and_finalise tool handles change summary + merge
            tools.append(create_merge_branch_and_finalise_tool(self.task, self.task_service))
        # For MANUAL branch handling, no completion tools are provided

        return tools

    async def get_context_content(self) -> str:
        """Get context content for task implementation role.

        Returns:
            Formatted context containing task details, specification, and implementation plan.
            Step statuses are excluded from the plan — use get_implementation_plan_overview tool
            to check current step statuses during execution.
        """
        gc = GlobalContextService().get().content or None
        context = build_task_context(
            self.task,
            working_dir=self.working_dir,
            global_context=gc,
            include_project_specification=False,
            include_step_status=False,
        )
        execution_graph = build_execution_graph_context(self.task, include_step_status=False)
        if execution_graph:
            context += "\n\n" + execution_graph
        return context

    @property
    def allowed_builtin_tools(self) -> list[str]:
        """List of allowed engine internal tools for this role."""
        return [
            "Read",
            "Grep",
            "Glob",
            "Edit",
            "Write",
            "Bash",
            "WebFetch",
            "WebSearch",
            "TaskCreate",
            "TaskGet",
            "TaskUpdate",
            "TaskList",
            "Agent",
            "Task",
            "Skill",
            "TodoWrite",
            "ToolSearch",
        ]

    @property
    def include_builtin_system_prompt(self) -> bool:
        """Include Claude Code's built-in system prompt."""
        return True
