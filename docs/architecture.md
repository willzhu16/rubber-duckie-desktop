# How Duckie works

## What happens when I talk to Duckie?

That depends on whether you’d like to read what Duckie thinks you said before she answers you.

With **Record** or **Alt + Shift + R**, the transcript goes into the text box. You get to correct it,
add a code snippet or change your mind entirely. With **Talk**, a pause tells Duckie it’s her turn.
With **Push to talk**, letting go of the keys does the same thing.

The default setup runs on your computer. The app sends audio to a local Node server, which asks
Faster Whisper to transcribe it. Once you send a message, the server passes the recent conversation
and your choice of mode to llama.cpp. As the reply comes back, Duckie can start reading it aloud
with Kokoro while you’re still waiting for the rest of it to appear in the chat.

## How does she know when to listen?

Windows registers **Ctrl + Alt + Space** when you enable push-to-talk in Settings.
Tauri handles the shortcut in `src-tauri/src/lifecycle.rs`. Electron runs a small Windows helper
while the option is on. Both check the three keys for release only while you hold the shortcut.
Your IDE keeps focus. The app sends the new transcript separately from your draft.

`src/talk-session.ts` handles hands-free conversations. Stopping a session cancels the current
turn, including any recording, transcription or playback still in progress. Locking Windows,
putting the computer to sleep or waking it interrupts the session too. You have to start listening
again yourself.

## Can she see my code?

Only what you give her. The app displays code in replies as text. It can’t execute a suggestion,
open a file on the model’s behalf or let the model choose which program to run.

The server starts the engines you’ve configured. `src/engine-readiness.ts` makes sure opening
the chat twice doesn’t start two rounds of warm-up. If an engine fails to start, Duckie waits for
you to try again. See the [provider guide](providers.md) to change an engine or the way the app
records and plays audio.

## Built-in character

`src/shared-character.ts` connects the conversation state to the renderer in `src/duckie/`.
The renderer loads the bundled GLB through Vite. The rig tests load the same file directly.

## Recording limits

You can record for up to five minutes. Processing the entire recording every time you say another
word would get expensive fairly quickly. For live previews, Duckie transcribes just the last
30 seconds. When you finish, she sends the whole recording to the recognizer as a mono 16 kHz
PCM WAV file. The recognizer has two minutes to finish that job.

## Windows desktop hosts

The TypeScript UI calls the same desktop bridge in both builds. Electron exposes it through
a preload script. Tauri injects it into WebView2 and grants window commands to the pet window
at the gateway's loopback origin. Both hosts serve the built UI without starting Vite.

- **Tauri** starts the bundled Node runtime. A per-profile file lock prevents a second launch
  from starting another gateway. The Rust host watches the gateway and exits if it stops.
- **Electron** runs the gateway in a Node worker and delegates process ownership to a small
  Windows guardian compiled with the .NET Framework.

Both hosts put the gateway in a Windows Job Object before it starts any inference engines.
Closing the job releases the gateway and its descendants even after an abrupt host exit.
An independently configured HTTP service keeps running when Duckie closes.
