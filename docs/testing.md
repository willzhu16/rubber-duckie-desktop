# Testing Duckie

A test can tell you that Duckie stopped recording when you locked your computer. It’s considerably
less helpful if you’d like to know whether she pronounced your variable names correctly.
The [final acceptance session](#final-acceptance-session) covers the things you’ll want to try yourself.

## Shared tests and Electron

```powershell
npm ci
npx playwright install chromium
npm run check
```

This runs the build/typecheck, fast tests with coverage gates, full mesh/rig checks, and desktop/mobile
browser checks plus native Electron checks. Typechecking includes the desktop CommonJS modules through
`tsconfig.desktop.json` with strict JavaScript checking. No Python environment, model files, real microphone, hosted services, or `.env`
credentials are required. Chromium is installed once as development tooling, not downloaded by users.

| Command | Purpose | Output |
| --- | --- | --- |
| `npm test` | Fast behavior, security, process, and shared animation tests | Terminal assertions |
| `npm run test:coverage` | Same tests with enforced coverage gates | `coverage/index.html`, JSON summary |
| `npm run test:rig` | Full deformed mesh checks at 60 samples/second | Floor, box, and pose assertions |
| `npm run test:browser` | Real page, renderer, audio decoding/playback, and gateway | HTML report; failure traces/screenshots |
| `npm run test:desktop` | Transparent Electron window, focus eligibility, drag/click separation, microphone permissions and shutdown | Native screenshots and terminal assertions |
| `npm run test:report` | Open the last browser report | Local report viewer |
| `npm run eval:local` | Explicit real-model/speech evaluation | `artifacts/local-evaluation.json` |

The rig suite is separate because inspecting every deformed vertex is computationally expensive,
especially under coverage instrumentation. It uses a 30-second per-test guard, not a latency target.
The fast suite retains its short default timeout. Tests do not retry automatically to hide flakes.

## Tauri on Windows

Install the Windows prerequisites in the [README](../README.md), including Rust with
`rustfmt` and `clippy`. Quit any running Tauri development build before replacing its runtime.
Run `npm run check:tauri` to build and test the native window, check formatting, run Clippy
and Rust tests, then build and test a new portable folder. Run both verification commands
when changing the shared client or gateway.

The native tests use a fake microphone, synthetic providers and isolated WebView2 profiles.
They send lock and power notifications to the test window without changing the computer's state.
The portable tests restrict PATH, verify that debug commands are unavailable, and check duplicate
launches, gateway failure and startup with settings beside the executable.

## Coverage map

Speech regressions cover natural clause boundaries, decimal/title handling, long-token flushing,
dash normalization and UTF-8 launch options for both Kokoro worker variants. On Windows, piped
UTF-8 text must not be decoded with the legacy system code page. Listening tests remain necessary
for model prosody and synthesis latency.

For acceptance, record continuously beyond one minute and finish, then try a near-five-minute
recording on your microphone. Confirm the final transcript includes the beginning and end even
though live previews show only recent words. Scroll over Duckie, including while holding her,
then open and close chat and confirm her chosen size remains stable.

| Risk | Automated check |
| --- | --- |
| Stale answer after cancellation or clearing | Conversation generation/ownership tests; stalled browser response |
| Incomplete reply accepted as finished | Browser client tests split UTF-8 across bytes, truncate the stream, and deliver terminal and error frames |
| Retrying duplicates a question or erases a draft | Unit tests compare retry context and mode, including a double click. A browser test retries an interrupted reply with a draft in progress |
| Previous recording events interfering with a new recording | Controlled late-stop race regression |
| Stopped Talk session resumes listening or overwrites its replacement | Controller tests cover pending unlock, late success/failure, replacement, and restart after failure; browser test covers automatic turns and Stop |
| Microphone left open or recording indefinitely | Late permission, start/decode errors, five-minute cap, real browser track release |
| Microphone disconnected during capture | Track-ended and recorder-stop ordering, obsolete events, and browser Talk restart using synthetic track loss; physical unplug testing remains manual |
| Talk resumes unexpectedly after sleep or lock | Native suspend/lock notifications end Talk and release tracks; resume leaves Talk off and a fresh recording can start. Tests inject notifications, not actual OS sleep |
| A full-length recording is rejected for running past its timer | Encoder trims five-minute timer overrun at 44.1/48 kHz; empty clips report no speech |
| Speech appearing after interruption | Shared audio player, Kokoro queue, and local voice ownership tests |
| Model fails to load, crashes, or hangs during startup | Injected process/health events, bounded startup, recovery, cancellation |
| Worker emits malformed/oversized output or exits | Split UTF-8, framing, output caps, crash, and termination tests |
| Obsolete engine warm-up marks a restarted service ready | Readiness controller tests cover coalescing, explicit retry, epoch changes and disposal with late results |
| Process wiring differs on Windows | Real Node child-process exit/cancellation and stdin/stdout tests without AI models |
| Window disconnect leaves models running | Fake-clock heartbeat lease tests; gateway Stop cancellation |
| A background tab or interruption leaves engines cold, or a broken model relaunches forever | Lease survives minute-throttled heartbeats; engine epoch after Stop/expiry; cancelled clips keep Kokoro warm; browser test shows a failed warm-up once without heartbeat retries |
| Foreign web page reaches local engines | Host/Origin/header gates tested in memory and over actual HTTP |
| Forged roles, malformed payloads, oversized audio | Adversarial gateway cases and corrupted WAV-header matrix |
| Generated content executes as HTML | Browser markup-injection case; replies must remain text, including inside formatted code |
| Code is read aloud, or streaming scroll-jacks the reader | Speech-text prefix-stability test; browser checks spoken text and scroll position during a long reply |
| Stop/Send in quick succession reports BUSY, or one window cancels another | Gateway handoff to a cancelled-but-unwinding slot; per-window Stop and last-window engine release |
| Private state survives reload or leaves the page | Empty storage assertions; no external browser requests; no inference in normal tests |
| Record/file audio is sent to chat before review | Audio-file decoding and editable transcript checks with zero chat requests |
| File import fails or distorts stereo audio | File size and duration limits, stereo-to-mono sample checks, decoder cleanup, and browser recovery with a draft |
| Pending microphone permission freezes the UI | Timeout, late-grant release, immediate cancellation, browser recovery |
| A keyboard recording outlives the keypress or overwrites the draft | Browser tests release a modifier, repeat the key, switch focus, grant permission late, edit during transcription, and send an oversized draft after shortening it |
| Talk loops capture Duckie's voice or ignore Stop | Synthetic utterance/pause test, release before reply, automatic rearm and End talk |
| Voice waits for a complete reply or plays stale phrases | Early browser playback, ordered prefetch, cancellation and final-fragment tests |
| Live previews overwrite a draft or arrive after cancellation | Coalescing/abort unit tests; real AudioWorklet browser capture, final-pass review, late-response and unavailable-worklet checks |
| The desktop pet becomes a full-page window or leaks its gateway | `npm run test:desktop` runs Electron with fixture providers: transparent compact window, expand/collapse, renderer isolation, microphone-only permissions and gateway shutdown |
| Broken controls or cramped layout | Keyboard opening/Escape, focus, narrow viewport, bounds, failure recovery |
| A new provider breaks a working component | Independent chat/voice selection, request contracts, model configuration, real browser turns with three fixture providers |
| Replacing the character loses conversation state | Browser import of an animated non-Duckie GLB, failed replacement and restore, plus mixer-level clip remapping |
| A character import allocates an unbounded download | File and streamed-download size checks, missing/incorrect Content-Length cases, reader cleanup, and browser recovery after an oversized import |
| A cancelled provider returns a stale success or hides the deadline | Late warm-up, speech and transcript results are discarded; cancellation and timeout reasons survive adapter cleanup errors |
| A chat provider sends malformed or unbounded stream lines | Invalid JSON envelopes, split oversized lines, valid metadata frames, and cancellation during pending reads |
| Shared character update breaks geometry | Rig contract, floor clearance, box containment, pose reset, idle movement |

Coverage gates apply specifically to the companion's conversation, browser API client, audio-file decoder,
character input, microphone, WAV, gateway, policy,
model/transcription controllers, engine lease, provider loading and local HTTP adapters: **85% statements, 75% branches, 75% functions,
90% lines**. The report is deliberately not presented as whole-application coverage. Browser UI wiring,
native model internals, and shared renderer code are verified by their own suites rather than included
in that percentage. Production process-launch defaults are additionally exercised by the explicit
local evaluation. Do not weaken thresholds to make a change pass; add a relevant behavior test.

## Dependency checks

The install script applies a narrow mitigation for [GHSA-fc5q-39xc-vjpf](https://github.com/advisories/GHSA-fc5q-39xc-vjpf)
to the pinned development dependency `picomatch`. Use `npm ci` with install scripts enabled.
`tests/dependency-security.test.ts` checks the affected patterns and ordinary source globs.

## Browser isolation

Playwright starts `tests/browser/server.ts` on **127.0.0.1:5191**, never reusing your normal 5180 session.
The server uses the real gateway and frontend with deterministic engine functions. It does not start
native engines or load `.env`; Vite environment loading is disabled and its development socket
is bound to the isolated test server. The browser uses a
synthetic microphone. Requests outside the test origin fail the test. Real native children are tested
separately using a tiny fixture contained in this repository.

Screenshots and traces are retained on failure, and only contain synthetic test content. Reports,
recordings, and local configuration are Git-ignored. Never point the automated browser suite at a
personal conversation or collect a real microphone recording as a fixture.

## Real engines and performance

`npm run check` also creates a portable Windows build and runs `npm run test:package` against its
executable. These checks restrict PATH to Windows System32, verify packaged app identity, missing
development dependencies/private settings, gateway shutdown, and a synthetic configured conversation.
They use the current Windows installation; a fresh-machine run with actual local engines is still needed.

Configure `.env` as in README, then run `npm run eval:local`. This is deliberately opt-in because it
loads installed local models. It uses five conversation prompts and three Kokoro-generated
speech samples; there are no paid calls or automatic model downloads. Owned model/voice processes
are stopped in `finally`, including a failed evaluation.

The report records first-text and total response latency, synthesis time, transcription time, word
error rate, and generated answers for review. A blank answer, an engine error or a speech word-error
rate above 35% fails the command. It also checks for clarifying questions, guesses about calls in
response to an unfinished sentence and claims about screen access. Read the answers too. A reply
can end in a question mark and still be a rather poor question. Latencies are measured because
hardware/model choices vary; compare cold and warm measurements separately on the same machine.
The first language-model turn and first synthesis include model loading. Compare reports before and
after changes; do not interpret the short clean-speech sample as an accent/noise benchmark.

Human review is still needed for helpfulness, humor, visual charm, voice preference, noisy microphones,
and substantive coding accuracy. Electron tests verify the native window and microphone boundaries;
Automated tests also check collapsed/expanded keyboard-focus eligibility and that a drag does not
open chat or consume the next click. Injected pointer gestures do not prove physical cursor movement
or OS click routing. Manual review is still needed for dragging, click-through behavior over an IDE, tray interactions and
mixed-DPI monitors. The desktop tests register the shortcut and simulate press and release
at the desktop bridge. They use a fake microphone and leave the physical keyboard alone. Windows process ownership tests hard-kill
an isolated host and verify child/grandchild exit while an unrelated process survives. Native tests
also hard-kill Electron and verify its gateway becomes unreachable. These do not load real AI engines.

### Native stacking and recording regressions

Windows pinning uses `pop-up-menu`: Electron's `floating` level can demote the window behind a
non-topmost taskbar. Native tests verify startup and pin/unpin behavior. Check taskbar access
manually because the selected level can place Duckie above it.

Finish drops queued previews and waits for the active preview before submitting final audio.
Browser regressions hold a preview beyond the gateway handoff deadline and verify the final draft
survives. Another regression waits through a heartbeat to ensure Send and Record stay disabled
while Finish is pending; cancellation must preserve the draft without sending final audio.

## Final acceptance session

Use `npm run tauri:dev` or `npm run desktop` with configured local engines. For a portable build,
find the folder in `artifacts/tauri-package-latest.json` or `artifacts/package-latest.json`.
Place your settings beside the executable.
The automated suite uses synthetic audio; these checks require a person and real devices.

- Keep your IDE active: Duckie stays visible, blank areas pass clicks through, dragging moves the
  pet, and clicking opens compact controls. Close them and confirm typing stays in the IDE.
- Enable **Push to talk** in Settings. Leave an unsent draft, minimize the chat and click in your IDE.
  Hold **Ctrl + Alt + Space**, wait for **Mic on**, speak and release. Check that Duckie answers once,
  your IDE keeps focus and the draft survives. Repeat, clicking Duckie before release to cancel.
- Toggle **Stay above other windows** off and on from the tray. Check taskbar access, window
  switching, and each monitor/DPI combination you actually use.
- Record a thought long enough to see live words, press **Finish** while words are updating,
  and confirm the complete editable transcript survives. Repeat and cancel during transcription.
- In Talk mode, verify speech starts before the whole reply completes, Duckie does not record its
  own voice, and End talk stops both listening and playback. Try several consecutive turns.
- Unplug/reconnect the microphone and lock/unlock or sleep/wake Windows. Capture must stop and
  must not resume until you click again. Confirm a fresh recording succeeds.
- Quit from the tray and relaunch. For distribution, repeat portable setup on a clean Windows
  machine with its own engine/model installation; the package tests run on the build machine.

For any failure, record the action, expected/actual behavior, and whether the IDE was elevated,
Windows was locked, or multiple monitors were in use. Keep private conversation content out of reports.

## GitHub Actions

GitHub runs three checks on pull requests, pushes to `main` and manual runs. Tauri and
Electron each get a Windows machine. The browser tests run in Chromium on Ubuntu.
You can run all three on Windows with `npm run check:tauri` and `npm run check`.

You don’t need any repository secrets. Pushing another commit cancels the previous run
for that pull request. You can download the test reports for seven days.
