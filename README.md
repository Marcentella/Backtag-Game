<p align="center">
  <img src="images/banner.png" alt="Five pixel-art players with name tags above them: Darth Vader, Pikachu, a question mark, Frida Kahlo and Zorro">
</p>

<p align="center">
  <b>Everyone can see who you are, except you.</b><br>
  A party game for 2 to 12 people, with one phone each. Nothing to install, no sign-up.
</p>

<p align="center">
  <a href="https://backtag.zaindotea.workers.dev"><b>▶ Play Backtag now</b></a>
</p>

<p align="center">
  <a href="#how-a-round-goes">How to play</a> ·
  <a href="#leave-your-phone-on-the-table">Hide</a> ·
  <a href="#make-your-player">Players</a> ·
  <a href="#run-it">Run it</a> ·
  <a href="#put-it-online">Put it online</a>
</p>

## How a round goes

![Four phone screens: locking in Zorro as a pick, the table with everyone's character, a vote on Ana's guess, and the final reveal with points](images/round.png)

1. **Pick someone**, real or fictional. Another player will get them, never you.
2. **Ask the table** yes-or-no questions out loud until you work out who you are.
3. **Say your guess** and tap "I've got it". Everyone else votes on whether you were right.
4. **See who was who**, collect your points and play again.

Backtag deals the characters and keeps track of turns, votes and points. The rest is up to your group: how many questions, how strict the answers, how much bluffing.

## Leave your phone on the table

Tap **Hide** and every character on your screen turns into a question mark. It stays that way, even after a reload, until you tap **Show**.

<p align="center">
  <img src="images/hide.png" width="620" alt="The same table before and after tapping Hide: every name becomes a question mark">
</p>

**No peeking, either.** Your own character is never sent to your phone until you guess it, give up or the round ends. People who are only watching get no characters at all before the reveal, so leaving your seat or joining from a second phone shows nothing.

## Make your player

Four shapes, 13 colours, 36 faces and 14 extras you can stack however you like. That's over 30 million players, all drawn in pixels by the game itself.

![The 14 extras, from halo and horns to moustache and blush](images/cosmetics.png)

## Good to know

- **Join with a QR code**, a link or a 4-letter code.
- **Search for a character** and it finds a picture, or add your own photo.
- **Raise your hand** when you think you know. It might be a bluff.
- **Don't know someone's character?** Vote to swap it.
- **Three ways to score**, chosen by the host.
- **Private notes** for keeping track of your questions.
- **English and Spanish.**
- **No ads, trackers or accounts.** A room and its pictures delete themselves after 3 hours without activity.

## Run it

You need [Node.js](https://nodejs.org).

```bash
git clone https://github.com/Marcentella/Backtag-Game
cd Backtag-Game
npm install
npm run dev
```

Open http://localhost:5173. Phones on the same Wi-Fi can join through your computer's local address.

It works without any keys. Two optional services add more characters to the search:

| Service | Adds | Keys |
|---|---|---|
| Comic Vine | Comic book characters | `COMICVINE_KEY` |
| IGDB | Video game characters | `IGDB_CLIENT_ID`, `IGDB_CLIENT_SECRET` |

Copy `.dev.vars.example` to `.dev.vars` and fill in the ones you have. Git ignores that file, so your keys stay on your computer.

## Put it online

It runs on Cloudflare's free plan.

```bash
npx wrangler login
npm run deploy
```

To use the optional keys there too, add each one with `npx wrangler secret put NAME`.

<details>
<summary><b>Tests and code</b></summary>

```bash
npm test             # game rules, search and pixel art
npm run typecheck
npm run e2e          # plays a round with real connections; needs npm run dev running
```

| Folder | What's inside |
|---|---|
| `src/shared` | The rules of the game, with no network or screen code |
| `src/worker` | The server: one Cloudflare Durable Object per room |
| `src/client` | The app, in React |

Architecture, exact rules, limits and the reasons behind them are in [How Backtag works](docs/how-it-works.md).

</details>
