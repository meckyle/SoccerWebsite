# ⚽ Pitchside

A sign-up page for a group soccer session. The organizer chooses how many spots there are. Players open the link, enter their name and claim a spot, and everyone sees the same team sheet update live.

## Features

- **Claim a spot.** Enter your name and you're on the team sheet, shown as a numbered jersey.
- **Live for everyone.** The list updates instantly for everyone who has the page open (Server-Sent Events).
- **Bench / waitlist.** When the sheet is full, new names go on the bench. If someone drops out, the first person on the bench moves up automatically.
- **Drop out.** Players can remove only spots claimed from their own device.
- **Organizer panel** (PIN protected). Set the session name, date, kick-off time, location, number of spots (with 5/7/11-a-side presets) and a note for players. You can also open or close sign-ups, remove anyone, and reset the list for the next session.
- Duplicate-name check, per-IP rate limiting, and works on mobile.

## Run locally

```bash
npm install
ADMIN_PIN=4321 npm start
# open http://localhost:3000
```

If you don't set `ADMIN_PIN`, a temporary PIN is generated and printed in the console.

| Env var     | Default  | Purpose                                     |
|-------------|----------|---------------------------------------------|
| `ADMIN_PIN` | random   | PIN for the Organizer panel                 |
| `PORT`      | `3000`   | HTTP port                                   |
| `DATA_DIR`  | `./data` | Folder where `session.json` is stored       |

## Deploy

The app is a single Node process, and all its data is in one JSON file. Deploy it to any host that runs Node and gives you **persistent storage** for `DATA_DIR`:

- **Railway:** create the service from this repo, add a Volume mounted at `/data`, then set `DATA_DIR=/data` and `ADMIN_PIN`.
- **Fly.io:** `fly launch`, create a volume mounted at `/data`, then set `DATA_DIR=/data` and `ADMIN_PIN` as secrets.
- **Render:** create a Web Service with build command `npm install` and start command `npm start`. Add a persistent Disk mounted at `/data` (this needs a paid instance), then set `DATA_DIR=/data` and `ADMIN_PIN`.

> On hosts without persistent storage, such as Render's free tier, the list is wiped whenever the server restarts or goes to sleep.

## Project layout

```
server.js        Express API, storage, live updates
public/
  index.html     Page markup
  style.css      Styles
  app.js         Client logic (rendering, claiming, organizer panel)
```
