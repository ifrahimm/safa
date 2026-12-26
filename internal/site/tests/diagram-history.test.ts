import { describe, expect, test } from "bun:test"
import {
	HISTORY_LIMIT,
	initHistory,
	isDiagramDirty,
	recordHistory,
	redoHistory,
	undoHistory,
} from "../src/features/diagrams/history"
import type { DiagramDocument } from "../src/features/diagrams/document"

function makeDocument(index: number): DiagramDocument {
	return {
		version: 1,
		viewport: { x: 0, y: 0, zoom: 1 },
		nodes: [
			{
				id: "card-1",
				kind: "node",
				position: { x: index * 10, y: index * 5 },
				data: { label: `Card ${index}`, type: "generic" },
			},
		],
		edges: [{ id: "e1", source: "card-1", target: "card-1", style: "default" }],
	}
}

describe("initHistory", () => {
	test("starts with empty past and future", () => {
		const document = makeDocument(0)
		const history = initHistory(document)
		expect(history).toEqual({ past: [], present: document, future: [] })
		expect(history.present).toBe(document)
	})
})

describe("recordHistory", () => {
	test("pushes present to past, sets new present, and clears future", () => {
		const doc1 = makeDocument(1)
		const doc2 = makeDocument(2)
		const doc3 = makeDocument(3)

		let history = initHistory(doc1)
		history = recordHistory(history, doc2)
		expect(history.past).toEqual([doc1])
		expect(history.present).toBe(doc2)
		expect(history.future).toEqual([])

		history = recordHistory(history, doc3)
		expect(history.past).toEqual([doc1, doc2])
		expect(history.present).toBe(doc3)

		history = undoHistory(history)
		expect(history.present).toBe(doc2)
		expect(history.future).toEqual([doc3])

		const doc4 = makeDocument(4)
		const next = recordHistory(history, doc4)
		expect(next.past).toEqual([doc1, doc2])
		expect(next.present).toBe(doc4)
		expect(next.future).toEqual([])
		expect(history.present).toBe(doc2)
		expect(history.future).toEqual([doc3])
	})

	test("does not add history entries for identical documents", () => {
		const document = makeDocument(1)
		const history = initHistory(document)

		const sameReference = recordHistory(history, document)
		expect(sameReference).toBe(history)
		expect(sameReference.past).toEqual([])

		const equalClone = JSON.parse(JSON.stringify(document)) as DiagramDocument
		const sameJson = recordHistory(history, equalClone)
		expect(sameJson.past).toEqual([])
		expect(sameJson.present).toBe(document)
	})

	test("treats documents with differently ordered keys as identical", () => {
		const document = makeDocument(1)
		const reordered: DiagramDocument = {
			nodes: [
				{
					data: { type: "generic", label: "Card 1" },
					position: { y: 5, x: 10 },
					kind: "node",
					id: "card-1",
				},
			],
			edges: [{ style: "default", target: "card-1", source: "card-1", id: "e1" }],
			viewport: { zoom: 1, y: 0, x: 0 },
			version: 1,
		}

		expect(isDiagramDirty(reordered, document)).toBe(false)
		const history = initHistory(document)
		expect(recordHistory(history, reordered)).toBe(history)
	})

	test("caps past entries at HISTORY_LIMIT and drops the oldest", () => {
		expect(HISTORY_LIMIT).toBe(50)
		const documents = Array.from({ length: HISTORY_LIMIT + 11 }, (_, index) => makeDocument(index))
		let history = initHistory(documents[0])
		for (let index = 1; index < documents.length; index += 1) {
			history = recordHistory(history, documents[index])
		}
		expect(history.past).toHaveLength(HISTORY_LIMIT)
		expect(history.past[0]).toBe(documents[10])
		expect(history.past[HISTORY_LIMIT - 1]).toBe(documents[59])
		expect(history.present).toBe(documents[60])
	})
})

describe("undoHistory and redoHistory", () => {
	test("returns the same state at history boundaries", () => {
		const document = makeDocument(0)
		const initial = initHistory(document)
		expect(undoHistory(initial)).toBe(initial)
		expect(redoHistory(initial)).toBe(initial)

		const changed = recordHistory(initial, makeDocument(1))
		const undone = undoHistory(changed)
		expect(undone.present).toBe(document)
		expect(undone.past).toEqual([])
		expect(undone.future).toEqual([changed.present])
		expect(undoHistory(undone)).toBe(undone)

		const redone = redoHistory(undone)
		expect(redone.present).toBe(changed.present)
		expect(redone.past).toEqual([document])
		expect(redone.future).toEqual([])
		expect(redoHistory(redone)).toBe(redone)
	})

	test("moves through multiple snapshots and restores the original document", () => {
		const docs = [makeDocument(0), makeDocument(1), makeDocument(2), makeDocument(3)]
		let history = initHistory(docs[0])
		for (const doc of docs.slice(1)) history = recordHistory(history, doc)

		history = undoHistory(history)
		expect(history.present).toBe(docs[2])
		history = undoHistory(history)
		expect(history.present).toBe(docs[1])
		history = undoHistory(history)
		expect(history.present).toBe(docs[0])
		expect(history.past).toEqual([])
		expect(history.future).toEqual([docs[1], docs[2], docs[3]])

		history = redoHistory(history)
		expect(history.present).toBe(docs[1])
		expect(history.past).toEqual([docs[0]])
		history = redoHistory(history)
		expect(history.present).toBe(docs[2])
		history = redoHistory(history)
		expect(history.present).toBe(docs[3])
		expect(history.past).toEqual([docs[0], docs[1], docs[2]])
		expect(history.future).toEqual([])
	})
})

describe("isDiagramDirty", () => {
	test("is false for identical documents and viewport-only changes", () => {
		const document = makeDocument(1)
		expect(isDiagramDirty(document, document)).toBe(false)
		expect(isDiagramDirty({ ...document, viewport: { x: 120, y: -40, zoom: 2 } }, document)).toBe(false)
		expect(isDiagramDirty(document, { ...document, viewport: { x: 1, y: 2, zoom: 0.5 } })).toBe(false)
	})

	test("detects moved nodes, changed labels, and changed edges", () => {
		const document = makeDocument(1)

		const moved: DiagramDocument = {
			...document,
			nodes: [
				{
					...document.nodes[0],
					position: { x: 999, y: 5 },
				},
			],
		}
		expect(isDiagramDirty(moved, document)).toBe(true)

		const relabeled: DiagramDocument = {
			...document,
			nodes: [
				{
					...document.nodes[0],
					data: { label: "Changed", type: "generic" },
				},
			],
		}
		expect(isDiagramDirty(relabeled, document)).toBe(true)

		const edgeChanged: DiagramDocument = {
			...document,
			edges: [{ ...document.edges[0], style: "emphasis" }],
		}
		expect(isDiagramDirty(edgeChanged, document)).toBe(true)

		const addedNode: DiagramDocument = {
			...document,
			nodes: [
				...document.nodes,
				{
					id: "card-2",
					kind: "node",
					position: { x: 0, y: 0 },
					data: { label: "Extra", type: "generic" },
				},
			],
		}
		expect(isDiagramDirty(addedNode, document)).toBe(true)
	})
})
