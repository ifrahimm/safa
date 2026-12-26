import { getPagePath } from "@nanostores/router"
import { CopyIcon, LoaderCircleIcon, NetworkIcon, PlusIcon, RefreshCwIcon, Trash2Icon, UploadIcon } from "lucide-react"
import { type ChangeEvent, useEffect, useMemo, useRef, useState } from "react"
import { $router, navigate } from "@/components/router"
import {
	AlertDialog,
	AlertDialogAction,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Badge } from "@/components/ui/badge"
import { Button, buttonVariants } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { toast } from "@/components/ui/use-toast"
import { parseDiagramJson } from "./document"
import { createPbDiagramClient } from "./pb-diagram-client"
import { type DiagramSummary, createDiagram, deleteDiagram, getDiagram, listDiagrams } from "./repository"

function getErrorMessage(error: unknown): string {
	if (error instanceof Error && error.message) return error.message
	if (typeof error === "string" && error) return error
	return "Something went wrong. Please try again."
}

function formatUpdatedDate(updated: string): string {
	if (!updated) return "Unknown"
	const date = new Date(updated.replace(/^(\d{4}-\d{2}-\d{2}) (\d)/, "$1T$2"))
	if (Number.isNaN(date.getTime())) return updated
	return date.toLocaleDateString(undefined, { dateStyle: "medium" })
}

function diagramNameFromFile(fileName: string): string {
	const base = fileName.replace(/(\.diagram)?\.json$/i, "").trim()
	return base || "Untitled diagram"
}

function nodeCountLabel(nodeCount: number): string {
	return `${nodeCount} ${nodeCount === 1 ? "node" : "nodes"}`
}

interface DiagramCardProps {
	diagram: DiagramSummary
	busy: boolean
	disabled: boolean
	onOpen: () => void
	onDuplicate: () => void
	onDelete: () => void
}

function DiagramCard({ diagram, busy, disabled, onOpen, onDuplicate, onDelete }: DiagramCardProps) {
	const displayName = diagram.name || "Untitled diagram"
	return (
		<Card className="flex w-full flex-col">
			<CardHeader className="gap-1.5 p-5 pb-3">
				<div className="flex items-start justify-between gap-2">
					<CardTitle className="min-w-0 break-words text-base">{displayName}</CardTitle>
					<Badge variant="secondary" className="shrink-0 font-normal">
						{nodeCountLabel(diagram.nodeCount)}
					</Badge>
				</div>
				{diagram.description && (
					<CardDescription className="line-clamp-2 break-words">{diagram.description}</CardDescription>
				)}
			</CardHeader>
			<CardContent className="mt-auto px-5 pb-3 pt-0">
				<p className="text-xs text-muted-foreground" title={diagram.updated || undefined}>
					Updated {formatUpdatedDate(diagram.updated)}
				</p>
			</CardContent>
			<CardFooter className="flex flex-wrap items-center gap-2 p-5 pt-0">
				<Button type="button" size="sm" onClick={onOpen} aria-label={`Open ${displayName}`}>
					Open
				</Button>
				<Button
					type="button"
					size="sm"
					variant="outline"
					onClick={onDuplicate}
					disabled={disabled}
					aria-label={`Duplicate ${displayName}`}
				>
					{busy ? <LoaderCircleIcon className="me-2 size-4 animate-spin" /> : <CopyIcon className="me-2 size-4" />}
					Duplicate
				</Button>
				<Button
					type="button"
					size="sm"
					variant="ghost"
					className="ms-auto text-destructive hover:bg-destructive/10 hover:text-destructive"
					onClick={onDelete}
					disabled={disabled}
					aria-label={`Delete ${displayName}`}
				>
					<Trash2Icon className="me-2 size-4" />
					Delete
				</Button>
			</CardFooter>
		</Card>
	)
}

export default function DiagramsLibraryPage() {
	const client = useMemo(() => createPbDiagramClient(), [])
	const [diagrams, setDiagrams] = useState<DiagramSummary[]>([])
	const [loading, setLoading] = useState(true)
	const [loadError, setLoadError] = useState<string | null>(null)
	const [actionError, setActionError] = useState<string | null>(null)
	const [busy, setBusy] = useState<string | null>(null)
	const [deleteTarget, setDeleteTarget] = useState<DiagramSummary | null>(null)
	const [deleting, setDeleting] = useState(false)
	const [reloadToken, setReloadToken] = useState(0)
	const fileInputRef = useRef<HTMLInputElement>(null)

	useEffect(() => {
		document.title = "Diagrams / Safa"
	}, [])

	useEffect(() => {
		let cancelled = false
		setLoading(true)
		setLoadError(null)
		listDiagrams(client)
			.then((next) => {
				if (!cancelled) setDiagrams(next)
			})
			.catch((error) => {
				if (!cancelled) setLoadError(getErrorMessage(error))
			})
			.finally(() => {
				if (!cancelled) setLoading(false)
			})
		return () => {
			cancelled = true
		}
	}, [client, reloadToken])

	const reportError = (title: string, error: unknown) => {
		const message = getErrorMessage(error)
		setActionError(message)
		toast({ title, description: message, variant: "destructive" })
	}

	const reportImportError = (message: string) => {
		setActionError(message)
		toast({ title: "Import failed", description: message, variant: "destructive" })
	}

	const handleNew = async () => {
		if (busy) return
		setBusy("new")
		setActionError(null)
		try {
			const created = await createDiagram({}, client)
			navigate(getPagePath($router, "diagrams", { id: created.id }))
		} catch (error) {
			reportError("Could not create diagram", error)
		} finally {
			setBusy(null)
		}
	}

	const handleOpen = (diagram: DiagramSummary) => {
		navigate(getPagePath($router, "diagrams", { id: diagram.id }))
	}

	const handleDuplicate = async (diagram: DiagramSummary) => {
		if (busy) return
		setBusy(`duplicate:${diagram.id}`)
		setActionError(null)
		try {
			const source = await getDiagram(diagram.id, client)
			const copy = await createDiagram(
				{
					name: `Copy of ${source.name || "Untitled diagram"}`,
					description: source.description || undefined,
					document: source.document,
				},
				client
			)
			setDiagrams((current) => [copy, ...current.filter((entry) => entry.id !== copy.id)])
			toast({ title: "Diagram duplicated", description: `Created "${copy.name}".` })
		} catch (error) {
			reportError("Could not duplicate diagram", error)
		} finally {
			setBusy(null)
		}
	}

	const handleImportClick = () => {
		if (busy) return
		const input = fileInputRef.current
		if (!input) return
		input.value = ""
		input.click()
	}

	const handleImportFile = async (event: ChangeEvent<HTMLInputElement>) => {
		const input = event.currentTarget
		const file = input.files?.[0]
		input.value = ""
		if (!file || busy) return
		setBusy("import")
		setActionError(null)
		try {
			const text = await file.text()
			const parsed = parseDiagramJson(text)
			if (!parsed.ok) {
				reportImportError(parsed.error)
				return
			}
			const created = await createDiagram({ name: diagramNameFromFile(file.name), document: parsed.document }, client)
			navigate(getPagePath($router, "diagrams", { id: created.id }))
		} catch (error) {
			const message = getErrorMessage(error)
			reportImportError(message)
		} finally {
			setBusy(null)
		}
	}

	const handleConfirmDelete = async () => {
		const target = deleteTarget
		if (!target || deleting || busy) return
		setDeleting(true)
		setActionError(null)
		try {
			await deleteDiagram(target.id, client)
			setDiagrams((current) => current.filter((entry) => entry.id !== target.id))
			toast({ title: "Diagram deleted", description: `Deleted "${target.name || "Untitled diagram"}".` })
		} catch (error) {
			reportError("Could not delete diagram", error)
		} finally {
			setDeleting(false)
			setDeleteTarget(null)
		}
	}

	const createButtons = (justify: string) => (
		<div className={`flex flex-wrap items-center gap-2 ${justify}`}>
			<Button type="button" onClick={handleNew} disabled={busy !== null}>
				{busy === "new" ? (
					<LoaderCircleIcon className="me-2 size-4 animate-spin" />
				) : (
					<PlusIcon className="me-2 size-4" />
				)}
				New diagram
			</Button>
			<Button type="button" variant="outline" onClick={handleImportClick} disabled={busy !== null}>
				{busy === "import" ? (
					<LoaderCircleIcon className="me-2 size-4 animate-spin" />
				) : (
					<UploadIcon className="me-2 size-4" />
				)}
				Import JSON
			</Button>
		</div>
	)

	return (
		<div className="flex flex-col gap-4 py-2">
			<header className="flex flex-wrap items-start justify-between gap-3">
				<div className="space-y-1">
					<h1 className="text-2xl font-semibold tracking-tight">Diagrams</h1>
					<p className="text-sm text-muted-foreground">
						Map hosts, containers, and services into diagrams with live status bindings.
					</p>
				</div>
				{diagrams.length > 0 && !loading && !loadError && (
					<div className="flex flex-wrap items-center gap-2">{createButtons("")}</div>
				)}
			</header>

			<input
				ref={fileInputRef}
				type="file"
				accept=".json,application/json"
				className="hidden"
				onChange={handleImportFile}
				aria-label="Import diagram JSON file"
			/>

			{actionError && (
				<div
					role="alert"
					className="flex items-start gap-2 rounded-md border border-destructive/50 bg-destructive/10 px-3 py-2 text-sm text-destructive"
				>
					<p className="flex-1 break-words">{actionError}</p>
					<Button
						type="button"
						variant="ghost"
						size="sm"
						className="h-auto shrink-0 px-2 py-0.5 text-xs hover:bg-destructive/10 hover:text-destructive"
						onClick={() => setActionError(null)}
					>
						Dismiss
					</Button>
				</div>
			)}

			{loading ? (
				<output
					aria-live="polite"
					className="flex min-h-[240px] flex-col items-center justify-center gap-3 rounded-lg border border-dashed p-6 text-center"
				>
					<LoaderCircleIcon className="size-8 animate-spin text-muted-foreground" />
					<p className="text-sm text-muted-foreground">Loading diagrams...</p>
				</output>
			) : loadError ? (
				<div
					role="alert"
					className="flex min-h-[240px] flex-col items-center justify-center gap-3 rounded-lg border border-dashed p-6 text-center"
				>
					<p className="text-sm font-medium">Couldn't load diagrams</p>
					<p className="max-w-md break-words text-sm text-muted-foreground">{loadError}</p>
					<Button type="button" variant="outline" onClick={() => setReloadToken((token) => token + 1)}>
						<RefreshCwIcon className="me-2 size-4" />
						Retry
					</Button>
				</div>
			) : diagrams.length === 0 ? (
				<div className="flex min-h-[280px] flex-col items-center justify-center gap-3 rounded-lg border border-dashed bg-muted/20 p-6 text-center">
					<div className="flex size-12 items-center justify-center rounded-full bg-muted">
						<NetworkIcon className="size-6 text-muted-foreground" />
					</div>
					<div className="space-y-1">
						<p className="text-base font-medium">No diagrams yet</p>
						<p className="max-w-md text-sm text-muted-foreground">
							Create your first diagram or import a JSON diagram file to get started.
						</p>
					</div>
					{createButtons("justify-center")}
				</div>
			) : (
				<ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
					{diagrams.map((diagram) => (
						<li key={diagram.id} className="flex">
							<DiagramCard
								diagram={diagram}
								busy={busy === `duplicate:${diagram.id}`}
								disabled={busy !== null || deleting}
								onOpen={() => handleOpen(diagram)}
								onDuplicate={() => handleDuplicate(diagram)}
								onDelete={() => setDeleteTarget(diagram)}
							/>
						</li>
					))}
				</ul>
			)}

			<AlertDialog
				open={deleteTarget !== null}
				onOpenChange={(open) => {
					if (!open && !deleting) setDeleteTarget(null)
				}}
			>
				<AlertDialogContent>
					<AlertDialogHeader>
						<AlertDialogTitle>Delete diagram?</AlertDialogTitle>
						<AlertDialogDescription>
							{`"${deleteTarget?.name || "Untitled diagram"}" will be permanently deleted. This action cannot be undone.`}
						</AlertDialogDescription>
					</AlertDialogHeader>
					<AlertDialogFooter>
						<AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
						<AlertDialogAction
							className={buttonVariants({ variant: "destructive" })}
							disabled={deleting}
							onClick={async (event) => {
								event.preventDefault()
								await handleConfirmDelete()
							}}
						>
							{deleting ? "Deleting..." : "Delete"}
						</AlertDialogAction>
					</AlertDialogFooter>
				</AlertDialogContent>
			</AlertDialog>
		</div>
	)
}
