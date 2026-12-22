import {
	type APIActionRowComponent,
	type APIButtonComponent,
	type APIComponentInMessageActionRow,
	type APISelectMenuComponent,
	ComponentType,
} from "discord-api-types/v10";

export type ActionRow = APIActionRowComponent<APIComponentInMessageActionRow>;

/** A button or select menu, or a row you've laid out yourself. */
export type ComponentInput =
	APIButtonComponent | APISelectMenuComponent | ActionRow;

const BUTTONS_PER_ROW = 5;

/**
 * Puts bare buttons in rows of five and each select menu in a row of its own.
 * Anything else, such as a layout component, stays where it is.
 */
export function packRows<T extends { readonly type: number }>(
	components: readonly (ComponentInput | T)[],
): (ActionRow | T)[] {
	const packed: (ActionRow | T)[] = [];
	let buttons: APIButtonComponent[] = [];

	const flushButtons = () => {
		if (buttons.length > 0) {
			packed.push({ type: ComponentType.ActionRow, components: buttons });
			buttons = [];
		}
	};

	for (const component of components) {
		switch (component.type) {
			case ComponentType.Button:
				buttons.push(component as APIButtonComponent);
				if (buttons.length === BUTTONS_PER_ROW) flushButtons();
				break;
			case ComponentType.StringSelect:
			case ComponentType.UserSelect:
			case ComponentType.RoleSelect:
			case ComponentType.MentionableSelect:
			case ComponentType.ChannelSelect:
				flushButtons();
				packed.push({
					type: ComponentType.ActionRow,
					components: [component as APISelectMenuComponent],
				});
				break;
			default:
				flushButtons();
				packed.push(component as ActionRow | T);
		}
	}
	flushButtons();
	return packed;
}
