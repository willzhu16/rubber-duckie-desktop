# Rubber Duckie

Rubber Duckie is a cute little rubber duck who sits in the corner of your screen and helps you debug your code. Similar to that of the rubber duck debugging in Software Engineering, you explain what you’re working on, what you expected to happen and what went horribly wrong. If, in the process of explaining all of this to a rubber duck, you figure out what the problem is, wonderful!

If you don’t, you can ask her what she thinks. She is quite the intelligent duck after all. 

## Where does she sit?

Preferably somewhere out of the way. I’d like to be able to see the code I’m asking her about, so giving Duckie an entire page seemed a bit excessive.

Drag her wherever you’d like, scroll over her to resize her and click her to open the chat. Left to her own devices, she’ll occasionally waddle about, preen or attempt to fly.

Click **−** to hide the chat. If Duckie’s halfway through an answer, she’ll keep talking. Click **×** to quit the app.

## How do I talk to her?

Once you’ve [set up chat and transcription](#give-duckie-a-brain-and-a-voice), click Duckie, open **Settings** and check **Push to talk**. You only need to do this once per desktop session. There’s nothing to install in your IDE.

Go back to your IDE, hold **Ctrl + Alt + Space**, wait for **Mic on** and start talking. Let go and Duckie will answer you, even with the chat minimized. Anything you were typing in the chat stays in your draft. If you change your mind, click Duckie before letting go.

With the chat open, you’ve got a few more options.

- **Talk** lets you have a hands-free conversation. After about two and a half seconds of quiet, Duckie takes her turn. When she finishes speaking, she starts listening again.
- **Record** gives you up to five minutes to collect your thoughts. Click **Finish**, make any corrections to the transcript and click **Send**.
- **Hold Alt + Shift + R** with the chat focused to record. Release the keys to add the transcript to your draft. You still get to review it before you send it. Switching back to your IDE while holding the keys discards the recording.

You can also type, paste in code or attach an **Audio file**. Minimizing the chat stops an active recording. You can start another with push-to-talk. Click **Stop** to cut an answer short.

In **Settings**, choose **Rubber duck** if you’d like her to ask you questions, **Debug together** if you’d like a hand tracking down the bug or **Just chat** if you’ve had quite enough of that bug for the day.

## Run it on Windows

I’d start with the Tauri build. It uses the copy of WebView2 installed on Windows, which helps keep the app small.

You’ll need **Node.js 24+**, Rust with the MSVC toolchain, Microsoft C++ Build Tools with the Windows SDK, and Edge WebView2.

```powershell
git clone https://github.com/willzhu16/rubber-duckie-desktop.git
cd rubber-duckie-desktop
npm ci
npm run tauri:dev
```

Look for Duckie in the bottom right corner of your screen. Click her and the chat should open underneath her. You can try all of this before installing a single language model. Getting her to answer you takes a little more work.

If you just want to see her, you can skip the Windows build tools and run `npm run dev` after `npm ci`. Open [127.0.0.1:5180](http://127.0.0.1:5180) in your browser. You’ll need to keep the chat focused to use **Alt + Shift + R** in the browser. The [setup guide](docs/runbooks/local-development.md) also covers the Electron build.

## Give Duckie a brain and a voice

For a text conversation, you only need the first row of the table below. Copy [`.env.example`](.env.example) to `.env` in the project root. Set the paths for the features you want, then restart Duckie. The app doesn’t download models for you.

| Feature | Install | Set in `.env` |
| --- | --- | --- |
| Chat | [llama.cpp](https://github.com/ggml-org/llama.cpp/tree/master/tools/server) and an instruction-tuned GGUF with a chat template | `DUCKIE_LLAMA_BIN` and `DUCKIE_LLAMA_MODEL` |
| Transcription | [Faster Whisper](https://github.com/SYSTRAN/faster-whisper) and a local English model directory | `DUCKIE_SPEECH_PYTHON` and `DUCKIE_WHISPER_DIRECTORY` |
| Spoken replies | [Kokoro](https://github.com/k2-fsa/sherpa-onnx/blob/master/scripts/kokoro/v1.0/generate_voices_bin.py) in the Sherpa ONNX multilingual v1.0 layout | `DUCKIE_SPEECH_PYTHON` and `DUCKIE_KOKORO_DIRECTORY` |

For the two Python-backed speech features, use Python 3.10 or newer.

```powershell
python -m venv .venv
.venv/Scripts/python -m pip install -r speech-requirements.txt
```

Here’s an example with all three enabled. Replace the paths with your own.

```dotenv
DUCKIE_LLAMA_BIN=C:/Tools/llama.cpp/llama-server.exe
DUCKIE_LLAMA_MODEL=C:/Models/instruct-model.gguf
DUCKIE_SPEECH_PYTHON=C:/Projects/rubber-duckie-desktop/.venv/Scripts/python.exe
DUCKIE_WHISPER_DIRECTORY=C:/Models/faster-whisper-tiny
DUCKIE_KOKORO_DIRECTORY=C:/Models/kokoro-multi-lang-v1_0
```

The first reply can take a little longer while the models load. If you already run a local chat server, want to use whisper.cpp, or have a different voice in mind, see the [provider guide](docs/providers.md) and [setup notes](docs/runbooks/local-development.md).

## Where does my code go?

If you tell Duckie “the problem’s right there on line 42,” you’ll have to do her the courtesy of showing her line 42. She can’t see your screen, open your files or run commands.

With the default setup, the code you paste and the audio you record stay on your computer. The app keeps the conversation in memory until you click **New**, reload or quit. If you plug in a different provider, check how it handles your data.

## How does it all work?

Both desktop apps use the same TypeScript UI and local Node gateway. Here’s what happens when you talk to Duckie.

```mermaid
flowchart TD
    Mic[Microphone or audio file] -->|Audio| UI[Duckie chat]
    Keyboard[Typed message] --> UI
    UI <-->|Local requests and replies| Gateway[Local Node gateway]
    Gateway <-->|Transcription| Whisper["Faster Whisper or whisper.cpp"]
    Gateway <-->|Chat| Model["llama.cpp"]
    Gateway <-->|Voice| Voice[Kokoro]
    UI --> Player[Playback and character animation]
```

With **Talk** and **Record**, the live transcript shows the most recent 30 seconds. When you finish, Duckie transcribes the whole recording. Push-to-talk skips the preview. If you’ve enabled spoken replies, Duckie can start speaking as phrases arrive, so you don’t have to wait for the last word of a long reply.

You can swap the duck, too. Open **Settings → Load GLB** and pick a self-contained model. Map its animations to idle, listening, thinking, and speaking. The [architecture guide](docs/architecture.md) covers how the pieces fit together.

## Build and test

| Windows build | Create a portable folder | Run the checks |
| --- | --- | --- |
| Tauri | `npm run package:tauri` | `npm run check:tauri` |
| Electron | `npm run package:desktop` | `npm run check` |

For the browser tests, run `npx playwright install chromium` once. The [testing guide](docs/testing.md) lists the individual suites. Run `npm run eval:local` to try the models you configured with sample questions and speech.

Each portable build goes into a new folder under `artifacts/packages`. Keep the folder together, put your own `.env` beside `Rubber Duckie.exe`, and use absolute paths. Both builds are unsigned. Models and inference engines are separate. The Tauri build uses the installed WebView2 runtime.

## License

The code, including the renderer and animations, is available under the [MIT License](LICENSE). You’re welcome to use it to build a companion of your own.

I’m keeping the rights to Duckie herself. You can run and test the app with her included. Please ask me before redistributing her model or artwork. See the [character license](CHARACTER-LICENSE.txt) for details. Third-party dependencies and separately installed models have their own licenses.
