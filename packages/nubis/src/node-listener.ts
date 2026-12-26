import type { IncomingMessage, ServerResponse } from "node:http";

export interface NodeListenerOptions {
	/**
	 * The largest request body to accept, in bytes; anything bigger gets a 413.
	 * Defaults to 1 MiB, well above what Discord sends. A signature can only be
	 * checked once the whole body is in, so this bounds what a stranger's
	 * request can make the server hold in memory.
	 */
	readonly maxBodyBytes?: number;
}

export const DEFAULT_MAX_BODY_BYTES = 1024 * 1024;

/** The request's body, or `undefined` as soon as it turns out to be over `limit`. */
function readBody(
	incoming: IncomingMessage,
	limit: number,
): Promise<Buffer | undefined> {
	return new Promise((resolve, reject) => {
		if (Number(incoming.headers["content-length"]) > limit) {
			return resolve(undefined);
		}
		const chunks: Buffer[] = [];
		let size = 0;
		const onData = (chunk: Buffer) => {
			size += chunk.length;
			if (size > limit) {
				// Not `for await`: leaving that loop destroys the socket before
				// the 413 can be sent.
				incoming.off("data", onData);
				incoming.pause();
				chunks.length = 0;
				return resolve(undefined);
			}
			chunks.push(chunk);
		};
		incoming.on("data", onData);
		incoming.once("end", () => resolve(Buffer.concat(chunks)));
		incoming.once("error", reject);
		incoming.once("close", () =>
			reject(new Error("The client closed the connection mid-request.")),
		);
	});
}

/**
 * Adapts a fetch-style handler (`Request` in, `Response` out) to a
 * `node:http` listener:
 *
 *     createServer(toNodeListener(createInteractionHandler({ ... }))).listen(3000);
 */
export function toNodeListener(
	handler: (request: Request) => Promise<Response>,
	options: NodeListenerOptions = {},
): (request: IncomingMessage, response: ServerResponse) => void {
	const maxBodyBytes = options.maxBodyBytes ?? DEFAULT_MAX_BODY_BYTES;
	return (incoming, outgoing) => {
		void (async () => {
			try {
				const body = await readBody(incoming, maxBodyBytes);
				if (body === undefined) {
					outgoing.writeHead(413, {
						"content-type": "text/plain",
						connection: "close",
					});
					// The rest of the body is never read, so the connection can't be reused.
					outgoing.end("Request body too large", () => incoming.destroy());
					return;
				}
				const headers = new Headers();
				for (const [name, value] of Object.entries(incoming.headers)) {
					if (typeof value === "string") headers.set(name, value);
					else if (Array.isArray(value)) headers.set(name, value.join(", "));
				}
				const method = incoming.method ?? "GET";
				const request = new Request(
					`http://${incoming.headers.host ?? "localhost"}${incoming.url ?? "/"}`,
					{
						method,
						headers,
						body: method === "GET" || method === "HEAD" ? undefined : body,
					},
				);
				const response = await handler(request);
				// Read before the headers go out: a failure here can still be a 500.
				const payload = Buffer.from(await response.arrayBuffer());
				outgoing.writeHead(
					response.status,
					Object.fromEntries(response.headers.entries()),
				);
				outgoing.end(payload);
			} catch (error) {
				outgoing.writeHead(500, { "content-type": "text/plain" });
				outgoing.end("Internal error");
				console.error(error);
			}
		})();
	};
}
