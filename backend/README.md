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

- **Servings** (`servings.test.mjs`): the amounts in the app's recipes (`js/logic.js`, `js/data.js`) for 1–20 people. No database needed.
- **Demo data** (`demo/demo.test.mjs`): the safety checks and the data run without a database. The rest needs the same `DATABASE_URL`; it creates its own databases there and drops them.

## Demo data

50 made-up users with products, shopping lists and up to three months of activity, for presentations and manual testing. **Nobody in it is a real person.** It works only with a database on your own computer, never with dev or production.

Needs Node 24 or later. In PowerShell, from `backend`:

1. Install. The second line is only for a computer without Postgres, and doesn't change `package.json`:

   ```powershell
   npm install
   npm install --no-save @electric-sql/pglite@0.6.4 @electric-sql/pglite-socket@0.3.5
   ```

2. Start the small local database and leave it running. With your own Postgres, create an empty database named `fridgewise_demo` instead.

   ```powershell
   node demo/database.mjs
   ```

3. In a second terminal, create the users and open the app at http://localhost:5179:

   ```powershell
   $env:DEMO_DATABASE_URL = "postgres://postgres@127.0.0.1:5433/fridgewise_demo"
   npm run demo:seed
   npm run demo:serve
   ```

4. Sign in, in Chrome, Edge or Firefox. The password of every demo user is `fridgewise-demo`; it isn't a secret, because these accounts exist only on your computer. The demo site has no OpenAI key, so the AI chat is off and voice uses the browser.

| Command | What it does |
|---|---|
| `npm run demo:seed` | Creates the users. Run it again to replace them with fresh ones, with dates relative to today. |
| `npm run demo:seed -- --low-stock` | The same, plus the alert fields `lowOn` and `lowAt` on about 60% of the products |
| `npm run demo:status` | Counts what is in the database |
| `npm run demo:clear` | Deletes the demo users only. Accounts you created yourself stay. |

| Users | Pattern |
|---|---|
| `demo-01` to `10-balanced` | Regular use. The first two have every state at once: expired, expiring, low amounts, fridge and freezer. |
| `demo-11` to `18-careful` | Almost nothing is thrown away |
| `demo-19` to `25-wasteful` | Much of the food is thrown away |
| `demo-26` to `32-family` | Large amounts, frequent shopping |
| `demo-33` to `37-freezer` | Keeps meat and bread in the freezer |
| `demo-38` to `42-vegan`, `demo-43` to `45-gluten-free` | Diet preferences |
| `demo-46` to `48-lapsed` | Stopped using the app 18 days ago |
| `demo-49` and `50-new` | Joined this week |

Even numbers have product names in Hebrew, odd numbers in English. Early in a month "this month" is nearly empty, so show the month before.

**What keeps it away from real data** (`demo/guard.mjs`; there is no option to skip it):

- It reads only `DEMO_DATABASE_URL`, never `DATABASE_URL`, and refuses to run on Railway.
- The address must be this computer, and the database name must contain `demo`.
- The database must be empty the first time. It is then marked in the schema `fridgewise_demo`, and any other database with tables is refused. This also covers a tunnel to a real database.
- `fridgewise_demo.users` lists the users the script created, and only they are ever deleted. Each run is one transaction: if it fails, no user is changed.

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
- The view `public.users` shows the registered users in the Neon console: username, when they joined, last save, and how many products and shopping items they have. It is created on start, is read-only, and holds no data of its own. The usernames belong to real people, so don't share screenshots of it. The app doesn't collect phone numbers.
- `public.fridges`, if it exists, belongs to an earlier test backend. This server never uses it.
- Passwords and recovery codes are stored only as scrypt hashes. The session is a cookie that page scripts can't read.
- 10 wrong passwords for a username block it for 10 minutes.
