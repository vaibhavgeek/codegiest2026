"""Serve just the demo and transcribe one short, in-memory utterance at a time."""
import io
import os
import sys
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

os.environ['HF_HUB_OFFLINE'] = '1'
from faster_whisper import WhisperModel
from faster_whisper.audio import decode_audio

MODEL = WhisperModel('base', device='cpu', compute_type='int8', cpu_threads=4, local_files_only=True)
HOST = '127.0.0.1'
PORT = 4389
ORIGIN = f'http://{HOST}:{PORT}'
PAGE = Path(__file__).resolve().parents[1] / 'AMAgent.html'

def transcribe(clip):
    audio = decode_audio(io.BytesIO(clip), sampling_rate=16000)
    if len(audio) > 22 * 16000:
        raise ValueError('Clip too long')
    segments, _ = MODEL.transcribe(audio, language='en', beam_size=1, condition_on_previous_text=False)
    return ' '.join(s.text.strip() for s in segments if s.no_speech_prob < 0.75).strip()[:500]

class LocalDemo(BaseHTTPRequestHandler):
    def reply(self, data, mime):
        self.send_response(200)
        self.send_header('Content-Type', mime)
        self.send_header('Cache-Control', 'no-store')
        self.send_header('Content-Length', str(len(data)))
        self.send_header('X-Frame-Options', 'DENY')
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        pages = {'/': PAGE, '/workflow': PAGE.with_name('AMAgent-workflow.html')}
        if self.path not in pages or self.headers.get('Host') != f'{HOST}:{PORT}':
            return self.send_error(404)
        self.reply(pages[self.path].read_bytes(), 'text/html; charset=utf-8')

    def do_POST(self):
        if self.path != '/transcribe' or self.headers.get('Origin') != ORIGIN or self.headers.get('Host') != f'{HOST}:{PORT}':
            return self.send_error(403)
        try:
            length = int(self.headers.get('Content-Length','0'))
            if not 0 < length <= 1500000 or not self.headers.get('Content-Type','').startswith('audio/'):
                return self.send_error(400)
            text = transcribe(self.rfile.read(length))
        except Exception:
            return self.send_error(422)
        self.reply(text.encode('utf-8'), 'text/plain; charset=utf-8')

if __name__ == '__main__':
    if len(sys.argv)>1 and sys.argv[1]=='--check':
        for file in sys.argv[2:]:
            print(transcribe(Path(file).read_bytes()))
    else:
        with HTTPServer((HOST,PORT), LocalDemo) as server:
            print('Local AMAgent ready at '+ORIGIN,flush=True)
            server.serve_forever()
