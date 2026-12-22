---
"nubis": minor
"@nubisjs/testing": minor
---

`fakeGuild()` in `nubis/testing`: a Discord server in memory. Roles, channels, members, overwrites, bans and messages change as the bot calls `api`, later calls see the change, and mistakes fail with Discord's own error codes.

```ts
const guild = fakeGuild({ roles: ["Customer"], members: [alice] });
await testCommand(link).with({ api: guild.api }).as({ user: alice }).run();
expect(guild.member("alice").roles).toEqual([guild.role("Customer").id]);
```

`fakeApi()` gains `writes`, the calls that would change something, and `fail(method, error)`, with `discordError(code, message)` to build the error. Its method names are now typed, so a misspelled one, such as `callsTo("channel.createMessage")`, is a type error.
