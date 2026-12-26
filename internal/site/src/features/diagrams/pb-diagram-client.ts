import { pb } from "@/lib/api"
import type { DiagramClient, DiagramRecord } from "./repository"

export function createPbDiagramClient(): DiagramClient {
	const collection = pb.collection<DiagramRecord>("diagrams")
	return {
		userId: pb.authStore.record?.id ?? "",
		list: () => collection.getFullList({ sort: "-updated" }),
		get: (id) => collection.getOne(id),
		create: (data) => collection.create(data),
		update: (id, data) => collection.update(id, data),
		delete: async (id) => {
			await collection.delete(id)
		},
	}
}
