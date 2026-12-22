# AMAgent recording guide

**Share saved work.** Run `npm run jira:publish -- RUN_ID` to resume an authorized Jira handoff through AMAgent, including an older report held for missing or failed tests. This uses the original ID and never restarts coding. A new page can have a blank Before panel. Missing screenshots and test results are disclosed in the report. Failed checks remain visible. Publishing a report makes no release decision.

## Live conversation and UI evidence

**One-time development setup**

1. Run `npm run sonnet:setup` in this folder in your regular Mac terminal. It verifies `global.anthropic.claude-sonnet-5-6` with a fictional question and saves the verified key as an encrypted Forge **development** variable. The first request can take up to two minutes while Bedrock prepares the response schema. A privately supplied `AWS_BEARER_TOKEN_BEDROCK` overrides the saved Mac Keychain credential. A pending encrypted bootstrap is imported into Keychain on first access. Its temporary wrapping key is removed once the Keychain readback succeeds.
2. Run `npm run demo -- --check`. Verify that the tests, build and manifest check pass.
3. To activate the changes on the development site, run `npm run demo -- one-atlas-y3n6d.atlassian.net`. This deploys the app and checks the Jira installation. Review the new outbound Bedrock permission. The Cartesia credential is separate. See [voice setup](./README.md#install-on-the-development-jira-site).
4. Open [the saved dashboard issue](https://one-atlas-y3n6d.atlassian.net/browse/APD-4?focusedCommentId=84905) and launch AMAgent. Check **For you** with two authorized Jira accounts. Ask “What did the coding agent verify?” followed by “What did that leave untested?” Try **Standup** and confirm the personal chat clears.
5. For a private local rehearsal, run `npm run mcp:web` and open its printed private link. Select a recent live run. Local profiles simulate viewers. Downloaded HTML and offline replays have no model access. To use Cartesia for approved project questions, set `AMAGENT_PROJECT_VOICE=1` and use `npm run mcp:voice -- --web`.

To test access without changing Forge, run `npm run sonnet:check`. If AWS returns 404, follow the printed diagnostic. AWS distinguishes a missing first-use form from an unavailable resource in its [error guide](https://docs.aws.amazon.com/bedrock/latest/userguide/troubleshooting-api-error-codes.html). A failed check leaves Forge unchanged. If the player times out on the first question after a long idle period, rerun the check to warm the [structured output schema](https://docs.aws.amazon.com/bedrock/latest/userguide/structured-output.html), then retry.

**What the player can see**

Jira resolves the viewer on each live request. The optional Forge variable `AMAGENT_VIEWER_ROLES` maps Jira account IDs to Engineering, Product or Support, for example `{"ACCOUNT_ID":"Product"}`. The resolver otherwise uses Teamwork Graph and falls back to the issue relationship. The player cannot claim a different role. The new shared report format omits the agent’s three department instructions. Each team can receive its own instruction via the configured notification route. The player derives review guidance from shared facts, membership and mentions. Existing Jira comments remain subject to their original Jira visibility.

The coding record stays on the Jira comment for that run. It includes assignment, changes, reason, risks, verification, selected tool events and environment observations. AMAgent sends the current question, up to eight prior exchanges, viewer role and relevant run evidence including available screenshots to [Claude Sonnet 5.6 on Bedrock](https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-anthropic-claude-sonnet-5-6.html) using the global inference profile `global.anthropic.claude-sonnet-5-6` in `us-east-1`. AWS can process this data across supported commercial regions worldwide. The backend authenticates the chat history and rechecks visibility before answering. The player keeps that conversation in memory. Clearing it, changing audience or reloading starts a fresh conversation. The coding record remains. A model failure displays a retry message. With voice enabled Cartesia receives the short spoken answer. Only text and validated fields enter the HTML.

**Record UI changes**

Use test data only. AMAgent detects likely UI work or accepts `ui: true`. It looks for `index.html`, `dashboard.html` or `dist/index.html` in the configured workspace. To select a page, set `AMAGENT_UI_FILE` to a relative HTML file or `AMAGENT_UI_URL` to a running loopback HTTP preview before starting MCP. Keep the same page available through verification. Run `npm run ui:check` before recording to verify two distinct images on a throwaway page. Install Chromium with `npx playwright-core install chromium` if a compatible local browser is missing.

The worker captures 1280 × 800 images before editing and after verification. For direct edits call `capture_ui` first, then pass its `beforeCapture` ID to `start_task` with `completedWork`. Expand **Interface changes** in the player to compare. A new page may have no original. Missing or failed captures are labelled. Shared screenshots are visible to readers of the report, including through Jira property APIs. Password fields and elements marked `data-private` are masked. Inspect for other sensitive content before sharing.

## Start with the coding agent

1. In this folder, run `npx run demo` before recording. It checks the project MCP configuration, lists the nine tools and exits. It never opens an interactive Claude Code session. On a fresh copy run `npm ci` first.
2. Complete [Jira authentication](#jira-authentication) before filming. In Claude Code open this folder and approve **amagent** if prompted. Reconnect the server once if the new tools are missing.
3. Start recording in that session. Paste the whole task.

> Hi, can you ensure that the website cannot be hacked and post the update when done with the same

4. Show `start_task` and the run ID. Cut the wait. Show `task_status`, `get_report`, the same ID, the test counts, the Jira destination and the Cartesia clip count. If audio is incomplete, fix it off camera with `npm run voice:report -- RUN_ID`.
5. Open the returned HTML for a local rehearsal. For an authorized live run, open the returned Jira link and select **View app actions → AMAgent**. Choose **Play**, then interrupt.
6. Ask **Which tests failed before the change?** Show the HTML comparison while the short reply plays. Ask **Show the execution trace** and **What branch and runtime did you use?** Finish with **Can we ship?**

The demo uses a fictional homepage in an isolated Git directory. The work covers page content, content type, content security policy, framing, MIME sniffing policy and referrer policy. The saved example goes from **2/6 to 6/6**. A live run can differ. No result guarantees site security. No live website is tested.

**When you request posting**, the Claude project server targets `APD` on `one-atlas-y3n6d.atlassian.net` by default. Confirm the destination in `list_tasks`. A signed-in run with `publish: true` can write to Jira. Set `AMAGENT_DEMO_PUBLISH=0` before starting the client to force local previews. A request without publishing stays local. The coding model and new Cartesia audio require network access. The prompt is sent to the coding model and spoken excerpts go to Cartesia. Keep credentials out of the task and out of frame.

**Voice setup.** The MCP server inherits `CARTESIA_API_KEY` from Claude Code. Keep the key out of `.mcp.json`, chat and the recording. If your current session has no key, use `npm run voice:report -- RUN_ID` after the run. This asks for the key privately and adds Cartesia audio to the same local demo. The check command reports its own terminal environment. It cannot change the environment of a running client.

**Tool calls.** The project instructions in `CLAUDE.md` tell Claude to submit the task once, poll the same ID, retrieve the report, and use `ask_report` for follow-ups. AMAgent checks Jira access before starting a publishing job. The detached worker posts the report after verification, even if the client disconnects. To check access without a write, ask “Use AMAgent jira_login to check access to APD.”

## Post the existing dashboard

1. Ask “Resume AMAgent run 7457acc2-a9c1-434c-a29b-c8542fc4fa9f and publish it to APD. Show me the Jira link.” Use this ID only for that saved run.
2. AMAgent calls Jira directly. Confirm **published** and a comment link. If delivery stays pending, check the reported error and retry `publish_report` with the same ID.
3. For a new dashboard without a previous run, ask “Verify the existing dummy customer dashboard in live_test and post the result to APD with AMAgent. Use completedWork and keep my files unchanged.”

### Jira authentication

The project’s only MCP entry is **amagent**. It runs locally over stdio and signs in to Atlassian through [OAuth 2.0 (3LO)](https://developer.atlassian.com/cloud/jira/platform/oauth-2-3lo-apps/). Register the integration once as the developer of this local demo.

1. Open the [Atlassian Developer Console](https://developer.atlassian.com/console/myapps/). Select **Create → OAuth 2.0 integration** and name it **AMAgent MCP**. Keep the existing Forge app for the Jira panel. If asked, choose **Resource-level grant** for this one-site demo.
2. Under **Authorization → OAuth 2.0 (3LO) → Configure**, save the exact callback `http://localhost:4389/jira/callback`.
3. Under **Permissions → Jira API → Add → Configure**, enable the classic scopes `read:jira-work`, `write:jira-work` and `read:jira-user`. Save changes. AMAgent requests `offline_access` automatically for rotating refresh tokens.
4. Find **Client ID** and **Secret** in the integration’s **Settings**. Run `npm run jira:setup` in a Mac terminal inside this folder. Enter them at the prompts. The secret is hidden. Keep it out of chat, the recording and project files.
5. Ask the coding agent “Use AMAgent jira_login to check APD” or run `npx run demo --login`. In the browser select `one-atlas-y3n6d.atlassian.net` and accept. Confirm that access to APD is verified. No issue is created by this check.

The first Jira-bound tool also triggers sign-in. Local previews skip it. OAuth respects [Jira permissions](https://developer.atlassian.com/cloud/jira/platform/rest/v3/api-group-permissions/). AMAgent checks browsing, commenting, editing its own comments for evidence and creating issues when needed. Resolve missing permissions with the project admin. Consent alone cannot grant project roles.

On macOS, the OAuth app and session use separate Keychain entries. `npm run jira:logout` removes the saved session. To revoke the grant, use connected apps in Atlassian account settings. When Keychain is unavailable, session storage lasts only for that process. A trusted local server can also receive `AMAGENT_OAUTH_CLIENT_ID` and `AMAGENT_OAUTH_CLIENT_SECRET` from a secret manager. For distribution, keep the app secret on a trusted backend and share one developer-owned integration. Never ship the secret to customers.

Set `AMAGENT_JIRA_SITE` and `AMAGENT_JIRA_PROJECT` before setup to change targets. `AMAGENT_PUBLISH_ISSUE` restricts delivery to one existing issue. Use `AMAGENT_WORKSPACE` and `AMAGENT_TEST_FILE` for another project folder.

## Show both Jira cases

| Prompt | Live behavior once the run passes |
|---|---|
| Start with `APD-1` or a Jira browse URL, then paste the task | Checks the named issue and adds the report there. Missing or inaccessible issues stop delivery. |
| Paste the task without a key | Searches the enabled project for an exact visible summary match. Reuses one match. Creates a Task if none is found. |

The match uses normalized whitespace and case, with the first 240 characters of the task as the summary. It cannot reliably match paraphrases. Multiple keys or matches require a single explicit target. Verification failures, cancellations and replays stay local. The workflow leaves Jira status and release approval to the team.

**Rehearse without a coding model** with `npx run demo --website --replay`. Add `--issue APD-1` to see the existing-issue preview. These commands apply a saved patch and rerun real tests. Use `npx run demo --voice --website --replay` for new Cartesia recordings. [Open the saved website rehearsal](./AMAgent-website.html) for a quick check. Its audio is partial. “Can we ship?” has a cached spoken answer. Record a fresh voiced run for the other questions.

## Optional delivery settings and Forge playback

Use this only for an approved development site and recipients. [Install the updated Forge development build](./README.md#install-on-the-development-jira-site) and configure the encrypted Forge Cartesia key before filming in Jira. The local voice key remains separate. Pin `AMAGENT_PUBLISHER_ID` in Forge if only one Jira publisher should be trusted.

This zsh example enables team routing for direct Jira delivery after OAuth setup. Use that same environment for Claude Code. The example enables real writes. Replace the three account ID placeholders with authorized Jira account IDs. Omit teams you do not intend to notify. Without `AMAGENT_TEAM_ROUTES`, the player still personalizes the report and no team notifications are requested. The Jira account needs access to the target project, issue creation, comments, comment properties and notification permissions. Use `AMAGENT_ISSUE_TYPE_ID` if the project uses a different issue type. To restrict publishing to one existing issue, set `AMAGENT_PUBLISH_ISSUE=APD-1` instead of `AMAGENT_JIRA_PROJECT`.

```zsh
  export AMAGENT_JIRA_SITE=one-atlas-y3n6d.atlassian.net
  export AMAGENT_JIRA_PROJECT=APD
  export AMAGENT_TEAM_ROUTES='{"Engineering":["ENGINEERING_ID"],"Product":["PRODUCT_ID"],"Support":["SUPPORT_ID"]}'
  export AMAGENT_DEMO_PUBLISH=1
  export AMAGENT_SYNC_SECONDS=120
  npx run demo
```

In Claude Code, verify the enabled Jira project or issue with AMAgent `list_tasks` before recording. Use one prompt per run. Check for **published**, the Jira comment link and a **queued** state for each configured team. Jira accepting a notification does not prove inbox delivery. If publishing fails, review the error and destination. Use AMAgent `publish_report` with the same run ID. A lost creation response is reconciled using the run label and publisher. Unconfirmed notifications require checking Jira before retrying.

**Where the context lives.** The worker posts the assignment, summary, verification, files and revision as a Jira Cloud comment. Its `amagent-evidence` property holds the run ID, tool event types, baseline failures, test names for demo fixtures, and timestamped Git and Node metadata. Forge reads that property as the current viewer and checks the issue key and run ID. The player refreshes context for questions. Rovo and the Forge MCP reader share that evidence. Treat the property as visible to authorized Jira viewers. See [Jira comment properties](https://developer.atlassian.com/cloud/jira/platform/rest/v3/api-group-issue-comment-properties/) and [Jira issue notifications](https://developer.atlassian.com/cloud/jira/platform/rest/v3/api-group-issues/).

The worker sends a snapshot at completion. Optional `AMAGENT_SYNC_SECONDS` updates workspace metadata every 15 seconds for up to 600 seconds while the worker is running. After that the timestamp identifies the last snapshot. Local MCP questions can inspect the current Git state. Downloaded HTML is a snapshot. Raw tool output, shell commands, environment variable values, source file contents and private reasoning are excluded from the trace. No AWS account or inbound connection to the Mac is required for this storage.

## Recording script, about three minutes

| Time | Show |
|---|---|
| 0:00–0:25 | Paste the website prompt into Claude Code. Show AMAgent start the job. |
| 0:25–0:50 | Cut forward to the same run ID. Point out the file, checks and outcome. |
| 0:50–1:15 | Show the Jira receipt or clearly label the local preview. Explain how a named issue changes the destination. |
| 1:15–2:00 | Open AMAgent and ask which checks failed. Let the short Cartesia answer finish over the HTML evidence card. |
| 2:00–2:35 | Ask for the trace and branch. Open the source and match the run ID. |
| 2:35–3:00 | Ask “Can we ship?” Close with the limit of the evidence and the next decision for Engineering and Product. |

For the Atlassian MCP bonus, show the **Read agent handoff** tool in Rovo Studio against the same Jira issue. Keep the public video under five minutes. Hide credentials, private URLs, account IDs and unrelated tabs. Identify replays and simulated team profiles on screen.

## Alternate checkout exercise


Use Mac Terminal in the project folder. This checkout already has dependencies. For a fresh copy, use Node 24.22.1 or later in the 24.x line, Git and `npm ci`.

```sh
cd /Users/user/hackathons/codegiest_hackathon
npm run mcp:demo
```

This starts an actual stdio MCP client and server. The default **offline replay** copies the saved fix from the earlier Codex commit `6158fbcd6ee6` into a new fictional checkout. It runs five regression tests before and after the change and creates a new local commit and HTML report. Expect **2/5 → 5/5**. Open the printed `brief.html` path in a browser. No Jira post or model call is involved.

[Open the saved report from the original Codex run](./AMAgent-run.html) to practice immediately. It has embedded Cartesia narration. [Open the narrated checkout replay](./AMAgent-replay.html) for the saved-fix version. Its run ID starts with `7bdd72c2`. The older PAY-482 walkthrough and the seeded 48-check Jira comments describe a different simulation.

## Other local launch options

| Goal | Command in the project folder |
|---|---|
| Open the browser console with Cartesia | `npm run mcp:voice -- --web` |
| Open the console with cached replay audio | `npm run mcp:web` |
| Delegate to Codex over stdio, with Cartesia | `npm run mcp:voice -- --live` |
| Delegate to Codex with captions if no key is configured | `npm run mcp:demo -- --live` |
| Delegate to Claude Code (Bedrock Opus 5.6) over stdio | `npm run mcp:demo -- --live --agent claude` |
| Claude Code from the CLI, no MCP | `npm run agent -- start --demo --agent claude` |
| Rehearse the saved patch with Cartesia | `npm run mcp:voice` |
| Reconnect to a run without starting another | `npm run mcp:demo -- --resume RUN_ID` |

For live coding, check `codex login status` in the same terminal. The worker runs local `codex exec` in workspace-write mode with subagents and user config disabled. It uses the CLI’s authentication. The Codex login, Node and Git must be available to the server process. Run in a regular Mac Terminal if an editor sandbox blocks subprocesses or localhost.

For Claude Code, pass `--agent claude` or set `AMAGENT_RUNTIME=claude` before `mcp:web`/`mcp:voice` (the console then offers **Checkout demo · Claude Code (Opus 5.6)**). The worker runs `claude -p --bare` with the Bedrock global inference profile `global.anthropic.claude-opus-5-6`, `acceptEdits` limited to the workspace, Bash restricted to `node --test`, no web or subagent tools, no saved session and a $5 budget cap. It uses the Bedrock credentials in your Claude Code user settings. A first live run took ~20 s and went 2/5 → 5/5.

1. Start the console. For voice, enter a fresh Cartesia key at the hidden prompt. Open the **private console link** printed in Terminal before recording. The fragment contains the access token and disappears from the address bar after loading. Keep Terminal off camera.
2. Choose **Checkout demo · Codex** and optionally enter **APD-1**. Use the assignment “Prevent duplicate checkout charges when mobile payments are retried.” Each launch gets a separate checkout. For an offline rehearsal choose **Offline replay · Saved fix**.
3. Select **Start task** once. Capture the run ID and initial test count. The worker continues when you close the browser. Keep the Mac awake. Reopen the console and select the same ID in **Recent runs**. Wait for the interactive report. **Save HTML** preserves it independently of the server.
4. Press **Play**, choose the duplicate-charge assignment and select **Play brief**. Interrupt with “Why did you change the retry logic?” and “Which tests ran?” Open **#local** to show the test command, changed file, commit and run ID. Try **CC** if speech fails.
5. Select **… → Support** and ask “What should I do?” Switch to **Product** and ask “Can we ship?” The demo only proves local behavior. The in-memory payment record is lost on restart. A human still owns the release decision.
6. On the live Jira issue use the actual viewer’s role. Switch users only with another authorized viewer. The local names and audience selector simulate team profiles.

Cartesia uses credits and receives spoken report excerpts, quiz questions and selected answers. The worker embeds successful MP3s in the new HTML and reports the clip count. For a recording, check that the terminal or console shows all clips embedded. The saved checkout replay on this Mac can reuse its Cartesia MP3s offline. Missing lines and other answers remain available as text. The player never switches to browser-generated narration. To add narration to an existing demo run, use `npm run voice:report -- RUN_ID` with the full UUID. Without an ID this chooses the newest completed demo. The command opens the refreshed HTML on macOS after every clip is available. It preserves the existing file on failure. The sandboxed console player can restrict microphone input. For voice input, save and open the HTML in a browser with speech recognition, or type the question. The Cartesia option controls narration. It does not transcribe microphone audio. Local voice setup and Forge voice configuration are separate.

## Connect a coding agent or desktop MCP client

From this folder, register the local server in Codex if desired.

```sh
codex mcp add amagent -- "$(command -v node)" "$PWD/agent/mcp/server.cjs" --project
codex mcp list
```

Start a new client session. For a desktop client that reads `mcpServers`, merge this entry into its configuration. Adjust absolute paths if moved. The host must supply a PATH that includes Codex and Git. Launch Node directly so stdout carries only MCP messages.

```json
{
  "mcpServers": {
    "amagent": {
      "command": "/usr/local/bin/node",
      "args": ["/Users/user/hackathons/codegiest_hackathon/agent/mcp/server.cjs", "--project"],
      "env": { "PATH": "/Users/user/.local/bin:/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin" }
    }
  }
}
```

For a local Streamable HTTP client, run `npm run mcp:web` and connect to `http://127.0.0.1:4390/mcp`. Use the value after the private link’s # as the bearer token in the client's secret field. The server generates a fresh token at startup unless you set `AMAGENT_MCP_TOKEN` to a random URL-safe value of 32–128 characters. Set `AMAGENT_PORT` to change the port. The endpoint accepts stateless POSTs. It binds only to IPv4 loopback.

**Alternate checkout prompt for a connected client**

> Use AMAgent to start one checkout task for APD-1. Prevent duplicate checkout charges when mobile payments are retried. Keep the run local. Give me the run ID immediately. Follow its status until the report is ready, then give me the interactive HTML link, before and after tests, changed files, commit and remaining risk. Ask the report whether Product can announce a release.

The MCP prompt `checkout_handoff` also starts this conversation. The client decides whether to call the tools. If the client stops polling, give it the ID and ask it to resume with `task_status`.

| Tool | Example input | Result |
|---|---|---|
| `capture_ui` | `{}` | Capture a pre-edit project baseline and keep its ID. |
| `start_task` | `{"target":"website","task":"Harden the sample homepage and post the update"}` | Immediate ID. Use `replay` for a fixed offline exercise or `project` for a configured codebase. |
| `jira_login` | `{}` | Check Jira access or open Atlassian consent. |
| `publish_report` | `{"id":"RUN_ID"}` | Resume a pending Jira delivery directly through AMAgent. |
| `list_tasks` | `{"issueKey":"APD-1"}` | Recent runs, configured project and enabled options. |
| `task_status` | `{"id":"RUN_ID"}` | Phase, verification, delivery and report availability. |
| `get_report` | `{"id":"RUN_ID","team":"Engineering"}` | Evidence, next step, local file URL and HTML resource. |
| `ask_report` | `{"id":"RUN_ID","team":"Support","question":"What should I do?"}` | Live Sonnet answer with a run citation. Pass the returned thread on follow-up calls. |
| `cancel_task` | `{"id":"RUN_ID"}` | Request cancellation during startup or coding. Existing edits remain. |

Use the returned UUID in place of RUN_ID. Clients that support resources can read `amagent://runs/RUN_ID/brief.html` with `resources/read`. If the client blocks file links, use the browser console or open the printed path. Reports include all three team perspectives.

## Choose a real project

Set these variables on the server process. Use a dedicated trusted working copy whose code and tests you authorize the worker to run. The project must be separate from the run store. The checkout and replay targets stay in their own folders.

```sh
AMAGENT_WORKSPACE=/absolute/path/to/checkout \
AMAGENT_TEST_FILE=test/payment.spec.cjs \
npm run mcp:web
```

Select the configured project and enter the assignment and optional issue, or call `start_task` with `{"target":"project","issueKey":"APD-1","task":"Fix retries and add a regression test"}`. The worker edits this copy in place. The runner leaves the changes uncommitted for review. Only the isolated fictional examples get automatic Git commits. The verifier runs Node tests with read access to the workspace, a two-minute time limit and no inherited credentials. Without a test file it uses Node test discovery. Projects that require writes, subprocesses, other test frameworks or external services may return **blocked**. Enable `AMAGENT_PROJECT_VOICE=1` with a Cartesia key only if the project permits sending narration excerpts.

This server is for a single trusted operator. A connected client can read local reports, cancel work and initiate coding with your local account. Keep the private link and downloaded reports private. Do not expose the port publicly. Both transports share `.amagent/runs` by default. Use a dedicated absolute `AMAGENT_RUNS_DIR` for a separate history. Up to four active runs share the store, with one MCP task at a time per project. Restarting the client does not restart a job. A machine shutdown can leave an interrupted run.


## APD-5 • Video with interface changes

[Watch the captioned 29-second cut](./submission/APD-5-dashboard.mp4) • [Interactive local player](./.amagent/runs/d26bcc33-0dc9-4daf-9ad5-8f1a43118600/brief.html) • [Published Jira handoff](https://one-atlas-y3n6d.atlassian.net/browse/APD-5?focusedCommentId=84906)

**Record this story.** Start with “The dashboard shows sales up 51.8%. Can Marketing X take credit?” Play through the blank starting frame and the captured charts. Ask “Are these actual sales results, and what evidence would we need to claim an impact?” Open the source. Finish with “The figures and start date are fictional. The next step is getting real data and a defensible comparison.” This example has no automated test results. The video skips that section. The original report retains the verification status.

**In Jira** deploy the updated development build using `npm run demo -- one-atlas-y3n6d.atlassian.net`. Refresh APD-5 → Apps → AMAgent. Press **Create video with Sonnet** to send this run’s assignment, change, reason, risk, files and authorized screenshots to Bedrock for the storyboard. Once ready, press Play. The existing briefing remains playable if the provider is unavailable. The control needs an owner-configured Bedrock key. The original screenshot comparison remains under **Interface changes** for inspection. Production requires its own deployment and credentials.

**Export a standalone MP4** from the authenticated Mac terminal with the command below. The local exporter uses the saved Bedrock credential or AWS_BEARER_TOKEN_BEDROCK for Sonnet. With CARTESIA_API_KEY set in that terminal it also generates speech. These are paid provider calls. The exporter uses ffmpeg, ffprobe and @napi-rs/canvas, available on the recording Mac. Appending `--offline` uses only recorded evidence and on-screen captions.

```sh
npm run video -- d26bcc33-0dc9-4daf-9ad5-8f1a43118600
open .amagent/runs/d26bcc33-0dc9-4daf-9ad5-8f1a43118600/video.mp4
```

Sonnet writes the scene copy. The local renderer assembles the MP4. The Jira player draws the same scene types interactively. Exporting neither reposts to Jira nor changes the original coding run. Review generated claims and images before sharing publicly.
