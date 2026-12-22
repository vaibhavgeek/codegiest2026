# AMAgent

AMAgent is a Forge issue panel for Jira. It introduces itself, asks about the assignment, then plays an animated HTML briefing for the signed-in viewer. The viewer can interrupt it, open the evidence, retry a question, or ask Rovo to investigate. There is no video-hosting step.

## Delegate work over MCP

[Open the demo guide](./DEMO.md) for the live prompt, client configuration, trusted workspace setup, Jira publishing and recording script. [Play the archived Codex report](./AMAgent-run.html) for a real local run against the fictional checkout.

| Command | What happens |
|---|---|
| `npm run sonnet:setup` | Verify Claude Sonnet 5.6 and save its key encrypted to Forge development. [Setup and testing](./DEMO.md#live-conversation-and-ui-evidence). |
| `npm run jira:publish -- RUN_ID` | Share a previously requested report through AMAgent. No passing test count or before screenshot is required. |
| `npm run jira:setup` | [Register the AMAgent OAuth app once](./DEMO.md#jira-authentication) and save its credentials to macOS Keychain. |
| `npx run demo` | Check all nine project MCP tools and exit. Approve **amagent** in Claude Code. The project defaults to `live_test/` and APD. |
| `npx run demo --login` | Call AMAgent’s `jira_login` to sign in through the browser and check project access without posting. [Resume a dashboard run](./DEMO.md#post-the-existing-dashboard). |
| `npx run demo --website --replay` | Run the saved homepage patch and compare six checks. [Open the saved report](./AMAgent-website.html). |
| `npm run voice:report` | Embed Cartesia in the latest completed checkout demo, preserving the original if synthesis fails. [Play the narrated replay](./AMAgent-replay.html). |
| `npm run mcp:demo` | Exercise the stdio client and server offline. Reapply the saved fix, run tests and print a playable HTML path. |
| `npm run mcp:demo -- --live` | Delegate the checkout exercise to Codex and follow the run. |
| `npm run mcp:web` | Open the printed private link to launch and monitor tasks in a browser. The console uses Streamable HTTP MCP. |
| `npm run mcp:voice -- --web` | Start the same console with a hidden Cartesia key prompt. New checkout reports embed generated narration. |
| `node agent/mcp/server.cjs --project` | Launch the project stdio server with Jira OAuth from an MCP host. |

The local execution server returns a durable run ID and writes a structured result and interactive report under `.amagent/runs`. An operator can authorize one issue or enable project matching and creation. [Configure Jira Cloud storage, role-specific notifications and optional workspace updates](./DEMO.md#optional-delivery-settings-and-forge-playback). The separate Forge MCP tool reads Jira as the viewer. The local server has no public or multi-user deployment.

## Try the fictional walkthrough

Open [the interactive walkthrough](./AMAgent-workflow.html) in a browser. The standalone scenario is fictional and runs the Jira scene generator locally.

1. Press **Play**. Maya hears “Hi, Maya. I’m AMAgent, your Jira handoff agent.” Choose the assignment. A wrong answer offers a source and a retry. Choose **Play brief**.
2. Listen for Engineering’s next step. Answer by clicking, typing A or B, or choosing **Talk to AMAgent** and saying your choice. **Skip** continues without a correct answer. **Replay scene** revisits the evidence after a missed question.
3. The QA grid shows 46 of 48 passing. Ask “Explain this scene” or “Can we ship?” Open **#104**. The production hold is explicitly reported. The score counts first attempts. **Review missed checks** includes skipped questions. Scores stay in this tab and reset on replay.
4. Open **… → Support** to see Sam’s case instructions or **Product** for Alex’s announcement decision. Choose **Simulate QA rerun** and play again. All 48 checks pass, but #105 still says production approval is pending. Try **Meeting mode** for a shared handoff. The sample controls exist only in the walkthrough.
5. Type “Quiz me” to restart. Select **CC** for the scene transcript. Use **…** for playback speed, personalization details, source links and the voice setting when configured.

## Install on the development Jira site

The existing app ID is registered. Use an authenticated Mac Terminal in the project folder. Use Node 24.22.1 or newer in the 24.x line. The helper checks for the installed Codex Node runtime. On a new machine install dependencies with `npm ci` first.

For Cartesia narration, run the following command. Enter a fresh key only at the hidden prompt. Revoke any key exposed in chat or logs at [Cartesia](https://play.cartesia.ai/keys).

```sh
npm run demo:voice -- one-atlas-y3n6d.atlassian.net
```

The helper checks Forge login, synthesizes a sample introduction, stores the key as an encrypted **development** variable through Forge’s standard input, and generates about 5,000 characters of fictional sample audio on first use. This consumes Cartesia credits. It then runs the tests, builds the private HTML sample and Jira bundle, deploys development and checks whether the installation needs an upgrade. Review the six Graph read scopes and the Cartesia backend domain. Organization admin consent may be required. An up-to-date installation is skipped.

| Command | Effect |
|---|---|
| `npm run demo:voice -- --local-only` | Generate the fictional offline clips and rebuild the HTML without changing Forge. |
| `npm run demo -- one-atlas-y3n6d.atlassian.net` | Deploy using the existing development settings. Without a configured key, Jira plays with captions. |
| `npm run jira:install -- one-atlas-y3n6d.atlassian.net` | Check or upgrade an already deployed app. |
| `npm run demo -- --check` | Run tests, generate the HTML and Jira bundle, and validate the local manifest schema. |

## Acceptance checks

1. Open [APD-1](https://one-atlas-y3n6d.atlassian.net/browse/APD-1) in the [private demo project](https://one-atlas-y3n6d.atlassian.net/jira/software/projects/APD/boards/178). Select **View app actions → AMAgent** below the title. Approve access when prompted. Find the player above Activity. Reload the issue after a deployment.
2. Check the name and select **…**. Confirm the reason matches the real viewer’s Graph membership, mention or Jira role. Look for the Cartesia voice setting if configured. Press **Play**. For structured runs the opening quiz uses the reported assignment. Otherwise it uses the issue summary. App-assigned tasks name the agent. Human-assigned tasks ask what AMAgent was asked to brief you on.
3. The seeded reports are Engineering #84900, Product #84901, Support #84902 and QA #84903. Ask “Which mobile checks failed?” and open the cited comment. Choose **Ask in Rovo** to open a follow-up on a Rovo-enabled site. Test **Quiz me** in Rovo Chat with AMAgent and the issue key.
4. To compare viewers, share the Jira issue link with another authorized team member. Each viewer opens AMAgent separately. A team match such as Support prioritizes the matching tagged note. A direct Jira mention takes precedence. Simulated role switching is unavailable inside Jira.
5. Follow the [authorized live publishing steps](./DEMO.md#bring-the-result-into-jira). Verify the run ID, the new Jira citation and the actual checkout results. Ask “Can we ship?” The Forge reader stays read-only. The local worker posts the handoff when enabled.
6. For Graph verification use a linked development change and a recent Confluence page visible to the viewer. Give the page the exact issue key in its title or link its page ID from Jira. Check the citations in **…** and ask “Which Bitbucket commit?” or “What is the Confluence decision?” Missing evidence is reported explicitly.
7. In Rovo Studio, add **Read agent handoff** from **AMAgent handoffs** to a private test agent. Invoke it for APD-1 and compare comment IDs. Also try an empty issue. No sample data should appear in Jira.

## Personalization and audio

- Forge reads the issue, its ten most recent visible comments, up to two structured handoffs and the current user through Jira REST as the caller. It attributes human and app comments to their actual authors. Reported tests and approvals are claims by those authors.
- [Teamwork Graph curated queries](https://developer.atlassian.com/platform/teamwork-graph/curated-queries/) look up memberships, assigned work, linked commits or pull requests and recent Confluence content under the viewer’s permissions. The page search considers up to 20 items from the past 90 days. It uses exact issue keys or Jira-linked page IDs. Up to two matching page excerpts and two changes are returned. Missing permissions, indexing delays, an unavailable Graph or ambiguous membership can leave only Jira evidence. The app never assumes a department from ownership.
- A viewer’s direct mention, tagged team report or topic match determines which earlier evidence to include. For you is the default. Standup clears the personal chat. The newest report stays visible. A visible, idle panel checks Jira updates every 15 seconds and rereads Graph about every two minutes. It preserves an active quiz or playback. Changed evidence resets the brief and chat.
- The Forge [Rovo agent and MCP server](https://developer.atlassian.com/platform/forge/read-jira-issues-with-a-rovo-mcp-tool/) share a read-only action. For published runs the interactive player uses Claude Sonnet 5.6 through Amazon Bedrock. The quizzes, offline samples and issues without a coding run use the saved evidence and deterministic rules. Meeting mode removes the personal greeting from the scenes and does not join a call.
- [Cartesia Sonic 3.6](https://docs.cartesia.ai/api-reference/tts/bytes) generates MP3 speech for eligible scenes, questions and replies. Playing or reading aloud with Cartesia enabled sends narration text, potentially including names, team notes and report excerpts, outside Atlassian. The panel can preload the next line. The resolver recomputes allowed lines from visible sources and rejects stale or unrelated text. The encrypted key stays on the backend. Switch **… → Cartesia voice** off for captions only. Missing audio uses captions or on-screen text. External egress can affect Runs on Atlassian eligibility.
- Microphone support depends on the browser and iframe permissions. The browser’s speech service may send microphone audio to its provider. Text input and **Read aloud** remain available. Optional local transcription uses `npm start` and [the local workflow](http://127.0.0.1:4389/workflow) with faster-whisper and a cached base model on this Mac.
- [AMAgent.html](./AMAgent.html) is the earlier fictional MP4 sample with interactive overlays and recorded replies. Jira uses the live canvas renderer. The downloadable MP4 alone cannot contain interactive questions.

See [submission notes](./SUBMISSION.md) for the recording plan and release steps.
