import {
	type ErrorHandler,
	type NamedTask,
	type NubisApi,
	runTask,
} from "@nubisjs/core";

/** Time and timers, swappable in tests. */
export interface TaskClock {
	/** Milliseconds, never going backwards. */
	now(): number;
	/** Calls `run` after `ms`; the returned function cancels it. */
	schedule(run: () => void, ms: number): () => void;
}

const systemClock: TaskClock = {
	// Not Date.now(): a clock correction shouldn't bunch up or delay runs.
	now: () => performance.now(),
	schedule: (run, ms) => {
		const timer = setTimeout(run, ms);
		return () => clearTimeout(timer);
	},
};

/** How long stopping waits for tasks that are still running. */
const STOP_GRACE_MS = 5_000;

export interface RunningTasks {
	/** Cancels future runs, then waits up to five seconds for current ones. */
	stop(): Promise<void>;
}

/** The tasks whose `enabled` doesn't say no. */
export function enabledTasks(tasks: readonly NamedTask[]): NamedTask[] {
	return tasks.filter(
		({ definition }) => definition.config.enabled?.() !== false,
	);
}

/** Runs each task on its interval until stopped. */
export function startTasks(options: {
	readonly tasks: readonly NamedTask[];
	readonly api: NubisApi;
	readonly botId: string;
	readonly onError?: ErrorHandler;
	readonly clock?: TaskClock;
}): RunningTasks {
	const clock = options.clock ?? systemClock;
	const cancels = new Map<NamedTask, () => void>();
	const running = new Set<Promise<void>>();
	let stopped = false;

	const scheduleAt = (task: NamedTask, at: number) => {
		cancels.set(
			task,
			clock.schedule(
				() => {
					const work: Promise<void> = run(task, at).finally(() =>
						running.delete(work),
					);
					running.add(work);
				},
				Math.max(0, at - clock.now()),
			),
		);
	};

	const run = async (task: NamedTask, at: number) => {
		await runTask(task, options);
		if (stopped) return;
		// Stay on the task's own beat, dropping any runs this one overran.
		const every = task.definition.everyMs;
		const late = Math.max(0, clock.now() - at);
		scheduleAt(task, at + (Math.floor(late / every) + 1) * every);
	};

	const start = clock.now();
	for (const task of options.tasks) {
		const { config, everyMs } = task.definition;
		scheduleAt(task, config.runOnStart === false ? start + everyMs : start);
	}

	return {
		async stop() {
			stopped = true;
			for (const cancel of cancels.values()) cancel();
			if (running.size === 0) return;
			let giveUp = () => {};
			const grace = new Promise<void>((resolve) => {
				giveUp = clock.schedule(resolve, STOP_GRACE_MS);
			});
			await Promise.race([Promise.all(running), grace]);
			giveUp();
		},
	};
}
