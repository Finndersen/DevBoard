# Agent Architecture

**Navigation**: [Documentation Home](../INDEX.md) > [AI Agents](./INDEX.md) > Agent Architecture

## Overview

DevBoard's AI agent system implements a sophisticated role-based architecture that separates agent behavior from execution engines. This design enables the same agent role to run on different execution platforms (Internal PydanticAI, Claude Code CLI, Gemini CLI) while maintaining consistent behavior and tool capabilities.

## Core Architecture Principles

**Separation of Concerns**: Agent behavior (defined by Roles) is completely independent of execution mechanism (defined by Engines).

**Unified Interface**: All agents implement the same BaseAgent interface, providing consistent API regardless of execution engine.

**Tool Portability**: Tools are defined once in engine-agnostic format and automatically converted for each engine's native format.

**Event-Based Communication**: Agents return structured event streams rather than single responses, providing complete visibility into operations.

## BaseAgent Interface

The foundation of the agent system is the abstract BaseAgent class that all agent implementations must implement.

**Location**: `backend/devboard/agents/base_agent.py`

**Core Methods**:
- **`run(prompt_or_approvals)`**: Execute agent synchronously, returns complete `list[ConversationEvent]`
- **`stream_events(prompt_or_approvals)`**: Stream events asynchronously as they're generated via `AsyncIterator[ConversationEvent]`

**Parameters**: Accept either a user message string or tool approval results (`str | ToolApprovals`)

**Return Types**: Generate ConversationEvent objects (ConversationMessage, ToolCallRequest, ToolCall, ToolResult)

**Event Parsing**: Each agent implementation converts its native format to ConversationEvents internally

**Timestamp Generation**: Events include timestamps generated during parsing for chronological ordering

## Agent Engines

DevBoard supports multiple agent execution engines, each with different capabilities and characteristics.

### Engine Implementations

**InternalAgent** (`INTERNAL` engine):
- Native PydanticAI agent with built-in tool execution
- Tools execute automatically with validation
- Generates ToolCall and ToolResult events for completed executions
- Requires explicit model selection
- Location: `backend/devboard/agents/engines/internal/agent.py`

**ClaudeCodeAgent** (`CLAUDE_CODE` engine):
- Integration with Claude Code CLI via `claude-agent-sdk`
- Converts Role tools to "virtual tools" requiring user approval
- Generates ToolCallRequest events for approval workflow
- Supports session resumption and full Claude Code capabilities
- Can use engine's default model or explicit selection
- Location: `backend/devboard/agents/engines/claude_code/agent.py`

**GeminiCLIAgent** (`GEMINI_CLI` engine):
- Integration with Google's Gemini CLI
- Follows the same BaseAgent interface as other engines
- Location: `backend/devboard/agents/engines/gemini_cli/`

Additional engines can be added by implementing the BaseAgent interface.

### Engine Selection

Engines are selected based on:
- **Agent Role Requirements**: Some roles require specific engines (e.g., PROJECT role requires INTERNAL for tool approval)
- **User Configuration**: Users can configure preferred engines for each role
- **Model Availability**: Engine must support configured LLM provider

## Role-Based Architecture

Roles define agent behavior independently of the execution engine, encapsulating system prompts, tools, and context assembly logic.

### Role Abstract Class

**Location**: `backend/devboard/agents/roles/base.py`

**Core Methods**:
- **`get_system_prompt()`**: Returns complete system prompt with role description and instructions
- **`get_tools()`**: Returns tool definitions in engine-agnostic PydanticAI `Tool` format
- **`get_context_content()`**: Returns formatted context string (entity state, documents, etc.)

**Engine Agnostic**: Same role can run on Internal or Claude Code engines

**Tool Conversion**: Each engine converts PydanticAI tools to its native format automatically

### Implemented Roles

**ProjectQARole**:
- Purpose: Answer project/initiative questions and edit the project's or initiative's living document
- Context: Project/initiative details, specification, and (for an initiative) the parent project's name and specification
- Tools: hierarchy-scoped context editing tools — `edit_project_specification`/`set_project_specification_content` for a top-level project, or `edit_initiative_context`/`set_initiative_context_content` (own document) plus `edit_project_specification` (parent) for an initiative — `list_tasks`, `view_task_details`, `create_task`, `search_codebase`, `read_codebase_files`
- Engine Support: INTERNAL or CLAUDE_CODE
- Location: `backend/devboard/agents/roles/project_qa.py`

**TaskPlanningRole**:
- Purpose: Guide task specification development and create structured implementation plans during PLANNING phase (handles both spec refinement and plan generation)
- Context: Task specification, project specification, codebase info
- Tools: `set_implementation_plan_steps` (bulk creation), `add_implementation_step`, `edit_implementation_step`, `remove_implementation_step`, `edit_implementation_plan_overview`, `read_implementation_step_details`, `create_task`, `search_code_structure`, `show_directory_tree`, `investigate_codebase`
- Creates structured `ImplementationPlan` with discrete `ImplementationStep` records
- Engine Support: INTERNAL or CLAUDE_CODE
- Location: `backend/devboard/agents/roles/task_planning.py`

**TaskImplementationRole** (Coordination Agent):
- Purpose: Coordinate implementation by executing plan steps via sub-agents during IMPLEMENTATION phase
- Context: Task specification, structured implementation plan with execution graph, codebase structure
- Tools: `run_implementation_step_agent` (delegates to StepExecution sub-agent), `read_implementation_step_details`, `review_code_changes`, `create_task`, `investigate_codebase`, `search_code_structure`, plus code editing tools
- Engine Support: INTERNAL or CLAUDE_CODE
- Location: `backend/devboard/agents/roles/task_implementation.py`

**StepExecutionRole** (sub-agent only):
- Purpose: Execute a single implementation step as delegated by the coordination agent
- Context: Task context with full step outcomes; step title and details provided via prompt
- Type-specific system prompt preambles for `code_change`, `documentation`, `validation`, and `code_review` steps
- Engine Support: CLAUDE_CODE
- Location: `backend/devboard/agents/roles/step_execution.py`

**TaskPRReviewRole**:
- Purpose: Manage tasks in PR_OPEN state, handle PR feedback and code changes
- Context: Task specification, implementation plan (with step outcomes), PR status
- Tools: `create_task`, `get_pr_status`, `get_pr_feedback`, `run_implementation_step_agent` (resumes the implementation step sub-agent that wrote the affected code, for feedback traceable to a step), `merge_pr_and_complete_task`, plus direct code editing tools for feedback that doesn't map to any step
- Engine Support: CLAUDE_CODE
- Location: `backend/devboard/agents/roles/task_pr_review.py`

**TaskFinalisationRole**:
- Purpose: Manage tasks in MERGED state — post-merge housekeeping after code has been merged
- Context: Task specification, change summary, and step outcomes
- Behavior: Reviews what was built, proposes a structured plan of follow-up actions (spec updates, follow-up task creation, external resource updates), waits for user approval, then executes
- Tools: hierarchy-scoped context editing tools bound to the task's project — `edit_project_specification` for a top-level project, or `edit_initiative_context` (the initiative's own document) plus `edit_project_specification` (the parent project) when the task belongs to an initiative — `create_task`, plus read-only built-in tools (`Read`, `Grep`, `Glob`, `WebFetch`, `WebSearch`)
- Engine Support: CLAUDE_CODE
- Location: `backend/devboard/agents/roles/task_finalisation.py`

**CodebaseInvestigationRole** (sub-agent only):
- Purpose: Investigate codebase implementation details in response to `investigate_codebase` tool calls
- Context: Codebase metadata and directory tree; query passed at run time
- Tools: `search_file_content`, `search_files_by_name`, `search_code_structure`, `show_directory_tree`, `read_file`
- Engine Support: INTERNAL or CLAUDE_CODE
- Location: `backend/devboard/agents/roles/codebase_investigation.py`

**CodeReviewRole** (sub-agent only):
- Purpose: Perform self-review of task implementation changes before finalisation
- Context: Codebase metadata; task spec, implementation plan, and full unified diff passed at run time
- Tools: `search_file_content`, `search_files_by_name`, `search_code_structure`, `show_directory_tree`, `read_file` (read-only)
- Engine Support: INTERNAL or CLAUDE_CODE
- Location: `backend/devboard/agents/roles/code_review.py`

### Dynamic Role Selection

The system automatically selects the appropriate role based on entity type and state.

**Location**: Agent role selection logic is implemented in the agent configuration service

**Selection Logic**:
- Project Conversations: Always use ProjectQARole
- Task Conversations: Select based on task.state
  - PLANNING → TaskPlanningRole
  - IMPLEMENTING → TaskImplementationRole
  - PR_OPEN → TaskPRReviewRole
  - MERGED → TaskFinalisationRole
- Codebase Conversations: Reserved for future investigation agent roles

## Tool System

Tools are defined once in PydanticAI format within Role classes and automatically converted for each engine.

**Definition Location**: `backend/devboard/agents/tools.py`

**Format**: Uses PydanticAI `Tool` class with function, docstrings, and `requires_approval` flag

**Engine Conversion**:
- **InternalAgent**: Uses PydanticAI tools directly with built-in validation
- **ClaudeCodeAgent**: Converts to VirtualTools (if `requires_approval=True`) or function tools

### MCP Tool Integration

Agents can also use external tools from configured MCP (Model Context Protocol) servers.

**Configuration**: Tools are assigned to agent roles via Settings → Agents

**Runtime**: `MCPToolFactory` creates PydanticAI tools from `MCPTool` database records and manages MCP server connections during execution

**Engine Support**: MCP tools are only supported by the INTERNAL engine. Claude Code manages its own MCP configuration externally.

**Location**: `backend/devboard/mcp/mcp_tool_factory.py`

## Agent Construction

Agents are initialized with a Role and optional model configuration:

```python
agent = ClaudeCodeAgent(
    role=TaskPlanningRole(task),  # Role defines behavior
    model=language_model,          # Optional (None uses engine default)
    session_id=session_id          # For Claude Code continuity
)
```

**Role Parameter**: Defines agent behavior, tools, and prompts

**Model Parameter**: Optional language model configuration (None uses engine default)

**Session Parameter**: For Claude Code, enables conversation continuity

## Event-Based Response Architecture

Agents return event streams rather than single responses, providing complete conversation timeline.

**Event Types**:
- ConversationMessage: Text messages from user or agent
- ToolCall: Agent's request to execute a tool (InternalAgent)
- ToolResult: Execution result from completed tool call (InternalAgent)
- ToolCallRequest: Virtual tool call requiring approval (ClaudeCodeAgent)
- SystemEvent: System-level events for entity changes and workflow notifications
  - `TASK_UPDATED`: Includes `task_id` and `updated_fields` (status, conversation_id, implementation_plan_id, etc.)
  - `CONVERSATION_UPDATED`: Includes `conversation_id` and `updated_fields`

**Event Parsing**: Each agent implementation converts its native format to ConversationEvents internally

**Streaming Support**: Both synchronous (`run()`) and streaming (`stream_events()`) execution modes

## Workflow Actions

Workflow actions are reusable, named operations that orchestrate task state transitions with agent interactions. They combine business logic (state validation, conversation management) with agent prompts to guide users through task workflows.

**Location**: `backend/devboard/workflow_actions/`

**Key Concepts**:
- **WorkflowAction Base Class**: Abstract class defining `run()` method that returns `AsyncIterator[ConversationEvent]`
- **TaskWorkflowAction**: Specialized workflow action for task-related operations, includes task service and conversation management
- **Action Registry**: Lookup actions by string key (e.g., `task.create_implementation_plan`)

**Implemented Actions**:

**CreateImplementationPlanAction** (`task.create_implementation_plan`):
- Does NOT change task status — task stays in PLANNING throughout
- Available when task is in PLANNING state with a specification but no implementation plan yet
- Prompts the planning agent to generate an implementation plan
- The agent creates the plan via the `set_implementation_plan_steps` tool

**BeginImplementationAction** (`task.begin_implementation`):
- Transitions task from PLANNING → IMPLEMENTING
- Always creates a new conversation for clean implementation context
- Emits SystemEvent (TASK_UPDATED) with `status` and `conversation_id` fields
- Available when task is in PLANNING state with a structured plan in `pending` status

**RebaseTaskBranchAction** (`task.rebase_branch`):
- Rebases the task's feature branch onto its base branch
- Available in PLANNING and IMPLEMENTING states
- On conflict, returns a conflict-resolution prompt for the agent to handle; on success with base changes, informs the agent of the update

**ApproveAndMergeAction** (`task.approve_and_merge`):
- Approves implementation changes and directs the agent to merge the feature branch locally via `merge_branch_and_finalise`
- Available in IMPLEMENTING state with `DIRECT_MERGE` branch handling
- Auto-rebases if the branch is behind; validates no conflicting uncommitted changes in the main repo
- Provides commit instructions tailored to the configured merge method (squash/rebase/merge commit)

**ApproveAndCreatePRAction** (`task.approve_and_create_pr`):
- Approves changes and directs the agent to commit and create a GitHub PR via the `create_pull_request` tool
- Transitions task to PR_OPEN on PR creation
- Available in IMPLEMENTING state with `GITHUB_PR` branch handling and a configured repository URL
- Auto-rebases if the branch is behind before pushing

**MergeAndFinaliseAction** (`task.merge_and_finalise`):
- Directs the agent to merge an open GitHub PR and complete the task via the `merge_pr_and_finalise` tool
- Available in PR_OPEN state with a `github_pr_number` set

**FinaliseAction** (`task.finalise`):
- Directly transitions a task to complete when `MANUAL` branch handling is configured (no merge needed)
- Available in IMPLEMENTING state with `MANUAL` branch handling

**ArchiveTaskAction** (`task.archive`):
- Archives a task after post-merge finalisation is complete
- Available in MERGED state

**Execution Flow**:
1. Frontend calls `/api/conversations/{id}/workflow-action` with action key
2. Router looks up action class in registry
3. Router instantiates action with required dependencies (task, services, repos)
4. Router streams events from `action.run()` to frontend via NDJSON
5. Frontend processes events (system events for UI updates, agent messages for display)

**Conversation Management**:
- Actions can reuse conversations (DEFINING → PLANNING) to maintain context
- Actions can replace conversations (PLANNING → IMPLEMENTING) for clean separation
- Conversation reuse decision based on engine compatibility and phase requirements

## Implementation Reference

**Core Agent Files**:
- `backend/devboard/agents/base_agent.py`: Abstract base class
- `backend/devboard/agents/base_agent_conversation.py`: Conversation service base
- `backend/devboard/agents/agent_config_service.py`: Agent configuration and engine selection
- `backend/devboard/agents/events.py`: Event type definitions (ConversationMessage, ToolCall, ToolResult, ToolCallRequest, SystemEvent)
- `backend/devboard/agents/language_models.py`: Multi-provider LLM management
- `backend/devboard/agents/tools.py`: Tool definitions

**Workflow Actions**:
- `backend/devboard/workflow_actions/base.py`: Base WorkflowAction class
- `backend/devboard/workflow_actions/task_workflows.py`: Task workflow actions (CreateImplementationPlanAction, BeginImplementationAction, RebaseTaskBranchAction, ApproveAndMergeAction, ApproveAndCreatePRAction, MergeAndFinaliseAction, FinaliseAction, ArchiveTaskAction)
- `backend/devboard/workflow_actions/registry.py`: Workflow action registry for lookup by key

**Agent Engines**:
- `backend/devboard/agents/engines/agent_engines.py`: Engine registry
- `backend/devboard/agents/engines/internal/`: PydanticAI implementation (agent.py, agent_conversation.py, deps.py, utils.py)
- `backend/devboard/agents/engines/claude_code/`: Claude Code implementation (agent.py, agent_conversation.py, client.py, message_parser.py, session.py, tool_approval_manager.py, virtual_tools.py)
- `backend/devboard/agents/engines/gemini_cli.py`: Gemini CLI integration

**Agent Roles**:
- `backend/devboard/agents/roles/base.py`: Role abstract class
- `backend/devboard/agents/roles/project_qa.py`: Project Q&A role
- `backend/devboard/agents/roles/task_planning.py`: Task planning role (specification and plan generation)
- `backend/devboard/agents/roles/task_implementation.py`: Task implementation role
- `backend/devboard/agents/roles/task_pr_review.py`: Task PR review role
- `backend/devboard/agents/roles/task_finalisation.py`: Task finalisation role (post-merge housekeeping)
- `backend/devboard/agents/roles/role_types.py`: Role type definitions

**Agent Tools**:
- `backend/devboard/agents/tools/`: Tool factory functions directory
- `backend/devboard/agents/tools/task_query_tools.py`: Task listing, viewing, and creation tools
