# Real-time Chat App

One-to-one real-time messaging. React (Vite) frontend, Node/Express + MongoDB + Socket.io backend.
The two parts are fully independent: `backend/` and `frontend/` each have their own `package.json`,
`.env.example` and `Dockerfile`.

```
chat-app/
  backend/            Express API + Socket.io + Mongoose   (Dockerfile, .env.example)
  frontend/           React app, built and served by nginx (Dockerfile, nginx.conf, .env.example)
  docker-compose.yml  Runs MongoDB + backend + frontend together
  Dockerfile          One-image build (backend serves the frontend), used by Render and similar hosts
  render.yaml         Optional Render blueprint
  .env.example        Settings for docker-compose
```

---

## Option A: Run everything with Docker (easiest, also the best way to deploy)

You need [Docker](https://docs.docker.com/get-docker/) with Compose.

```bash
cp .env.example .env          # Windows PowerShell: copy .env.example .env
```
Open `.env` and set `JWT_SECRET` to a long random string (see the comment inside the file).

```bash
docker compose up -d --build
```
Open **http://localhost:8080**. Sign up two users (one in a normal window, one in a private window) and chat.

Useful commands:
```bash
docker compose logs -f backend    # see backend logs
docker compose down               # stop (data is kept)
docker compose down -v            # stop AND delete all users and messages
```

### Putting it on the internet (a VPS)
1. Get a small Linux server (any provider), install Docker, and copy this folder to it.
2. Create `.env` with a strong `JWT_SECRET`, `CLIENT_URL=https://chat.yourdomain.com`, and `COOKIE_SECURE=true`.
3. Run `docker compose up -d --build`.
4. Point your domain at the server and add HTTPS in front of port 8080. The simplest ways:
   - **Caddy** (automatic certificates): `chat.yourdomain.com { reverse_proxy localhost:8080 }`
   - or a Cloudflare proxy / your host's load balancer.
   WebSockets must be allowed (Caddy and Cloudflare allow them by default).
5. Back up the `mongo-data` Docker volume if the messages matter.

---

## Option B: Run locally for development (no Docker)

You need Node.js 18+ and MongoDB (local, or a free MongoDB Atlas cluster).

```bash
# Terminal 1: backend
cd backend
npm install
cp .env.example .env     # then edit MONGO_URI and JWT_SECRET
npm run dev              # http://localhost:5000

# Terminal 2: frontend
cd frontend
npm install
cp .env.example .env     # VITE_API_URL=http://localhost:5000
npm run dev              # http://localhost:5173
```

---

## Option C: Deploy frontend and backend separately

- **Backend** (needs a host that keeps a server running, because Socket.io uses WebSockets; for example
  Render, Railway, Fly.io, a VPS). Use `backend/Dockerfile` or run `npm install && npm start`.
  Environment variables: `MONGO_URI` (e.g. MongoDB Atlas), `JWT_SECRET`, `CLIENT_URL` (your frontend URL),
  `NODE_ENV=production`, `PORT` if the host asks for one.
- **Frontend** (any static host: Netlify, Vercel, Cloudflare Pages, S3...). Build command `npm run build`,
  output folder `dist`. Set `VITE_API_URL` to the backend URL **at build time**.
  Add a rewrite so every path returns `index.html` (needed for React Router).
- **Cookies across domains:** the login cookie is `SameSite=None; Secure`, which needs HTTPS on both sites.
  Safari and some browsers block cross-site cookies between unrelated domains, so keep both on
  subdomains of one domain (`app.example.com` and `api.example.com`) or use Option A, where
  everything is on one address. This is the most common cause of "login works but I get logged out".

---

## Option D: One service on Render (simplest public hosting)

The root `Dockerfile` builds the frontend and the backend serves it, so one service gives you the whole app.

1. Make a free database: [MongoDB Atlas](https://www.mongodb.com/atlas) > create a free cluster > Database Access: add a user and password > Network Access: allow `0.0.0.0/0` > Connect > Drivers: copy the connection string. Put `/chat-app` before the `?`, for example
   `mongodb+srv://USER:PASSWORD@cluster0.xxxxx.mongodb.net/chat-app?retryWrites=true&w=majority`
2. Upload this whole folder to a GitHub repository (the `Dockerfile` must be in the repo root).
3. On Render: New > Web Service > connect the repository > Language: **Docker** > Instance: Free.
4. Add these environment variables:
   - `MONGO_URI` = your Atlas connection string
   - `JWT_SECRET` = a long random string
   - `NODE_ENV` = `production`
   - `COOKIE_SECURE` = `true`
   - `COOKIE_SAMESITE` = `lax`
   - `CLIENT_URL` = your Render address (add it after the first deploy, for example `https://chat-app-abcd.onrender.com`)
5. Set Health Check Path to `/api/health` and deploy. Open the Render address.

Free Render services go to sleep after about 15 minutes without visitors, and the first visit afterwards takes
up to a minute to wake up. Paid instances stay awake.

---

## Settings reference

| File | Variable | Meaning |
|---|---|---|
| `.env` (root) | `JWT_SECRET` | Required. Signs login tokens. Keep it secret. |
| `.env` (root) | `CLIENT_URL` | Public address of the site. |
| `.env` (root) | `WEB_PORT` | Port the site listens on (default 8080). |
| `.env` (root) | `COOKIE_SECURE` | `true` when the site uses HTTPS. |
| `backend/.env` | `MONGO_URI`, `JWT_SECRET`, `CLIENT_URL`, `PORT`, `NODE_ENV` | Backend settings for Options B and C. |
| `backend/.env` | `COOKIE_SECURE`, `COOKIE_SAMESITE` | Optional cookie overrides. |
| `frontend/.env` | `VITE_API_URL` | Backend address. Empty in Docker. |

---

## Making it an app

**Installable web app (already included).** The site has a web app manifest and icons, so on a phone you
can open it in Chrome (Android) or Safari (iOS) and choose **Add to Home Screen**. It then opens full
screen like an app. This needs the site to be on HTTPS (Option A step 4).

**Real Android/iOS app (Play Store / App Store).** You can wrap the built frontend with
[Capacitor](https://capacitorjs.com/) (`npm i @capacitor/core @capacitor/cli`, `npx cap init`,
`npx cap add android`). One caveat: inside a native app the page and API are on different origins,
so the cookie login described above is unreliable there. For a store app, switch to sending the JWT in an
`Authorization` header and in the Socket.io `auth` option instead of the cookie. This is not done in this
project, and it is a change of roughly 5 files if you want it.

---

## Notes and limits
- "Forgot password" is only a screen. A real reset needs an email service and a token endpoint.
- Messages are text only, and each chat loads the latest 500 messages (no pagination yet).
- Login and signup are rate limited to 30 attempts per IP per 15 minutes.
- There is no automatic test suite included.
