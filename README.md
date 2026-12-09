# Pocket Checker — is that coin claim true?

**Long Tail Hackathon (Superteam Earn × CoinGecko) — Consumer Apps track.**
Solo entry by Whisper. Deadline: Dec 15, 2026, 23:59 UTC.

Track: Consumer Apps

## What it is

Every day, everyday people get pitched crypto tokens by friends, group chats and
influencers: *"SOL is up 10% today!"*, *"BONK does over $100 million in volume a
day!"*, *"this one is a top-10 coin!"*. Most people have no easy way to know if
any of that is true — so they either believe the hype or dismiss everything.

**Pocket Checker** is a friendly, mobile-first web app for non-experts:

1. Pick the coin (one tap for SOL / JUP / BONK / PYTH, or search any coin).
2. Paste the claim you heard — or tap one of the built-in example claims.
3. Get one big, plain-language verdict: **TRUE**, **NOT TRUE**, or
   **CAN'T VERIFY** — plus one sentence with the *real* number.

No jargon, no charts to read, no account, no wallet. If a claim is too vague to
check ("huge volume!"), the app says so and explains why an uncheckable claim is
itself a red flag. Numbers are never invented: if the data isn't there, the
verdict is CAN'T VERIFY.

## How to run

No build step, no dependencies. Any static host works:

```bash
cd consumer-app
python3 -m http.server 8000
# open http://localhost:8000
```

Or just open `index.html` in a browser. The app is plain HTML/CSS/JS:
`index.html`, `style.css`, `app.js`, `verdict.js` (pure verdict logic),
`solana.js` (Solana mainnet onchain supply check), `sample-data.js`
(labelled offline fallback snapshot), `screenshots/` (README screenshots —
fresh shots owed, see above).

## How CoinGecko API is used

All data comes from the **free public CoinGecko API** (`https://api.coingecko.com/api/v3`),
no API key, fetched live in the browser at the moment the user taps "Check":

| Endpoint | Used for |
|---|---|
| `GET /coins/markets?vs_currency=usd&ids=<id>&price_change_percentage=24h,7d,30d` | Current price, market cap, market-cap rank, 24h volume, and 24h/7d/30d price changes for the selected coin — everything a verdict is computed from. |
| `GET /search?query=<name>` | Resolving a typed coin name to a CoinGecko coin id. |

Details:

- Results are cached in-memory for 60 seconds to stay polite to the free tier.
- HTTP 429 (rate limit) triggers an automatic backoff-and-retry (up to 2 times).
- If live data still can't be reached, the app falls back to a **clearly
  labelled cached snapshot** (`sample-data.js`, real data captured
  2026-12-03T23:55:53Z) with an on-screen banner saying the numbers are a saved
  snapshot and out of date. If there is no snapshot for the coin, the app says
  CAN'T VERIFY instead of guessing.
- Claim parsing and verdict logic live in `verdict.js` — pure functions, shared
  between the browser and the test suite. Supported claim shapes: price change
  % (today / this week / this month), "Nx" multiples with a period, market-cap
  rank ("top 10"), daily volume with a number, market-cap value, and price
  levels ("over $100"). A "% up/down" claim counts as TRUE when the direction is
  right and the real move is at least ¾ of the claimed size (people round; hype
  inflates).

## How Solana is used

This is not only market data *about* Solana tokens: every verdict card for SOL, JUP, BONK or PYTH reads the
token's supply **live from Solana mainnet itself**, via the public Solana
JSON-RPC endpoint `https://api.mainnet-beta.solana.com` (POST, from the
visitor's browser, no key, no wallet connection, no signing — read-only
onchain data).

| Coin | Solana method | Mint |
|---|---|---|
| SOL (`solana`) | `getSupply` (native; total + circulating lamports → SOL) | — native asset, no mint (wrapped SOL is deliberately not used) |
| JUP (`jupiter-exchange-solana`) | `getTokenSupply` | `JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN` |
| BONK (`bonk`) | `getTokenSupply` | `DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263` |
| PYTH (`pyth-network`) | `getTokenSupply` | `HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3` |

- The figure is shown with the **RPC context slot** it was read at, so anyone
  can re-check it against the chain.
- The onchain check covers the four Solana presets above. For any other coin
  the app says so plainly and shows no onchain figure — it never guesses a mint.
- If Solana RPC is unreachable or rate-limited (the public endpoint is
  shared and can throttle), the app says the onchain check is unavailable
  and the CoinGecko figures/verdict still stand. No supply number is ever
  invented or silently cached (responses are reused for at most 60 seconds).
- The logic lives in `solana.js` (shared by the page and the Node tests);
  its parsing/formatting is covered by `test/solana.test.js` with mocked
  RPC payloads.

## Screenshots

![Pocket Checker home](screenshots/consumer-1-home.png)

![Pocket Checker verdict](screenshots/consumer-2-verdict.png)

_Screenshots from the Dec 4 build — they predate the onchain-supply line added Dec 7, so fresh screenshots showing it are still owed before submission._

## Tests

```bash
node --test test/verdict.test.js
node --test test/solana.test.js   # 14 Solana onchain tests, mocked RPC payloads
```
(Use the explicit file path — `node --test test/` misbehaves on some Node installs.)

16 tests covering every claim type, the true/not-true/can't-verify paths,
missing-data behaviour (never fabricates), and the plain-language money/price
formatters. Fixtures are real CoinGecko values captured live on 2026-12-03.

## Demo outline (≤ 3-minute video)

1. **Hook (0:00–0:20)** — "A friend sent me this message: 'SOL is up 10% today,
   put money in now.' Is it true? I built an app that answers that in five
   seconds, in plain English."
2. **The check (0:20–1:10)** — Open Pocket Checker on a phone. Tap the example
   claim *"SOL is up 10% today!"* → big red **NOT TRUE** — "Solana is actually
   down ~2% today." Show the real numbers card.
3. **A true one (1:10–1:40)** — Tap *"SOL is a top 10 coin"* → **TRUE**, ranked
   #7. The app isn't anti-crypto; it's anti-lies.
4. **The vague one (1:40–2:15)** — Tap *"BONK has huge volume!"* → **CAN'T
   VERIFY**, with the explanation: a claim nobody can check is a claim to walk
   away from. Then check the numbered version (*"over $100M a day"*) → NOT TRUE.
5. **Any coin (2:15–2:40)** — Search a random coin live, paste a claim from a
   real group chat, check it.
6. **Close (2:40–3:00)** — "Pocket Checker doesn't tell you what to buy. It
   tells you whether what you were told is true. Data: CoinGecko, live."

## Honest limits

- Verdicts are only as current as CoinGecko's free tier (prices refresh on
  their schedule, not tick-by-tick).
- The claim parser understands common hype phrasings, not every possible
  sentence; anything it can't parse gets an honest CAN'T VERIFY.
- CoinGecko's free tier is rate-limited; heavy traffic may hit the snapshot
  fallback. A (free) CoinGecko demo key could be added later via the
  `x-cg-demo-api-key` header without changing the logic.

## Attribution

Market data provided by CoinGecko API — https://www.coingecko.com
