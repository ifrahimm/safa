import { getPagePath } from "@nanostores/router"
import {
	ArrowLeftIcon,
	DownloadIcon,
	LayoutGridIcon,
	LoaderCircleIcon,
	MaximizeIcon,
	MonitorPlayIcon,
	PlusIcon,
	Redo2Icon,
	SaveIcon,
	SquareDashedIcon,
	Undo2Icon,
	UploadIcon,
} from "lucide-react"
import { type ChangeEvent, useRef, useState } from "react"
import { $router, Link } from "@/components/router"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { toast } from "@/components/ui/use-toast"
import { type DiagramDocument, parseDiagramJson } from "./document"

export interface DiagramToolbarProps {
	name: string
	onNameChange: (name: string) => void
	dirty: boolean
	saving: boolean
	canUndo: boolean
	canRedo: boolean
	onSave: () => void
	onUndo: () => void
	onRedo: () => void
	onAutoLayout: () => void
	onImportDocument: (document: DiagramDocument) => void
	onExport: () => void
	onAddNode: () => void
	onAddZone: () => void
	onFitView: () => void
	onPresent: () => void
}

function getErrorMessage(error: unknown): string {
	if (error instanceof Error && error.message) return error.message
	if (typeof error === "string" && error) return error
	return "Something went wrong. Please try again."
}

export function DiagramToolbar({
	name,
	onNameChange,
	dirty,
	saving,
	canUndo,
	canRedo,
	onSave,
	onUndo,
	onRedo,
	onAutoLayout,
	onImportDocument,
	onExport,
	onAddNode,
	onAddZone,
	onFitView,
	onPresent,
}: DiagramToolbarProps) {
	const fileInputRef = useRef<HTMLInputElement>(null)
	const [importError, setImportError] = useState<string | null>(null)

	const handleImportClick = () => {
		const input = fileInputRef.current
		if (!input) return
		input.value = ""
		input.click()
	}

	const handleImportFile = async (event: ChangeEvent<HTMLInputElement>) => {
		const input = event.currentTarget
		const file = input.files?.[0]
		input.value = ""
		if (!file) return
		setImportError(null)
		try {
			const text = await file.text()
			const parsed = parseDiagramJson(text)
			if (!parsed.ok) {
				setImportError(parsed.error)
				toast({ title: "Import failed", description: parsed.error, variant: "destructive" })
				return
			}
			if (!window.confirm("Importing this JSON file will replace the current diagram. Continue?")) return
			onImportDocument(parsed.document)
		} catch (error) {
			const message = getErrorMessage(error)
			setImportError(message)
			toast({ title: "Import failed", description: message, variant: "destructive" })
		}
	}

	return (
		<header className="flex flex-col gap-2">
			<div className="flex flex-wrap items-center gap-2">
				<Button asChild variant="ghost" size="sm" className="-ms-2">
					<Link href={getPagePath($router, "diagrams")}>
						<ArrowLeftIcon className="me-2 size-4" />
						Back
					</Link>
				</Button>
				<div className="flex min-w-40 flex-1 items-center gap-2">
					<label htmlFor="diagram-name" className="sr-only">
						Diagram name
					</label>
					<Input
						id="diagram-name"
						value={name}
						onChange={(event) => onNameChange(event.target.value)}
						placeholder="Untitled diagram"
						className="h-9 max-w-md"
					/>
					{dirty && (
						<output className="inline-block shrink-0 rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-medium text-amber-700 dark:text-amber-300">
							Unsaved changes
						</output>
					)}
				</div>
				<div className="flex flex-wrap items-center gap-2">
					<Button type="button" size="sm" onClick={onSave} disabled={!dirty || saving}>
						{saving ? <LoaderCircleIcon className="me-2 size-4 animate-spin" /> : <SaveIcon className="me-2 size-4" />}
						{saving ? "Saving..." : "Save"}
					</Button>
					<Button type="button" variant="outline" size="sm" onClick={onPresent}>
						<MonitorPlayIcon className="me-2 size-4" />
						Present
					</Button>
				</div>
			</div>

			<div className="flex flex-wrap items-center gap-2">
				<fieldset className="m-0 flex min-w-0 items-center gap-1 border-0 p-0" aria-label="History">
					<Button
						type="button"
						variant="outline"
						size="sm"
						onClick={onUndo}
						disabled={!canUndo}
						title="Undo (Ctrl/Cmd+Z)"
					>
						<Undo2Icon className="me-2 size-4" />
						Undo
					</Button>
					<Button
						type="button"
						variant="outline"
						size="sm"
						onClick={onRedo}
						disabled={!canRedo}
						title="Redo (Ctrl/Cmd+Shift+Z)"
					>
						<Redo2Icon className="me-2 size-4" />
						Redo
					</Button>
				</fieldset>
				<fieldset className="m-0 flex min-w-0 flex-wrap items-center gap-2 border-0 p-0" aria-label="Diagram actions">
					<Button type="button" variant="outline" size="sm" onClick={onAutoLayout}>
						<LayoutGridIcon className="me-2 size-4" />
						Auto layout
					</Button>
					<Button type="button" variant="outline" size="sm" onClick={handleImportClick}>
						<UploadIcon className="me-2 size-4" />
						Import JSON
					</Button>
					<Button type="button" variant="outline" size="sm" onClick={onExport}>
						<DownloadIcon className="me-2 size-4" />
						Export JSON
					</Button>
				</fieldset>
				<fieldset className="m-0 flex min-w-0 flex-wrap items-center gap-2 border-0 p-0" aria-label="Canvas actions">
					<Button type="button" variant="outline" size="sm" onClick={onAddNode}>
						<PlusIcon className="me-2 size-4" />
						Add node
					</Button>
					<Button type="button" variant="outline" size="sm" onClick={onAddZone}>
						<SquareDashedIcon className="me-2 size-4" />
						Add zone
					</Button>
					<Button type="button" variant="outline" size="sm" onClick={onFitView}>
						<MaximizeIcon className="me-2 size-4" />
						Fit view
					</Button>
				</fieldset>
			</div>

			<input
				ref={fileInputRef}
				type="file"
				accept=".json,application/json"
				className="hidden"
				onChange={handleImportFile}
				aria-label="Import diagram JSON file"
			/>

			{importError && (
				<div
					role="alert"
					className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive"
				>
					<p className="flex-1 break-words">{importError}</p>
					<Button
						type="button"
						variant="ghost"
						size="sm"
						className="h-auto shrink-0 px-2 py-0.5 text-xs hover:bg-destructive/10 hover:text-destructive"
						onClick={() => setImportError(null)}
					>
						Dismiss
					</Button>
				</div>
			)}
		</header>
	)
}
