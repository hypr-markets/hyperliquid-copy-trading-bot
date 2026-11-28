# Hypr Copy Trader

A free desktop app for Mac, Windows and Linux that follows another Hyperliquid wallet or vault and mirrors its perp
positions in your account, scaled to your size. Made by [Hypr Markets](https://app.hypr.markets/tools).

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
| Mac     | [Hypr-Copy-Trader-mac.dmg](https://github.com/hypr-markets/hypr-copy-trader/releases/latest/download/Hypr-Copy-Trader-mac.dmg) |
| Windows | [Hypr-Copy-Trader-windows-setup.exe](https://github.com/hypr-markets/hypr-copy-trader/releases/latest/download/Hypr-Copy-Trader-windows-setup.exe) |
| Linux   | [Hypr-Copy-Trader-linux.AppImage](https://github.com/hypr-markets/hypr-copy-trader/releases/latest/download/Hypr-Copy-Trader-linux.AppImage) |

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

## Fees

The app is free. Every live order includes the Hypr Markets builder fee of **0.05%** of the order value, paid to
builder address `0xeA6Ffd17204a06133a91482B15A185CfAD5E743a`. You approve this fee once when you connect; it is shown
on every screen and added on top of Hyperliquid's own trading fees. Practice mode charges nothing real.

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

## License

MIT
