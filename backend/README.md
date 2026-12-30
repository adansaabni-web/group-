# Backend (accounts and voice agent)

A small Node server for the online version of FridgeWise. It keeps the user accounts and their data, and gives the voice agent its key (the same job as `server/serve.ps1`). The app still works without it, with data on the device only.

| Route | What it does |
|---|---|
| `GET /` | A short page that says the backend is running and links to the app |
| `GET /health` | Says what is set up, e.g. `{ "voice": false, "accounts": true }` |
| `POST /api/signup`, `/api/login`, `/api/logout` | Create an account, sign in, sign out |
| `POST /api/reset` | New password, using the recovery code shown when the account was created |
| `GET` / `POST /api/state` | Read and save the signed-in user's fridge and shopping list |
| `POST /token` | Creates a 10-minute OpenAI key for the browser. The real key stays on the server. |

## Settings (environment variables)

| Name | Needed | Meaning |
|---|---|---|
| `DATABASE_URL` | For accounts | Postgres address (Neon). Use a different database branch for dev and production. **Never commit it.** |
| `OPENAI_API_KEY` | For voice | Set it in Railway, on the `backend` service. **Never commit it.** |
| `PORT` | No | Default 8080 |
| `VOICE_DAILY_LIMIT` | No | Most voice sessions a day for everyone together. Default 100. |
| `VOICE_MODEL`, `VOICE_NAME` | No | Same defaults as `server/serve.ps1` |

Each visitor can start 10 voice sessions an hour. The counters are kept in memory, so they start again when the server restarts.

## Run it

Needs Node 24 or later.

```bash
cd backend
npm install
npm start
```

## On Railway

In the `Fridgewise new` project, the `frontend` service serves the app and passes `/api/*`, `/health` and `/token` to this `backend` service.

## Accounts

- Tables are created on start, in their own schema: `fridgewise_app`.
- Each user has one row in `fridgewise_app.users`: `data` holds the fridge and shopping list, `version` goes up by 1 on every save, and `updated_at` is the time of the last save (empty for older accounts until they save again).
- `public.fridges`, if it exists, belongs to an earlier test backend. This server never uses it.
- Passwords and recovery codes are stored only as scrypt hashes. The session is a cookie that page scripts can't read.
- 10 wrong passwords for a username block it for 10 minutes.
