import array
import base64
import io
import json
import os
import sys
import wave

import sherpa_onnx


def create_tts(model_directory):
    model = sherpa_onnx.OfflineTtsModelConfig(
        kokoro=sherpa_onnx.OfflineTtsKokoroModelConfig(
            model=os.path.join(model_directory, "model.onnx"),
            voices=os.path.join(model_directory, "voices.bin"),
            tokens=os.path.join(model_directory, "tokens.txt"),
            data_dir=os.path.join(model_directory, "espeak-ng-data"),
            dict_dir=os.path.join(model_directory, "dict"),
            lexicon=os.path.join(model_directory, "lexicon-us-en.txt"),
        ),
        provider="cpu",
        num_threads=8,
    )
    config = sherpa_onnx.OfflineTtsConfig(model=model, max_num_sentences=2)
    if not config.validate():
        raise ValueError("Kokoro model configuration is invalid")
    return sherpa_onnx.OfflineTts(config)


def to_wav_bytes(samples, sample_rate):
    pcm = array.array("h")
    for sample in samples:
        value = max(-1.0, min(1.0, float(sample)))
        pcm.append(round(value * 32767))
    if sys.byteorder != "little":
        pcm.byteswap()
    output = io.BytesIO()
    with wave.open(output, "wb") as wav:
        wav.setnchannels(1)
        wav.setsampwidth(2)
        wav.setframerate(sample_rate)
        wav.writeframes(pcm.tobytes())
    return output.getvalue()


def main(model_directory):
    tts = create_tts(model_directory)
    for line in sys.stdin:
        request = {}
        try:
            request = json.loads(line)
            if request.get("type") == "prepare":
                response = {"id": request["id"], "ready": True}
            else:
                audio = tts.generate(request["text"], sid=3, speed=1.0)
                if len(audio.samples) == 0:
                    raise ValueError("Kokoro produced no audio")
                wav_bytes = to_wav_bytes(audio.samples, audio.sample_rate)
                response = {"id": request["id"], "wav": base64.b64encode(wav_bytes).decode("ascii")}
        except Exception as error:
            response = {"id": request.get("id"), "error": str(error)}
        sys.stdout.write(json.dumps(response, ensure_ascii=True) + "\n")
        sys.stdout.flush()


if __name__ == "__main__":
    try:
        main(sys.argv[1])
    except Exception as error:
        sys.stderr.write(str(error) + "\n")
        sys.stderr.flush()
        raise
