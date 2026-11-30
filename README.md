# chat-demo

English | [简体中文](README.zh-CN.md)

A chat demo powered by the DeepSeek API with its own application server: accounts are configured on the server, conversations are stored server-side, and the browser talks to the AI service directly with a session key issued at login.

## Getting started

Install Node.js 22.13+ and npm, then run:

```sh
git clone https://github.com/deepseek-ai/chat-demo.git
cd chat-demo
npm install
cp server/config.example.json server/config.json   # then fill in jwtSecret, aiApiKey and users
```

Start the backend and the frontend in two terminals:

```sh
npm run server:dev   # backend on http://127.0.0.1:8091
npm run dev          # frontend on http://localhost:8090, proxies /api to the backend
```

Open http://localhost:8090 and sign in with a username and password from `server/config.json`.

For production, build the frontend and start the compiled backend; it serves `dist/` and the API from the same origin:

```sh
npm run build
npm run server:build
npm run server:start
```

## Deployment

The app runs as a single Node 22 process on a single port: the same process serves `/api/*` and the built frontend, so the browser only ever talks to one origin.

One command builds everything:

```sh
npm run build:release   # frontend bundle + single-file backend, assembled into release/
node release/index.js   # start: http://127.0.0.1:8091 serves the page, /api/* the backend
```

The build output:

```
release/
  index.js      single-file backend (dependencies inlined, no node_modules needed)
  config.json   runtime config, copied from server/config.json (the example config if missing)
  dist/         frontend assets
  data/         SQLite database, created on first start
```

`release/` is self-contained: copy the folder to any Node 22 host and run `node index.js`.

Override the listen address and port with environment variables:

```sh
CHAT_DEMO_HOST=0.0.0.0 CHAT_DEMO_PORT=8090 node release/index.js
```

The runtime directory (where `config.json`, `dist/` and `data/` are looked up) is the folder holding `index.js`; `CHAT_DEMO_HOME` overrides it.

For a container-based deployment (build on your machine, ship the archive, restart under pm2 inside the container), see [deployshell/README.md](deployshell/README.md):

```sh
bash deployshell/deploy-local.sh    # build and pack deepseek-chat.tar.gz
# upload it to the deploy host, then:
bash deployshell/deploy-remote.sh   # copy it into the container and restart under pm2
```

## Server

The backend lives in `server/` (Fastify + `node:sqlite`) and is configured by `server/config.json`, which is not committed:

| Field          | Description                                                         |
| -------------- | ------------------------------------------------------------------- |
| `host`, `port` | Listen address, default `127.0.0.1:8091`                            |
| `jwtSecret`    | Signing key for login tokens; changing it signs every user out      |
| `jwtTtlDays`   | Login token lifetime in days, default 30                            |
| `aiApiOrigin`  | AI service origin sent to the browser at login                      |
| `aiApiKey`     | Global AI key handed to the browser at login                        |
| `databasePath` | SQLite file, resolved relative to `server/`, default `data/chat.db` |
| `staticDir`    | Frontend build directory, default `../dist`                         |
| `users`        | Accounts: `username` plus `password` or `passwordHash`, optional `aiApiKey` |

Accounts are fixed in the file; there is no sign-up. Generate a password hash with `npm run server:hash <password>` and store it as `passwordHash`.

Endpoints, all under `/api` and authenticated with `Authorization: Bearer <token>` except login:

- `POST /auth/login`, `GET /auth/session`, `POST /auth/logout`
- `GET|POST /sessions`, `GET|PUT|PATCH|DELETE /sessions/:id`
- `POST|GET /files`, `GET|DELETE /files/:id`
- `POST /history/staging` — batches imported sessions into a staging area (NDJSON, one session per line)
- `POST /history/replace` — replaces all sessions of the current user from the staging area; attachments are uploaded beforehand via `POST /files`
- `DELETE /history/staging` — discards an unfinished import

> Security note: the AI key is sent to the browser at login. It is kept in memory only and never written to localStorage or IndexedDB, but a signed-in user can still read it from DevTools and call the AI service directly. To limit the blast radius, give each account its own `aiApiKey` and rotate keys regularly.

## Features

- Multiple conversations with automatic titles, renaming, and deletion; edit prompts, regenerate replies, and switch between message branches.
- Streaming replies, deep thinking, smart search, link reading, and source citations; stop generation or continue eligible replies.
- Upload, paste, or drag and drop attachments; use voice input and read replies aloud. A live audio spectrum appears in the first row of the input area while recording on mobile.
- Markdown, syntax highlighting, KaTeX math, and Mermaid diagrams.
- Simplified Chinese and English, light and dark themes, mobile layouts, location settings, and chat history import and export.

## Data and storage

Conversations and original attachments live in the server's SQLite database and are scoped per account; the browser keeps no copy. The login token is stored in localStorage and expires after 30 days. The AI session key is kept in memory only and is fetched again from `GET /api/auth/session` after a page reload.

UI preferences (language, theme, location, voice, thinking and search toggles) remain in localStorage. Sending messages, uploading attachments, and using speech features sends the relevant content to the configured AI service.

History import and export in Settings use ZIP archives. The browser packs and parses them; the server replaces the account's data in a single transaction. Exports include conversations and original images, but exclude settings and original non-image attachments. See the [history import/export documentation (Chinese)](src/services/chat/history/README.md) for the archive format and preservation details.

Settings → Data → Delete all chats clears the account's conversations and attachments after confirmation. It stops ongoing replies and returns to a new chat. Your login and preferences are preserved; files already uploaded to the AI service are not deleted.

## Development

| Command                | Description                                      |
| ---------------------- | ------------------------------------------------ |
| `npm run dev`          | Start the frontend development server            |
| `npm run build`        | Build the frontend into `dist/`                  |
| `npm run server:dev`   | Start the backend with watch                     |
| `npm run server:build` | Compile the backend into `server/dist-server/`   |
| `npm run server:start` | Run the compiled backend                         |
| `npm run server:hash`  | Generate a password hash for the config          |
| `npm run type`         | Run TypeScript type checks (frontend + backend)  |
| `npm run lint`         | Lint with oxlint                                 |
| `npm run format`       | Format with oxfmt                                |
| `npm run build:release`| Build the single-process release into `release/` |
| `npm run release:start`| Start the built release (`release/index.js`)     |

The frontend requests relative `/api` paths; in development [rspack.config.ts](rspack.config.ts) proxies them to `http://127.0.0.1:8091` (override with `BACKEND_ORIGIN`), and in production the backend serves both.

Chat uses `deepseek-flash` by default through Anthropic-compatible Messages / Files APIs. Speech features use ASR / TTS endpoints. Requests include extensions for search, link reading, titles, and `latest_reminder`, so the configured service must support the corresponding capabilities. Supported attachment formats are determined by server-side validation.

```text
src/
  app/                 Application layout, themes, and global styles
  components/          Chat, login, settings, Markdown, and other UI components
  i18n/                English and Chinese translations
  services/
    api/               AI requests, SSE, protocol types, and the backend client
    auth.ts            Login state and the in-memory AI session key
    chat/              Conversations, message branches, remote storage, and history import/export
    markdown/          Markdown parsing, syntax highlighting, and diagrams
    speech/            Audio recording and read-aloud playback
  utils/               Shared utilities
server/
  src/
    auth.ts            Token signing, password checks, and the auth hook
    config.ts          Config loading and validation
    db.ts              SQLite schema and queries
    routes/            Auth, sessions, files, and history endpoints
```

## License

[MIT](LICENSE). The build copies the license to `dist/LICENSE`; include it when distributing the app. Third-party dependencies are subject to their own licenses.
