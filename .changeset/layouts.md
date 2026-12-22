---
"@nubisjs/core": minor
"@nubisjs/testing": minor
"nubis": minor
---

Message layouts (Discord's Components V2): `text`, `section`, `thumbnail`, `gallery`, `file`, `separator`, `container` and `collapsible`, used in `components` next to buttons and selects.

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
