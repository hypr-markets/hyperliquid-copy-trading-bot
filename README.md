<!-- hypr:header -->
<p align="center">
  <a href="https://hypr.markets?utm_source=github&utm_medium=copy-trader&utm_campaign=readme&utm_content=logo"><img src="docs/hypr-markets-logo.png" alt="Hypr Markets" width="72" height="72"></a>
</p>

<h1 align="center">Hyperliquid Copy Trading Bot</h1>

<p align="center"><b>Copy any Hyperliquid wallet or vault automatically.</b><br>Free and open source, for Mac, Windows and Linux. Made by <a href="https://hypr.markets?utm_source=github&utm_medium=copy-trader&utm_campaign=readme&utm_content=byline">Hypr Markets</a>.</p>

<p align="center">
  <a href="https://github.com/hypr-markets/hyperliquid-copy-trading-bot/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/hypr-markets/hyperliquid-copy-trading-bot?label=release&color=9ABFBB"></a>
  <a href="https://github.com/hypr-markets/hyperliquid-copy-trading-bot/releases"><img alt="Downloads" src="https://img.shields.io/github/downloads/hypr-markets/hyperliquid-copy-trading-bot/total?color=8FB3D4"></a>
  <img alt="Platforms" src="https://img.shields.io/badge/platform-macOS%20%7C%20Windows%20%7C%20Linux-30343C">
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-30343C"></a>
</p>

<p align="center">
  <a href="https://github.com/hypr-markets/hyperliquid-copy-trading-bot/releases/latest/download/Hypr-Copy-Trader-mac.dmg"><b>Download for Mac</b></a> &nbsp;·&nbsp;
  <a href="https://github.com/hypr-markets/hyperliquid-copy-trading-bot/releases/latest/download/Hypr-Copy-Trader-windows-setup.exe"><b>Download for Windows</b></a> &nbsp;·&nbsp;
  <a href="https://github.com/hypr-markets/hyperliquid-copy-trading-bot/releases/latest/download/Hypr-Copy-Trader-linux.AppImage">Linux</a> &nbsp;·&nbsp;
  <a href="https://app.hypr.markets/tools/hyperliquid-copy-trading-bot?utm_source=github&utm_medium=copy-trader&utm_campaign=readme&utm_content=title">Website</a>
</p>

<p align="center"><img src="docs/screenshot-dashboard.png" alt="Hyperliquid Copy Trading Bot dashboard running in practice mode" width="900"></p>
<!-- /hypr:header -->




## What it does

- **Follows a leader.** Paste any Hyperliquid wallet or vault address. Account positions on Hyperliquid are public, so
  the leader does not need to sign up or know about you.
- **Keeps your positions in step.** Every 3 seconds it reads the leader's open perp positions, works out what you should
  hold, and trades the difference at market. Because it compares positions rather than replaying single trades, a
  missed update is fixed on the next sync.
- **Sizes it for you.** Copy in proportion (your allocation ÷ the leader's equity: $1,000 against a $100,000 leader
  copies 1% of each position) or at a fixed multiple of the leader's size.
- **Caps your leverage.** Your copied positions together stay under allocation × max leverage; if the leader goes
  bigger, every position is scaled down to fit. Leverage per coin is the leader's, up to your cap.
- **Leaves your own trades alone.** The app keeps track of its own part of each coin and only ever trades that part.
  A position you opened yourself on the same coin is not touched.
- **Starts from now, if you want.** By default, positions the leader already holds when you press Start are not copied;
  only what they open or add afterwards is. Turn on "Copy positions the leader already has when I start" to join their
  open positions straight away.
- **Filters coins.** Copy all perps or only a list (BTC, ETH, SOL), and name coins to never copy.
- **Ignores tiny changes.** Differences worth less than your minimum trade (default $12; Hyperliquid's smallest order is
  $10) are skipped, so small swings in the leader's equity do not cause a stream of small orders.
- **Waits on bad reads.** If the leader's account cannot be read or shows no equity, the sync is skipped and your
  positions stay as they are.

Spot balances are not copied. Markets outside Hyperliquid's main perp list are shown but not copied.

## Download

| System  | File |
| ------- | ---- |
| Mac     | [Hypr-Copy-Trader-mac.dmg](https://github.com/hypr-markets/hyperliquid-copy-trading-bot/releases/latest/download/Hypr-Copy-Trader-mac.dmg) |
| Windows | [Hypr-Copy-Trader-windows-setup.exe](https://github.com/hypr-markets/hyperliquid-copy-trading-bot/releases/latest/download/Hypr-Copy-Trader-windows-setup.exe) |
| Linux   | [Hypr-Copy-Trader-linux.AppImage](https://github.com/hypr-markets/hyperliquid-copy-trading-bot/releases/latest/download/Hypr-Copy-Trader-linux.AppImage) |

The builds are not code-signed yet. On Windows, if SmartScreen warns you, choose **More info**, then **Run anyway**.
On a Mac, open the app once, choose **Done** when macOS says it cannot verify it, then go to **System Settings >
Privacy & Security** and choose **Open Anyway**.

## Connecting your account

The app never asks for your wallet's private key or seed phrase.

1. The app makes a new trading key on your computer and stores it encrypted there.
2. You approve that key on [app.hypr.markets/tools/connect](https://app.hypr.markets/tools/connect) with your own wallet.
   Hyperliquid lets an approved trading key place and cancel orders only: **it cannot withdraw or transfer your funds.**
3. You can remove the key at any time on [app.hyperliquid.xyz/API](https://app.hyperliquid.xyz/API), or choose
   **Forget this key** in the app.

## Practice mode

Practice mode uses live Hyperliquid prices and the leader's real positions with pretend money ($10,000 to start), and
counts the same fees the live app pays. Nothing is signed or sent. Try your settings there first.

Practice fills are simple: market orders fill at once at the mid price plus a small slippage. Real fills will differ.

## Safety limits

Besides the leverage cap you can set a loss limit (stop when your equity falls a set amount), a largest single order and
a largest position per market. They are checked in code before any order leaves your computer. Stop ends copying; if
you tick "Close the bot's positions when it stops", the whole position on every coin the bot traded is closed at
market, including any part you opened yourself on those coins.

## Build from source

You need Node.js 22 or newer.

```
npm install
node scripts/build-app.mjs copy-trader
npx electron apps/copy-trader
```

Run the tests with `npx vitest run apps/copy-trader`.

## Risks

- Copying another trader copies their losses too. What they made before says nothing about what comes next.
- The leader can change strategy, raise leverage or stop trading at any time, without telling you.
- Your orders fill seconds after theirs and at other prices (slippage and fees), so your results will differ from theirs.
  Leaders who trade often or in thin markets are harder to follow closely.
- Leveraged positions can be liquidated. Your leverage cap limits the size, not the risk of loss.
- The app has to be running to follow the leader. While it is closed, nothing is copied, including the leader closing a
  position.
- This app is a tool, not advice. Nothing here is a promise of profit.

<!-- hypr:more -->
## Screenshots

<p align="center"><img src="docs/screenshot-welcome.png" alt="Welcome screen: practice mode or connect your Hyperliquid account" width="900"></p>

## More free Hyperliquid tools by Hypr Markets

- [Hyperliquid Grid Bot](https://github.com/hypr-markets/hyperliquid-grid-bot): free grid trading bot for Hyperliquid perps and spot.
- [Hyperliquid Trading Bot](https://github.com/hypr-markets/hyperliquid-trading-bot): EMA cross, RSI, breakout and DCA strategies with stop-loss and take-profit.
- [Hyperliquid Martingale & DCA Bot](https://github.com/hypr-markets/hyperliquid-martingale-dca-bot): safety orders, a take-profit that follows the average, and a stop-loss.
- [Hyperliquid Portfolio Rebalancer](https://github.com/hypr-markets/hyperliquid-portfolio-rebalancer): hold a target crypto mix and rebalance automatically.
- [Hyperliquid Funding Rate Arbitrage Bot](https://github.com/hypr-markets/hyperliquid-funding-rate-arbitrage-bot): delta-neutral spot long + perp short that collects funding.
- [Hyperliquid Telegram & Discord Signal Bot](https://github.com/hypr-markets/hyperliquid-telegram-discord-signal-bot): auto-trade Telegram and Discord signals on Hyperliquid.

All apps, guides and calculators: [hypr.markets](https://hypr.markets?utm_source=github&utm_medium=copy-trader&utm_campaign=readme&utm_content=more) · [Free Hyperliquid tools](https://app.hypr.markets/downloads?utm_source=github&utm_medium=copy-trader&utm_campaign=readme&utm_content=more) · [Hyperliquid calculators](https://app.hypr.markets/tools?utm_source=github&utm_medium=copy-trader&utm_campaign=readme&utm_content=more)
<!-- /hypr:more -->

## License

MIT
