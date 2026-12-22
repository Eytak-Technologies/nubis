import { describe, expect, test } from "bun:test";
import {
	buildCommandTree,
	createComponentRegistry,
	createEventRegistry,
	type NamedTask,
	type NubisApi,
	type TaskConfig,
	task,
} from "@nubisjs/core";
import type { GatewayDispatchPayload } from "discord-api-types/v10";
import { createBot, enabledTasks, startTasks, type TaskClock } from "./node";

/** Lets promise callbacks run; the fake clock never touches real timers. */
const settle = () => new Promise<void>((resolve) => setImmediate(resolve));

function fakeClock() {
	let time = 0;
	const timers = new Set<{ at: number; run: () => void }>();
	const clock: TaskClock = {
		now: () => time,
		schedule: (run, ms) => {
			const timer = { at: time + ms, run };
			timers.add(timer);
			return () => timers.delete(timer);
		},
	};
	/** Moves to `to` (in seconds), firing timers in order on the way. */
	const advance = async (to: number) => {
		for (;;) {
			const due = [...timers]
				.filter((timer) => timer.at <= to * 1000)
				.sort((a, b) => a.at - b.at)[0];
			if (!due) break;
			timers.delete(due);
			time = Math.max(time, due.at);
			due.run();
			await settle();
		}
		time = to * 1000;
	};
	return { clock, advance, seconds: () => time / 1000, timers };
}

const named = (config: TaskConfig, name = "job"): NamedTask => ({
	name,
	definition: task(config),
});

const start = (tasks: NamedTask[], clock: TaskClock, onError?: () => void) =>
	startTasks({ tasks, clock, api: {} as NubisApi, botId: "b1", onError });

describe("startTasks", () => {
	test("runs at once and then every interval, or waits one first", async () => {
		const time = fakeClock();
		const now: number[] = [];
		const later: number[] = [];
		start(
			[
				named({ every: "10s", run: () => now.push(time.seconds()) }),
				named({
					every: "10s",
					runOnStart: false,
					run: () => later.push(time.seconds()),
				}),
			],
			time.clock,
		);
		await time.advance(25);
		expect(now).toEqual([0, 10, 20]);
		expect(later).toEqual([10, 20]);
	});

	test("never overlaps: a slow run skips the ones it missed and keeps the beat", async () => {
		const time = fakeClock();
		const starts: number[] = [];
		let finish = () => {};
		start(
			[
				named({
					every: "10s",
					run: () => {
						starts.push(time.seconds());
						if (starts.length === 1)
							return new Promise<void>((resolve) => {
								finish = resolve;
							});
					},
				}),
			],
			time.clock,
		);
		await time.advance(25);
		expect(starts).toEqual([0]);
		finish();
		await settle();
		await time.advance(45);
		expect(starts).toEqual([0, 30, 40]);
	});

	test("an error is reported and the task runs again", async () => {
		const time = fakeClock();
		let runs = 0;
		let errors = 0;
		start(
			[
				named({
					every: "10s",
					run: () => {
						runs++;
						throw new Error("offline");
					},
				}),
			],
			time.clock,
			() => errors++,
		);
		await time.advance(15);
		expect([runs, errors]).toEqual([2, 2]);
	});

	test("stopping waits for a run to finish, and nothing runs after", async () => {
		const time = fakeClock();
		let runs = 0;
		let finish = () => {};
		const tasks = start(
			[
				named({
					every: "10s",
					run: () => {
						runs++;
						return new Promise<void>((resolve) => {
							finish = resolve;
						});
					},
				}),
			],
			time.clock,
		);
		await time.advance(1);
		let stopped = false;
		const stopping = tasks.stop().then(() => {
			stopped = true;
		});
		await settle();
		expect(stopped).toBe(false);
		finish();
		await stopping;
		await time.advance(60);
		expect(runs).toBe(1);
		expect(time.timers.size).toBe(0);
	});

	test("stopping gives up on a run that hangs after five seconds", async () => {
		const time = fakeClock();
		const tasks = start(
			[named({ every: "10s", run: () => new Promise(() => {}) })],
			time.clock,
		);
		await time.advance(1);
		const stopping = tasks.stop();
		await time.advance(6);
		await stopping;
	});
});

test("enabledTasks leaves out tasks that say no", () => {
	const run = () => {};
	const tasks = [
		named({ every: "1m", run }, "always"),
		named({ every: "1m", enabled: () => true, run }, "on"),
		named({ every: "1m", enabled: () => false, run }, "off"),
	];
	expect(enabledTasks(tasks).map(({ name }) => name)).toEqual(["always", "on"]);
});

test("a bot starts its tasks once, when connected, and stops them", async () => {
	const seen: string[] = [];
	let listener: (
		payload: GatewayDispatchPayload,
		shard: number,
	) => void = () => {};
	let connected = () => {};
	const bot = createBot({
		token: "t",
		project: {
			root: "/bot",
			files: [],
			tree: buildCommandTree([]),
			components: createComponentRegistry([]),
			menus: [],
			events: createEventRegistry([]),
			tasks: [
				named({ every: "1h", run: ({ botId }) => seen.push(botId) }),
				named({
					every: "1h",
					enabled: () => false,
					run: () => seen.push("off"),
				}),
			],
		},
		rest: {
			get: async () => [],
			post: async () => ({}),
			put: async () => ({}),
			patch: async () => ({}),
			delete: async () => ({}),
		},
		gateway: () => ({
			on: (_event, fn) => {
				listener = fn;
			},
			connect: () =>
				new Promise<void>((resolve) => {
					connected = resolve;
				}),
			destroy: () => {},
		}),
	});
	const wait = () => new Promise((resolve) => setTimeout(resolve, 10));
	const ready = (shard: number) =>
		listener(
			{ op: 0, s: 1, t: "READY", d: { user: { id: "b1" } } } as never,
			shard,
		);

	const starting = bot.start();
	ready(0);
	await wait();
	// Other shards are still connecting.
	expect(seen).toEqual([]);
	connected();
	await starting;
	await wait();
	expect(seen).toEqual(["b1"]);

	ready(0); // a reconnect
	await wait();
	expect(seen).toEqual(["b1"]);
	await bot.stop();
});
