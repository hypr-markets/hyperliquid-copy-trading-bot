import type { AppDefinition } from "@hypr/core";
import { CopyStrategy, validateCopy, type CopyConfig } from "./strategy.ts";

export const copyApp: AppDefinition<CopyConfig> = {
  id: "copy-trader",
  name: "Hypr Copy Trader",
  agentName: "Hypr Copy",
  tagline: "Follow another Hyperliquid wallet or vault and mirror its perp positions in your account, at your size.",
  description:
    "Copy Trader follows another Hyperliquid wallet or vault and keeps your perp positions in step with theirs, scaled to your size. Every few seconds it reads the leader's open positions, works out what you should hold, and trades the difference at market. It only trades its own part of each coin, so positions you open yourself are left alone.",
  howItWorks: [
    "Pick a leader: paste the Hyperliquid wallet or vault address you want to follow.",
    "Set your size: copy in proportion to your allocation, or at a fixed multiple of their size.",
    "The bot syncs: every 3 seconds it trades the difference between their positions and yours.",
    "You stay in control: a leverage cap, coin filters, practice mode, and Stop ends copying.",
  ],
  fields: [
    { key: "leader", label: "Leader address", type: "address", placeholder: "0x… wallet or vault address", group: "Leader", help: "The Hyperliquid wallet or vault to follow. Its positions are public; it does not need to know about you." },
    {
      key: "copyExisting",
      label: "Copy positions the leader already has when I start",
      type: "toggle",
      group: "Leader",
      help: "Off: only what the leader opens or adds after Start is copied. On: you join their open positions at today's prices.",
    },
    {
      key: "sizing",
      label: "Sizing",
      type: "select",
      group: "Size",
      options: [
        { value: "equity", label: "In proportion to the leader's equity" },
        { value: "multiplier", label: "Fixed multiple of the leader's size" },
      ],
      help: "In proportion: your allocation ÷ their equity sets the ratio, so $1,000 against a $100,000 leader copies 1% of each position.",
    },
    { key: "allocation", label: "Allocation", type: "number", unit: "USDC", min: 0, group: "Size", help: "USDC set aside for copying. With max leverage it also caps the total size copied." },
    { key: "multiplier", label: "Multiplier", type: "number", unit: "×", min: 0, step: 0.01, group: "Size", showIf: { key: "sizing", equals: "multiplier" }, help: "0.1 copies one tenth of every position the leader holds." },
    { key: "maxLeverage", label: "Max leverage (my side)", type: "number", unit: "×", min: 1, max: 50, step: 1, group: "Size", help: "Copied positions stay under allocation × this. Leverage per coin is the leader's, up to this cap." },
    { key: "coins", label: "Coins to copy", type: "text", placeholder: "all, or BTC, ETH, SOL", group: "Markets", help: 'Write "all", or list the perps to copy separated by commas.' },
    { key: "exclude", label: "Never copy", type: "text", placeholder: "e.g. DOGE, PEPE", group: "Markets", help: "Perps to skip even if the leader trades them." },
    { key: "minTradeUsd", label: "Minimum trade", type: "number", unit: "USDC", min: 10, group: "Orders", help: "Differences worth less are ignored. Hyperliquid's smallest order is $10." },
    { key: "slippagePct", label: "Slippage limit", type: "number", unit: "%", min: 0.1, max: 10, step: 0.1, group: "Orders", help: "Market orders fill at most this far from the mid price." },
  ],
  defaults: { leader: "", sizing: "equity", allocation: 500, multiplier: 0.1, maxLeverage: 5, coins: "all", exclude: "", copyExisting: false, minTradeUsd: 12, slippagePct: 1 },
  validate: validateCopy,
  create: () => new CopyStrategy(),
  intervalMs: 3000,
  riskDefaults: { maxLossUsd: 0, closeOnStop: false },
  warnings: [
    "Copying another trader copies their losses too. What they made before says nothing about what comes next.",
    "The leader can change strategy, raise leverage or stop trading at any time, without telling you.",
    "Your orders fill seconds after theirs and at other prices (slippage and fees), so your results will differ from theirs.",
  ],
};
