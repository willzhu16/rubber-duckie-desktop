"""Select a voice from the installed Kokoro bank using the shared worker protocol."""
import base64
import json
import sys

from kokoro_worker import create_tts, to_wav_bytes


def serve(tts, speaker, requests, output):
    for line in requests:
        request = {}
        try:
            request = json.loads(line)
            if request["type"] == "prepare":
                response = {"id": request["id"], "ready": True}
            else:
                audio = tts.generate(request["text"], sid=speaker, speed=1.0)
                if not len(audio.samples):
                    raise ValueError("Kokoro produced no audio")
                wav = to_wav_bytes(audio.samples, audio.sample_rate)
                response = {"id": request["id"], "wav": base64.b64encode(wav).decode("ascii")}
        except Exception as error:
            response = {"id": request.get("id"), "error": str(error)}
        print(json.dumps(response), file=output, flush=True)


if __name__ == "__main__":
    engine = create_tts(sys.argv[1])
    speaker = int(sys.argv[2])
    if not 0 <= speaker < engine.num_speakers:
        raise ValueError("Speaker ID is outside the installed voice bank")
    serve(engine, speaker, sys.stdin, sys.stdout)
