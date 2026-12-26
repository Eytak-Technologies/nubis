import {
	type CommandTree,
	type ComponentDispatchOptions,
	type ComponentRegistry,
	type DispatchOptions,
	dispatch,
	dispatchAutocomplete,
	dispatchComponent,
	dispatchMenu,
	dispatchModal,
	type ErrorInfo,
	type MenuDefinition,
	type Transport,
} from "@nubisjs/core";
import {
	type APIInteraction,
	ApplicationCommandType,
	InteractionType,
} from "discord-api-types/v10";

/** The parts of a project that answer interactions. A loaded Project fits. */
export interface InteractionProject {
	readonly tree: CommandTree;
	readonly components: ComponentRegistry;
	readonly menus: readonly MenuDefinition[];
}

export type RouteOptions = DispatchOptions & ComponentDispatchOptions;

export interface RouteResult {
	readonly status: string;
	readonly error?: unknown;
}

/**
 * Sends an interaction to the dispatcher for its type. Shared by the HTTP
 * endpoint and the gateway bot, which differ only in their transport.
 *
 * Never rejects. Dispatchers handle what handlers throw, but answering can
 * fail too (Discord refuses an expired interaction, the network drops), and
 * one lost answer must not take down a bot serving everyone else.
 */
export async function routeInteraction(
	project: InteractionProject,
	interaction: APIInteraction,
	transport: Transport,
	options: RouteOptions,
): Promise<RouteResult> {
	try {
		return await toDispatcher(project, interaction, transport, options);
	} catch (error) {
		try {
			options.onError?.(error, { ...describe(interaction), interaction });
		} catch {
			// An error handler that throws has nowhere better to report to.
		}
		return { status: "error", error };
	}
}

/** What an interaction was for, as far as its payload says. */
function describe(
	interaction: APIInteraction,
): Pick<ErrorInfo, "kind" | "name"> {
	switch (interaction.type) {
		case InteractionType.ApplicationCommand:
			return interaction.data.type === ApplicationCommandType.ChatInput
				? { kind: "command", name: `/${interaction.data.name}` }
				: { kind: "menu", name: interaction.data.name };
		case InteractionType.ApplicationCommandAutocomplete:
			return { kind: "autocomplete", name: `/${interaction.data.name}` };
		// Only the id: the rest of a custom_id is state, which doesn't belong in logs.
		case InteractionType.MessageComponent:
			return { kind: "component", name: componentId(interaction.data) };
		case InteractionType.ModalSubmit:
			return { kind: "modal", name: componentId(interaction.data) };
		default:
			return { kind: "command", name: "unknown" };
	}
}

const componentId = (data: { readonly custom_id: string }) =>
	data.custom_id.split("~", 1)[0] ?? "";

function toDispatcher(
	project: InteractionProject,
	interaction: APIInteraction,
	transport: Transport,
	options: RouteOptions,
): Promise<RouteResult> {
	switch (interaction.type) {
		case InteractionType.ApplicationCommand:
			return interaction.data.type === ApplicationCommandType.ChatInput
				? dispatch(project.tree, interaction as never, transport, options)
				: dispatchMenu(project.menus, interaction as never, transport, options);
		case InteractionType.MessageComponent:
			return dispatchComponent(
				project.components,
				interaction,
				transport,
				options,
			);
		case InteractionType.ApplicationCommandAutocomplete:
			return dispatchAutocomplete(
				project.tree,
				interaction,
				transport,
				options,
			);
		case InteractionType.ModalSubmit:
			return dispatchModal(project.components, interaction, transport, options);
		default:
			return Promise.resolve({ status: "unsupported" });
	}
}
