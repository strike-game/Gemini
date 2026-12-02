# Gemini

A browser-based, installable chat PWA powered by Groq.

## Run locally

Service workers require localhost or HTTPS. Run the included server:

```sh
python3 serve.py
```

Then open <http://localhost:8000>. No package install is required.
If port 8000 is occupied, run `PORT=8001 python3 serve.py` and open <http://localhost:8001>.

## Connect Groq

Open Settings, paste a Groq API key, and save it. Gemini loads the models available to that key from Groq's `/openai/v1/models` endpoint. Choose a model from the model menu in the top bar. The key is held in `sessionStorage` for the current browser tab session. With `serve.py`, requests pass through a restricted local proxy and the key is forwarded in memory to Groq; it is never logged or stored by the server. On a static host, requests go directly from the browser to Groq. Clear it in Settings or close the tab to end the session.

Get an API key from <https://console.groq.com/keys>. Chat requests require an internet connection and are subject to Groq account limits.

## Install

Open the app over localhost or HTTPS and use your browser's install/add-to-home-screen option. The app shell is cached for offline loading; sending prompts and retrieving the available models still requires a network connection.
