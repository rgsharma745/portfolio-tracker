# Web app

The Angular app, its Cloudflare Worker (`worker/`) and the Playwright tests (`e2e/`). Run these from `web/`, using the Node version in `.node-version`.

| Command | What it does |
|---|---|
| `npm ci` | Install dependencies |
| `npm start` | Dev server on http://localhost:4200, using the Supabase project in `.env` |
| `npm run db:start` | Start the local Supabase stack (Docker) with a sample user |
| `npm run start:local` | Dev server on http://localhost:4300, using the local stack |
| `npm test` | Unit tests for the app and the Worker (Vitest) |
| `npm run e2e` | Playwright tests; needs the local stack |
| `npm run lint` | ESLint, Worker type check and Prettier check |
| `npm run format` | Fix formatting |
| `npm run build` | Production build, `_headers` and the secret scan |
| `npm run gen:types` | Regenerate `src/app/core/db.types.ts` from the local database |

See [AGENTS.md](../AGENTS.md#commands-keep-this-list-current) for options and first-time setup, and [ARCHITECTURE.md](../docs/ARCHITECTURE.md) for how the app is organised.
