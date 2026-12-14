# What if I want a different duck?

You can change the character, voice and language model independently. If you’ve already got a
3D model you’d like to try, you can do that without writing any code. If you’re planning to
share your own build, take a look at [Duckie’s character license](../CHARACTER-LICENSE.txt) first.

## Character and animations

Open **Settings → Load GLB** and choose a self-contained glTF 2.0 binary. The file stays in the browser.
Character files and profile downloads must be nonempty and no larger than **20 MiB**. Oversized
files are rejected before reading; downloads are bounded even without a reliable Content-Length.
If loading fails, the current character and conversation stay available.
Use the animation selectors to assign any embedded clip to idle, listening, thinking, or speaking.
Automatic selection matches the state name ignoring case, then tries the idle clip, then the first clip.
Models without clips keep their authored pose. Switch back to Duckie with the **Character** selector.
Imports and mapping edits last for the page session.

For a reusable character, place the asset at `public/characters/robot.glb` and create
`src/characters/robot.json`. Create the directories if needed.

```json
{
  "label": "Workshop robot",
  "model": "/characters/robot.glb",
  "animations": {
    "idle": "Hover",
    "listening": "AntennaUp",
    "thinking": "Scan",
    "speaking": "Transmit"
  }
}
```

Use the exact clip names exported by your animation tool. Omit mappings you want Duckie to choose
automatically. The built-in renderer supports self-contained GLBs that the bundled Three.js GLTFLoader
can decode without additional decoder plugins. For compressed assets, export an uncompressed GLB or
install a renderer that supports the asset. Set `VITE_DUCKIE_CHARACTER=robot` in `.env` to select
this profile at startup. Restart Duckie after changing startup settings. Rebuild to update a
production client.

For a sprite, video, procedural rig, or another format, add a default export implementing
`CharacterProvider` in `src/characters/<unique-id>.ts`. Its `mount(host, signal)` creates the view
inside the supplied element. The returned `act(phase)` drives the provider's own animations.
Implement `dispose()` to stop frames and release resources, including partially allocated resources
if mounting fails. Observe the abort signal during loading. Load heavy renderers with `import()` inside `mount` so the panel stays fast to open. Duckie keeps the current character
visible until a replacement mounts successfully. See [the character contract](../src/character.ts).

## Language model and voice

With the default adapters, set `DUCKIE_LLAMA_MODEL` to the desired instruction-tuned GGUF and
configure Kokoro as described in the README. To change the voice in your installed Kokoro bank, set
`DUCKIE_KOKORO_SPEAKER` to a numeric speaker ID from that bank and restart Duckie. To use an independently running local chat or speech
server, enable the included compatible HTTP adapter in `.env`. Use the base URL and identifiers
advertised by your own server. The values below are examples.

```dotenv
DUCKIE_PROVIDERS_MODULE=./server/compatible-providers.ts

DUCKIE_CHAT_BASE_URL=http://127.0.0.1:8080/v1
DUCKIE_CHAT_MODEL=my-instruct-model

DUCKIE_VOICE_BASE_URL=http://127.0.0.1:8880/v1
DUCKIE_VOICE_MODEL=my-speech-model
DUCKIE_VOICE_ID=my-voice
```

Include just the chat pair or just the voice group to override one engine. Restart `npm run dev`
after changing these settings. Chat uses streaming `POST /chat/completions` with text deltas and
a final `[DONE]`. Speech uses `POST /audio/speech` and requests WAV audio. The adapter accepts
chat stream lines up to 65,536 characters and rejects malformed JSON envelopes. Role-only deltas
and usage frames with an empty `choices` array are supported. Cancelled turns discard buffered text.
Only numeric IPv4 or IPv6 loopback endpoints are accepted; voice clips are limited to 3 MiB.
Set `DUCKIE_CHAT_TOKEN` or
`DUCKIE_VOICE_TOKEN` if the corresponding service needs a bearer token. Keep tokens in the
server environment. Duckie sends turn cancellations to these endpoints and leaves the
independently managed servers running. Settings displays the active provider labels.

## Writing an engine adapter

Set `DUCKIE_PROVIDERS_MODULE` to a local Node 24 ESM file, using an absolute path or a path
relative to the gateway’s working directory. For portable builds, prefer an absolute path.
Only load trusted modules. Its default export is a `ProviderFactory` that receives the server environment and returns
any subset of `chat`, `voice`, and `transcription`. Omitted entries use the original adapters.
The same factory runs in the app and in `npm run eval:local`.

| Slot | Required method | Data |
| --- | --- | --- |
| Chat | `stream(messages, mode, signal)` | Yield incremental text. Apply the companion's mode policy when constructing the backend request. |
| Voice | `synthesize(text, signal)` | Return WAV bytes for a phrase. The browser handles ordered playback. |
| Transcription | `transcribe(wav, signal)` | Receive validated mono 16 kHz PCM WAV and return plain text. |

Each provider declares a display `label` and a boolean `configured` at startup. Observe the
per-operation abort signal. Implement optional `prepare(signal)` for warm-up and idempotent
`stop()` for owned resources. Factories should defer engine startup until preparation or use.
The gateway discards results that arrive after cancellation, including warm-up, speech and transcripts,
and preserves its timeout reason if an adapter reports a different error while stopping. Adapters must
still release their own work promptly; discarding a result does not terminate a third-party engine.
A stopped provider must be able to serve a later session. For the speech round-trip evaluation,
return 16-bit PCM WAV sampled at 16 kHz or above. See the [engine interfaces](../server/providers.ts)
and the [working HTTP implementation](../server/compatible-providers.ts).

## Browser capture, playback, and transport

A browser adapter can replace microphone capture, audio-file decoding, playback, streamed chat,
transcription transport, heartbeat, warm-up, or shutdown. Add a default-exported `ClientFactory`
in `src/clients/<id>.ts` and select it with `VITE_DUCKIE_CLIENT=<id>`. The factory receives the
default services and returns the methods it overrides. Keep a browser adapter's settings public.
Server credentials belong in the server adapter. See [the browser service interfaces](../src/client-services.ts).

Run `npm run check` for the deterministic suite. The browser tests load three fixture engines through
the same provider loader as the dev server. Run `npm run eval:local` separately to exercise the
models and voices installed on your machine.
