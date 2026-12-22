import { describe, expect, test } from "bun:test";
import { ButtonStyle, ComponentType } from "discord-api-types/v10";
import { manualClock, recorder } from "./__fixtures__/interactions";
import {
	button,
	collapsible,
	container,
	createLifecycle,
	file,
	gallery,
	linkButton,
	message,
	type ReplyInput,
	section,
	separator,
	stringSelect,
	text,
	thumbnail,
	toMessageBody,
	toReplyMessage,
} from "./index";

const V2 = 1 << 15;
const EPHEMERAL = 1 << 6;

const ok = button({ id: "ok", label: "OK", onClick: () => {} });
const pick = stringSelect({
	id: "pick",
	options: [{ label: "A", value: "a" }],
	onSelect: () => {},
});

const body = (input: ReplyInput, ephemeral = false) =>
	toMessageBody(toReplyMessage(input), ephemeral);

describe("builders", () => {
	test("produce Discord's components", () => {
		expect(text("# Hi")).toEqual({
			type: ComponentType.TextDisplay,
			content: "# Hi",
		});
		expect(separator()).toEqual({ type: ComponentType.Separator });
		expect(separator({ divider: false, spacing: "large" })).toEqual({
			type: ComponentType.Separator,
			divider: false,
			spacing: 2,
		});
		expect(file("report.pdf")).toEqual({
			type: ComponentType.File,
			file: { url: "attachment://report.pdf" },
		});
		expect(
			gallery([
				"https://a.test/1.png",
				{ url: "attachment://2.png", description: "Two", spoiler: true },
			]).items,
		).toEqual([
			{ media: { url: "https://a.test/1.png" } },
			{
				media: { url: "attachment://2.png" },
				description: "Two",
				spoiler: true,
			},
		]);
		expect(
			section({
				text: ["one", "two"],
				accessory: thumbnail("https://a.test/1.png"),
			}),
		).toEqual({
			type: ComponentType.Section,
			components: [text("one"), text("two")],
			accessory: {
				type: ComponentType.Thumbnail,
				media: { url: "https://a.test/1.png" },
			},
		});
		expect(
			section({
				text: "Docs",
				accessory: linkButton({ url: "https://a.test", label: "Open" }),
			}).accessory,
		).toMatchObject({ style: ButtonStyle.Link });
	});

	test("containers pack buttons and selects into rows", () => {
		const box = container([text("Pick"), ok(), ok(), pick(), text("End")], {
			accentColor: 0x5865f2,
			spoiler: true,
		});
		expect(box).toMatchObject({ accent_color: 0x5865f2, spoiler: true });
		expect(box.components.map(({ type }) => type)).toEqual([
			ComponentType.TextDisplay,
			ComponentType.ActionRow,
			ComponentType.ActionRow,
			ComponentType.TextDisplay,
		]);
	});

	test("black is an accent color", () => {
		expect(container([text("a")], { accentColor: 0 }).accent_color).toBe(0);
	});

	test("collapsible items pack rows too", () => {
		expect(
			collapsible([
				{
					label: "More",
					description: "Details",
					expanded: true,
					components: [text("a"), ok()],
				},
			]),
		).toMatchObject({
			type: 24,
			items: [
				{
					label: "More",
					description: "Details",
					expanded: true,
					components: [{ type: 10 }, { type: 1 }],
				},
			],
		});
	});

	test.each([
		["empty text", () => text(""), "1-4000"],
		["long text", () => text("a".repeat(4001)), "got 4001"],
		[
			"four texts in a section",
			() => section({ text: ["1", "2", "3", "4"], accessory: ok() }),
			"1-3",
		],
		["an empty gallery", () => gallery([]), "1-10"],
		["a relative URL", () => thumbnail("cat.png"), "attachment://"],
		["an empty container", () => container([]), "at least one"],
		[
			"a color out of range",
			() => container([text("a")], { accentColor: 0x1000000 }),
			"accentColor",
		],
		["no items", () => collapsible([]), "1-10"],
		[
			"a long item label",
			() => collapsible([{ label: "a".repeat(101), components: [ok()] }]),
			"1-100",
		],
		[
			"an empty item",
			() => collapsible([{ label: "x", components: [] }]),
			'"x"',
		],
	])("rejects %s", (_name, build, expected) => {
		expect(build).toThrow(expected);
	});
});

describe("messages", () => {
	test("layout components set the flag; plain ones don't", () => {
		expect(body({ components: [text("a")] }).flags).toBe(V2);
		expect(body({ components: [text("a")] }, true).flags).toBe(V2 | EPHEMERAL);
		expect(body({ content: "a", components: [ok()] })).not.toHaveProperty(
			"flags",
		);
	});

	test("bare buttons work beside layout components, past five rows", () => {
		const { components } = body({
			components: [text("a"), ...Array.from({ length: 30 }, () => ok())],
		});
		expect(components).toHaveLength(7);
	});

	test("content and embeds can't sit beside a layout", () => {
		expect(() => body({ content: "x", components: [text("a")] })).toThrow(
			"text() component",
		);
		expect(() => body({ embeds: [{}], components: [text("a")] })).toThrow(
			"container()",
		);
	});

	test("counts nested components, rows and accessories against 40", () => {
		// A container (1) with 13 sections of three: 40.
		const full = Array.from({ length: 13 }, () =>
			section({ text: "a", accessory: ok() }),
		);
		expect(() => body({ components: [container(full)] })).not.toThrow();
		expect(() => body({ components: [container(full), text("a")] })).toThrow(
			"this one has 41",
		);
		const items = Array.from({ length: 10 }, () => ({
			label: "x",
			components: [text("a"), text("a"), text("a"), text("a")],
		}));
		expect(() => body({ components: [collapsible(items)] })).toThrow(
			"this one has 41",
		);
	});

	test("counts text across the whole message", () => {
		const half = "a".repeat(2000);
		expect(() =>
			body({ components: [text(half), container([text(half)])] }),
		).not.toThrow();
		expect(() =>
			body({ components: [text(half), container([text(half), text("b")])] }),
		).toThrow("4001");
	});

	test("a file nothing shows is an error, not a silent loss", () => {
		const files = [{ name: "a.png", data: "x" }];
		expect(() => body({ components: [text("a")], files })).toThrow(
			'file("a.png")',
		);
		for (const shown of [
			file("a.png"),
			gallery(["attachment://a.png"]),
			container([
				section({ text: "a", accessory: thumbnail("attachment://a.png") }),
			]),
			collapsible([{ label: "x", components: [file("a.png")] }]),
		]) {
			expect(() => body({ components: [shown], files })).not.toThrow();
		}
	});

	test("message() builds a body for api calls", () => {
		expect(message({ components: [text("a")] })).toEqual({
			components: [text("a")],
			allowed_mentions: { parse: ["users"] },
			flags: V2,
		} as never);
		expect(message("hi")).toMatchObject({ content: "hi" });
	});
});

describe("edits", () => {
	const setup = (
		kind: "command" | "component",
		original?: { flags?: number },
	) => {
		const rec = recorder();
		const lifecycle = createLifecycle(rec.transport, {
			kind,
			message: original,
			schedule: manualClock().schedule,
		});
		const last = () => {
			const call = rec.calls.at(-1) as unknown as {
				body?: Record<string, unknown>;
				response?: { data: Record<string, unknown> };
			};
			return call.body ?? call.response?.data;
		};
		return { lifecycle, last };
	};
	const layout = { components: [text("a")] };

	test("a reply after defer() has nothing to clear", async () => {
		const { lifecycle, last } = setup("command");
		await lifecycle.defer();
		await lifecycle.reply(layout);
		expect(last()).toMatchObject({ flags: V2 });
		expect(last()).not.toHaveProperty("content");
	});

	test("turning a plain reply into a layout clears the old text and embeds", async () => {
		const { lifecycle, last } = setup("command");
		await lifecycle.reply("Working…");
		await lifecycle.editReply(layout);
		expect(last()).toMatchObject({ content: null, embeds: [], flags: V2 });
		await lifecycle.editReply(layout);
		expect(last()).not.toHaveProperty("content");
	});

	test("plain edits of a layout stay a layout", async () => {
		const { lifecycle, last } = setup("command");
		await lifecycle.reply(layout);
		await lifecycle.editReply({ content: "Done", components: [ok()] });
		expect(last()).toMatchObject({
			flags: V2,
			components: [text("Done"), { type: ComponentType.ActionRow }],
		});
		expect(last()).not.toHaveProperty("content");
		await expect(lifecycle.editReply({ embeds: [{}] })).rejects.toThrow(
			"go back to embeds",
		);
		await expect(lifecycle.editReply({ components: [] })).rejects.toThrow(
			"leave it empty",
		);
	});

	test("update() knows which kind of message was clicked", async () => {
		const onLayout = setup("component", { flags: V2 });
		await onLayout.lifecycle.update({ content: "Done", components: [] });
		expect(onLayout.last()).toMatchObject({
			flags: V2,
			components: [text("Done")],
		});

		const onPlain = setup("component", {});
		await onPlain.lifecycle.update(layout);
		expect(onPlain.last()).toMatchObject({ content: null, embeds: [] });
	});

	test("defer() after a click starts a fresh, plain reply", async () => {
		const { lifecycle, last } = setup("component", { flags: V2 });
		await lifecycle.defer();
		await lifecycle.reply("hi");
		await lifecycle.editReply("there");
		expect(last()).toMatchObject({ content: "there" });
	});

	test("a new message must carry the files it shows; an edit may keep old ones", async () => {
		const shows = { components: [file("a.txt")] };
		const { lifecycle } = setup("command");
		await expect(lifecycle.reply(shows)).rejects.toThrow(
			'don\'t include "a.txt"',
		);
		await lifecycle.reply({ ...shows, files: [{ name: "a.txt", data: "x" }] });
		await lifecycle.editReply(shows);
	});
});
