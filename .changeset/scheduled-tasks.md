---
"nubis": minor
"@nubisjs/core": minor
"@nubisjs/testing": minor
---

Scheduled tasks: a file in `tasks/` runs on an interval while the bot is up.

```ts
// tasks/announcements.ts
import { task } from "nubis";

export default task({
	every: "10m",
	enabled: () => Boolean(process.env.ANNOUNCEMENTS_CHANNEL_ID),
	run: ({ api, botId }) => announceNewPosts(api, botId),
});
```

Tasks start once the bot is connected (or listening, over HTTP) and don't start again when it reconnects. A run never overlaps the one before it, errors go to `onError`, and stopping the bot waits up to five seconds for a run to finish. `testTask` in `nubis/testing` runs one without waiting.

If your bot already has a `tasks/` folder next to `commands/`, Nubis now loads it: move other files elsewhere or start their names with `_`. Code that builds a `Project` by hand needs a `tasks` array.
