"""One-shot, offline speech recognition; audio and transcript never touch disk."""
import io
import json
import os
import sys

os.environ['HF_HUB_OFFLINE'] = '1'
os.environ['HF_HUB_DISABLE_TELEMETRY'] = '1'


def main():
    from faster_whisper import WhisperModel

    directory = sys.argv[1]
    if not os.path.isdir(directory):
        raise ValueError('An installed Faster Whisper model directory is required.')
    for filename in ('model.bin', 'config.json', 'tokenizer.json'):
        if not os.path.isfile(os.path.join(directory, filename)):
            raise ValueError('The local speech model is incomplete.')
    limit = int(sys.argv[2])
    audio = sys.stdin.buffer.read(limit + 1)
    if not 44 < len(audio) <= limit:
        raise ValueError('Invalid audio size.')
    model = WhisperModel(directory, device='cpu', compute_type='int8',
                         cpu_threads=4, local_files_only=True)
    segments, _ = model.transcribe(io.BytesIO(audio), language='en', beam_size=1,
                                   vad_filter=True, condition_on_previous_text=False)
    text = ' '.join(segment.text.strip() for segment in segments).strip()
    sys.stdout.write(json.dumps({'text': text}, ensure_ascii=True))


if __name__ == '__main__':
    try:
        main()
    except Exception:
        sys.stderr.write('Local transcription failed. Check the Python environment and model directory.\n')
        sys.exit(1)
