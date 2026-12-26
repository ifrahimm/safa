import type { DiagramDocument } from "./document"

export const HISTORY_LIMIT = 50

export interface DiagramHistory {
	past: DiagramDocument[]
	present: DiagramDocument
	future: DiagramDocument[]
}

function canonicalize(value: unknown): unknown {
	if (Array.isArray(value)) {
		return value.map((entry) => canonicalize(entry))
	}
	if (value && typeof value === "object") {
		const record = value as Record<string, unknown>
		const sorted: Record<string, unknown> = {}
		for (const key of Object.keys(record).sort()) {
			const entry = record[key]
			if (entry === undefined) continue
			sorted[key] = canonicalize(entry)
		}
		return sorted
	}
	return value
}

function canonicalJson(value: unknown): string {
	return JSON.stringify(canonicalize(value))
}

function diagramContent(document: DiagramDocument): {
	version: DiagramDocument["version"]
	nodes: DiagramDocument["nodes"]
	edges: DiagramDocument["edges"]
} {
	return { version: document.version, nodes: document.nodes, edges: document.edges }
}

function documentsEqual(a: DiagramDocument, b: DiagramDocument): boolean {
	if (a === b) return true
	return canonicalJson(a) === canonicalJson(b)
}

export function initHistory(document: DiagramDocument): DiagramHistory {
	return { past: [], present: document, future: [] }
}

export function recordHistory(state: DiagramHistory, next: DiagramDocument): DiagramHistory {
	if (documentsEqual(state.present, next)) return state
	const past = [...state.past, state.present]
	if (past.length > HISTORY_LIMIT) {
		past.splice(0, past.length - HISTORY_LIMIT)
	}
	return { past, present: next, future: [] }
}

export function undoHistory(state: DiagramHistory): DiagramHistory {
	if (state.past.length === 0) return state
	const previous = state.past[state.past.length - 1]
	return {
		past: state.past.slice(0, -1),
		present: previous,
		future: [state.present, ...state.future],
	}
}

export function redoHistory(state: DiagramHistory): DiagramHistory {
	if (state.future.length === 0) return state
	const next = state.future[0]
	return {
		past: [...state.past, state.present],
		present: next,
		future: state.future.slice(1),
	}
}

export function isDiagramDirty(current: DiagramDocument, saved: DiagramDocument): boolean {
	if (current === saved) return false
	return canonicalJson(diagramContent(current)) !== canonicalJson(diagramContent(saved))
}
