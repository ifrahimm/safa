import type { RecordModel } from "pocketbase"
import { type DiagramDocument, createEmptyDocument, parseDiagramDocument } from "./document"

export interface DiagramRecord extends RecordModel {
	id: string
	user: string
	name: string
	description?: string
	document: DiagramDocument
	created: string
	updated: string
}

export interface DiagramSummary {
	id: string
	name: string
	description: string
	updated: string
	nodeCount: number
	document: DiagramDocument
}

export interface DiagramClient {
	userId: string
	list(): Promise<DiagramRecord[]>
	get(id: string): Promise<DiagramRecord>
	create(data: { user: string; name: string; description?: string; document: DiagramDocument }): Promise<DiagramRecord>
	update(id: string, data: { name?: string; description?: string; document?: DiagramDocument }): Promise<DiagramRecord>
	delete(id: string): Promise<void>
}

export const DEFAULT_DIAGRAM_NAME = "Untitled diagram"

function trimmedString(value: unknown): string {
	return typeof value === "string" ? value.trim() : ""
}

function normalizeName(value: unknown): string {
	return trimmedString(value) || DEFAULT_DIAGRAM_NAME
}

function normalizeDescription(value: unknown): string {
	return trimmedString(value)
}

function normalizeDocument(input: DiagramDocument): DiagramDocument {
	const result = parseDiagramDocument(input)
	if (!result.ok) {
		throw new Error(`Invalid diagram document: ${result.error}`)
	}
	return result.document
}

function compareUpdatedDesc(a: DiagramSummary, b: DiagramSummary): number {
	const aTime = Date.parse(a.updated)
	const bTime = Date.parse(b.updated)
	const aValid = Number.isFinite(aTime)
	const bValid = Number.isFinite(bTime)
	if (aValid && bValid) {
		if (aTime !== bTime) return bTime - aTime
	} else if (aValid !== bValid) {
		return aValid ? -1 : 1
	}
	return b.updated.localeCompare(a.updated)
}

export function toDiagramSummary(record: DiagramRecord): DiagramSummary {
	const result = parseDiagramDocument(record.document)
	const document = result.ok ? result.document : createEmptyDocument()
	return {
		id: record.id,
		name: typeof record.name === "string" ? record.name : "",
		description: normalizeDescription(record.description),
		updated: typeof record.updated === "string" ? record.updated : "",
		nodeCount: document.nodes.length,
		document,
	}
}

export async function listDiagrams(client: DiagramClient): Promise<DiagramSummary[]> {
	const records = await client.list()
	return records.map(toDiagramSummary).sort(compareUpdatedDesc)
}

export async function getDiagram(id: string, client: DiagramClient): Promise<DiagramSummary> {
	const record = await client.get(id)
	return toDiagramSummary(record)
}

export async function createDiagram(
	input: { name?: string; description?: string; document?: DiagramDocument },
	client: DiagramClient
): Promise<DiagramSummary> {
	const document = input.document === undefined ? createEmptyDocument() : normalizeDocument(input.document)
	const description = normalizeDescription(input.description)
	const data: {
		user: string
		name: string
		description?: string
		document: DiagramDocument
	} = {
		user: client.userId,
		name: normalizeName(input.name),
		document,
	}
	if (description) data.description = description
	const record = await client.create(data)
	return toDiagramSummary(record)
}

export async function saveDiagram(
	id: string,
	input: { name: string; description?: string; document: DiagramDocument },
	client: DiagramClient
): Promise<DiagramSummary> {
	const data: { name: string; description?: string; document: DiagramDocument } = {
		name: normalizeName(input.name),
		document: normalizeDocument(input.document),
	}
	if (input.description !== undefined) {
		data.description = normalizeDescription(input.description)
	}
	const record = await client.update(id, data)
	return toDiagramSummary(record)
}

export async function deleteDiagram(id: string, client: DiagramClient): Promise<void> {
	await client.delete(id)
}
