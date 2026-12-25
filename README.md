# Backtag

A no-install, no-account party game. Everyone opens a link on their phone and secretly picks a character, and the app deals the characters out so nobody gets their own pick. Your screen shows everyone else's character but never yours. Ask yes-or-no questions out loud until you work out who you are.

The name, domain and every other brand string live in `src/shared/config.ts` (`BRAND`). The HTML title and the PWA manifest are generated from it at build time.

## Run it

```bash
npm install
npm run dev          # http://localhost:5173 (also on your LAN IP, so phones on the same Wi-Fi can join)
npm test             # unit tests: derangement, vote resolver, game flow, own-character-never-sent
npm run e2e          # with dev running: 4 real WebSocket clients against the real Durable Object
npm run typecheck
```

No secrets are needed to run it. Optional character-data providers each switch on when their key is set; see `.dev.vars.example` (copy it to `.dev.vars` locally, or run `npx wrangler secret put NAME` in production):

| Secret | Provider | What it adds |
|---|---|---|
| `COMICVINE_KEY` | Comic Vine | Comic characters with art |
| `IGDB_CLIENT_ID` + `IGDB_CLIENT_SECRET` | IGDB (via a Twitch developer app) | Video game characters, where IGDB has them |

`.dev.vars` and any `.env*` file are in `.gitignore`, so keys can't be committed by accident. Only `.dev.vars.example`, which has no values, is tracked.

## Deploy (Cloudflare, free tier)

```bash
npx wrangler login
npm run deploy       # vite build && wrangler deploy
```

This deploys one Worker that serves the static app and the API, plus a Durable Object class (`Room`) with one instance per room code. The sockets use hibernation, so an idle room costs nothing. Rooms wipe themselves after `ROOM_TTL_MS` without activity. To use a custom domain, add it to the Worker in the Cloudflare dashboard and update `BRAND.domain`.

## Architecture

| Path | What it is |
|---|---|
| `src/shared/game.ts` | All game rules, pure and unit-tested: derangement, strict-majority voting, the room reducer, and `viewFor(player)`, which is the **only** thing ever sent to a client. A player's own card is replaced with `{ hidden: true }` on the server. |
| `src/shared/avatar.ts` | Avatar = 5 ints `[color, body, eyes, mouth, accessoryBitmask]`, shared by the renderer and the server validator. |
| `src/worker/index.ts` | Worker (`POST /api/rooms`, `GET /api/rooms/:code/ws`) + the `Room` Durable Object: hibernatable sockets, state saved to storage on every change, an alarm for vote timeouts and expiry. |
| `src/client/` | React app. No router, no state or animation library. `lib.ts` holds IndexedDB profile storage, i18n, WebAudio sound and wake lock. `Avatar.tsx` is the SVG renderer. `Room.tsx` holds the lobby, pick, table and reveal screens. |
| `src/client/locales/*.json` | i18n dictionaries. Plurals are `{ "one": …, "other": … }` objects, resolved with `Intl.PluralRules`. |

Data model (server): `Room { phase, hostId, players[] (seat order), picks{playerId→Character}, cards{holderId→{char, by}}, winners[], turn, vote, queue[], result }`. `cards[h].char === null` means the card was vetoed and `by` must pick a replacement.

## Constants (`src/shared/config.ts`)

| Constant | Value | Meaning |
|---|---|---|
| `MIN_PLAYERS` / `MAX_PLAYERS` | 2 / 12 | Players needed to start / room cap |
| `RING_MAX` | 8 | Above this, the table switches from a ring to a wrapped grid |
| `VOTE_TIMEOUT_MS` | 12 000 | An unresolved vote becomes "no" after this |
| `ROOM_TTL_MS` | 3 h | Inactive rooms are deleted |
| `RESULT_SHOW_MS` | 2 600 | How long a result card stays in the middle |
| `CODE_LENGTH` / `CODE_ALPHABET` | 4 / no O, 0, I, 1, L | Room codes (31⁴ ≈ 923k) |
| `NICK_MAX`, `CHAR_NAME_MAX`, `CHAR_DESC_MAX` | 20, 60, 140 | Text limits, counted in graphemes |
| `CREATE_PER_MIN`, `JOINS_PER_MIN` | 6 / IP, 40 / room | Rate limits |
| `UPLOADS_PER_ROUND` | 6 | Pictures one player can add per round |
| `HOST_GRACE_MS` | 45 000 | How long an offline host keeps the role before it moves |
| `UPLOAD_MAX_BYTES` / `LINK_MAX_BYTES` | 400 KB / 1.5 MB | Upload size (already shrunk on the phone) / image-link download size |

## Rules the app enforces (and the ones it doesn't)

- **Deal.** A uniform random derangement, so nobody gets their own pick. Works for any N ≥ 2, including odd N. There's no pairing. If two players typed the same name, neither is handed that name back when that's possible.
- **Votes (guess and veto).** The voters are everyone playing and online except the subject. A vote resolves the moment one side has more than 50% of the voter set. A tie stays open, and votes can be changed until it resolves. Late votes are ignored. The voter set is recomputed on every disconnect, reconnect and leave. After 12 s, an undecided vote resolves as "no".
- **Simultaneous requests.** One vote runs at a time. Others queue FIFO, duplicates are dropped, and each queued request is re-checked before it starts.
- **Veto.** If it passes, the original picker chooses again, or any other online player if the picker has gone. The holder only ever sees "Swapping…".
- **Turns.** The player whose turn it is can **Pass**. The host can **Skip turn** or hand the turn to anyone still playing by tapping their seat. By default a wrong guess by whoever holds the turn passes it on; the host can raise that to up to 9 wrong guesses per turn, or switch it off, at any time. The app sets no question limits, because those are house rules.
- **Giving up.** "I give up" takes two taps. That player's character is revealed to them, they leave the turn order, any open vote on their own guess is cancelled, and they score 0. They still vote on everyone else's guesses. The round ends once everyone has either guessed right or given up, or when the host ends it.
- **Scoring.** Seats show a 1, 2, 3… medal in guessing order. Points are the one house rule the app enforces, so nobody argues about the tally. The host picks a preset, shown to everyone as a "Scoring" chip in the lobby and on the reveal screen. Every preset follows the same rule: any right guess beats giving up (0).
  - **Simple** (default): first right guess 2, any other right guess 1.
  - **Podium**: 5, 4, 3, then 1 for any other right guess. Last place is never on the podium, so small games keep the gap (2 players: 5/1, 3 players: 5/4/1).
  - **Race**: with N players, N, N−1… down to 1 (the skribbl style).

  The preset can only change between rounds, and everyone sees a notice when it does. Past rounds keep the points they scored. The host can also **Reset scores** (two taps) to start a fresh match in the same room. The score log lasts for the life of the room, keyed by player, so reconnecting keeps your score. It's behind the trophy button during play and on the reveal screen. Presets live in `pointsFor()` in `src/shared/game.ts`.

## Decisions to review

1. **Cloudflare Durable Objects** rather than PartyKit or Supabase. PartyKit now runs on the same Durable Objects, so using them directly removes a dependency. Supabase Realtime would need its own authority anyway to hide each player's card.
2. **Late joiners spectate.** They see the table with every character hidden (the server never sends them one before the reveal), so nobody can leave their seat or open a second browser to peek. They join the next round when anyone taps "Play again".
3. **The host keeps the role for `HOST_GRACE_MS` (45 s) while offline,** so a locked phone or a reload doesn't cost them the role. After that, it moves to the first online player; the room's alarm wakes the server at that moment. Leaving or being removed moves it at once. During the grace period, host-only actions (start, end round, skip turn) wait for the host to come back.
4. **An even split also times out to "no" after 12 s.** The brief only specified the timeout for "not everyone voted". Without it, a 2–2 split would hang forever.
5. **Anyone can tap "Play again"** on the reveal screen, so the room never waits on an absent host. Only the host can start from the lobby and end a round, and ending needs two taps.
6. **The host can remove offline players** in the lobby. Otherwise one dead phone blocks the pick phase.
7. **Skipped (optional in the brief):** the "wait, that's wrong" undo after a Yes, and a "Know them?" check at deal time. The in-game veto covers obscure picks.
8. **Rate limiting** for room creation uses per-isolate memory, so it's best effort. If abuse appears, switch to the Workers Rate Limiting binding.
9. **Character data.** Suggestions are merged from several sources, and each row shows which one it came from:
   - **Wikipedia**, called from the browser. `src/client/wiki.ts` reads each result's short description, per language, puts characters and real people first, ranks unclear results (a city, a gene) last, and drops films, series, games, list pages and disambiguation pages.
   - **AniList**, called from the browser with no key. Anime, manga and game characters with official art.
   - **Comic Vine, IGDB**, through `/api/search` on the Worker so their keys stay secret. Each is off until its key is set, results are cached at the edge for a day, and neither has been tested live yet. (TMDB was considered and dropped: it only has actors, not characters.)

   When a specialist source has the same name as a Wikipedia result, its official art replaces Wikipedia's free photo, which for copyrighted characters is often a costume or a shop. Image and link hosts are allowlisted in `src/shared/sources.ts`, and the server drops anything else. The credit line under the suggestions names the sources shown. After choosing a suggestion, the picker can rename it with the pencil on the tag and keep its picture.
10. **Players can add their own picture** by uploading one or pasting an image link. Uploads are shrunk to 384 px JPEG on the phone, which also strips location data. Links are downloaded once by the server, so no phone contacts that site; only public `https` addresses are allowed, and SVG and other non-images are refused. Pictures are stored with the room, served only from the room's own address, and deleted when the next round starts or the room closes. Only the person who added a picture can attach it to a pick.
11. **Naming.** "Unmasked Party" was dropped in favour of the leading candidate, **Backtag**, in `BRAND`. Change one line to rename.

## Privacy

No analytics, trackers, cookies or accounts. Fonts are self-hosted. While picking, the browser calls Wikipedia and AniList, and pictures load from their image hosts (and from Comic Vine or IGDB if those are enabled). Pictures players add are stored with the room only until the next round starts or the room closes, and the server keeps no other data.
