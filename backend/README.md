# Backend (voice agent)

A small Node server for the online version of FridgeWise. It does the same job as `server/serve.ps1`, but runs on Railway. The app itself doesn't change, and still works without it.

| Route | What it does |
|---|---|
| `GET /health` | Says whether voice is set up: `{ "voice": true }` or `false` |
| `POST /token` | Creates a 10-minute OpenAI key for the browser. The real key stays on the server. |

## Settings (environment variables)

| Name | Needed | Meaning |
|---|---|---|
| `OPENAI_API_KEY` | For voice | Set it in Railway, on the `backend` service. **Never commit it.** |
| `PORT` | No | Default 8080 |
| `VOICE_DAILY_LIMIT` | No | Most voice sessions a day for everyone together. Default 100. |
| `VOICE_MODEL`, `VOICE_NAME` | No | Same defaults as `server/serve.ps1` |

Each visitor can start 10 voice sessions an hour. The counters are kept in memory, so they start again when the server restarts.

## Run it

Needs Node 24 or later. There is nothing to install.

```bash
cd backend
npm start
```

## On Railway

In the `Fridgewise new` project, the `frontend` service serves the app and passes `/health` and `/token` to this `backend` service.
