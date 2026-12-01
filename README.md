# Code Sherpa

A TypeScript Electron app for interactive PR walkthroughs with local Codex, Claude Code, and Pi agents.

## Run

Use the Node version in `.nvmrc` and pnpm declared in `package.json`.

```sh
pnpm install
pnpm dev
```

Development watches the renderer, main process, and preload bridge. Main-process changes restart Electron; preload changes reload its window. Restart `pnpm dev` once after changing the dev command itself.

Enter a GitHub PR URL, select an agent and click **Start walkthrough**. Code Sherpa uses your authenticated `gh` CLI and Git to create a local review workspace under Electron’s `userData/walkthroughs`. It keeps the PR head and its merge base pinned for the session, including after restarts.

The agent first summarizes what the PR changes. You can ask questions about the overview or click **Begin walkthrough** to open Step 1. Each step pairs explanations with excerpts or diffs. Scroll through the whole discussion, or hover over the lines on the right to see the step titles and jump to one. Use the VS Code logo beside the PR title to open the checkout directory, or the editor icon on a reference to open that revision and line. **Next step** asks the same agent to choose a topic using the discussion so far. **Recent walkthroughs** reopens a saved review.

Click the gear in the upper right to open **Checkout settings**. The directory and worktree naming convention save when you leave each field. Search depth saves as soon as you select it. Use an absolute directory path or `~/path`, or leave it blank to keep checkouts in app storage.

Discovery runs entirely in application code before the agent starts. It checks remembered and expected locations first, then scans immediate subdirectories by default. Increase the search depth (up to four levels) for organization folders. It recognizes renamed repositories and `.git` files, verifies repository remotes (including the PR's fork), and uses Git's worktree registry to find linked checkouts even outside the search directory. It stops descending at repositories and skips hidden and common dependency/build directories.

The app reuses a clean checkout at the PR's exact head commit, preferring the requested branch when several checkouts match. Dirty or stale checkouts are left intact. Otherwise, it creates a detached worktree in the configured directory; if no repository was found, it first creates a backing bare clone in app storage. New worktrees default to `{repo}.{branch}`. Templates support `{repo}`, `{branch}`, `{owner}`, and `{pr}`; unsafe branch characters such as `/` become `-`, and occupied paths receive `-2`, `-3`, etc. Existing checkouts retain their names.

Review metadata and the merge-base checkout remain in app storage. Borrowed checkouts are never removed during preparation cleanup. Before each agent turn or code-reference editor link, the app verifies that the reused checkout still matches the pinned commit and is clean; if it changed, restore it or start a new walkthrough. The checkout directory link remains available to inspect local changes. Successful review worktrees remain available for saved sessions.

The gear opens **Settings**. Click the **X** in the same spot to return to your walkthrough. **Manage integrations** on the walkthrough form also opens Settings. Click **Add integration**, choose **Codex**, **Claude Code**, or **Pi**, then configure that integration:

- **Codex:** model, reasoning effort, approval policy, and sandbox access.
- **Claude Code:** model, effort, permission mode, and maximum turns.
- **Pi:** provider, model, and thinking level. A provider requires a model; tool access follows Pi’s configuration and extensions.

Unset options use the agent’s native defaults. Name is optional and defaults to the integration’s name. Under **Executable location**, you can optionally select an executable path or name on PATH; enter paths with spaces without quotes. There is no command-line field. Use the agent’s own configuration for settings not exposed in the form.

Each integration also has an optional **Configuration directory** field: `CODEX_HOME` for Codex, `CLAUDE_CONFIG_DIR` for Claude Code, and `PI_CODING_AGENT_DIR` for Pi. Use an absolute path or `~/path`, without quotes. The app sets that variable only in the selected agent’s process environment; other sessions and the app’s environment are unaffected. Blank inherits the login shell’s value or the agent’s default (`~/.codex`, `~/.claude`, or `~/.pi/agent`). The directory is saved as `configDir` in the profile and copied into each new session for resuming.

Use the pencil to edit settings; **Cancel** or **Escape** discards the edit. The copy button clones an integration and immediately opens the copy’s settings with its name selected. The copy is saved immediately; cancelling the form keeps the copy and discards only unsaved edits. The trash button deletes the saved profile. Select a profile on the PR Walkthrough page to start a walkthrough. Multiple profiles can use the same integration with different settings. Each session stores a copy of its settings, so editing or deleting a profile affects only future sessions.

Install and sign in to the CLI in your terminal first. Code Sherpa uses its existing authentication and your login shell's environment.

Chat supports streamed Markdown, tool activity, approvals, questions, and stopping a turn. Enter sends; Shift+Enter adds a line. Agents continue working while you view **Settings** or return to **Walkthroughs**. Recent walkthroughs show when an agent is working or needs input. Select a row to see its latest messages and answer pending questions. Unsent drafts are preserved while navigating. Use **Stop** to interrupt a turn explicitly. Quitting the app stops its agent processes; saved sessions reconnect using their native session IDs when you send the next message after reopening.

## Color themes

Choose a palette in **Settings → Appearance**. Code Sherpa starts with **GitHub Dark Default**. Each preset colors the interface, syntax highlighting, and code review diffs.

The selection uses VS Code Marketplace installs as a measure of popularity. Counts are rounded as of November 27, 2026 and cover each extension across all its variants. The set also includes the light and dark themes Microsoft ships with VS Code.

| Dark preset | Light preset | Selection source |
| --- | --- | --- |
| GitHub Dark Default | GitHub Light Default | 20.7M installs · [GitHub Theme](https://marketplace.visualstudio.com/items?itemName=GitHub.github-vscode-theme) |
| One Dark Pro | | 13.0M installs · [One Dark Pro](https://marketplace.visualstudio.com/items?itemName=zhuangtongfa.Material-theme) |
| Dracula | | 11.2M installs · [Dracula](https://marketplace.visualstudio.com/items?itemName=dracula-theme.theme-dracula) |
| Ayu Dark | Ayu Light | 4.3M installs · [Ayu](https://marketplace.visualstudio.com/items?itemName=teabyii.ayu) |
| Night Owl | Light Owl | 3.6M installs · [Night Owl](https://marketplace.visualstudio.com/items?itemName=sdras.night-owl) |
| | Atom One Light | 1.5M installs · [Atom One Light](https://marketplace.visualstudio.com/items?itemName=akamud.vscode-theme-onelight) |
| VS Code Dark 2026 | VS Code Light 2026 | Built into VS Code · [Microsoft's theme overview](https://code.visualstudio.com/blogs/2026/10/15/modern-ui#_the-first-step-color) |

Sublime Text's Package Control also places Ayu and Dracula among its 100 most-installed packages, with 549K and 273K installs respectively. [Ayu for Sublime Text](https://packagecontrol.io/packages/ayu) · [Dracula for Sublime Text](https://packagecontrol.io/packages/Dracula%20Color%20Scheme)

Select a starting palette and click **New theme**. Name it, adjust colors with the picker or enter six-digit hex values, then choose **Save and apply**. The preview shows how the colors work together in a code review. Custom themes appear under **My themes**, where **Edit theme** lets you revise or delete them.

To bring over your current VS Code colors, run **Developer: Generate Color Theme From Current Settings** in VS Code's Command Palette and save the result as a JSON file. In Code Sherpa, choose **Settings → Appearance → Import VS Code theme**, select the file, then review the preview and choose **Save and apply**. [VS Code's color theme guide](https://code.visualstudio.com/api/extension-guides/color-theme#_create-a-new-color-theme)

You can also select an extension's theme JSON or JSONC file, or a TextMate `.tmTheme` file. Keep referenced palettes and includes in the selected file's folder or its subfolders. The importer maps interface colors, diff backgrounds, and representative syntax colors into Sherpa's editable settings. Missing colors use a light or dark base palette. Once saved, the custom theme travels with your config.

The active theme ID and custom color overrides live under `appearance` in the portable config. On upgrade, a previously selected Sherpa preset appears under **My themes**. Custom themes based on older presets keep their colors.

## Config

Integration profiles are saved to:

```text
~/.config/code-sherpa/config.json
```

The file lives outside the installation and Electron’s app data, so it survives reinstalling the app. Manage it with your dotfiles to share settings between machines. Writes preserve symlinks, including links whose targets don’t exist yet. A new config starts with an empty profile list.

```json
{
  "version": 2,
  "walkthrough": {
    "checkoutDirectory": "~/Repos",
    "worktreeNameTemplate": "{repo}.{branch}",
    "searchDepth": 1
  },
  "profiles": [
    {
      "id": "work",
      "name": "Work",
      "harness": "codex",
      "options": {
        "model": "your-model-id",
        "reasoningEffort": "medium",
        "approvalPolicy": "never",
        "sandbox": "danger-full-access"
      }
    }
  ]
}
```

The app generates profile IDs. `harness` must be `codex`, `claude`, or `pi`, and each integration has its own validated `options` object. Omit an option to inherit its native default. An optional `executable` property overrides the executable name. The example explicitly disables Codex approval prompts and sandbox restrictions; omit those options to inherit your Codex configuration. You can edit the file directly; it reloads when the home screen regains focus. Invalid files are preserved and show an error with a Retry button.

Version 1 command profiles are converted when read, and version 2 is written on the next settings save. Supported legacy model and permission flags become explicit form values. Unsupported flags and unknown integrations retain the original command and show a review notice; edit and save the profile before launching it. Shell command parsing exists only in this compatibility reader. Saved legacy sessions retain their transcript and native session ID. If their old command needs review, open the session and choose reviewed settings for the same integration before continuing.

`XDG_CONFIG_HOME` overrides `~/.config`. `SHERPA_CONFIG_FILE` can specify an absolute config filename. Conversation transcripts are stored separately in Electron’s `userData` directory. Saved PR walkthroughs appear on the walkthrough page. Older standalone conversation transcripts remain stored, but are no longer shown in the app. Existing walkthroughs from older versions are recognized from their initial prompt. `SHERPA_DATA_DIR` overrides that directory for testing.

Codex launches `codex app-server --listen stdio://` and receives model, approval, sandbox, and reasoning settings through JSON-RPC. Claude receives settings through the official Agent SDK, including the required bypass-permissions opt-in when that mode is selected. Pi launches with app-generated RPC, model, provider, and thinking arguments. Native session IDs are used to resume conversations. The app never interprets a new profile as a shell command.

## Build and verify

```sh
pnpm check          # TypeScript and protocol/config/lifecycle tests
pnpm test:e2e       # Build and test the Electron UI with fixture agents
pnpm format:check
pnpm package        # Unsigned application bundle in release/
```

Tests use local protocol fixtures, including the real Claude SDK talking to a fixture CLI, and make no model requests. Electron tests require a graphical desktop. `pnpm test:clis` checks initialization against installed CLIs without sending prompts.

Playwright runs keep the app window hidden and unable to take focus by default. Screenshots and UI interactions still work in the background. To show the app for debugging, run `SHERPA_E2E_BACKGROUND=0 pnpm test:e2e`.

## Implementation

- Electron main process owns agent processes, portable configuration, and local transcript storage.
- The sandboxed React renderer uses a narrow, validated preload bridge. Its controls and layouts use Radix Themes, Primitives, and Icons. The active editor palette supplies colors for the app and its popups.
- Codex uses `app-server` JSON-RPC; Claude uses the official Agent SDK with the configured executable; Pi uses RPC mode.
- Pi walkthroughs load a bundled `submit_walkthrough` tool alongside the read-only review tools. The app renders the validated tool result. If Pi finishes a requested page in prose, the extension asks for a final submission in the same turn. Ordinary follow-up questions can be answered in chat.
- Approval controls appear when a harness requests them. Pi uses its tools and extensions and has no universal approval gate.

This version starts its own agent processes; it cannot attach to processes already running in another terminal. macOS is the verified platform. Windows launchers/process cleanup, installers, signing, and updates are not configured. There is no standalone browser backend.

Protocol references: [Codex app server](https://github.com/openai/codex/blob/main/codex-rs/app-server/README.md), [Claude Agent SDK](https://code.claude.com/docs/en/agent-sdk/typescript), [Pi RPC](https://github.com/earendil-works/pi/blob/main/packages/coding-agent/docs/rpc.md).
