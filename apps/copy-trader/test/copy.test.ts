import { describe, expect, it } from "vitest";
import { BotEngine, PaperExchange, type RiskLimits } from "@hypr/core";
import { fakeMarket, withTraderData } from "../../../packages/core/test/fixtures.ts";
import { copyApp } from "../src/app.ts";
import { validateCopy, type CopyConfig } from "../src/strategy.ts";

const LEADER = "0x1111111111111111111111111111111111111111";
const RISK: RiskLimits = { maxLossUsd: 0, maxOrderUsd: 0, maxPositionUsd: 0, closeOnStop: false };
const base: CopyConfig = { leader: LEADER, sizing: "equity", allocation: 1000, multiplier: 0.1, maxLeverage: 5, coins: "all", exclude: "", copyExisting: true, minTradeUsd: 12, slippagePct: 1 };

type Pos = Record<string, { size: number; lev?: number }>;

/** A leader account in Hyperliquid's raw clearinghouse shape. Mutate it between ticks. */
function leaderAccount(equity: number, positions: Pos) {
  const perp = { marginSummary: { accountValue: String(equity), totalMarginUsed: "0" }, withdrawable: "0", assetPositions: [] as unknown[] };
  const acct = { perp, spot: { balances: [] as unknown[] } };
  setLeader(acct, equity, positions);
  return acct;
}

function setLeader(acct: ReturnType<typeof leaderAccount>, equity: number, positions: Pos) {
  acct.perp.marginSummary.accountValue = String(equity);
  acct.perp.assetPositions = Object.entries(positions).map(([coin, p]) => ({
    position: { coin, szi: String(p.size), entryPx: "1", unrealizedPnl: "0", leverage: { value: p.lev ?? 10 }, liquidationPx: null, marginUsed: "0" },
  }));
}

async function setup(equity: number, positions: Pos, cfg: Partial<CopyConfig> = {}, prep?: (paper: PaperExchange) => Promise<void>) {
  const { info, market } = await fakeMarket();
  const leader = leaderAccount(equity, positions);
  withTraderData(info, { accounts: { [LEADER]: leader } });
  const paper = new PaperExchange(market, 10_000);
  if (prep) await prep(paper);
  const engine = new BotEngine({ app: copyApp, exchange: paper, market });
  await engine.start({ ...base, ...cfg }, RISK);
  const pos = async (coin: string) => (await paper.account()).positions.find((p) => p.coin === coin)?.size ?? 0;
  return { info, market, paper, engine, leader, pos };
}

describe("settings", () => {
  it("checks the address, minimum trade and coin names", async () => {
    const { market } = await fakeMarket();
    expect(await validateCopy(base, market)).toEqual([]);
    expect((await validateCopy({ ...base, leader: "0x123" }, market)).join()).toMatch(/address/);
    expect((await validateCopy({ ...base, minTradeUsd: 5 }, market)).join()).toMatch(/\$10/);
    expect((await validateCopy({ ...base, coins: "BTC, NOPE" }, market)).join()).toMatch(/NOPE/);
    expect(await validateCopy({ ...base, coins: "btc, ETH-PERP", exclude: "eth" }, market)).toEqual([]);
  });

  it("refuses to copy your own address", async () => {
    const { info, market } = await fakeMarket();
    withTraderData(info, { accounts: { [LEADER]: leaderAccount(1000, {}) } });
    const paper = new PaperExchange(market, 10_000);
    const mine = Object.assign(Object.create(paper) as PaperExchange, { user: LEADER });
    const engine = new BotEngine({ app: copyApp, exchange: mine, market });
    await expect(engine.start(base, RISK)).rejects.toThrow(/your own address/);
  });
});

describe("copying on practice money", () => {
  it("copies in proportion to allocation ÷ leader equity", async () => {
    const { engine, leader, pos } = await setup(100_000, { BTC: { size: 1 }, ETH: { size: -10 } });
    await engine.tick();
    // ratio 1,000 / 100,000 = 0.01
    expect(await pos("BTC")).toBeCloseTo(0.01, 8);
    expect(await pos("ETH")).toBeCloseTo(-0.1, 8);
    setLeader(leader, 100_000, { BTC: { size: 2 }, ETH: { size: -10 } });
    await engine.tick();
    expect(await pos("BTC")).toBeCloseTo(0.02, 8);
    const st = engine.status().strategy;
    expect(st.headline).toBe("Copying 0x111…1111 at 0.01× (equity ratio)");
    expect(st.metrics?.find((m) => m.label === "Leader positions")?.value).toBe("2");
    expect(st.tables?.[0]?.rows.length).toBe(2);
  });

  it("copies a fixed multiplier and respects the coin filter", async () => {
    const { engine, pos } = await setup(100_000, { BTC: { size: 0.5 }, ETH: { size: 5 } }, { sizing: "multiplier", multiplier: 0.02, exclude: "ETH" });
    await engine.tick();
    expect(await pos("BTC")).toBeCloseTo(0.01, 8);
    expect(await pos("ETH")).toBe(0);
    expect(engine.status().strategy.tables?.[0]?.rows.find((r) => r[0] === "ETH-PERP")?.[4]).toMatch(/filter/);
  });

  it("does not copy positions the leader held at start, only what changes after", async () => {
    const { engine, leader, pos } = await setup(100_000, { BTC: { size: 1 } }, { copyExisting: false });
    await engine.tick();
    expect(await pos("BTC")).toBe(0);
    setLeader(leader, 100_000, { BTC: { size: 1.5 } }); // adds 0.5 after start
    await engine.tick();
    expect(await pos("BTC")).toBeCloseTo(0.005, 8);
    setLeader(leader, 100_000, { BTC: { size: 0.75 } }); // halves the whole position: the copied part halves too
    await engine.tick();
    expect(await pos("BTC")).toBeCloseTo(0.0025, 8);
    setLeader(leader, 100_000, {}); // flat: baseline cleared, bot closes
    await engine.tick();
    expect(await pos("BTC")).toBe(0);
    setLeader(leader, 100_000, { BTC: { size: 1 } }); // a new position is copied in full
    await engine.tick();
    expect(await pos("BTC")).toBeCloseTo(0.01, 8);
  });

  it("closes its part when the leader closes", async () => {
    const { engine, leader, pos, paper } = await setup(100_000, { BTC: { size: 1 } });
    await engine.tick();
    expect(await pos("BTC")).toBeCloseTo(0.01, 8);
    setLeader(leader, 100_000, {});
    await engine.tick();
    expect(await pos("BTC")).toBe(0);
    const fills = await paper.fills(0);
    expect(fills.at(-1)?.dir).toBe("Close Long");
    expect(engine.status().strategy.metrics?.find((m) => m.label === "My copied notional")?.value).toBe("$0.00");
  });

  it("leaves your own position on the same coin untouched", async () => {
    const manual = async (paper: PaperExchange) => {
      await paper.placeOrders([{ coin: "BTC", side: "buy", size: 0.05, type: "market" }]);
    };
    // Same side: bot adds 0.01 on top of your 0.05, then removes only that.
    const a = await setup(100_000, { BTC: { size: 1 } }, {}, manual);
    await a.engine.tick();
    expect(await a.pos("BTC")).toBeCloseTo(0.06, 8);
    setLeader(a.leader, 100_000, {});
    await a.engine.tick();
    expect(await a.pos("BTC")).toBeCloseTo(0.05, 8);
    await a.engine.tick();
    expect(await a.pos("BTC")).toBeCloseTo(0.05, 8);

    // Other side: the leader is short while you are long. The bot nets its short against yours, then gives it back.
    const b = await setup(100_000, { BTC: { size: -1 } }, {}, manual);
    await b.engine.tick();
    expect(await b.pos("BTC")).toBeCloseTo(0.04, 8);
    await b.engine.tick();
    expect(await b.pos("BTC")).toBeCloseTo(0.04, 8);
    setLeader(b.leader, 100_000, {});
    await b.engine.tick();
    expect(await b.pos("BTC")).toBeCloseTo(0.05, 8);
  });

  it("notices when you close the position yourself and syncs back to the leader", async () => {
    const { engine, paper, pos } = await setup(100_000, { BTC: { size: 1 } });
    await engine.tick();
    expect(await pos("BTC")).toBeCloseTo(0.01, 8);
    await paper.placeOrders([{ coin: "BTC", side: "sell", size: 0.01, type: "market", reduceOnly: true }]);
    await engine.tick();
    // The leader still holds 1 BTC, so the bot buys its part back (it follows the leader, not the old fill).
    expect(await pos("BTC")).toBeCloseTo(0.01, 8);
    expect(engine.recentLogs().some((l) => /changed outside the bot/.test(l.message))).toBe(true);
  });

  it("scales every target down to allocation × max leverage", async () => {
    // Leader: $10,000 equity holding $100,000 of BTC (10×). Ratio 0.1 would mean 0.1 BTC = $10,000.
    const { engine, pos, paper } = await setup(10_000, { BTC: { size: 1, lev: 10 } }, { allocation: 1000, maxLeverage: 3 });
    await engine.tick();
    expect(await pos("BTC")).toBeCloseTo(0.03, 8); // capped at $3,000
    expect(engine.status().strategy.headline).toMatch(/scaled to 30%/);
    expect((await paper.account()).positions.find((p) => p.coin === "BTC")?.leverage).toBe(3);
  });

  it("ignores differences under the minimum trade", async () => {
    const { engine, leader, pos, paper } = await setup(100_000, { BTC: { size: 1 } }, { minTradeUsd: 100 });
    await engine.tick();
    expect(await pos("BTC")).toBeCloseTo(0.01, 8);
    const before = (await paper.fills(0)).length;
    setLeader(leader, 100_000, { BTC: { size: 1.05 } }); // +$50: under $100
    await engine.tick();
    expect((await paper.fills(0)).length).toBe(before);
    setLeader(leader, 100_000, { BTC: { size: 1.2 } }); // +$200
    await engine.tick();
    expect(await pos("BTC")).toBeCloseTo(0.012, 8);
  });

  it("skips the sync and keeps positions when the leader shows no equity", async () => {
    const { engine, leader, pos } = await setup(100_000, { BTC: { size: 1 } });
    await engine.tick();
    setLeader(leader, 0, {});
    await engine.tick();
    expect(await pos("BTC")).toBeCloseTo(0.01, 8);
    expect(engine.recentLogs().some((l) => l.level === "warn" && /no equity/.test(l.message))).toBe(true);
    expect(engine.running).toBe(true);
  });
});
