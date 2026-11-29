# Chat

A one-to-one messaging app: profiles, message requests, replies, reactions, pictures,
voice and video calls. React (Vite) on the front end, Node/Express + MongoDB + Socket.io
on the back end. `backend/` and `frontend/` are independent, each with its own
`package.json`, `.env.example` and `Dockerfile`.

```
chat-app/
  backend/            Express API + Socket.io + Mongoose
  frontend/           React app, built and served by nginx in Docker
  docker-compose.yml  MongoDB + backend + frontend
  Dockerfile          Single-image build (backend serves the built site) for Render and friends
  render.yaml         Optional Render blueprint
```

## What is in the app

**Accounts.** Email + password sign up, with a verification link sent by email. The
address is private: it is never returned by search, profiles or the conversation list.
Passwords are hashed with bcrypt (cost 12). Five failed attempts lock an account for
30 minutes. "Forgot password" sends a one-hour, single-use link.

**Profiles.** Display name, an `@username` for being found, a short bio, an optional
phone number and an uploaded profile picture. Everyone can open another person's
profile from a chat, a search result or the sidebar.

**Message requests.** Searching finds people; messaging a stranger sends a request
instead of dropping into their inbox. The first five messages are held as the request.
The receiver accepts it, declines it, or simply replies (replying accepts). Until then
the conversation stays in the Requests tab, not in Chats. Blocking is one tap from the
profile and stops messages and calls in both directions.

**Chat.** Replies with a quoted preview, emoji, reactions, editing, unsending,
"remove for me", read receipts, typing indicators, image attachments, date dividers,
older-message paging and search-free conversation list (only people you have talked to
appear there).

**Calls.** WebRTC audio and video, one to one, with mute, camera toggle, ringing state,
decline, automatic hang-up after 45 seconds and a duration timer. The server only
relays the signalling; media goes directly between the browsers. Calls are only allowed
between accepted contacts.

**Devices and sessions.** A list of every signed-in device with the ability to sign one
out or all of them. Changing the password signs every other device out.

**Settings.** Profile editing, password change, email verification, read receipts,
online status, theme (light / dark / system), notifications, session management, account
deletion, log out and switch account.

## Running it

### With Docker (recommended)

```bash
cp .env.example .env
```

Fill in `JWT_SECRET` and `MESSAGE_ENCRYPTION_KEY` (each generated once, see the comments
in the file), then:

```bash
docker compose up -d --build
```

Open **http://localhost:8080**. Sign up two accounts (one in a private window) and chat.

```bash
docker compose logs -f backend    # logs, including verification links when SMTP is unset
docker compose down               # stop, keep data
docker compose down -v            # stop and delete users, messages and uploads
```

Uploaded pictures live in the `uploads-data` volume; messages and users in `mongo-data`.
Back both up if the data matters.

### Locally, without Docker

You need Node 18+ and MongoDB (installed locally or a free Atlas cluster).

```bash
# Terminal 1
cd backend
npm install
cp .env.example .env     # set MONGO_URI, JWT_SECRET, MESSAGE_ENCRYPTION_KEY
npm run dev              # http://localhost:5000

# Terminal 2
cd frontend
npm install
cp .env.example .env     # VITE_API_URL=http://localhost:5000
npm run dev              # http://localhost:5173
```

### One service on Render

The root `Dockerfile` builds the site and the API into one image.

1. Create a free MongoDB Atlas cluster and copy the driver connection string
   (`mongodb+srv://USER:PASSWORD@cluster0.xxxxx.mongodb.net/chat-app?...`).
2. Push this folder to a repository and create a Render Web Service from it (runtime:
   Docker).
3. Set `MONGO_URI`, `JWT_SECRET`, `MESSAGE_ENCRYPTION_KEY`, `APP_URL` (your Render URL),
   `CLIENT_URL` (same), `NODE_ENV=production`, `COOKIE_SECURE=true`, `COOKIE_SAMESITE=lax`.
4. Health check path: `/api/health`.

Free Render services sleep after ~15 minutes of inactivity and take a minute to wake.

## Email

Email is optional. Without SMTP the app still works: verification and reset links are
printed to the server log, and outside production they are shown in the interface.

To send real mail, set these in the backend environment:

| Variable | Meaning |
|---|---|
| `SMTP_HOST` | e.g. `smtp.postmarkapp.com`, `smtp.gmail.com` |
| `SMTP_PORT` | usually `587` (STARTTLS) or `465` (implicit TLS) |
| `SMTP_SECURE` | `true` for port 465 |
| `SMTP_USER` / `SMTP_PASS` | mailbox credentials or API token |
| `MAIL_FROM` | sender shown in emails |
| `APP_URL` | public address used to build links inside emails |

As soon as SMTP is configured, an unverified account cannot log in until the link is
opened. Existing accounts created without SMTP are marked unverified; set
`SMTP_*` only after deciding how to handle them, or verify them from Settings.

## Developer console

There is a separate admin page at **`/dev`**. It is locked by default and unlocked per
deployment with one environment variable:

```
ADMIN_EMAILS=you@example.com,teammate@example.com
```

Sign up normally first, then set the same address from the project root:

```
npm run admin -- you@gmail.com
```

The script fills in any missing secrets beside it, writes `ADMIN_EMAILS` to both the root
`.env` (used by Docker) and `backend/.env` (used by a local backend), and prints the one
restart command left. Afterwards a **Developer console** link appears at the bottom of the
Settings sidebar, and `/dev` opens directly. Signed-in accounts whose email is not in the
list get a 403 from `/api/admin`, whatever the UI does — the middleware is the gate, and it
re-reads `ADMIN_EMAILS` on every request, so only a restart is needed after an edit.

What it can do:

- **Overview** — counts of accounts, verified accounts, people online, messages, chats and
  pending requests, plus new signups/messages in the last 24 hours, Node version, uptime,
  memory and database state.
- **Users** — search by name, username or email; create an account (optionally already
  verified); edit name, username and email; set a new password without knowing the old
  one (signs every device out and clears pending reset links); verify or unverify an email;
  clear a login lockout; sign out all devices; delete an account with its messages.
- **Conversations** — every contact request/chat link with its state, filterable, and a
  delete that removes the link and all messages between the two people.
- **Messages** — the newest messages decrypted for inspection, filterable by user id, with
  a per-message delete that reaches the open chat windows live.

Admins cannot reset their own password or delete their own account from the console; those
stay in Settings so the deployment cannot lock itself out by accident. Message decryption
in the console is the same server-side decryption the chat already uses — this is not an
end-to-end encrypted system, and admin access is another reason to keep the server trusted.

## Settings reference

| File | Variable | Meaning |
|---|---|---|
| root `.env` | `JWT_SECRET` | Signs login tokens. Required. |
| root `.env` | `MESSAGE_ENCRYPTION_KEY` | Encrypts message bodies. Required. |
| root `.env` | `CLIENT_URL` | Public address of the site. |
| root `.env` | `WEB_PORT` | Port the site is published on (default 8080). |
| root `.env` | `COOKIE_SECURE`, `COOKIE_SAMESITE` | Cookie flags for HTTPS deployments. |
| root `.env` | `SMTP_*`, `MAIL_FROM` | Optional email delivery. |
| root `.env` | `ADMIN_EMAILS` | Emails allowed to open the `/dev` console. Empty = locked. |
| `backend/.env` | `MONGO_URI`, `JWT_SECRET`, `MESSAGE_ENCRYPTION_KEY`, `PORT`, `NODE_ENV` | Backend settings for local runs. |
| `backend/.env` | `APP_URL`, `CLIENT_URL`, `COOKIE_*`, `SMTP_*`, `SECURITY_ALERTS` | Optional behaviour. |
| `backend/.env` | `ADMIN_EMAILS` | Same admin allow-list when running the backend directly. |
| `frontend/.env` | `VITE_API_URL` | Backend address. Empty in Docker. |

## Security notes

What the code actually does:

- **Transport**: `httpOnly` session cookie, `SameSite` + `Secure` in production, CORS
  restricted to `CLIENT_URL`, and state-changing requests rejected when they come from
  another origin.
- **Passwords**: bcrypt, cost 12; strength checked on the server; login throttled and
  accounts locked after repeated failures.
- **Input**: every route validates and the request body is stripped of Mongo operators,
  so `{"$ne": null}` style injection cannot reach a query. Queries are built with
  Mongoose and typed ObjectIds.
- **Tokens**: verification and reset tokens are random, stored as SHA-256 hashes, single
  use and time limited. Password changes bump a per-account session version, which
  invalidates every JWT issued before it.
- **At rest**: message bodies are encrypted with AES-256-GCM before they are written.
  Passwords are hashes, never ciphertext. Profile pictures are served with `nosniff` and
  random file names, and only image MIME types are accepted.
- **Rate limits**: signup, login, password reset, search and message sending.
- **Headers**: Helmet with a strict CSP (`script-src 'self'`, no framing, no referrer).

What it does *not* claim:

- Messages are encrypted on the server, not end-to-end. Whoever runs the server can read
  them. True E2E would need per-device keys and is a different design.
- `MESSAGE_ENCRYPTION_KEY` must be stored safely. Losing or changing it makes existing
  messages unreadable.
- Phone verification has no SMS provider wired in; in development the code is logged.
- Calls use public STUN servers only. Behind a strict corporate NAT or symmetric NAT a
  call may fail to connect; a TURN server would be needed for those networks.
- Uploads are stored on the web server's disk, so a multi-instance deployment needs
  shared storage.

## Limits

- One-to-one conversations only; no groups or channels.
- 60 messages per page with a "load earlier" button; images up to 5 MB.
- No push notifications; unread counts live in the tab title and sidebar.
- There is no automated test suite in the repository.

## Making it a phone app

The site already ships a web app manifest and icons, so on a phone you can use
**Add to Home Screen** and it opens full screen (HTTPS required).

A store app would wrap the built frontend with
[Capacitor](https://capacitorjs.com/). Inside a native shell the page and API have
different origins, so switch the session JWT to an `Authorization` header and pass it in
the Socket.io `auth` option. That touches roughly five files and is not done here.
