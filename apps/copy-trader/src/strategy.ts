import { MIN_ORDER_USD, stateOf, usd, type AccountSnapshot, type MarketData, type OrderIntent, type Strategy, type StrategyContext, type StrategyStatus } from "@hypr/core";

export interface CopyConfig {
  /** Wallet or vault address to follow. */
  leader: string;
  /** "equity": my allocation / leader equity. "multiplier": a fixed multiple of the leader's size. */
  sizing: "equity" | "multiplier";
  /** USDC this copy uses. In equity mode it sets the ratio; in both modes it caps notional with maxLeverage. */
  allocation: number;
  /** Multiplier mode only. */
  multiplier: number;
  /** Total copied notional stays at or below allocation × maxLeverage; also the highest leverage set per coin. */
  maxLeverage: number;
  /** "all" or a comma-separated allow list ("BTC, ETH"). */
  coins: string;
  /** Comma-separated coins never copied. */
  exclude: string;
  /** Copy the positions the leader already holds at Start. Off: only changes after Start are copied. */
  copyExisting: boolean;
  /** Differences worth less than this are ignored (Hyperliquid's minimum order is $10). */
  minTradeUsd: number;
  /** Market order slippage limit in percent. */
  slippagePct: number;
}

export interface CoinRow {
  coin: string;
  leader: number;
  target: number;
  mine: number;
  status: string;
}

interface CopyState {
  started: boolean;
  /** Leader sizes at Start that are not copied (baseline mode). Cleared when the leader goes flat or flips. */
  baseline: Record<string, number>;
  /** Leader sizes seen on the last sync, to scale the baseline down when the leader reduces. */
  prevLeader: Record<string, number>;
  /** The bot's own net position per coin (signed, in coins). Only this part is ever traded. */
  mine: Record<string, number>;
  /** The account position the bot expects per coin after its last trades, to notice outside changes. */
  expect: Record<string, number>;
  leverageSet: string[];
  leaderEquity: number;
  ratio: number;
  /** 1, or less when the leverage cap scaled every target down. */
  scale: number;
  leaderPositions: number;
  copiedNotional: number;
  lastSync: number;
  skip: string | null;
  capLogged?: boolean;
  rows: CoinRow[];
}

const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;
const EPS = 1e-9;

export function isAddress(a: string): boolean {
  return ADDRESS_RE.test((a ?? "").trim());
}

export function shortAddress(a: string): string {
  const t = (a ?? "").trim();
  return t.length > 10 ? `${t.slice(0, 5)}…${t.slice(-4)}` : t;
}

/** Parses a comma or space separated coin list. Returns null for "all" (or empty, when `emptyIsAll`). */
export function parseCoinList(text: string, market: MarketData, emptyIsAll: boolean): { coins: string[] | null; unknown: string[] } {
  const t = (text ?? "").trim();
  if (/^all$/i.test(t) || (emptyIsAll && t === "")) return { coins: null, unknown: [] };
  const coins: string[] = [];
  const unknown: string[] = [];
  for (const name of t.split(/[,;\s]+/).filter(Boolean)) {
    const m = market.perp(name);
    if (m) coins.push(m.coin);
    else unknown.push(name.toUpperCase());
  }
  return { coins, unknown };
}

/** The copy ratio before the leverage cap: allocation / leader equity, or the fixed multiplier. */
export function copyRatio(c: Pick<CopyConfig, "sizing" | "allocation" | "multiplier">, leaderEquity: number): number {
  if (c.sizing === "multiplier") return c.multiplier;
  return leaderEquity > 0 ? c.allocation / leaderEquity : 0;
}

/** Rounds to the market's size decimals (nearest, for bookkeeping). */
function snap(n: number, decimals: number): number {
  const f = 10 ** decimals;
  const r = Math.round(n * f) / f;
  return Math.abs(r) < EPS ? 0 : r;
}

export async function validateCopy(c: CopyConfig, market: MarketData): Promise<string[]> {
  const p: string[] = [];
  if (!isAddress(c.leader)) p.push("Enter the leader's address: 0x followed by 40 letters and numbers (a wallet or a vault).");
  if (!(c.allocation > 0)) p.push("Enter how much USDC to put into copying.");
  if (c.sizing === "multiplier" && !(c.multiplier > 0)) p.push("The multiplier must be above 0.");
  if (!(c.maxLeverage >= 1 && c.maxLeverage <= 50)) p.push("Max leverage must be between 1 and 50.");
  if (!(c.minTradeUsd >= MIN_ORDER_USD)) p.push(`The minimum trade must be at least $${MIN_ORDER_USD}, Hyperliquid's smallest order.`);
  if (!(c.slippagePct > 0 && c.slippagePct <= 10)) p.push("Slippage must be between 0.1% and 10%.");
  if (c.allocation > 0 && c.maxLeverage >= 1 && c.allocation * c.maxLeverage < c.minTradeUsd) {
    p.push(`Allocation × max leverage is $${(c.allocation * c.maxLeverage).toFixed(2)}, below your $${c.minTradeUsd} minimum trade. Nothing could be copied.`);
  }
  const allow = parseCoinList(c.coins, market, true);
  const excl = parseCoinList(c.exclude, market, false);
  if (allow.unknown.length) p.push(`Not a Hyperliquid perp market: ${allow.unknown.join(", ")}. Use "all" or names like BTC, ETH.`);
  if (excl.unknown.length) p.push(`Not a Hyperliquid perp market (exclude list): ${excl.unknown.join(", ")}.`);
  if (allow.coins && allow.coins.length === 0) p.push('List at least one coin to copy, or write "all".');
  return p;
}

export class CopyStrategy implements Strategy<CopyConfig> {
  private st(ctx: StrategyContext) {
    return stateOf<CopyState>(ctx, () => ({
      started: false,
      baseline: {},
      prevLeader: {},
      mine: {},
      expect: {},
      leverageSet: [],
      leaderEquity: 0,
      ratio: 0,
      scale: 1,
      leaderPositions: 0,
      copiedNotional: 0,
      lastSync: 0,
      skip: null,
      rows: [],
    }));
  }

  /** Leader perp sizes on markets this app can trade. */
  private leaderSizes(ctx: StrategyContext, leader: AccountSnapshot) {
    const sizes: Record<string, number> = {};
    const lev: Record<string, number> = {};
    const unlisted: Record<string, number> = {};
    for (const p of leader.positions) {
      const m = ctx.market.get(p.coin);
      if (!m || m.kind !== "perp") {
        unlisted[p.coin] = p.size;
        continue;
      }
      sizes[p.coin] = p.size;
      lev[p.coin] = p.leverage;
    }
    return { sizes, lev, unlisted };
  }

  async start(ctx: StrategyContext, c: CopyConfig): Promise<void> {
    const s = this.st(ctx);
    const leaderAddr = c.leader.trim().toLowerCase();
    if (ctx.ex.user && ctx.ex.user.toLowerCase() === leaderAddr) throw new Error("That is your own address. Enter the wallet or vault you want to follow.");
    let leader: AccountSnapshot;
    try {
      leader = await ctx.market.traderAccount(leaderAddr as `0x${string}`);
    } catch (e) {
      throw new Error(`Could not read the leader's account: ${(e as Error).message}`);
    }
    const { sizes } = this.leaderSizes(ctx, leader);
    s.baseline = c.copyExisting ? {} : { ...sizes };
    s.prevLeader = { ...sizes };
    s.leaderEquity = leader.equity;
    s.ratio = copyRatio(c, leader.equity);
    s.leaderPositions = leader.positions.length;
    s.started = true;
    const held = Object.keys(sizes).length;
    ctx.log(
      c.copyExisting
        ? `Following ${shortAddress(c.leader)}: copying their ${held} open position${held === 1 ? "" : "s"} now, then every change.`
        : `Following ${shortAddress(c.leader)}: their ${held} open position${held === 1 ? "" : "s"} at start ${held === 1 ? "is" : "are"} not copied; changes from now on are.`,
    );
    if (!(leader.equity > 0)) ctx.log("The leader's account shows no equity right now. Copying waits until it does.", "warn");
  }

  private skipTick(ctx: StrategyContext, s: CopyState, reason: string) {
    if (s.skip !== reason) ctx.log(reason, "warn");
    s.skip = reason;
  }

  async tick(ctx: StrategyContext, c: CopyConfig): Promise<void> {
    const s = this.st(ctx);
    if (!s.started) return;
    const leaderAddr = c.leader.trim().toLowerCase() as `0x${string}`;

    // 1. Read the leader. Never flatten on a bad read: skip and try again.
    let leader: AccountSnapshot;
    try {
      leader = await ctx.market.traderAccount(leaderAddr);
    } catch (e) {
      return this.skipTick(ctx, s, `Could not read the leader's account (${(e as Error).message}). Skipping this sync; your positions stay as they are.`);
    }
    if (!(leader.equity > 0)) return this.skipTick(ctx, s, "The leader's account shows no equity. Skipping this sync; your positions stay as they are.");
    if (s.skip) ctx.log("Reading the leader's account again. Copying continues.");
    s.skip = null;

    const [own, mids] = await Promise.all([ctx.ex.account(), ctx.market.mids()]);
    const { sizes: leaderSize, lev: leaderLev, unlisted } = this.leaderSizes(ctx, leader);
    s.leaderEquity = leader.equity;
    s.leaderPositions = leader.positions.length;
    s.ratio = copyRatio(c, leader.equity);

    // 2. Baseline (positions the leader held at Start): cleared when the leader goes flat or flips, scaled down
    //    pro rata when the leader reduces, unchanged when the leader adds (only the addition is copied).
    for (const coin of Object.keys(s.baseline)) {
      const L = leaderSize[coin] ?? 0;
      const b = s.baseline[coin]!;
      const P = s.prevLeader[coin] ?? b;
      if (L === 0 || Math.sign(L) !== Math.sign(b) || P === 0) {
        delete s.baseline[coin];
        continue;
      }
      if (Math.abs(L) < Math.abs(P)) s.baseline[coin] = b * (L / P);
    }
    s.prevLeader = { ...leaderSize };

    // 3. Targets for the coins the leader trades and the coins the bot holds.
    const allow = parseCoinList(c.coins, ctx.market, true).coins;
    const exclude = new Set(parseCoinList(c.exclude, ctx.market, false).coins ?? []);
    const allowed = (coin: string) => (!allow || allow.includes(coin)) && !exclude.has(coin);
    const coins = [...new Set([...Object.keys(leaderSize), ...Object.keys(s.mine).filter((k) => s.mine[k] !== 0)])].filter((k) => ctx.market.get(k)?.kind === "perp");
    const raw: Record<string, number> = {};
    for (const coin of coins) raw[coin] = allowed(coin) ? ((leaderSize[coin] ?? 0) - (s.baseline[coin] ?? 0)) * s.ratio : 0;
    const total = coins.reduce((a, k) => a + Math.abs(raw[k]!) * (mids[k] ?? 0), 0);
    const cap = c.allocation * c.maxLeverage;
    s.scale = total > cap && total > 0 ? cap / total : 1;
    if (s.scale < 1 && !s.capLogged) ctx.log(`Targets add up to ${usd(total, 0)}, above your ${usd(cap, 0)} cap (allocation × max leverage). Scaling every position down to fit.`, "warn");
    s.capLogged = s.scale < 1;

    // 4. Work out each coin's trade.
    const rows: CoinRow[] = [];
    const intents: { intent: OrderIntent; coin: string; actual: number; have: number; shrinking: boolean }[] = [];
    for (const coin of coins) {
      const m = ctx.market.require(coin);
      const d = m.szDecimals;
      const mid = mids[coin] ?? 0;
      const actual = own.positions.find((p) => p.coin === coin)?.size ?? 0;
      let have = s.mine[coin] ?? 0;
      have = this.reconcile(ctx, s, coin, have, actual, d);
      const want = snap(raw[coin]! * s.scale, d);
      const leader = leaderSize[coin] ?? 0;
      const row: CoinRow = { coin, leader, target: want, mine: have, status: "In sync" };
      rows.push(row);
      if (!allowed(coin) && have === 0) {
        row.status = "Not copied (coin filter)";
        continue;
      }
      if (!mid) {
        row.status = "No price right now";
        continue;
      }
      const diff = want - have;
      const size = ctx.market.roundSize(coin, Math.abs(diff));
      if (size === 0) {
        if (want === 0 && have === 0) row.status = leader !== 0 && s.baseline[coin] != null ? "Held before start (not copied)" : "Flat";
        continue;
      }
      const closingAll = want === 0;
      if (!closingAll && size * mid < c.minTradeUsd) {
        row.status = have === 0 ? `Too small to copy (under ${usd(c.minTradeUsd, 0)})` : "In sync (difference under the minimum trade)";
        continue;
      }
      const shrinking = have !== 0 && Math.sign(diff) === -Math.sign(have) && Math.abs(diff) <= Math.abs(have) + EPS;
      // reduceOnly only when the order also shrinks the account position (a manual position can sit on the other side).
      const reduceOnly = shrinking && actual !== 0 && Math.sign(diff) === -Math.sign(actual) && size <= Math.abs(actual) + EPS;
      if (!shrinking && !s.leverageSet.includes(coin)) await this.setLeverage(ctx, s, c, coin, leaderLev[coin], actual);
      const what = closingAll ? "leader closed" : shrinking ? "leader reduced" : have === 0 ? "leader opened" : "leader added";
      intents.push({
        coin,
        actual,
        have,
        shrinking,
        intent: { coin, side: diff > 0 ? "buy" : "sell", size, type: "market", slippage: c.slippagePct / 100, reduceOnly, tag: `copy: ${what}` },
      });
    }
    for (const [coin, size] of Object.entries(unlisted)) rows.push({ coin, leader: size, target: 0, mine: 0, status: "Not copied (market not supported)" });

    // 5. Trade the differences, reductions first so they free margin.
    intents.sort((a, b) => Number(b.shrinking) - Number(a.shrinking));
    if (intents.length) {
      const res = await ctx.ex.placeOrders(intents.map((x) => x.intent));
      res.forEach((r, i) => {
        const x = intents[i]!;
        const row = rows.find((rw) => rw.coin === x.coin)!;
        const d = ctx.market.require(x.coin).szDecimals;
        if (r.status === "filled") {
          const signed = r.intent.side === "buy" ? r.filledSize : -r.filledSize;
          s.mine[x.coin] = snap(x.have + signed, d);
          s.expect[x.coin] = snap(x.actual + signed, d);
          row.mine = s.mine[x.coin]!;
          row.status = `${r.intent.side === "buy" ? "Bought" : "Sold"} ${r.filledSize}`;
        } else if (r.status === "rejected") {
          row.status = `Order rejected: ${r.error}`;
        } else {
          row.status = "Order placed";
        }
      });
    }
    for (const k of Object.keys(s.mine)) {
      if (s.mine[k] === 0) {
        delete s.mine[k];
        delete s.expect[k];
      }
    }
    s.copiedNotional = Object.entries(s.mine).reduce((a, [k, v]) => a + Math.abs(v) * (mids[k] ?? 0), 0);
    s.rows = rows.sort((a, b) => Math.abs(b.leader) * (mids[b.coin] ?? 0) - Math.abs(a.leader) * (mids[a.coin] ?? 0) || a.coin.localeCompare(b.coin));
    s.lastSync = ctx.now();
  }

  /**
   * Notices changes made outside the bot (you trading the same coin, a liquidation, a stop order). The change is
   * counted against your own part first and only then against the bot's part; a position closed completely clears
   * the bot's part.
   */
  private reconcile(ctx: StrategyContext, s: CopyState, coin: string, have: number, actual: number, d: number): number {
    if (have === 0) return 0;
    const expected = s.expect[coin] ?? actual;
    const delta = actual - expected;
    let next = have;
    if (Math.abs(delta) > EPS) {
      if (actual === 0) next = 0;
      else {
        let manual = expected - have;
        let rest = delta;
        if (manual !== 0 && Math.sign(rest) === -Math.sign(manual)) {
          const take = Math.min(Math.abs(rest), Math.abs(manual)) * Math.sign(rest);
          manual += take;
          rest -= take;
        }
        if (Math.abs(rest) > EPS && Math.sign(rest) === -Math.sign(next)) next += Math.min(Math.abs(rest), Math.abs(next)) * Math.sign(rest);
      }
      next = snap(next, d);
      if (next !== have) ctx.log(`Your ${ctx.market.require(coin).label} position changed outside the bot. The bot now counts ${Math.abs(next)} as its part (was ${Math.abs(have)}).`, "warn");
    }
    s.expect[coin] = actual;
    s.mine[coin] = next;
    return next;
  }

  private async setLeverage(ctx: StrategyContext, s: CopyState, c: CopyConfig, coin: string, leaderLeverage: number | undefined, actual: number) {
    s.leverageSet.push(coin);
    const m = ctx.market.require(coin);
    if (actual !== 0) {
      ctx.log(`You already hold ${m.label}, so the bot keeps the leverage you set there.`);
      return;
    }
    const lev = Math.max(1, Math.floor(Math.min(leaderLeverage && leaderLeverage > 0 ? leaderLeverage : c.maxLeverage, c.maxLeverage, m.maxLeverage ?? c.maxLeverage)));
    try {
      await ctx.ex.setLeverage(coin, lev, !m.onlyIsolated);
    } catch (e) {
      ctx.log(`Could not set ${lev}× leverage on ${m.label}: ${(e as Error).message}`, "warn");
    }
  }

  status(ctx: StrategyContext, c: CopyConfig): StrategyStatus {
    const s = this.st(ctx);
    const ratio = Number((s.ratio || 0).toPrecision(3));
    const mode = c.sizing === "equity" ? "equity ratio" : "multiplier";
    const who = isAddress(c.leader) ? shortAddress(c.leader) : "";
    const fmt = (coin: string, n: number) => {
      if (!n) return "-";
      const d = ctx.market.get(coin)?.szDecimals ?? 4;
      return `${n > 0 ? "Long" : "Short"} ${Number(Math.abs(n).toFixed(d))}`;
    };
    const headline = !who
      ? "Enter the wallet or vault address you want to copy."
      : s.started
        ? `Copying ${who} at ${ratio}× (${mode})${s.scale < 1 ? `, scaled to ${(s.scale * 100).toFixed(0)}% by your leverage cap` : ""}`
        : `Will copy ${who} when you press Start.`;
    const notes: string[] = [];
    if (s.skip) notes.push(s.skip);
    notes.push("The bot only trades its own part of each coin. Positions you open yourself stay as they are; Mine shows only the bot's part.");
    if (!c.copyExisting) notes.push("Positions the leader already held when you pressed Start are not copied. What they add after Start is.");
    return {
      headline,
      metrics: [
        { label: "Leader equity", value: s.leaderEquity ? usd(s.leaderEquity, s.leaderEquity >= 10_000 ? 0 : 2) : "-" },
        { label: "Ratio", value: s.started ? `${ratio}×` : "-", hint: c.sizing === "equity" ? "Your allocation ÷ leader equity" : "Fixed multiplier", tone: s.scale < 1 ? "warn" : "neutral" },
        { label: "Leader positions", value: s.started ? String(s.leaderPositions) : "-" },
        { label: "My copied notional", value: usd(s.copiedNotional), hint: `Cap ${usd(c.allocation * c.maxLeverage, 0)}` },
        { label: "Last sync", value: s.lastSync ? new Date(s.lastSync).toLocaleTimeString("en-GB") : "-", tone: s.skip ? "warn" : "neutral" },
      ],
      tables: [
        {
          title: "Positions",
          columns: ["Coin", "Leader", "Target", "Mine", "Status"],
          rows: s.rows.map((r) => [ctx.market.get(r.coin)?.label ?? r.coin, fmt(r.coin, r.leader), fmt(r.coin, r.target), fmt(r.coin, r.mine), r.status]),
          empty: s.started ? "The leader has no open perp positions right now." : "The leader's positions show here after you start.",
        },
      ],
      notes,
    };
  }
}
