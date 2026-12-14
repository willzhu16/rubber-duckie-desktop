# Local development

## Setup and start

Start with the [README](../../README.md) to install the dependencies and set up your local models.
Once you’ve done that, pick the version you’d like to work on.

- For the desktop companion, run `npm run tauri:dev`. You’ll need WebView2 and the Rust and Windows build tools.
- If you’re changing the chat, `npm run dev` is the quickest way to see your edits. Open
  `http://127.0.0.1:5180`. The server checks the host name, so `localhost` won’t work here.
- For Electron, run `npm run desktop` with Windows PowerShell and .NET Framework installed.

When running `npm run test:desktop` independently, run `npm run build` first; the native tests exercise
the built frontend. Source edits require a rebuild and desktop restart.
Quit any running development desktop before rebuilding: Windows locks the native guardian
executable while it is running, so the compiler cannot replace it in `desktop/bin`.
The desktop host owns a separate gateway on an available loopback port. Drag Duckie to position her over
your workspace; click to talk. The tray menu provides **Bring Duckie here** and **Quit Duckie**.
Normal quit closes that gateway and its engines. It does not stop a separate browser development server.
If Electron's runtime is missing, `npx install-electron` downloads it; no model is downloaded by this command.
The configured-status label means a path was supplied; actual executable/model readiness is tested
by the first operation. No model is started just by opening the page.

## Local model files

Use a GGUF with a chat template. For Faster Whisper, point `DUCKIE_WHISPER_DIRECTORY`
at the complete model directory, including `model.bin`, `config.json` and `tokenizer.json`.
For whisper.cpp, set `DUCKIE_WHISPER_BIN` and `DUCKIE_WHISPER_MODEL` instead. The Python
and Faster Whisper settings take precedence when both adapters are configured.

Kokoro uses the Sherpa ONNX multilingual v1.0 layout with `model.onnx`, `voices.bin`,
`tokens.txt`, `espeak-ng-data`, `dict` and the English lexicon. The default voice is Heart.

## Portable Tauri build

Run `npm run package:tauri`, then `npm run test:tauri-package` before adding local settings.
The output path is in `artifacts/tauri-package-latest.json`. Keep `runtime` beside the
executable. WebView2 must be installed. Quit the development build before rebuilding,
since Windows locks the staged Node executable while the gateway runs.

## Portable Electron build

Run `npm run package:desktop`. Each build creates a new folder under `artifacts/packages` and records
its location in `artifacts/package-latest.json`. Open `Rubber Duckie.exe` from that folder. The packager
copies the installed Electron runtime and an explicit set of application files, caps traversal at
1,000 entries, and rejects symbolic links. The folder includes Duckie’s character model, license notices and example settings.
You’ll need to supply your own .env file and inference models.
Electron's bundled Node runs the gateway, so the recipient does not need Node or PowerShell at runtime.
Windows .NET Framework is required by the guardian. Local Python, engine binaries, and models remain
external prerequisites. Place `.env` beside the executable and use absolute paths.

Run `npm run test:package` after packaging, or `npm run check` for all checks including packaging.
The smoke tests use a restricted PATH, verify unconfigured startup, and temporarily install a synthetic
provider to test configuration and conversation. They remove their temporary provider and `.env`.
This is not a clean-machine or real-engine test. The portable build remains unsigned; installer,
signing, automatic updates, and Windows clean-machine validation are separate release work.

## Can I talk to Duckie without leaving my IDE?

Yes. Set up chat and transcription, then click Duckie and open **Settings → Push to talk**.
Minimize the chat, click in your editor and hold **Ctrl + Alt + Space**. Wait for **Mic on**,
say what you’d like to ask and release. Click Duckie before you let go to discard the recording.

The shortcut lasts for this session. If Windows won’t register it, check whether another app
already uses it. You can still hold **Alt + Shift + R** in the chat to dictate a draft.

## Smoke test

1. Click Duckie to open her compact panel. Ask a short software question in Rubber duck mode. Confirm text and a clarifying
   question, then a follow-up that uses this session's context.
2. Cancel during a reply, then send a fresh question. The interrupted answer must not return.
3. Record a thought lasting at least several seconds. Confirm a live draft appears while recording,
   then Finish, review/edit the final transcript, and explicitly send it. Cancel a second recording;
   late preview text must not overwrite your draft. Short utterances may finish before a preview returns.
   Also select a short audio file, then use Settings → Hear her voice to verify Kokoro Heart playback.
4. Cancel while the microphone permission dialog is pending; later granting permission must not
   leave a recording active. Test denied permission too.
5. Clear the conversation and check that prior messages disappear. Reload must start fresh.
6. Minimize the panel. Recording stops and an active spoken reply continues. Close the page and
   confirm owned inference/voice workers exit. Use Ctrl+C to stop the development
   server. Do not terminate unrelated model processes running outside this app.
7. In desktop mode, click the IDE through transparent space around Duckie, drag her, open and close
   her controls, and use the tray to quit. Test on mixed-DPI monitors. The app does not follow a moving IDE window.

## Common failures

- **Setup needed:** Set the model variables and restart the gateway; changing `.env` is not hot-reloaded.
- **Could not start binary:** Check its installed path and whether it can run directly in a terminal.
- **Model exits or times out:** Check GGUF compatibility and available memory. Prefer a smaller model
  for the first latency test. The app intentionally does not download a replacement.
- **Speech engine fails:** Check `DUCKIE_SPEECH_PYTHON` and the installed speech requirements. Use a
  complete Faster Whisper model directory, not a llama GGUF. If using the optional whisper.cpp
  adapter, use `whisper-cli` and its matching ggml model.
- **No local voice:** Check the Kokoro model directory against README, then restart. There is no
  browser/remote fallback. The first generation loads the local model; later generations reuse it.
- **Microphone disconnected:** The interrupted recording is discarded and Talk ends. Reconnect the
  device, then press Record or Talk to request a fresh capture. Duckie does not switch devices or
  resume listening automatically. Verify with a physical unplug during both recording modes;
  automated tests simulate track loss and cannot establish driver-specific behavior.
- **Sleep or screen lock:** Desktop Duckie ends the active interaction when notified of suspend,
  lock, or resume. After waking/unlocking, start Record or Talk again; listening does not restart
  automatically. Native tests inject the OS notifications. Actual sleep/wake and audio-driver
  recovery still require a manual hardware check.
- **403:** Open the exact loopback URL and avoid proxies that rewrite Host/Origin.
- **Finish stays on Transcribing:** Duckie first lets an active live preview complete, then sends
  the final recording. This prevents the final audio from colliding with preview cleanup. Cancel
  remains available during the wait; it discards the recording. The gateway's existing operation
  deadline still applies.
- **Character import rejected:** Use a nonempty, self-contained GLB no larger than 20 MiB.
  The same limit applies to profile downloads. A failed import keeps the current character and draft;
  choose a smaller export and try again.
- **Port in use:** Choose another `DUCKIE_PORT` above 1023, restart, and use that exact URL.

## Privacy and crash cleanup

Collapsing chat stops microphone capture but preserves an in-progress reply and its speech. Reopen
chat and press Stop to interrupt the answer. Talk waits for 2.5 seconds of quiet before sending;
Record/Finish remains available when thinking pauses are longer. Both modes allow up to five minutes.
Live previews show the latest 30 seconds; final recognition uses the complete recording. Files retain
the 10 MB upload limit. The recognizer has a separate two-minute processing deadline, so slower
machines may need shorter clips. Long transcripts stay in the draft; chat messages remain limited
to 8,000 characters. Talk stops for review if its transcript exceeds that chat limit.
Scroll over Duckie (also while holding her) to resize from 60% to 180%. Chat text stays the same size.
Size is retained across panel open/close within the current app session.
Quotation delimiters and escaped quote entities are normalized for speech only; displayed text is unchanged.
Speech workers explicitly use UTF-8 for piped JSON, including the default and selected Kokoro voices.
Em/en dashes become commas in spoken text, and the persona requests replies without em-dashes.
Speech starts at sentence or clause boundaries, with a 400-character fallback for unpunctuated prose.
This trades some first-audio latency for fewer artificial pauses inside sentences; synthesis speed
and the voice model's own prosody still affect audible gaps.

Faster Whisper receives audio in memory and does not create recording files. The optional whisper.cpp
adapter deletes its `rubber-duckie-*` temporary directory in a `finally` block.
After a forced crash, inspect only those directories under the OS temporary directory and remove
confirmed leftovers after all companion transcription jobs have stopped. Do not log WAV bodies,
transcripts, conversation text, or local model paths for routine diagnostics.

The Electron desktop gateway runs in a separate Node worker. Before loading providers, a compiled
guardian assigns that worker to a Job Object with kill-on-close ownership of future descendants.
Electron termination closes the worker's IPC connection (or terminates the worker); the guardian
then releases the engine tree. Normal quit first asks the gateway to close cleanly.
`npm run build:native` rebuilds `desktop/bin/duckie-process-job.exe`; `npm run build` includes it.
Build requires Windows PowerShell and .NET Framework. Runtime startup fails if the guardian is missing
or ownership cannot be established. Do not remove the guardian while Duckie is running.
The browser development server still uses its existing exit hooks and cannot guarantee process-tree
cleanup after a hard parent kill. Job cleanup does not delete whisper.cpp temporary files after a crash.

Electron startup writes a bounded window-state snapshot to `diagnostics/window-startup.json` inside
Electron's user-data directory. A startup with the topmost flag missing also preserves
`diagnostics/window-topmost-failure.json`. These two files contain window bounds, visibility,
focusability, idle state and runtime versions, never audio or conversation content. Attach the
failure snapshot when investigating the intermittent stacking issue; later successful starts do
not overwrite that failure file.

Windows pinning uses Electron's `pop-up-menu` level so a non-topmost taskbar cannot demote Duckie.
Startup and the tray's **Stay above other windows** toggle share this policy. Duckie may appear above
the taskbar; move it away or unpin it if it covers a taskbar control. The default `floating` level can lose its position above other windows.

## Character changes and CI

After changing the character or its animations, run `npm run test:rig` and inspect Duckie in the browser.
Run `npm run check` before requesting review. See the [testing guide](../testing.md) for the
browser suite, optional local-engine evaluation, and coverage gates.
