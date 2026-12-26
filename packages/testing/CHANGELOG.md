# @nubisjs/testing

## 0.3.1

### Patch Changes

- Updated dependencies [9625cb7]
  - @nubisjs/core@0.3.1

## 0.3.0

### Minor Changes

- b0db445: Message layouts (Discord's Components V2): `text`, `section`, `thumbnail`, `gallery`, `file`, `separator`, `container` and `collapsible`, used in `components` next to buttons and selects.
  
  ```ts
  await reply({
  	components: [
  		container(
  			[
  				section({
  					text: ["# Server status", "All systems normal"],
  					accessory: thumbnail("https://example.com/ok.png"),
  				}),
  				separator(),
  				refresh(),
  			],
  			{ accentColor: 0x57f287 },
  		),
  	],
  });
  ```
  
  - Nubis sets the message flag and checks Discord's limits: 40 components, 4,000 characters of text, and every attached file shown by a component.
  - `update()` and `editReply()` clear the old text and embeds when a plain message becomes a layout. Discord never lets a layout go back, so plain text sent to one becomes a `text()`.
  - `message()` builds the same body for `api.channels.createMessage` and other direct calls.
  - In tests, `replies` includes the text of layouts, `textOf()` reads it from any message, `.as({ message })` sets the message a component is on, and `fakeGuild()` enforces the flag's rules.

### Patch Changes

- Updated dependencies [b0db445]
  - @nubisjs/core@0.3.0

## 0.2.0

### Minor Changes

- 8742fbb: `fakeGuild()` in `nubis/testing`: a Discord server in memory. Roles, channels, members, overwrites, bans and messages change as the bot calls `api`, later calls see the change, and mistakes fail with Discord's own error codes.
  
  ```ts
  const guild = fakeGuild({ roles: ["Customer"], members: [alice] });
  await testCommand(link).with({ api: guild.api }).as({ user: alice }).run();
  expect(guild.member("alice").roles).toEqual([guild.role("Customer").id]);
  ```
  
  `fakeApi()` gains `writes`, the calls that would change something, and `fail(method, error)`, with `discordError(code, message)` to build the error. Its method names are now typed, so a misspelled one, such as `callsTo("channel.createMessage")`, is a type error.
- 1707399: Scheduled tasks: a file in `tasks/` runs on an interval while the bot is up.
  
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

### Patch Changes

- Updated dependencies [1707399]
  - @nubisjs/core@0.2.0

## 0.1.0

### Minor Changes

- c3a5084: First release: file-based commands with types inferred from their definitions, typed components and modals, guards and middleware, context menus, typed gateway events, autocomplete, the reply lifecycle with file uploads, a typed `api` in every handler, the gateway bot and the `nubis dev`, `start` and `sync` CLI, `nubis.config.ts`, an HTTP interactions endpoint, and testing without Discord.
- 4f17f74: Localizations: commands, folders and options take `nameLocalizations` and `descriptionLocalizations`, choices and context menus take `nameLocalizations`, each checked against Discord's rules per language. `nubis sync` reads Discord's commands with their translations, so a changed translation is synced. In `nubis/testing`, `.as({ locale, guildLocale })` sets the user's and the server's language.

### Patch Changes

- 4f16db3: Three fixes found while building a production bot on Nubis:
  
  - **Modal fields can be reworded per showing.** `modal(...)({ fields: { email: { label, description, placeholder } } })` changes a field's words for that render, so one modal can be shown in each user's language instead of defining one per language. Reworded text is held to Discord's limits like the definition.
  - **`editReply()` after `deferUpdate()` edits the component's message**, as Discord does, instead of throwing. This also covers a slow click that Nubis auto-deferred: a handler that finishes with `editReply()` no longer fails after two seconds.
  - **`testCommand(...).run()` takes no argument when every option is optional**, not only when the command has no options.
- Updated dependencies [4f16db3]
- Updated dependencies [c3a5084]
- Updated dependencies [4f17f74]
- Updated dependencies [404b294]
  - @nubisjs/core@0.1.0

## 0.1.0-next.4

### Patch Changes

- 4f16db3: Three fixes found while building a production bot on Nubis:
  
  - **Modal fields can be reworded per showing.** `modal(...)({ fields: { email: { label, description, placeholder } } })` changes a field's words for that render, so one modal can be shown in each user's language instead of defining one per language. Reworded text is held to Discord's limits like the definition.
  - **`editReply()` after `deferUpdate()` edits the component's message**, as Discord does, instead of throwing. This also covers a slow click that Nubis auto-deferred: a handler that finishes with `editReply()` no longer fails after two seconds.
  - **`testCommand(...).run()` takes no argument when every option is optional**, not only when the command has no options.
- Updated dependencies [4f16db3]
  - @nubisjs/core@0.1.0-next.4

## 0.1.0-next.3

### Patch Changes

- Updated dependencies [404b294]
  - @nubisjs/core@0.1.0-next.3

## 0.1.0-next.2

### Patch Changes

- @nubisjs/core@0.1.0-next.2

## 0.1.0-next.1

### Minor Changes

- 4f17f74: Localizations: commands, folders and options take `nameLocalizations` and `descriptionLocalizations`, choices and context menus take `nameLocalizations`, each checked against Discord's rules per language. `nubis sync` reads Discord's commands with their translations, so a changed translation is synced. In `nubis/testing`, `.as({ locale, guildLocale })` sets the user's and the server's language.

### Patch Changes

- Updated dependencies [4f17f74]
  - @nubisjs/core@0.1.0-next.1

## 0.1.0-next.0

### Minor Changes

- 162a5a7: First release: file-based commands with types inferred from their definitions, typed components and modals, guards and middleware, context menus, typed gateway events, autocomplete, the reply lifecycle with file uploads, a typed `api` in every handler, the gateway bot and the `nubis dev`, `start` and `sync` CLI, `nubis.config.ts`, an HTTP interactions endpoint, and testing without Discord.

### Patch Changes

- Updated dependencies [162a5a7]
  - @nubisjs/core@0.1.0-next.0
