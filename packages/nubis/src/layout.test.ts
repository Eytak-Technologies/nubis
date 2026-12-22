// Here rather than in packages/testing, because `api` is only typed once
// `nubis` fills it in.
import { describe, expect, test } from "bun:test";
import { MessageFlags } from "discord-api-types/v10";
import {
	button,
	collapsible,
	command,
	container,
	message,
	section,
	task,
	text,
} from "./index";
import {
	fakeGuild,
	testCommand,
	testComponent,
	testTask,
	textOf,
} from "./testing";

const done = button({
	id: "done",
	label: "Done",
	onClick: ({ update }) => update({ content: "Finished", components: [] }),
});

describe("layouts in tests", () => {
	test("replies hold the text of a layout, nested text included", async () => {
		const status = command({
			description: "Status",
			run: ({ reply }) =>
				reply({
					components: [
						text("# Status"),
						container([
							section({ text: ["API", "Up"], accessory: done() }),
							collapsible([{ label: "More", components: [text("99.9%")] }]),
						]),
					],
				}),
		});
		const result = await testCommand(status).run();
		expect(result.status).toBe("handled");
		expect(result.replies).toEqual(["# Status\nAPI\nUp\n99.9%"]);
	});

	test("a click on a layout updates it as a layout", async () => {
		const result = await testComponent(done)
			.as({ message: { flags: MessageFlags.IsComponentsV2 } })
			.click();
		expect(result.replies).toEqual(["Finished"]);
		expect(result.messages[0]?.flags).toBe(MessageFlags.IsComponentsV2);
	});
});

describe("layouts on a fake server", () => {
	const guild = () => fakeGuild({ channels: ["news"] });

	test("message() posts and edits a layout from a task", async () => {
		const server = guild();
		const { id } = server.channel("news");
		const announce = task({
			every: "1h",
			run: async ({ api }) => {
				const sent = await api.channels.createMessage(
					id,
					message({ components: [container([text("Version 1")])] }),
				);
				await api.channels.editMessage(
					id,
					sent.id,
					message({ components: [text("Version 2")] }),
				);
			},
		});
		const result = await testTask(announce, { api: server.api }).run();
		expect(result.error).toBeUndefined();
		expect(server.messages("news").map(textOf)).toEqual(["Version 2"]);
	});

	test("Discord's rules for the flag hold", async () => {
		const server = guild();
		const { id } = server.channel("news");
		const { channels } = server.api;
		const components = [text("a")];
		await expect(channels.createMessage(id, { components })).rejects.toThrow(
			"IS_COMPONENTS_V2",
		);
		await expect(
			channels.createMessage(id, {
				...message({ components }),
				content: "both",
			}),
		).rejects.toThrow("can't be used");

		const layout = await channels.createMessage(id, message({ components }));
		await expect(
			channels.editMessage(id, layout.id, { content: "plain" }),
		).rejects.toThrow("can't be used");

		const plain = await channels.createMessage(id, { content: "plain" });
		const edit = message({ components });
		await expect(channels.editMessage(id, plain.id, edit)).rejects.toThrow(
			"can't be used",
		);
		await channels.editMessage(id, plain.id, { ...edit, content: null });
		expect(server.messages("news").map(textOf)).toEqual(["a", "a"]);
	});
});
