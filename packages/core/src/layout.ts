import {
	type APIComponentInContainer,
	type APIContainerComponent,
	type APIFileComponent,
	type APIMediaGalleryComponent,
	type APIMediaGalleryItem,
	type APISectionComponent,
	type APISeparatorComponent,
	type APITextDisplayComponent,
	type APIThumbnailComponent,
	ComponentType,
	SeparatorSpacingSize,
} from "discord-api-types/v10";
import { NubisError } from "./errors";
import { type ActionRow, type ComponentInput, packRows } from "./rows";

// Newer than discord-api-types: a group of items people can open and close.
const COLLAPSIBLE = 24;

export interface CollapsibleComponent {
	readonly type: typeof COLLAPSIBLE;
	readonly id?: number;
	readonly items: readonly {
		readonly label: string;
		readonly description?: string;
		readonly expanded?: boolean;
		readonly components: readonly APIComponentInContainer[];
	}[];
}

/** A component that lays out a message, rather than one people click. */
export type LayoutComponent =
	| APITextDisplayComponent
	| APISectionComponent
	| APIMediaGalleryComponent
	| APIFileComponent
	| APISeparatorComponent
	| APIContainerComponent
	| CollapsibleComponent;

/** What can go in a collapsible item: anything but a container or collapsible. */
export type CollapsibleChild =
	ComponentInput | Exclude<APIComponentInContainer, ActionRow>;

/** What can go in a container: anything but another container. */
export type ContainerChild = CollapsibleChild | CollapsibleComponent;

/** A component at the top level of a message, as Discord takes it. */
export type MessageComponent = ActionRow | LayoutComponent;

// Discord's limits for layout components.
const MAX_COMPONENTS = 40;
const MAX_TEXT = 4000;
const MAX_ALT_TEXT = 1024;
const MAX_GALLERY = 10;
const MAX_SECTION_TEXTS = 3;
const MAX_ITEMS = 10;
const MAX_ITEM_TEXT = 100;

const ATTACHMENT = "attachment://";

function checkLength(value: string, max: number, what: string): void {
	if (value.length < 1 || value.length > max) {
		throw new NubisError(
			`${what} must be 1-${max} characters (got ${value.length}).`,
		);
	}
}

function checkMedia(url: string, where: string): void {
	if (!/^(https?|attachment):\/\/./.test(url)) {
		throw new NubisError(
			`${where}: "${url}" must be an https:// or http:// URL, or attachment://<name> for a file in the message.`,
		);
	}
}

/** Markdown text, up to 4,000 characters across a message. */
export function text(content: string): APITextDisplayComponent {
	checkLength(content, MAX_TEXT, "text()");
	return { type: ComponentType.TextDisplay, content };
}

export interface MediaOptions {
	/** Alt text, for people who can't see the image. */
	readonly description?: string;
	/** Blurs it until someone clicks. */
	readonly spoiler?: boolean;
}

function mediaFields(url: string, options: MediaOptions, where: string) {
	checkMedia(url, where);
	if (options.description) {
		checkLength(options.description, MAX_ALT_TEXT, `${where}: description`);
	}
	return {
		media: { url },
		...(options.description ? { description: options.description } : {}),
		...(options.spoiler ? { spoiler: true } : {}),
	};
}

/** A small image for the side of a `section()`. */
export function thumbnail(
	url: string,
	options: MediaOptions = {},
): APIThumbnailComponent {
	return {
		type: ComponentType.Thumbnail,
		...mediaFields(url, options, "thumbnail()"),
	};
}

/** Text with a button or a thumbnail beside it. */
export function section(config: {
	/** One to three blocks of Markdown. */
	readonly text: string | readonly string[];
	/** A button, a `linkButton()` or a `thumbnail()`. */
	readonly accessory: APISectionComponent["accessory"];
}): APISectionComponent {
	const blocks = typeof config.text === "string" ? [config.text] : config.text;
	if (blocks.length < 1 || blocks.length > MAX_SECTION_TEXTS) {
		throw new NubisError(
			`section() takes 1-${MAX_SECTION_TEXTS} blocks of text (got ${blocks.length}).`,
		);
	}
	return {
		type: ComponentType.Section,
		components: blocks.map(text),
		accessory: config.accessory,
	};
}

/** One to ten images or videos in a grid: URLs, or `{ url, description, spoiler }`. */
export function gallery(
	items: readonly (string | ({ readonly url: string } & MediaOptions))[],
): APIMediaGalleryComponent {
	if (items.length < 1 || items.length > MAX_GALLERY) {
		throw new NubisError(
			`gallery() takes 1-${MAX_GALLERY} items (got ${items.length}).`,
		);
	}
	return {
		type: ComponentType.MediaGallery,
		items: items.map((item): APIMediaGalleryItem => {
			const { url, ...options } =
				typeof item === "string" ? { url: item } : item;
			return mediaFields(url, options, "gallery()");
		}),
	};
}

/** Shows a file from the message's `files`, by its name. */
export function file(
	name: string,
	options: { readonly spoiler?: boolean } = {},
): APIFileComponent {
	return {
		type: ComponentType.File,
		file: {
			url: name.startsWith(ATTACHMENT) ? name : `${ATTACHMENT}${name}`,
		},
		...(options.spoiler ? { spoiler: true } : {}),
	};
}

/** Space between components, with a line across it unless `divider` is false. */
export function separator(
	options: {
		readonly divider?: boolean;
		readonly spacing?: "small" | "large";
	} = {},
): APISeparatorComponent {
	return {
		type: ComponentType.Separator,
		...(options.divider === false ? { divider: false } : {}),
		...(options.spacing === "large"
			? { spacing: SeparatorSpacingSize.Large }
			: {}),
	};
}

/** A box around other components, with an optional color down its side. */
export function container(
	components: readonly ContainerChild[],
	options: {
		/** 0x000000 to 0xffffff. */
		readonly accentColor?: number;
		readonly spoiler?: boolean;
	} = {},
): APIContainerComponent {
	const { accentColor } = options;
	if (components.length === 0) {
		throw new NubisError("container() needs at least one component.");
	}
	if (
		accentColor !== undefined &&
		!(
			Number.isInteger(accentColor) &&
			accentColor >= 0 &&
			accentColor <= 0xffffff
		)
	) {
		throw new NubisError(
			`container(): accentColor must be a number from 0x000000 to 0xffffff (got ${accentColor}).`,
		);
	}
	return {
		type: ComponentType.Container,
		components: packRows(components) as APIComponentInContainer[],
		...(accentColor === undefined ? {} : { accent_color: accentColor }),
		...(options.spoiler ? { spoiler: true } : {}),
	};
}

export interface CollapsibleItem {
	readonly label: string;
	readonly description?: string;
	/** Whether it starts open. Closed by default. */
	readonly expanded?: boolean;
	readonly components: readonly CollapsibleChild[];
}

/** One to ten items people can open and close, each for themselves. */
export function collapsible(
	items: readonly CollapsibleItem[],
): CollapsibleComponent {
	if (items.length < 1 || items.length > MAX_ITEMS) {
		throw new NubisError(
			`collapsible() takes 1-${MAX_ITEMS} items (got ${items.length}).`,
		);
	}
	return {
		type: COLLAPSIBLE,
		items: items.map((item) => {
			checkLength(item.label, MAX_ITEM_TEXT, "collapsible(): labels");
			const where = `collapsible() item "${item.label}"`;
			if (item.description) {
				checkLength(item.description, MAX_ITEM_TEXT, `${where}: description`);
			}
			if (item.components.length === 0) {
				throw new NubisError(`${where} needs at least one component.`);
			}
			return {
				label: item.label,
				...(item.description ? { description: item.description } : {}),
				...(item.expanded ? { expanded: true } : {}),
				components: packRows(item.components) as APIComponentInContainer[],
			};
		}),
	};
}

const LAYOUT_TYPES: ReadonlySet<number> = new Set([
	ComponentType.TextDisplay,
	ComponentType.Section,
	ComponentType.MediaGallery,
	ComponentType.File,
	ComponentType.Separator,
	ComponentType.Container,
	COLLAPSIBLE,
]);

/** Whether a message with these components needs Discord's Components V2 flag. */
export const hasLayout = (components: readonly { type: number }[]): boolean =>
	components.some(({ type }) => LAYOUT_TYPES.has(type));

interface AnyComponent {
	readonly type: number;
	readonly content?: string;
	readonly components?: readonly AnyComponent[];
	readonly accessory?: AnyComponent;
	readonly media?: { readonly url: string };
	readonly file?: { readonly url: string };
	readonly items?: readonly {
		readonly media?: { readonly url: string };
		readonly components?: readonly AnyComponent[];
	}[];
}

/** Every component in a message, nested ones included. */
function* walk(components: readonly AnyComponent[]): Generator<AnyComponent> {
	for (const component of components) {
		yield component;
		if (component.components) yield* walk(component.components);
		if (component.accessory) yield* walk([component.accessory]);
		for (const item of component.items ?? []) {
			if (item.components) yield* walk(item.components);
		}
	}
}

/** The limits Discord applies to a whole layout message. */
export function checkLayout(components: readonly MessageComponent[]): void {
	const all = [...walk(components as readonly AnyComponent[])];
	if (all.length > MAX_COMPONENTS) {
		throw new NubisError(
			`A message can have at most ${MAX_COMPONENTS} components, counting nested ones and rows of buttons (this one has ${all.length}).`,
		);
	}
	const length = all.reduce(
		(sum, { type, content }) =>
			type === ComponentType.TextDisplay ? sum + (content?.length ?? 0) : sum,
		0,
	);
	if (length > MAX_TEXT) {
		throw new NubisError(
			`The text in a message can be at most ${MAX_TEXT} characters in total (this one has ${length}).`,
		);
	}
}

/** The names of the uploaded files a layout shows. */
export function shownFiles(
	components: readonly MessageComponent[],
): Set<string> {
	const names = new Set<string>();
	const add = (url: string | undefined) => {
		if (url?.startsWith(ATTACHMENT)) names.add(url.slice(ATTACHMENT.length));
	};
	for (const component of walk(components as readonly AnyComponent[])) {
		add(component.media?.url);
		add(component.file?.url);
		for (const item of component.items ?? []) add(item.media?.url);
	}
	return names;
}
