export const SYSTEMD_STALE_AFTER_MS = 70_000

/**
 * Drops stale systemd service rows by comparing each record against the newest
 * `updated` timestamp in the fetched list. Rows from disconnected hosts remain
 * in the database until cleanup; filtering with the upstream 70s window keeps
 * them out of live Map counts and rendering.
 */
export function filterFreshSystemdRecords<T extends { updated: number }>(records: T[]): T[] {
	let lastUpdated = Number.NEGATIVE_INFINITY
	for (const record of records) {
		if (Number.isFinite(record.updated)) {
			lastUpdated = Math.max(lastUpdated, record.updated)
		}
	}
	return records.filter(
		(record) => Number.isFinite(record.updated) && lastUpdated - record.updated < SYSTEMD_STALE_AFTER_MS
	)
}

/** Insert or replace a record by id without mutating the input array. */
export function upsertById<T extends { id: string }>(items: T[], item: T): T[] {
	const index = items.findIndex((existing) => existing.id === item.id)
	if (index === -1) return [...items, item]
	const next = items.slice()
	next[index] = item
	return next
}

/** Remove a record by id without mutating the input array. */
export function removeById<T extends { id: string }>(items: T[], id: string): T[] {
	const index = items.findIndex((item) => item.id === id)
	if (index === -1) return items
	return [...items.slice(0, index), ...items.slice(index + 1)]
}
