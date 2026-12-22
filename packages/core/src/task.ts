import { missingApi, type NubisApi } from "./api";
import { type ErrorHandler, NubisError, reportError } from "./errors";

/** A length of time: "30s", "10m", "6h" or "1d". */
export type Duration = `${number}${"s" | "m" | "h" | "d"}`;

const UNIT_MS = { s: 1_000, m: 60_000, h: 3_600_000, d: 86_400_000 } as const;
const MIN_MS = UNIT_MS.s;
/** Timers overflow past 2^31-1 ms (24.8 days) and would fire immediately. */
const MAX_MS = 24 * UNIT_MS.d;

/** "10m" → 600000. Throws for anything that isn't a duration from 1s to 24d. */
export function durationMs(duration: string): number {
	const match = /^(\d+(?:\.\d+)?)([smhd])$/.exec(duration);
	const ms = match
		? Math.round(Number(match[1]) * UNIT_MS[match[2] as keyof typeof UNIT_MS])
		: Number.NaN;
	if (!(ms >= MIN_MS && ms <= MAX_MS)) {
		throw new NubisError(
			`"${duration}" isn't an interval a task can use. Write a number and a unit, from "1s" to "24d": "30s", "10m", "6h", "1d".`,
		);
	}
	return ms;
}

export interface TaskContext {
	/** The task's file name: "status-feed", or "reports/weekly" in a folder. */
	readonly name: string;
	/** Discord's API, to act on what the task finds. */
	readonly api: NubisApi;
	/** The bot's own user id, to recognise its messages. */
	readonly botId: string;
}

export interface TaskConfig {
	/** Time from the start of one run to the start of the next. */
	readonly every: Duration;
	/**
	 * Whether the first run is as soon as the bot is up (the default) or one
	 * interval later. Nothing is remembered across restarts, so a task that
	 * runs on start also runs on every deploy.
	 */
	readonly runOnStart?: boolean;
	/** Checked once at startup; return false to leave the task off. */
	readonly enabled?: () => boolean;
	readonly run: (context: TaskContext) => unknown;
}

export interface TaskDefinition {
	readonly kind: "task";
	readonly config: TaskConfig;
	readonly everyMs: number;
}

/** A task and the name its file gives it. */
export interface NamedTask {
	readonly name: string;
	readonly definition: TaskDefinition;
}

/**
 * Work the bot does on a timer:
 *
 *     export default task({
 *       every: "10m",
 *       run: ({ api }) => announceNewPosts(api),
 *     })
 *
 * A task never overlaps itself. When a run takes longer than `every`, the
 * runs it missed are skipped, not queued.
 */
export function task(config: TaskConfig): TaskDefinition {
	return { kind: "task", config, everyMs: durationMs(config.every) };
}

export interface TaskRunResult {
	readonly status: "handled" | "error";
	/** What the task threw, when status is "error". */
	readonly error?: unknown;
}

/** Runs a task once. Never rejects: errors go to `onError` and the result. */
export async function runTask(
	{ name, definition }: NamedTask,
	options: {
		readonly botId: string;
		readonly api?: NubisApi;
		readonly onError?: ErrorHandler;
	},
): Promise<TaskRunResult> {
	try {
		await definition.config.run({
			name,
			api: options.api ?? missingApi(),
			botId: options.botId,
		});
		return { status: "handled" };
	} catch (error) {
		reportError(options.onError, error, { kind: "task", name });
		return { status: "error", error };
	}
}
