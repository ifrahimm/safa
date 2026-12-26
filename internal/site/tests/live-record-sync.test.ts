import { describe, expect, test } from "bun:test"

const { SYSTEMD_STALE_AFTER_MS, filterFreshSystemdRecords, removeById, upsertById } = await import(
	"../src/features/live/record-sync"
)

describe("upsertById", () => {
	test("appends a new record", () => {
		const items = [{ id: "a", v: 1 }]
		expect(upsertById(items, { id: "b", v: 2 })).toEqual([
			{ id: "a", v: 1 },
			{ id: "b", v: 2 },
		])
		// does not mutate the input
		expect(items).toEqual([{ id: "a", v: 1 }])
	})

	test("replaces a matching record in place without reordering", () => {
		const items = [
			{ id: "a", v: 1 },
			{ id: "b", v: 2 },
		]
		expect(upsertById(items, { id: "a", v: 9 })).toEqual([
			{ id: "a", v: 9 },
			{ id: "b", v: 2 },
		])
		expect(items[0].v).toBe(1)
	})
})

describe("removeById", () => {
	test("removes a matching record", () => {
		expect(removeById([{ id: "a" }, { id: "b" }], "a")).toEqual([{ id: "b" }])
	})

	test("returns the input when the id is unknown", () => {
		const items = [{ id: "a" }, { id: "b" }]
		expect(removeById(items, "missing")).toEqual(items)
		expect(removeById(items, "missing")).toBe(items)
	})
})

describe("filterFreshSystemdRecords", () => {
	test("drops stale services from a disconnected host relative to the newest updated row", () => {
		const newest = 1_700_000_000_000
		const records = [
			{ id: "live-1", updated: newest },
			{ id: "stale-1", updated: newest - 120_000 },
			{ id: "live-2", updated: newest - 15_000 },
			{ id: "at-window", updated: newest - SYSTEMD_STALE_AFTER_MS },
			{ id: "inside-window", updated: newest - SYSTEMD_STALE_AFTER_MS + 1 },
			{ id: "stale-2", updated: newest - 5 * 60 * 1000 },
		]
		expect(filterFreshSystemdRecords(records)).toEqual([
			{ id: "live-1", updated: newest },
			{ id: "live-2", updated: newest - 15_000 },
			{ id: "inside-window", updated: newest - SYSTEMD_STALE_AFTER_MS + 1 },
		])
	})

	test("uses the actual newest timestamp regardless of input order and does not mutate input", () => {
		const newest = 2_000_000
		const records = [
			{ id: "older", updated: newest - 10_000 },
			{ id: "newest", updated: newest },
		]
		const snapshot = [...records]
		expect(filterFreshSystemdRecords(records)).toEqual([...records])
		expect(filterFreshSystemdRecords([...records].reverse())).toEqual([...records].reverse())
		expect(records).toEqual(snapshot)
	})

	test("handles empty and missing/invalid timestamps safely", () => {
		expect(filterFreshSystemdRecords([])).toEqual([])
		expect(
			filterFreshSystemdRecords([
				{ id: "valid", updated: 100_000 },
				{ id: "missing", updated: Number.NaN },
				{ id: "infinite", updated: Number.POSITIVE_INFINITY },
			])
		).toEqual([{ id: "valid", updated: 100_000 }])
	})
})
