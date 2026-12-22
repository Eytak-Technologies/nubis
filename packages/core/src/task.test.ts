import { describe, expect, test } from "bun:test";
import { type Duration, durationMs, NubisError, runTask, task } from "./index";

describe("durationMs", () => {
	test("reads seconds, minutes, hours and days", () => {
		expect(
			["30s", "10m", "1.5h", "24d"].map((text) => durationMs(text)),
		).toEqual([30_000, 600_000, 5_400_000, 24 * 86_400_000]);
	});

	test("refuses anything else, and what a timer can't hold", () => {
		for (const bad of ["", "10", "10 m", "-1m", "0s", "0.5s", "25d", "1w"]) {
			expect(() => durationMs(bad)).toThrow(NubisError);
		}
	});

	test("the type catches a missing or unknown unit", () => {
		const good: Duration = "10m";
		// @ts-expect-error no unit
		const noUnit: Duration = "10";
		// @ts-expect-error weeks aren't a unit
		const weeks: Duration = "1w";
		expect([good, noUnit, weeks]).toHaveLength(3);
	});
});

describe("runTask", () => {
	test("gives the task its name and the bot's id", async () => {
		const seen: unknown[] = [];
		const definition = task({
			every: "1m",
			run: ({ name, botId }) => seen.push(name, botId),
		});
		expect(
			await runTask({ name: "feed", definition }, { botId: "b1" }),
		).toEqual({ status: "handled" });
		expect(seen).toEqual(["feed", "b1"]);
	});

	test("reports what a task throws instead of rejecting", async () => {
		const error = new Error("offline");
		const reported: unknown[] = [];
		const definition = task({
			every: "1m",
			run: () => {
				throw error;
			},
		});
		const result = await runTask(
			{ name: "feed", definition },
			{ botId: "b1", onError: (...args) => reported.push(args) },
		);
		expect(result).toEqual({ status: "error", error });
		expect(reported).toEqual([[error, { kind: "task", name: "feed" }]]);
	});
});
