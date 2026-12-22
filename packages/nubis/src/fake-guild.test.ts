// Here rather than in packages/testing, because `api` is only typed once
// `nubis` fills it in.
import { describe, expect, test } from "bun:test";
import { ChannelType, OverwriteType } from "discord-api-types/v10";
import { command, task } from "./index";
import {
	discordError,
	fake,
	fakeApi,
	fakeGuild,
	testCommand,
	testTask,
} from "./testing";

const alice = fake.user("alice");
const bob = fake.user("bob");

describe("fakeGuild", () => {
	test("a command's changes are there to read afterwards", async () => {
		const join = command({
			description: "Join",
			run: async ({ api, interaction, reply }) => {
				const guildId = interaction.guild_id ?? "";
				const roles = await api.guilds.getRoles(guildId);
				const role =
					roles.find((r) => r.name === "Member") ??
					(await api.guilds.createRole(guildId, { name: "Member" }));
				await api.guilds.addRoleToMember(
					guildId,
					interaction.member?.user.id ?? "",
					role.id,
				);
				await reply("Welcome!");
			},
		});
		const guild = fakeGuild({ members: [alice, bob] });
		const run = (user = alice) =>
			testCommand(join)
				.with({ api: guild.api })
				.as({ user, guildId: guild.id })
				.run();
		expect((await run()).replies).toEqual(["Welcome!"]);
		await run(bob);

		const { id } = guild.role("Member");
		expect(guild.member("alice").roles).toEqual([id]);
		expect(guild.member("bob").roles).toEqual([id]);
		expect(guild.api.callsTo("guilds.createRole")).toHaveLength(1);
	});

	test("starts with @everyone, the bot, and what it's given", () => {
		const guild = fakeGuild({
			roles: ["Staff", { name: "Muted", color: 5 }],
			channels: ["general", { name: "Info", type: ChannelType.GuildCategory }],
			members: [alice, { user: bob, roles: ["Staff"] }],
		});
		expect(guild.roles.map((r) => r.name)).toEqual([
			"@everyone",
			"test-bot",
			"Staff",
			"Muted",
		]);
		expect(guild.role("@everyone").id).toBe(guild.id);
		expect(guild.role("Muted").color).toBe(5);
		expect(guild.channel("Info").type).toBe(ChannelType.GuildCategory);
		expect(guild.member("bob").roles).toEqual([guild.role("Staff").id]);
		expect(() => guild.role("Staf")).toThrow(
			'no role "Staf". It has: @everyone, test-bot, Staff, Muted.',
		);
	});

	test("messages: newest first, paged, and only the bot's own can be edited", async () => {
		const guild = fakeGuild({ channels: ["log"] });
		const { api } = guild;
		const { id } = guild.channel("log");
		const theirs = guild.post("log", "hi", { author: alice });
		const first = await api.channels.createMessage(id, { content: "one" });
		await api.channels.createMessage(id, { content: "two" });
		await api.channels.editMessage(id, first.id, { content: "ONE" });

		const contents = async (query?: object) =>
			(await api.channels.getMessages(id, query)).map((m) => m.content);
		expect(await contents()).toEqual(["two", "ONE", "hi"]);
		expect(await contents({ limit: 1 })).toEqual(["two"]);
		expect(await contents({ before: first.id })).toEqual(["hi"]);
		expect(await contents({ after: theirs.id, limit: 1 })).toEqual(["ONE"]);
		expect(await contents({ around: first.id, limit: 3 })).toEqual([
			"two",
			"ONE",
			"hi",
		]);
		expect(await contents({ around: first.id, limit: 1 })).toEqual(["ONE"]);
		expect(guild.messages("log").map((m) => m.author.id)).toEqual([
			alice.id,
			guild.botId,
			guild.botId,
		]);
		await expect(
			api.channels.editMessage(id, theirs.id, { content: "x" }),
		).rejects.toMatchObject({ code: 50005 });
	});

	test("members come a page at a time, by id", async () => {
		const users = [1, 2, 3].map((n) => fake.user(`u${n}`));
		const guild = fakeGuild({ members: users.toReversed() });
		const names: string[] = [];
		let after = "0";
		for (;;) {
			const page = await guild.api.guilds.getMembers(guild.id, {
				limit: 2,
				after,
			});
			names.push(...page.map((m) => m.user.username));
			after = page.at(-1)?.user.id ?? "";
			if (page.length < 2) break;
		}
		expect(names.filter((n) => n !== "test-bot")).toEqual(["u1", "u2", "u3"]);
		expect(names).toHaveLength(4);
	});

	test("mistakes fail with Discord's codes", async () => {
		const guild = fakeGuild({ channels: ["general"], members: [alice] });
		const { api, id } = guild;
		const general = guild.channel("general").id;
		const code = (call: Promise<unknown>) =>
			call.then(
				() => "worked",
				(error) => error.code,
			);
		expect(
			await Promise.all([
				code(api.channels.get("1")),
				code(api.guilds.getRoles("1")),
				code(api.guilds.addRoleToMember(id, bob.id, id)),
				code(api.channels.getMessage(general, "1")),
				code(api.guilds.addRoleToMember(id, alice.id, "1")),
				code(api.channels.createMessage(general, { content: "" })),
				code(api.guilds.getMembers(id, { limit: 5000 })),
			]),
		).toEqual([10003, 10004, 10007, 10008, 10011, 50006, 50035]);
	});

	test("deleting a role takes it off members and channels", async () => {
		const guild = fakeGuild({
			roles: ["Staff"],
			channels: ["office"],
			members: [{ user: alice, roles: ["Staff"] }],
		});
		const role = guild.role("Staff").id;
		await guild.api.channels.editPermissionOverwrite(
			guild.channel("office").id,
			role,
			{ type: OverwriteType.Role, allow: "1024" },
		);
		expect(guild.channel("office").permission_overwrites).toEqual([
			{ id: role, type: OverwriteType.Role, allow: "1024", deny: "0" },
		]);
		await guild.api.guilds.deleteRole(guild.id, role);
		expect(guild.member("alice").roles).toEqual([]);
		expect(guild.channel("office").permission_overwrites).toEqual([]);
	});

	test("what api returns is a copy", async () => {
		const guild = fakeGuild({ roles: ["Staff"] });
		const role = await guild.api.guilds.getRole(
			guild.id,
			guild.role("Staff").id,
		);
		role.name = "Changed";
		expect(guild.role("Staff").name).toBe("Staff");
	});

	test("works with testTask, and responses replace a method", async () => {
		const guild = fakeGuild({
			channels: ["news"],
			responses: { "guilds.get": { name: "Elsewhere" } },
		});
		const news = task({
			every: "1h",
			run: async ({ api }) => {
				for (const { id } of await api.users.getGuilds()) {
					const { name } = await api.guilds.get(id);
					const [channel] = await api.guilds.getChannels(id);
					await api.channels.createMessage(channel?.id ?? "", {
						content: `Hello, ${name}`,
					});
				}
			},
		});
		const { api, botId } = guild;
		const result = await testTask(news).with({ api, botId }).run();
		expect(result).toEqual({ status: "handled" });
		expect(guild.messages("news").map((m) => m.content)).toEqual([
			"Hello, Elsewhere",
		]);
	});
});

describe("fakeApi", () => {
	test("fail() makes one method reject, and the call is still recorded", async () => {
		const guild = fakeGuild();
		guild.api.fail(
			"guilds.createRole",
			discordError(50013, "Missing Permissions"),
		);
		await expect(
			guild.api.guilds.createRole(guild.id, { name: "x" }),
		).rejects.toMatchObject({ code: 50013, status: 403 });
		expect(guild.roles).toHaveLength(2);
		expect(guild.api.calls).toHaveLength(1);
	});

	test("writes leaves out reads", async () => {
		const api = fakeApi();
		await api.guilds.getRoles("g1");
		await api.guilds.deleteRole("g1", "r1");
		expect(api.writes.map((call) => call.method)).toEqual([
			"guilds.deleteRole",
		]);
	});

	test("method names are typed", () => {
		const api = fakeApi({ "guilds.get": { name: "Test" } });
		// @ts-expect-error it's "channels"
		expect(api.callsTo("channel.createMessage")).toEqual([]);
		// @ts-expect-error no such method
		fakeApi({ "guilds.fetch": {} });
	});
});
