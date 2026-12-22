import { task } from "../../../../packages/nubis/dist/index.js";

export default task({
	every: "1h",
	run: ({ api, botId }) =>
		api.channels.createMessage(botId, { content: "tick" }),
});
