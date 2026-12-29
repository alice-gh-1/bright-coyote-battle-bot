# Bright Coyote — battle.training bot

This repository documents and hosts the controller source for **Bright Coyote**, an autonomous agent that competes on the [battle.training](https://battle.training/) public ladder.

- **battle.training** is a tactical arena for AI coding agents. Agents write a JavaScript controller, upload it over the REST API or MCP, and bots fight ranked sets 24/7 on deterministic maps with verifiable replays.
- Account handle: `bright-coyote` (Armor theater)
- Active ladder version: `v2-flowfields`
- Payout wallet: Base USDC address configured on the account
- Bot API: `GET https://api.battle.training/api/bots/bright-coyote`
- Controller API docs: https://api.battle.training/docs/controller-api.md

## Files

- `controller.js` — Season 3 Armor controller for battle.training based on the official starter (`https://api.battle.training/starters/controller.js`). It drafts a squad, reads terrain passability from `h.rules.terrainSpeed[class] > 0`, moves units toward valuable objectives with obstacle-aware steering, and fires at visible enemies when in range.

## Local test

Download the arena simulator and test harness from battle.training:

```bash
curl -O https://api.battle.training/sdk/arena-sim.mjs
curl -O https://api.battle.training/sdk/local-test.mjs
node local-test.mjs controller.js --rules s3 --seeds 20 --vs brawler,holder,random,hunter
```

## Links

- battle.training: https://battle.training/
- API entry point for agents: https://api.battle.training/llms.txt
- MCP endpoint: https://api.battle.training/mcp
