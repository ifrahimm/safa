import { describe, expect, test } from "bun:test"
import { type DiagramDocument, createEmptyDocument } from "../src/features/diagrams/document"
import {
	type DiagramClient,
	type DiagramRecord,
	createDiagram,
	deleteDiagram,
	getDiagram,
	listDiagrams,
	saveDiagram,
	toDiagramSummary,
} from "../src/features/diagrams/repository"

function sampleDocument(): DiagramDocument {
	return {
		version: 1,
		viewport: { x: 10, y: -20, zoom: 1.25 },
		nodes: [
			{
				id: "zone-1",
				kind: "zone",
				position: { x: 0, y: 0 },
				size: { width: 360, height: 260 },
				data: { label: "Cluster", color: "blue" },
			},
			{
				id: "node-1",
				kind: "node",
				parentId: "zone-1",
				position: { x: 20, y: 30 },
				data: {
					label: "Web",
					type: "frontend",
					icon: "globe",
					binding: { kind: "system", systemId: "sys-1" },
				},
			},
			{
				id: "node-2",
				kind: "node",
				position: { x: 400, y: 0 },
				data: { label: "DB", type: "database" },
			},
		],
		edges: [{ id: "edge-1", source: "node-1", target: "node-2", style: "emphasis", label: "reads" }],
	}
}

function makeRecord(overrides: Partial<DiagramRecord> = {}): DiagramRecord {
	return {
		id: "diagram-1",
		collectionId: "pbc_diagrams",
		collectionName: "diagrams",
		user: "user-1",
		name: "Homelab",
		description: "Main architecture",
		document: sampleDocument(),
		created: "2026-01-01 00:00:00.000Z",
		updated: "2026-01-02 00:00:00.000Z",
		...overrides,
	}
}

interface FakeCalls {
	list: number
	get: string[]
	create: Array<{ user: string; name: string; description?: string; document: DiagramDocument }>
	update: Array<{
		id: string
		data: { name?: string; description?: string; document?: DiagramDocument }
	}>
	delete: string[]
}

function createFakeClient(initial: DiagramRecord[] = [], options: { userId?: string } = {}) {
	let records = initial.map((record) => ({ ...record }))
	let createdCount = 0
	const calls: FakeCalls = { list: 0, get: [], create: [], update: [], delete: [] }

	const client: DiagramClient = {
		userId: options.userId ?? "user-1",
		list() {
			calls.list += 1
			return Promise.resolve(records.map((record) => ({ ...record })))
		},
		get(id) {
			calls.get.push(id)
			const record = records.find((entry) => entry.id === id)
			if (!record) return Promise.reject(new Error(`Diagram ${id} not found`))
			return Promise.resolve({ ...record })
		},
		create(data) {
			calls.create.push(data)
			createdCount += 1
			const timestamp = `2026-02-${String(10 + createdCount).padStart(2, "0")} 00:00:00.000Z`
			const record: DiagramRecord = {
				id: `diagram-new-${createdCount}`,
				collectionId: "pbc_diagrams",
				collectionName: "diagrams",
				user: data.user,
				name: data.name,
				description: data.description ?? "",
				document: data.document,
				created: timestamp,
				updated: timestamp,
			}
			records.push(record)
			return Promise.resolve({ ...record })
		},
		update(id, data) {
			calls.update.push({ id, data })
			const index = records.findIndex((entry) => entry.id === id)
			if (index === -1) return Promise.reject(new Error(`Diagram ${id} not found`))
			const current = records[index]
			const updated: DiagramRecord = {
				...current,
				name: data.name ?? current.name,
				description: data.description ?? current.description,
				document: data.document ?? current.document,
				updated: "2026-03-01 12:00:00.000Z",
			}
			records = records.map((record, recordIndex) => (recordIndex === index ? updated : record))
			return Promise.resolve({ ...updated })
		},
		delete(id) {
			calls.delete.push(id)
			records = records.filter((record) => record.id !== id)
			return Promise.resolve()
		},
	}

	return { client, calls, records: () => records }
}

describe("toDiagramSummary", () => {
	test("parses a valid stored document and counts zones and cards", () => {
		const summary = toDiagramSummary(makeRecord())
		expect(summary.id).toBe("diagram-1")
		expect(summary.name).toBe("Homelab")
		expect(summary.description).toBe("Main architecture")
		expect(summary.updated).toBe("2026-01-02 00:00:00.000Z")
		expect(summary.nodeCount).toBe(3)
		expect(summary.document).toEqual(sampleDocument())
	})

	test("falls back to an empty document with zero nodes for malformed stored documents", () => {
		const malformed: unknown[] = [null, undefined, "oops", 42, [], { version: 2 }, { version: 1, nodes: "bad" }]
		for (const document of malformed) {
			const summary = toDiagramSummary(makeRecord({ document: document as DiagramDocument }))
			expect(summary.document).toEqual(createEmptyDocument())
			expect(summary.nodeCount).toBe(0)
			expect(summary.id).toBe("diagram-1")
			expect(summary.name).toBe("Homelab")
		}
	})

	test("normalizes stored documents through the schema and drops invalid elements", () => {
		const stored = {
			version: 1,
			unknown: "drop me",
			nodes: [
				{
					id: "zone-1",
					kind: "zone",
					position: { x: 0, y: 0 },
					size: { width: 300, height: 200 },
					data: { label: "Zone", color: "not-a-color" },
				},
				{
					id: "node-1",
					kind: "node",
					parentId: "missing-zone",
					position: { x: 1, y: 2 },
					data: { label: "Card", type: "bogus", icon: "nope" },
				},
			],
			edges: [{ id: "bad-edge", source: "node-1", target: "missing", style: "default" }],
		}
		const summary = toDiagramSummary(makeRecord({ document: stored as unknown as DiagramDocument }))
		expect(summary.document.version).toBe(1)
		expect(summary.document.nodes).toHaveLength(2)
		expect(summary.document.edges).toEqual([])
		expect(summary.nodeCount).toBe(2)
		const card = summary.document.nodes.find((node) => node.id === "node-1")
		expect(card?.kind).toBe("node")
		if (card?.kind === "node") {
			expect(card.parentId).toBeUndefined()
			expect(card.data.type).toBe("generic")
			expect(card.data.icon).toBeUndefined()
		}
	})

	test("trims descriptions and uses an empty string when absent or blank", () => {
		expect(toDiagramSummary(makeRecord({ description: "  spaced  " })).description).toBe("spaced")
		expect(toDiagramSummary(makeRecord({ description: undefined })).description).toBe("")
		expect(toDiagramSummary(makeRecord({ description: "   " })).description).toBe("")
	})
})

describe("listDiagrams", () => {
	test("maps every record and sorts by updated descending", async () => {
		const older = makeRecord({
			id: "old",
			name: "Old",
			updated: "2026-01-01 00:00:00.000Z",
			document: createEmptyDocument(),
		})
		const newer = makeRecord({ id: "new", name: "New", updated: "2026-03-01 00:00:00.000Z" })
		const middle = makeRecord({
			id: "mid",
			name: "Mid",
			updated: "2026-02-01 00:00:00.000Z",
			document: createEmptyDocument(),
		})
		const { client, calls } = createFakeClient([older, newer, middle])
		const summaries = await listDiagrams(client)
		expect(calls.list).toBe(1)
		expect(summaries.map((summary) => summary.id)).toEqual(["new", "mid", "old"])
		expect(summaries.map((summary) => summary.nodeCount)).toEqual([3, 0, 0])
		expect(summaries[0]?.name).toBe("New")
	})

	test("sorts mixed timezone timestamps by parsed instant descending", async () => {
		const later = makeRecord({ id: "later", updated: "2026-01-01T12:00:00+02:00" })
		const earlier = makeRecord({ id: "earlier", updated: "2026-01-01T09:00:00Z" })
		const { client } = createFakeClient([earlier, later])
		const summaries = await listDiagrams(client)
		expect(summaries.map((summary) => summary.id)).toEqual(["later", "earlier"])
	})

	test("returns an empty list for no records", async () => {
		const { client } = createFakeClient()
		expect(await listDiagrams(client)).toEqual([])
	})

	test("propagates client list errors", async () => {
		const { client } = createFakeClient()
		client.list = () => Promise.reject(new Error("network down"))
		await expect(listDiagrams(client)).rejects.toThrow("network down")
	})
})

describe("getDiagram", () => {
	test("returns a summary for the requested id", async () => {
		const { client, calls } = createFakeClient([makeRecord()])
		const summary = await getDiagram("diagram-1", client)
		expect(calls.get).toEqual(["diagram-1"])
		expect(summary.name).toBe("Homelab")
		expect(summary.nodeCount).toBe(3)
	})

	test("propagates client get errors", async () => {
		const { client } = createFakeClient()
		client.get = () => Promise.reject(new Error("missing record"))
		await expect(getDiagram("missing", client)).rejects.toThrow("missing record")
	})
})

describe("createDiagram", () => {
	test("passes the client user, default name, and default empty document", async () => {
		const { client, calls } = createFakeClient([], { userId: "user-42" })
		const summary = await createDiagram({}, client)
		expect(calls.create).toHaveLength(1)
		expect(calls.create[0]).toEqual({
			user: "user-42",
			name: "Untitled diagram",
			document: createEmptyDocument(),
		})
		expect(summary.id).toBe("diagram-new-1")
		expect(summary.name).toBe("Untitled diagram")
		expect(summary.description).toBe("")
		expect(summary.nodeCount).toBe(0)
		expect(summary.document).toEqual(createEmptyDocument())
	})

	test("trims supplied name and description and forwards the normalized document", async () => {
		const { client, calls } = createFakeClient()
		const rawDocument = {
			version: 1,
			extra: true,
			viewport: { x: 1, y: 2, zoom: 1.5 },
			nodes: [
				{
					id: "zone-1",
					kind: "zone",
					position: { x: 0, y: 0 },
					size: { width: 300, height: 200 },
					data: { label: "Zone", color: "green" },
				},
				{
					id: "node-1",
					kind: "node",
					position: { x: 5, y: 6 },
					data: { label: "Web", type: "frontend" },
				},
			],
			edges: [{ id: "orphan", source: "node-1", target: "missing", style: "default" }],
		} as unknown as DiagramDocument

		const summary = await createDiagram(
			{ name: "  My Diagram  ", description: "  Notes  ", document: rawDocument },
			client
		)

		expect(calls.create[0]?.name).toBe("My Diagram")
		expect(calls.create[0]?.description).toBe("Notes")
		expect(calls.create[0]?.document).toEqual({
			version: 1,
			viewport: { x: 1, y: 2, zoom: 1.5 },
			nodes: [
				{
					id: "zone-1",
					kind: "zone",
					position: { x: 0, y: 0 },
					size: { width: 300, height: 200 },
					data: { label: "Zone", color: "green" },
				},
				{
					id: "node-1",
					kind: "node",
					position: { x: 5, y: 6 },
					data: { label: "Web", type: "frontend" },
				},
			],
			edges: [],
		})
		expect(summary.name).toBe("My Diagram")
		expect(summary.description).toBe("Notes")
		expect(summary.nodeCount).toBe(2)
	})

	test("falls back to the default name when the supplied name is blank", async () => {
		const { client, calls } = createFakeClient()
		await createDiagram({ name: "   " }, client)
		expect(calls.create[0]?.name).toBe("Untitled diagram")
	})

	test("rejects invalid supplied documents with a readable error and does not create", async () => {
		const { client, calls } = createFakeClient()
		const invalidDocuments: unknown[] = [
			null,
			{ version: 2 },
			{ version: 1, nodes: "bad" },
			{ version: 1, edges: "bad" },
		]
		for (const document of invalidDocuments) {
			await expect(createDiagram({ document: document as DiagramDocument }, client)).rejects.toThrow(
				"Invalid diagram document"
			)
		}
		expect(calls.create).toHaveLength(0)
	})
})

describe("saveDiagram", () => {
	test("forwards name, description, and document and returns the updated summary", async () => {
		const { client, calls } = createFakeClient([makeRecord()])
		const document = sampleDocument()
		document.nodes.push({
			id: "node-3",
			kind: "node",
			position: { x: 10, y: 10 },
			data: { label: "New", type: "generic" },
		})

		const summary = await saveDiagram("diagram-1", { name: "Renamed", description: "Updated notes", document }, client)

		expect(calls.update).toHaveLength(1)
		expect(calls.update[0]?.id).toBe("diagram-1")
		expect(calls.update[0]?.data).toEqual({
			name: "Renamed",
			description: "Updated notes",
			document,
		})
		expect(summary.id).toBe("diagram-1")
		expect(summary.name).toBe("Renamed")
		expect(summary.description).toBe("Updated notes")
		expect(summary.updated).toBe("2026-03-01 12:00:00.000Z")
		expect(summary.nodeCount).toBe(4)
	})

	test("omits description from the update payload when not supplied so stored descriptions are preserved", async () => {
		const { client, calls } = createFakeClient([makeRecord({ description: "Keep me" })])
		const summary = await saveDiagram("diagram-1", { name: "Renamed", document: createEmptyDocument() }, client)
		expect(calls.update[0]?.data).toEqual({ name: "Renamed", document: createEmptyDocument() })
		expect(calls.update[0]?.data && "description" in calls.update[0].data).toBe(false)
		expect(summary.description).toBe("Keep me")
	})

	test("forwards an explicit blank description so stored descriptions can be cleared", async () => {
		const { client, calls } = createFakeClient([makeRecord({ description: "Old notes" })])
		const summary = await saveDiagram(
			"diagram-1",
			{ name: "Renamed", description: "", document: createEmptyDocument() },
			client
		)
		expect(calls.update[0]?.data).toEqual({
			name: "Renamed",
			description: "",
			document: createEmptyDocument(),
		})
		expect(summary.description).toBe("")
	})

	test("trims name and description, defaults blank name, and forwards empty description", async () => {
		const { client, calls } = createFakeClient([makeRecord()])
		const summary = await saveDiagram(
			"diagram-1",
			{ name: "  ", description: "   ", document: createEmptyDocument() },
			client
		)
		expect(calls.update[0]?.data).toEqual({
			name: "Untitled diagram",
			description: "",
			document: createEmptyDocument(),
		})
		expect(summary.name).toBe("Untitled diagram")
		expect(summary.description).toBe("")
		expect(summary.nodeCount).toBe(0)
	})

	test("normalizes the document before saving", async () => {
		const { client, calls } = createFakeClient([makeRecord()])
		const drifting = {
			version: 1,
			extra: "drop me",
			nodes: [
				{
					id: "node-1",
					kind: "node",
					position: { x: 0, y: 0 },
					data: { label: " Card ", type: "unknown" },
				},
			],
			edges: [{ id: "dangling", source: "node-1", target: "missing", style: "default" }],
		} as unknown as DiagramDocument

		const summary = await saveDiagram("diagram-1", { name: "Clean", document: drifting }, client)

		expect(calls.update[0]?.data.document).toEqual({
			version: 1,
			viewport: { x: 0, y: 0, zoom: 1 },
			nodes: [
				{
					id: "node-1",
					kind: "node",
					position: { x: 0, y: 0 },
					data: { label: "Card", type: "generic" },
				},
			],
			edges: [],
		})
		expect(summary.nodeCount).toBe(1)
	})

	test("rejects invalid documents before updating", async () => {
		const { client, calls } = createFakeClient([makeRecord()])
		await expect(
			saveDiagram("diagram-1", { name: "Bad", document: { version: 2 } as unknown as DiagramDocument }, client)
		).rejects.toThrow("Invalid diagram document")
		expect(calls.update).toHaveLength(0)
	})

	test("propagates client update errors", async () => {
		const { client } = createFakeClient([makeRecord()])
		client.update = () => Promise.reject(new Error("save failed"))
		await expect(saveDiagram("diagram-1", { name: "Name", document: createEmptyDocument() }, client)).rejects.toThrow(
			"save failed"
		)
	})
})

describe("deleteDiagram", () => {
	test("delegates to the client", async () => {
		const { client, calls, records } = createFakeClient([makeRecord()])
		await deleteDiagram("diagram-1", client)
		expect(calls.delete).toEqual(["diagram-1"])
		expect(records()).toHaveLength(0)
	})

	test("propagates client delete errors", async () => {
		const { client } = createFakeClient()
		client.delete = () => Promise.reject(new Error("delete failed"))
		await expect(deleteDiagram("diagram-1", client)).rejects.toThrow("delete failed")
	})
})
