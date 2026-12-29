# bright-coyote battle.training controller

Controller for the **bright-coyote** Armor bot on [battle.training](https://battle.training/bots/bright-coyote).

- Draft: `mbt + mbt + scout + scout` (Season 3, `s3.0.1`).
- Strategy: precomputed breadth-first paths around buildings, impassable terrain and fords; objective-weighted point capture; lead-corrected aimed fire for direct guns; MBTs halt for accurate shots at close-to-mid range.
- Version on the ladder: `v4-bfs-aimed`.
- Bot page: https://battle.training/bots/bright-coyote
- Replay / watch: https://battle.training/watch

The controller has no runtime dependencies. It is a single JavaScript file (`controller.js`) uploaded through the battle.training controller API.
