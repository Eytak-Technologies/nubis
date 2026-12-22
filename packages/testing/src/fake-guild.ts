import {
	type APIGuild,
	type APIGuildChannel,
	type APIGuildMember,
	type APIMessage,
	type APIOverwrite,
	type APIRole,
	type APIUser,
	ChannelType,
	ComponentType,
	type GuildChannelType,
	type GuildMemberFlags,
	MessageFlags,
	OverwriteType,
} from "discord-api-types/v10";
import { fake, fakeId } from "./fake";
import {
	discordError,
	type FakeApi,
	type FakeResponses,
	fakeApi,
} from "./fake-api";

/** A channel on a fake server, with the fields bots commonly read. */
export type FakeChannel = APIGuildChannel<GuildChannelType> & {
	permission_overwrites: APIOverwrite[];
	parent_id: string | null;
	topic?: string | null;
};

export interface FakeMember extends APIGuildMember {
	user: APIUser;
}

type Named<T> = Partial<T> & { readonly name: string };

export interface FakeGuildOptions {
	/** Defaults to a fresh id. */
	readonly id?: string;
	/** The bot's user id. Defaults to a fresh one. */
	readonly botId?: string;
	/** Names, or roles with the fields that matter. @everyone and the bot's own role are always there. */
	readonly roles?: readonly (string | Named<APIRole>)[];
	/** Names, or channels with the fields that matter. Text channels by default. */
	readonly channels?: readonly (string | Named<FakeChannel>)[];
	/** Users, or users with the names or ids of their roles. The bot is always a member. */
	readonly members?: readonly (
		APIUser | { readonly user: APIUser; readonly roles?: readonly string[] }
	)[];
	/** Other fields of the server, e.g. `{ name, features: ["COMMUNITY"] }`. */
	readonly guild?: Partial<APIGuild>;
	/** Answers for methods the fake doesn't model, or to replace ones it does. */
	readonly responses?: FakeResponses;
}

export interface FakeGuild {
	readonly id: string;
	readonly botId: string;
	/** Pass it with `.with({ api })`. Also records calls, like `fakeApi()`. */
	readonly api: FakeApi;
	/** The server as it is now. */
	readonly roles: readonly APIRole[];
	readonly channels: readonly FakeChannel[];
	readonly members: readonly FakeMember[];
	/** Ids of banned users. */
	readonly bans: readonly string[];
	/** Finds a role by name or id; throws when there is none. */
	role(nameOrId: string): APIRole;
	/** Finds a channel by name or id; throws when there is none. */
	channel(nameOrId: string): FakeChannel;
	/** Finds a member by user id or username; throws when there is none. */
	member(idOrName: string): FakeMember;
	/** A channel's messages, oldest first. */
	messages(channel: string): readonly APIMessage[];
	/** Posts a message as someone else, for the bot to find. */
	post(
		channel: string,
		content: string,
		overrides?: Partial<APIMessage>,
	): APIMessage;
}

/** What crosses the network: a copy, with undefined fields gone. */
const wire = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/** Snowflakes by age: longer is newer, then digit by digit. */
const compareIds = (a: string, b: string) =>
	a.length - b.length || (a < b ? -1 : a > b ? 1 : 0);

const unknown = (what: string, code: number) =>
	discordError(code, `Unknown ${what}`, 404);

const checkLimit = (limit: number, max: number) => {
	if (!(limit >= 1 && limit <= max)) {
		throw discordError(
			50035,
			`Invalid Form Body\nlimit: must be between 1 and ${max}`,
			400,
		);
	}
	return limit;
};

interface MessageBody extends Partial<APIMessage> {
	files?: unknown[];
	sticker_ids?: unknown[];
}

const isEmpty = (body: MessageBody) =>
	!body.content &&
	!body.poll &&
	!body.message_reference?.type &&
	[body.embeds, body.components, body.files, body.sticker_ids].every(
		(list) => !list?.length,
	);

const isLayout = (flags: number | undefined) =>
	((flags ?? 0) & MessageFlags.IsComponentsV2) !== 0;

// Action rows are the only components a message without the flag can have.
const needsLayoutFlag = (body: MessageBody) =>
	body.components?.some(({ type }) => type !== ComponentType.ActionRow);

/** Discord's rules for messages made of layout components (Components V2). */
const checkLayoutFlag = (body: MessageBody, before?: APIMessage) => {
	const layout = isLayout(body.flags) || isLayout(before?.flags);
	const invalid = (why: string) =>
		discordError(50035, `Invalid Form Body\n${why}`, 400);
	if (!layout) {
		if (needsLayoutFlag(body)) {
			throw invalid(
				"components: layout components need the IS_COMPONENTS_V2 flag",
			);
		}
		return;
	}
	const after = { ...before, ...body };
	if (
		after.content ||
		after.embeds?.length ||
		after.poll ||
		after.sticker_ids?.length
	) {
		throw invalid(
			"content, embeds, stickers and polls can't be used with the IS_COMPONENTS_V2 flag",
		);
	}
	if (after.components?.length === 0) {
		throw discordError(50006, "Cannot send an empty message", 400);
	}
};

/**
 * A Discord server in memory. Roles, channels, members, permission
 * overwrites, bans and messages change as the bot calls `api`, and later
 * calls see the change:
 *
 *     const guild = fakeGuild({ roles: ["Customer"], members: [alice] });
 *     await testCommand(link).with({ api: guild.api }).as({ user: alice }).run();
 *     expect(guild.member("alice").roles).toEqual([guild.role("Customer").id]);
 *
 * Unknown ids, someone else's messages and empty messages fail with Discord's
 * own error codes. It doesn't check the bot's permissions: use `api.fail()`
 * for that. Methods it doesn't model are recorded and answer `{}`.
 */
export function fakeGuild(options: FakeGuildOptions = {}): FakeGuild {
	const id = options.id ?? fakeId();
	const botId = options.botId ?? fakeId();
	const bot = fake.user("test-bot", { id: botId, bot: true });

	const newRole = (input: Named<APIRole>, position: number): APIRole =>
		fake.role(input.name, { position, ...wire(input) });
	const newChannel = (
		input: Named<FakeChannel>,
		position: number,
	): FakeChannel =>
		({
			id: fakeId(),
			type: ChannelType.GuildText,
			guild_id: id,
			position,
			parent_id: null,
			...wire(input),
			permission_overwrites: (input.permission_overwrites ?? []).map(
				(overwrite) =>
					wire({
						...overwrite,
						allow: overwrite.allow ?? "0",
						deny: overwrite.deny ?? "0",
					}),
			),
		}) as FakeChannel;
	const newMember = (user: APIUser, roles: string[]): FakeMember => ({
		user: wire(user),
		roles,
		joined_at: new Date(0).toISOString(),
		deaf: false,
		mute: false,
		flags: 0 as GuildMemberFlags,
	});
	const named = <T extends { name: string }>(
		input: string | Named<T>,
	): Named<T> =>
		typeof input === "string" ? ({ name: input } as Named<T>) : input;

	const botRole = newRole(
		{ name: "test-bot", managed: true, tags: { bot_id: botId } },
		1,
	);
	const roles: APIRole[] = [
		newRole({ id, name: "@everyone" }, 0),
		botRole,
		...(options.roles ?? []).map((role, i) => newRole(named(role), i + 2)),
	];
	const channels = (options.channels ?? []).map((channel, i) =>
		newChannel(named(channel), i),
	);
	const messages = new Map<string, APIMessage[]>();
	const bans = new Set<string>();

	const find = <T>(
		list: readonly T[],
		matches: (item: T) => boolean,
		what: string,
		wanted: string,
		names: (item: T) => string,
	): T => {
		const found = list.find(matches);
		if (!found) {
			throw new Error(
				`The fake server has no ${what} "${wanted}". It has: ${list.map(names).join(", ") || "none"}.`,
			);
		}
		return found;
	};
	const role = (wanted: string) =>
		find(
			roles,
			(r) => r.id === wanted || r.name === wanted,
			"role",
			wanted,
			(r) => r.name,
		);
	const channel = (wanted: string) =>
		find(
			channels,
			(c) => c.id === wanted || c.name === wanted,
			"channel",
			wanted,
			(c) => c.name,
		);

	const members: FakeMember[] = [
		newMember(bot, [botRole.id]),
		...(options.members ?? []).map((input) =>
			"user" in input
				? newMember(
						input.user,
						(input.roles ?? []).map((name) => role(name).id),
					)
				: newMember(input, []),
		),
	];
	const member = (wanted: string) =>
		find(
			members,
			(m) => m.user.id === wanted || m.user.username === wanted,
			"member",
			wanted,
			(m) => m.user.username,
		);

	// Lookups for API calls: by id only, failing the way Discord does.
	const checkGuild = (guildId: string) => {
		if (guildId !== id) throw unknown("Guild", 10004);
	};
	const roleById = (guildId: string, roleId: string) => {
		checkGuild(guildId);
		const found = roles.find((r) => r.id === roleId);
		if (!found) throw unknown("Role", 10011);
		return found;
	};
	const memberById = (guildId: string, userId: string) => {
		checkGuild(guildId);
		const found = members.find((m) => m.user.id === userId);
		if (!found) throw unknown("Member", 10007);
		return found;
	};
	const channelById = (channelId: string) => {
		const found = channels.find((c) => c.id === channelId);
		if (!found) throw unknown("Channel", 10003);
		return found;
	};
	const messagesOf = (channelId: string) => {
		channelById(channelId);
		const list = messages.get(channelId) ?? [];
		messages.set(channelId, list);
		return list;
	};
	const messageById = (channelId: string, messageId: string) => {
		const found = messagesOf(channelId).find((m) => m.id === messageId);
		if (!found) throw unknown("Message", 10008);
		return found;
	};
	const ownMessage = (channelId: string, messageId: string) => {
		const found = messageById(channelId, messageId);
		if (found.author.id !== botId) {
			throw discordError(
				50005,
				"Cannot edit a message authored by another user",
			);
		}
		return found;
	};
	const remove = <T>(list: T[], item: T) => {
		const index = list.indexOf(item);
		if (index !== -1) list.splice(index, 1);
	};
	const post = (channelId: string, fields: Partial<APIMessage>) => {
		const message = fake.message("", {
			timestamp: new Date().toISOString(),
			...wire(fields),
			channel_id: channelId,
		});
		messagesOf(channelId).push(message);
		return message;
	};

	const guildObject = () => ({
		name: "Test Server",
		owner_id: "0",
		features: [],
		rules_channel_id: null,
		public_updates_channel_id: null,
		system_channel_id: null,
		...options.guild,
		id,
		roles,
	});

	const handlers = {
		"users.getCurrent": () => bot,
		"users.getGuilds": () => {
			const { name, features } = guildObject();
			return [{ id, name, features, icon: null, owner: false }];
		},

		"guilds.get": (guildId: string) => {
			checkGuild(guildId);
			return guildObject();
		},

		"guilds.getRoles": (guildId: string) => {
			checkGuild(guildId);
			return roles;
		},
		"guilds.getRole": roleById,
		"guilds.createRole": (guildId: string, body: Partial<APIRole> = {}) => {
			checkGuild(guildId);
			const created = newRole(
				{ ...body, name: body.name ?? "new role", id: fakeId() },
				1,
			);
			roles.push(created);
			return created;
		},
		"guilds.editRole": (
			guildId: string,
			roleId: string,
			body: Partial<APIRole>,
		) => Object.assign(roleById(guildId, roleId), wire(body)),
		"guilds.deleteRole": (guildId: string, roleId: string) => {
			remove(roles, roleById(guildId, roleId));
			for (const { roles: held } of members) remove(held, roleId);
			for (const c of channels) {
				c.permission_overwrites = c.permission_overwrites.filter(
					(overwrite) => overwrite.id !== roleId,
				);
			}
		},

		"guilds.getMember": memberById,
		"guilds.getMembers": (
			guildId: string,
			// One member is Discord's own default.
			{ limit = 1, after = "0" }: { limit?: number; after?: string } = {},
		) => {
			checkGuild(guildId);
			return members
				.filter((m) => compareIds(m.user.id, after) > 0)
				.sort((a, b) => compareIds(a.user.id, b.user.id))
				.slice(0, checkLimit(limit, 1000));
		},
		"guilds.editMember": (
			guildId: string,
			userId: string,
			body: Partial<APIGuildMember> = {},
		) => {
			const found = memberById(guildId, userId);
			for (const roleId of body.roles ?? []) roleById(guildId, roleId);
			return Object.assign(found, wire(body));
		},
		"guilds.addRoleToMember": (
			guildId: string,
			userId: string,
			roleId: string,
		) => {
			const { roles: held } = memberById(guildId, userId);
			roleById(guildId, roleId);
			if (!held.includes(roleId)) held.push(roleId);
		},
		"guilds.removeRoleFromMember": (
			guildId: string,
			userId: string,
			roleId: string,
		) => {
			const { roles: held } = memberById(guildId, userId);
			roleById(guildId, roleId);
			remove(held, roleId);
		},
		"guilds.removeMember": (guildId: string, userId: string) => {
			remove(members, memberById(guildId, userId));
		},
		"guilds.banUser": (guildId: string, userId: string) => {
			checkGuild(guildId);
			// Someone who isn't on the server can be banned too.
			const found = members.find((m) => m.user.id === userId);
			if (found) remove(members, found);
			bans.add(userId);
		},
		"guilds.unbanUser": (guildId: string, userId: string) => {
			checkGuild(guildId);
			if (!bans.delete(userId)) throw unknown("Ban", 10026);
		},

		"guilds.getChannels": (guildId: string) => {
			checkGuild(guildId);
			return channels;
		},
		"guilds.createChannel": (guildId: string, body: Named<FakeChannel>) => {
			checkGuild(guildId);
			if (body.parent_id) channelById(body.parent_id);
			const created = newChannel({ ...body, id: fakeId() }, channels.length);
			channels.push(created);
			return created;
		},
		"channels.get": channelById,
		"channels.edit": (channelId: string, body: Partial<FakeChannel>) =>
			Object.assign(channelById(channelId), wire(body)),
		"channels.delete": (channelId: string) => {
			const found = channelById(channelId);
			remove(channels, found);
			messages.delete(channelId);
			for (const child of channels) {
				if (child.parent_id === channelId) child.parent_id = null;
			}
			return found;
		},
		"channels.editPermissionOverwrite": (
			channelId: string,
			overwriteId: string,
			body: { type: OverwriteType; allow?: string; deny?: string },
		) => {
			const found = channelById(channelId);
			if (body.type === OverwriteType.Role) roleById(id, overwriteId);
			found.permission_overwrites = [
				...found.permission_overwrites.filter((o) => o.id !== overwriteId),
				{
					id: overwriteId,
					type: body.type,
					allow: body.allow ?? "0",
					deny: body.deny ?? "0",
				},
			];
		},
		"channels.deletePermissionOverwrite": (
			channelId: string,
			overwriteId: string,
		) => {
			const found = channelById(channelId);
			const kept = found.permission_overwrites.filter(
				(o) => o.id !== overwriteId,
			);
			if (kept.length === found.permission_overwrites.length)
				throw unknown("Overwrite", 10009);
			found.permission_overwrites = kept;
		},

		"channels.getMessages": (
			channelId: string,
			query: {
				limit?: number;
				before?: string;
				after?: string;
				around?: string;
			} = {},
		) => {
			const limit = checkLimit(query.limit ?? 50, 100);
			const list = [...messagesOf(channelId)].sort((a, b) =>
				compareIds(a.id, b.id),
			);
			const { before, after, around } = query;
			const older = (than: string) =>
				list.filter((m) => compareIds(m.id, than) < 0);
			const newer = (than: string) =>
				list.filter((m) => compareIds(m.id, than) > 0);
			let page = list.slice(-limit);
			if (around) {
				const half = Math.floor(limit / 2);
				page = [
					...older(around).slice(-half || list.length),
					...list.filter((m) => m.id === around),
					...newer(around).slice(0, half),
				].slice(-limit);
			} else if (before) page = older(before).slice(-limit);
			// The ones right after it, not the newest.
			else if (after) page = newer(after).slice(0, limit);
			return page.reverse();
		},
		"channels.getMessage": messageById,
		"channels.createMessage": (channelId: string, body: MessageBody) => {
			channelById(channelId);
			if (isEmpty(body))
				throw discordError(50006, "Cannot send an empty message", 400);
			checkLayoutFlag(body);
			const { files: _files, sticker_ids: _stickers, ...fields } = body;
			return post(channelId, { ...fields, author: bot });
		},
		"channels.editMessage": (
			channelId: string,
			messageId: string,
			{ files: _files, ...body }: MessageBody,
		) => {
			const found = ownMessage(channelId, messageId);
			checkLayoutFlag(body, found);
			return Object.assign(found, wire(body), {
				content: body.content === null ? "" : (body.content ?? found.content),
				// The layout flag stays on, whatever the edit says.
				flags:
					(body.flags ?? found.flags ?? 0) |
					((found.flags ?? 0) & MessageFlags.IsComponentsV2),
				edited_timestamp: new Date().toISOString(),
			});
		},
		"channels.deleteMessage": (channelId: string, messageId: string) => {
			remove(messagesOf(channelId), messageById(channelId, messageId));
		},
		"channels.bulkDeleteMessages": (channelId: string, ids: string[]) => {
			messages.set(
				channelId,
				messagesOf(channelId).filter((m) => !ids.includes(m.id)),
			);
		},
		"channels.crosspostMessage": (channelId: string, messageId: string) => {
			if (channelById(channelId).type !== ChannelType.GuildAnnouncement) {
				throw discordError(
					50024,
					"Cannot execute action on this channel type",
					400,
				);
			}
			const found = messageById(channelId, messageId);
			found.flags = (found.flags ?? 0) | MessageFlags.Crossposted;
			return found;
		},
	};

	const responses = Object.fromEntries(
		Object.entries(handlers).map(([method, handler]) => [
			method,
			(...args: unknown[]) => {
				const result = (handler as (...a: unknown[]) => unknown)(...args);
				// A copy, so a handler can't change the server by editing it.
				return result === undefined ? undefined : wire(result);
			},
		]),
	);

	return {
		id,
		botId,
		api: fakeApi({ ...responses, ...options.responses } as FakeResponses),
		roles,
		channels,
		members,
		get bans() {
			return [...bans];
		},
		role,
		channel,
		member,
		messages: (wanted) => messagesOf(channel(wanted).id),
		post: (wanted, content, overrides) =>
			post(channel(wanted).id, { content, ...overrides }),
	};
}
