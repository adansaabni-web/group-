# Backend (accounts and voice agent)

A small Node server for the online version of FridgeWise. It keeps the user accounts and their data, and gives the voice agent its key (the same job as `server/serve.ps1`). The app still works without it, with data on the device only.

| Route | What it does |
|---|---|
| `GET /` | Redirects (302) to the app |
| `GET /health` | Says what is set up, e.g. `{ "voice": false, "model": "...", "accounts": true }`. `503` if the database doesn't answer (see [Health check](#health-check)) |
| `POST /api/signup`, `/api/login`, `/api/logout` | Create an account, sign in, sign out |
| `POST /api/logout-all` | Sign out on all devices, including this one |
| `POST /api/reset` | New password, using the recovery code shown when the account was created |
| `GET` / `POST /api/state` | Read and save the signed-in user's fridge and shopping list |
| `POST /api/chat` | The next step of the written AI assistant (`chat.mjs`), for signed-in users. Conversations aren't saved here, and are sent to OpenAI with `store: false`. |
| `POST /token` | Creates a 10-minute OpenAI key for the browser. The real key stays on the server. |

## Settings (environment variables)

| Name | Needed | Meaning |
|---|---|---|
| `DATABASE_URL` | For accounts | Postgres address (Neon). Use a different database branch for dev and production. **Never commit it.** |
| `OPENAI_API_KEY` | For the AI voice and the AI chat | Set it in Railway, on the `backend` service. **Never commit it.** |
| `PORT` | No | Default 8080 |
| `VOICE_DAILY_LIMIT` | No | Most voice sessions a day for everyone together. Default 100. |
| `CHAT_MODEL` | No | Model of the written assistant. Default `gpt-6-luna`. |
| `CHAT_DAILY_LIMIT` | No | Most chat requests a day for everyone together. Default 1000. One message takes 1-4 requests, and each user can make 100 an hour. |
| `VOICE_MODEL`, `VOICE_NAME` | No | Same defaults as `server/serve.ps1` |

Each visitor can start 10 voice sessions an hour. The counters are kept in memory, so they start again when the server restarts.

## Run it

Needs Node 24 or later.

```bash
cd backend
npm install
npm start
```

## Test it

```bash
cd backend
npm install
npm test
```

- **Health check** (`health.test.mjs`): uses a fake database, and starts the server without `DATABASE_URL`.
- **AI chat** (`chat.test.mjs`): uses a fake OpenAI, so it needs no key and costs nothing.
- **Accounts** (`accounts.test.mjs`): needs a real, temporary Postgres. Set `DATABASE_URL` to it, e.g. `postgres://postgres@127.0.0.1:5432/fridgewise_test`. Without `DATABASE_URL` these tests are skipped.

The accounts tests stop with an error before connecting if the address isn't `localhost` or `127.0.0.1`, so they never touch the dev or production database.

On every pull request to `dev` or `main`, GitHub runs all the tests with a temporary Postgres (`.github/workflows/test.yml`).

## Health check

`GET /health` runs `SELECT 1` on the database and waits up to 3 seconds:

| Database | Answer |
|---|---|
| Answers | `200` with `voice`, `model` and `accounts: true` |
| Fails, or doesn't answer in time | `503` with `{ "error": "unavailable" }`. The reason is only in the server log. |
| No `DATABASE_URL` | `200` with `accounts: false` |

On `503` the app shows "We can't reach your fridge", or keeps working on the device's copy for someone who stayed signed in. The logic is in `health.mjs`.

## On Railway

In the `Fridgewise new` project, the `frontend` service serves the app and passes `/api/*`, `/health` and `/token` to this `backend` service.

## Accounts

- Tables are created on start, in their own schema: `fridgewise_app`.
- Each user has one row in `fridgewise_app.users`: `data` holds the fridge and shopping list, `version` goes up by 1 on every save, and `updated_at` is the time of the last save (empty for older accounts until they save again).
- `public.fridges`, if it exists, belongs to an earlier test backend. This server never uses it.
- Passwords and recovery codes are stored only as scrypt hashes. The session is a cookie that page scripts can't read.
- 10 wrong passwords for a username block it for 10 minutes.
