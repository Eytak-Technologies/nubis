import type { NubisApi } from "@nubisjs/core";

/** "channels.createMessage", "guilds.banUser", … from the typed `api`. */
type MethodsOf<Api> = {
	[N in keyof Api & string]: {
		[M in keyof Api[N] & string]: Api[N][M] extends (
			...args: never[]
		) => unknown
			? `${N}.${M}`
			: never;
	}[keyof Api[N] & string];
}[keyof Api & string];

/**
 * A method of `api`, as "namespace.method". The `nubis` package fills in the
 * names, so a typo is a type error; on its own, @nubisjs/testing takes any.
 */
export type ApiMethod = [keyof NubisApi] extends [never]
	? string
	: MethodsOf<NubisApi>;

export interface ApiCall {
	readonly method: ApiMethod;
	readonly args: readonly unknown[];
}

export type FakeResponses = {
	readonly [M in ApiMethod]?: unknown;
};

export type FakeApi = NubisApi & {
	/** Every call, in order, including ones that failed. */
	readonly calls: ApiCall[];
	/** The calls that would change something: everything but `get…` and `search…`. */
	readonly writes: ApiCall[];
	/** The calls to one method. */
	callsTo(method: ApiMethod): ApiCall[];
	/** Makes a method reject from now on, e.g. with a `discordError()`. */
	fail(method: ApiMethod, error: Error): void;
};

/**
 * An error shaped like the ones Discord's API client throws, with Discord's
 * error `code` and the HTTP `status`:
 *
 *     api.fail("guilds.createRole", discordError(50013, "Missing Permissions"));
 */
export function discordError(
	code: number,
	message: string,
	status = 403,
): Error & { readonly code: number; readonly status: number } {
	const error = Object.assign(new Error(message), { code, status });
	error.name = `DiscordAPIError[${code}]`;
	return error;
}

/**
 * An `api` that records calls instead of making them. Pass it with
 * `.with({ api })`; methods resolve to `{}` unless `responses` says otherwise:
 *
 *     const api = fakeApi({ "guilds.get": { id: "g1", name: "Test" } });
 *     await testCommand(ban).with({ api }).run({ user });
 *     expect(api.callsTo("guilds.banUser")).toHaveLength(1);
 *
 * For a server that remembers what changed, see `fakeGuild()`.
 */
export function fakeApi(responses: FakeResponses = {}): FakeApi {
	const answers = responses as Readonly<Record<string, unknown>>;
	const calls: ApiCall[] = [];
	const failures = new Map<string, Error>();
	const namespaces = new Map<string, unknown>();

	const namespace = (name: string) =>
		new Proxy(
			{},
			{
				get(_target, key) {
					if (typeof key === "symbol" || key === "then") return undefined;
					const method = `${name}.${key}`;
					return async (...args: unknown[]) => {
						calls.push({ method: method as ApiMethod, args });
						const failure = failures.get(method);
						if (failure) throw failure;
						const response = answers[method];
						return typeof response === "function"
							? (response as (...a: unknown[]) => unknown)(...args)
							: (response ?? {});
					};
				},
			},
		);

	const own: Readonly<Record<string, unknown>> = {
		calls,
		callsTo: (method: string) => calls.filter((call) => call.method === method),
		fail: (method: string, error: Error) => void failures.set(method, error),
	};

	return new Proxy(
		{},
		{
			get(_target, key) {
				if (typeof key === "symbol" || key === "then") return undefined;
				if (key === "writes") {
					return calls.filter(({ method }) => !/\.(get|search)/.test(method));
				}
				if (key in own) return own[key];
				if (!namespaces.has(key)) namespaces.set(key, namespace(key));
				return namespaces.get(key);
			},
		},
	) as FakeApi;
}
