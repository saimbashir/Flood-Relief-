"""Open the existing local app, or start it and open its browser page."""
import os,threading,webbrowser
from urllib.request import urlopen
from main import app
port=int(os.getenv('PORT','5058'))
url=f'http://127.0.0.1:{port}'
if __name__=='__main__':
    try:
        with urlopen(url,timeout=2) as response:
            running=b'<title>FloodRelief360' in response.read(4096)
    except Exception:running=False
    if running:
        print('FloodRelief360 is already running. Opening browser.')
        webbrowser.open(url)
    else:
        threading.Timer(1.5,lambda:webbrowser.open(url)).start()
        app.run(host='127.0.0.1',port=port,debug=False)
