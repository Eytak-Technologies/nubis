import {
	AllowedMentionsTypes,
	type APIAllowedMentions,
	type APIEmbed,
	type APIInteractionResponseCallbackData,
} from "discord-api-types/v10";
import { NubisError } from "./errors";
import {
	checkLayout,
	hasLayout,
	type LayoutComponent,
	type MessageComponent,
	shownFiles,
	text,
} from "./layout";
import { type ActionRow, type ComponentInput, packRows } from "./rows";

export type { ActionRow, ComponentInput } from "./rows";

/** Anything a message's `components` takes. */
export type MessageComponentInput = ComponentInput | LayoutComponent;

export interface ReplyOptions {
	readonly content?: string;
	/**
	 * Buttons and selects: bare buttons are packed five to a row, and each
	 * select menu gets its own row.
	 *
	 * Or a whole layout, with `text()`, `section()`, `container()` and the
	 * others. Then the components are the message: text goes in `text()`, not
	 * `content`, and there are no embeds.
	 */
	readonly components?: readonly MessageComponentInput[];
	readonly embeds?: readonly APIEmbed[];
	/**
	 * Only the person who used the command or component sees the reply.
	 * Defaults to the command's `ephemeral` setting.
	 */
	readonly ephemeral?: boolean;
	/**
	 * Who the message may ping. Nubis only pings mentioned users by default,
	 * never @everyone, @here or roles, so echoing user input can't mass-ping.
	 */
	readonly allowedMentions?: APIAllowedMentions;
	/** Files to attach, up to ten. Embeds can show them with `attachment://<name>`. */
	readonly files?: readonly ReplyFile[];
}

/**
 * A Blob, as far as Nubis needs one. Core builds without DOM or Node types;
 * every runtime's Blob and File fit this.
 */
export interface BlobLike {
	readonly size: number;
	readonly type: string;
	arrayBuffer(): Promise<ArrayBuffer>;
}

/** A file attached to a reply. */
export interface ReplyFile {
	/** The file name Discord shows, e.g. "report.png". */
	readonly name: string;
	/** The contents: bytes, a Blob, or text. */
	readonly data: Uint8Array | ArrayBuffer | BlobLike | string;
	/** Alt text for images. */
	readonly description?: string;
	readonly contentType?: string;
}

export type ReplyInput = string | ReplyOptions;

/** A reply in the shape transports send to Discord. */
export interface ReplyMessage {
	readonly content: string | undefined;
	readonly components: readonly MessageComponent[] | undefined;
	/** Built from layout components (Discord calls it Components V2). */
	readonly layout: boolean;
	readonly embeds: readonly APIEmbed[] | undefined;
	/** `undefined` means "use the default for this interaction". */
	readonly ephemeral: boolean | undefined;
	readonly allowedMentions: APIAllowedMentions;
	readonly files: readonly ReplyFile[] | undefined;
}

// Discord's limit on attachments per message.
const MAX_FILES = 10;

export const DEFAULT_ALLOWED_MENTIONS: APIAllowedMentions = {
	parse: [AllowedMentionsTypes.User],
};

// Discord's message flag for ephemeral messages.
const EPHEMERAL = 1 << 6;
/** Discord's flag for messages made of layout components. It can't be taken off. */
export const COMPONENTS_V2 = 1 << 15;

/** The body Discord takes for responses, edits and follow-ups. */
export function toMessageBody(
	message: ReplyMessage,
	ephemeral: boolean,
): APIInteractionResponseCallbackData {
	const flags =
		(ephemeral ? EPHEMERAL : 0) | (message.layout ? COMPONENTS_V2 : 0);
	return {
		...(message.content === undefined ? {} : { content: message.content }),
		...(message.components
			? { components: [...message.components] as ActionRow[] }
			: {}),
		...(message.embeds ? { embeds: [...message.embeds] } : {}),
		allowed_mentions: message.allowedMentions,
		...(flags ? { flags } : {}),
		// Each attachment's id matches the files[<id>] part of the upload.
		...(message.files
			? {
					attachments: message.files.map((file, id) => ({
						id,
						filename: file.name,
						...(file.description ? { description: file.description } : {}),
					})),
				}
			: {}),
	};
}

const MAX_ROWS = 5;

export function toActionRows(
	components: readonly ComponentInput[],
): ActionRow[] {
	const rows = packRows<ActionRow>(components);
	if (rows.length > MAX_ROWS) {
		throw new NubisError(
			`A message can have at most ${MAX_ROWS} rows of components (this one needs ${rows.length}).`,
		);
	}
	return rows;
}

function toLayout(
	components: readonly MessageComponentInput[],
	files: readonly ReplyFile[] | undefined,
): MessageComponent[] {
	const packed = packRows<LayoutComponent>(
		components as readonly (ComponentInput | LayoutComponent)[],
	);
	checkLayout(packed);
	const shown = shownFiles(packed);
	const hidden = files?.find(({ name }) => !shown.has(name));
	if (hidden) {
		throw new NubisError(
			`Nothing in the message shows the file "${hidden.name}". With layout components, Discord only shows files a component points to: add file("${hidden.name}"), or use "attachment://${hidden.name}" in a gallery() or thumbnail().`,
		);
	}
	return packed;
}

export function toReplyMessage(input: ReplyInput): ReplyMessage {
	const options: ReplyOptions =
		typeof input === "string" ? { content: input } : input;
	const files = options.files?.length ? options.files : undefined;
	if (files && files.length > MAX_FILES) {
		throw new NubisError(
			`A message can have at most ${MAX_FILES} files (this one has ${files.length}).`,
		);
	}
	const layout = hasLayout(options.components ?? []);
	if (layout && options.content) {
		throw new NubisError(
			"A message with layout components can't have content: put the text in a text() component.",
		);
	}
	if (layout && options.embeds?.length) {
		throw new NubisError(
			"A message with layout components can't have embeds: use a container() instead.",
		);
	}
	return {
		content: layout ? undefined : options.content,
		components:
			options.components &&
			(layout
				? toLayout(options.components, files)
				: toActionRows(options.components as readonly ComponentInput[])),
		layout,
		embeds: layout ? undefined : options.embeds,
		ephemeral: options.ephemeral,
		allowedMentions: options.allowedMentions ?? DEFAULT_ALLOWED_MENTIONS,
		files,
	};
}

/**
 * A plain message as a layout, for editing a message that already is one:
 * Discord never lets it go back.
 */
export function asLayout(message: ReplyMessage): ReplyMessage {
	if (message.layout) return message;
	if (message.embeds?.length) {
		throw new NubisError(
			"This message is made of layout components, and Discord doesn't let it go back to embeds: use a container() instead.",
		);
	}
	if (message.content === undefined && !message.components) return message;
	if (!message.content && !message.components?.length) {
		throw new NubisError(
			"This message is made of layout components, so taking them all away would leave it empty. Give it content or components.",
		);
	}
	return {
		...message,
		content: undefined,
		embeds: undefined,
		components: toLayout(
			[
				...(message.content ? [text(message.content)] : []),
				...(message.components ?? []),
			],
			message.files,
		),
		layout: true,
	};
}

/** Throws when a new message shows a file it doesn't carry. */
export function checkShownFiles(message: ReplyMessage): void {
	if (!message.layout) return;
	const attached = new Set(message.files?.map(({ name }) => name));
	for (const name of shownFiles(message.components ?? [])) {
		if (!attached.has(name)) {
			throw new NubisError(
				`The message shows "attachment://${name}", but its files don't include "${name}".`,
			);
		}
	}
}

/**
 * A message body for `api`, from the same input `reply()` takes:
 *
 *     await api.channels.createMessage(channelId, message({
 *       components: [container([text("# Release 2.0"), text(notes)])],
 *     }));
 *
 * It packs buttons into rows, sets the flag layout components need, and
 * applies the same checks and mention defaults as a reply.
 */
export function message(
	input: string | Omit<ReplyOptions, "ephemeral" | "files">,
): APIInteractionResponseCallbackData {
	return toMessageBody(toReplyMessage(input), false);
}
