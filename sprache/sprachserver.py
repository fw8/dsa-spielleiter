"""Kleiner lokaler Sprachserver für den Spielleiter: Text rein, WAV raus.

Spricht mit Voxtral TTS über mlx-audio. Braucht ein Python mit mlx-audio,
numpy und soundfile. Die Schnittstelle folgt der OpenAI-Form
(POST /v1/audio/speech), damit später auch mlx_audio.server passt.

    python sprache/sprachserver.py --port 8000
"""
import argparse, io, json, sys, time
from http.server import BaseHTTPRequestHandler, HTTPServer

import numpy as np
import soundfile as sf
from mlx_audio.tts.utils import load

MODELL = "mlx-community/Voxtral-4B-TTS-2603-mlx-bf16"


class Anfrage(BaseHTTPRequestHandler):
    modell = None

    def log_message(self, *_):
        pass

    def antworte(self, status, typ, daten):
        self.send_response(status)
        self.send_header("content-type", typ)
        self.send_header("content-length", str(len(daten)))
        self.end_headers()
        self.wfile.write(daten)

    def do_GET(self):
        self.antworte(200, "application/json", b'{"bereit": true}')

    def do_POST(self):
        if self.path != "/v1/audio/speech":
            return self.antworte(404, "text/plain", b"unbekannt")
        try:
            anfrage = json.loads(self.rfile.read(int(self.headers.get("content-length", 0))))
            text, stimme = str(anfrage["input"]).strip(), str(anfrage.get("voice") or "de_female")
            if not text:
                raise ValueError("leerer Text")
            start = time.time()
            teile = list(self.modell.generate(text=text, voice=stimme))
            ton = np.concatenate([np.array(t.audio).reshape(-1) for t in teile])
            puffer = io.BytesIO()
            sf.write(puffer, ton, teile[0].sample_rate, format="WAV", subtype="PCM_16")
            print(f"{len(text):4d} Zeichen, {len(ton) / teile[0].sample_rate:5.1f} s Ton in {time.time() - start:4.1f} s", flush=True)
            self.antworte(200, "audio/wav", puffer.getvalue())
        except Exception as fehler:  # dem Aufrufer sagen, was schiefging, und weiterlaufen
            print(f"Fehler: {fehler!r}", file=sys.stderr, flush=True)
            self.antworte(500, "text/plain; charset=utf-8", repr(fehler).encode())


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--port", type=int, default=8000)
    a = p.parse_args()
    start = time.time()
    Anfrage.modell = load(MODELL)
    # Ein Thread: MLX rechnet in dem Thread, der das Modell geladen hat; Anfragen laufen nacheinander.
    server = HTTPServer(("127.0.0.1", a.port), Anfrage)
    print(f"Sprachserver bereit auf Port {a.port} (Modell in {time.time() - start:.1f} s geladen)", flush=True)
    server.serve_forever()
