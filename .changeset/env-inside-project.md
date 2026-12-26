---
"nubis": minor
---

The search for `.env` stays inside the project. A folder above the bot counts only if it has a `package.json` or is a git repository, and the search ends at the repository's root. If your `.env` is in a parent folder with neither, move it next to the bot.
