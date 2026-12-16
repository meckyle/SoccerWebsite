# ⚽ Pitchside

A sign-up page for a group soccer session. The organizer chooses how many spots there are. Players open the link, enter their name and claim a spot, and everyone sees the same team sheet update live.

## Features

- **Claim a spot.** Enter your name and you're on the team sheet, shown as a numbered jersey.
- **Live for everyone.** The list refreshes every few seconds for everyone who has the page open.
- **Bench / waitlist.** When the sheet is full, new names go on the bench. If someone drops out, the first person on the bench moves up automatically.
- **Drop out.** Players can remove only spots claimed from their own device.
- **Organizer panel** (PIN protected). Set the session name, date, kick-off time, location, number of spots (with 5/7/11-a-side presets) and a note for players. You can also open or close sign-ups, remove anyone, and reset the list for the next session.
- **Automatic reset.** A scheduled job checks every 15 minutes. Once a session is a set number of hours past kick-off (3 by default), it clears the list. Times are worked out in the session's own time zone (America/Edmonton by default), so daylight-saving changes are handled. If weekly game days are set, the date moves to the next game day and sign-ups reopen. If not, sign-ups close and the page shows "Date TBA" until the organizer sets the next date. All of this is configurable in the Organizer panel.
- Duplicate-name check, lockout after repeated wrong organizer PINs, and works on mobile.

## Stack

Runs on **Cloudflare Workers** (free tier), with **D1** (Cloudflare's SQLite database) for storage. The page in `public/` is served as static assets, and the Worker in `src/worker.js` handles `/api/*`.

## Run locally

```bash
npm install
echo 'ADMIN_PIN=1234' > .dev.vars                      # local organizer PIN (gitignored)
npx wrangler d1 migrations apply pitchside --local
npm run dev                                            # http://localhost:8787
# Simulate the scheduled reset: run `npx wrangler dev --test-scheduled`, then
# curl "http://localhost:8787/__scheduled?cron=*/15+*+*+*+*"
```

## Deploy

```bash
npx wrangler login
npx wrangler d1 create pitchside        # put the printed database_id into wrangler.jsonc
npx wrangler d1 migrations apply pitchside --remote            # also run after pulling new migrations
npx wrangler secret put ADMIN_PIN       # the organizer PIN; it is never stored in the repo
npm run deploy
```

To change the organizer PIN later, run `npx wrangler secret put ADMIN_PIN` again.

## Project layout

```
src/worker.js    API: claims, drop-outs, organizer actions (Cloudflare Worker)
migrations/      D1 database schema
public/
  index.html     Page markup
  style.css      Styles
  app.js         Client logic (rendering, claiming, organizer panel, polling)
wrangler.jsonc   Cloudflare config
```
