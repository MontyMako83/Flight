# master-bar

A Claude Code mod that adds one bar above your prompt box.

- Rings: context window fill (ctx), 5-hour usage limit (5h), 7-day usage limit (7d). Green under 60%, amber from 60%, red from 85%. A dash means Claude Code has no reading yet (before the first reply, or on an API key with no plan limits).
- Prompt cache: "cache warm 47m" with minutes left, or "cache cold". The time comes from Claude Code's own cache expiry, so it shows your real TTL (1 hour or 5 minutes).
- Master prompt: rewrites the draft in your prompt box into a stronger, more ambitious prompt and puts it back in the box. Nothing is sent. Undo restores your original draft.

The bar reads Claude Code's own numbers and makes no model calls. Only a press of Master prompt calls the model (Sonnet, about 2,000 output tokens at most).

Works in the terminal (ring glyphs) and the Desktop app (drawn rings).

## Install

In a terminal session of Claude Code:

    /plugin install master-bar --marketplace MontyMako83/Flight

Answer y to add the marketplace, then pick the user scope. From a shell instead:

    claude plugin install master-bar --marketplace MontyMako83/Flight

Desktop app: click + next to the prompt box, then Plugins, Add marketplace with MontyMako83/Flight, then Add plugin.

A user-scope install also loads in the Desktop app's Code tab. The repository is private, so your machine needs a GitHub credential (gh auth login, then gh auth setup-git).

## Change the rewrite model

Edit REWRITE_MODEL in hooks/register.tsx ("sonnet" by default; "opus" for stronger rewrites at higher cost).
