// Design API: lets external tools (e.g. the FreeShow MCP connector for Claude)
// read, create, update, delete & preview overlays, templates and show slides.
// All actions start with "design_" and always return data.

import { get } from "svelte/store"
import { uid } from "uid"
import { OUTPUT } from "../../../types/Channels"
import { Main } from "../../../types/IPC/Main"
import type { Item, Overlay, Show, Slide, Template } from "../../../types/Show"
import { ShowObj } from "../../classes/Show"
import { requestMain } from "../../IPC/main"
import { activeProject, categories, overlayCategories, overlays, shows, showsCache, special, templateCategories, templates } from "../../stores"
import { send } from "../../utils/request"
import { save } from "../../utils/save"
import { addField, createScoreboard, type ScoreboardTemplate } from "../drawer/scoreboard/scoreboard"
import type { ScoreboardFieldType } from "../../../types/Show"
import { createTicker, createTickerFromImage } from "../drawer/scoreboard/ticker"
import { clone } from "../helpers/array"
import { history } from "../helpers/history"
import { getFirstActiveOutput, getOutputResolution } from "../helpers/output"
import { loadShows } from "../helpers/setShow"
import { getVariableNameId } from "../helpers/showActions"
import { checkName, getLayoutRef } from "../helpers/show"

type DesignType = "overlay" | "template"
type Result = { ok: boolean; error?: string; [key: string]: any }

const fail = (error: string): Result => ({ ok: false, error })

function getStore(type: DesignType) {
    if (type === "overlay") return overlays
    if (type === "template") return templates
    return null
}

function normalizeItems(items: any): Item[] {
    if (!Array.isArray(items)) return []
    return items.map((item) => {
        const newItem: Item = { ...item, style: typeof item?.style === "string" ? item.style : "" }
        if (!newItem.type) newItem.type = newItem.lines ? "text" : newItem.src ? "media" : "text"
        if (newItem.type === "text" && !Array.isArray(newItem.lines)) newItem.lines = [{ align: "", text: [{ value: "", style: "" }] }]
        if (Array.isArray(newItem.lines)) {
            newItem.lines = newItem.lines.map((line: any) => ({
                ...line,
                align: line?.align || "",
                text: Array.isArray(line?.text) ? line.text.map((t: any) => ({ ...t, value: String(t?.value ?? ""), style: t?.style || "" })) : [{ value: String(line?.text ?? ""), style: "" }]
            }))
        }
        return newItem
    })
}

// LIST / GET

export function designList(): Result {
    const list = (store: any) =>
        Object.entries(store)
            .filter(([, a]: any) => a)
            .map(([id, a]: any) => ({ id, name: a.name, category: a.category || null, items: a.items?.length || 0, scoreboard: !!a.scoreboard, isDefault: !!a.isDefault }))

    const output = getFirstActiveOutput()
    const resolution = output ? getOutputResolution(output.id) : { width: 1920, height: 1080 }

    return {
        ok: true,
        resolution,
        overlays: list(get(overlays)),
        templates: list(get(templates)),
        overlayCategories: Object.entries(get(overlayCategories)).map(([id, a]) => ({ id, name: a.name })),
        templateCategories: Object.entries(get(templateCategories)).map(([id, a]) => ({ id, name: a.name })),
        showCategories: Object.entries(get(categories)).map(([id, a]) => ({ id, name: a.name })),
        shows: Object.entries(get(shows))
            .filter(([, a]) => a && !a.private)
            .map(([id, a]) => ({ id, name: a.name, category: a.category || null }))
    }
}

export function designGet(data: { type: DesignType; id: string }): Result {
    const store = getStore(data.type)
    if (!store) return fail("type must be 'overlay' or 'template'")
    const value = get(store)[data.id]
    if (!value) return fail(`${data.type} not found: ${data.id}`)
    return { ok: true, id: data.id, type: data.type, data: value }
}

// CREATE / UPDATE / DELETE

export function designCreate(data: { type: DesignType; name?: string; category?: string; color?: string; items?: any[]; settings?: any; placeUnderSlide?: boolean }): Result {
    const store = getStore(data.type)
    if (!store) return fail("type must be 'overlay' or 'template'")

    const id = uid()
    const value: Overlay & Template = {
        name: data.name || "Claude design",
        color: data.color || null,
        category: data.category || null,
        items: normalizeItems(data.items)
    }
    if (data.type === "template" && data.settings) value.settings = data.settings
    if (data.type === "overlay" && data.placeUnderSlide) value.placeUnderSlide = true

    ;(store as any).update((a: any) => {
        a[id] = value
        return a
    })
    if (data.type === "overlay") send(OUTPUT, ["OVERLAYS"], get(overlays))

    return { ok: true, id, type: data.type }
}

export function designUpdate(data: { type: DesignType; id: string; name?: string; category?: string | null; color?: string | null; items?: any[]; settings?: any; placeUnderSlide?: boolean }): Result {
    const store = getStore(data.type)
    if (!store) return fail("type must be 'overlay' or 'template'")
    if (!get(store)[data.id]) return fail(`${data.type} not found: ${data.id}`)

    ;(store as any).update((a: any) => {
        const value = a[data.id]
        if (data.name !== undefined) value.name = data.name
        if (data.category !== undefined) value.category = data.category
        if (data.color !== undefined) value.color = data.color
        if (data.items !== undefined) value.items = normalizeItems(data.items)
        if (data.settings !== undefined && data.type === "template") value.settings = { ...(value.settings || {}), ...data.settings }
        if (data.placeUnderSlide !== undefined && data.type === "overlay") value.placeUnderSlide = data.placeUnderSlide
        value.modified = Date.now()
        return a
    })
    if (data.type === "overlay") send(OUTPUT, ["OVERLAYS"], get(overlays))

    return { ok: true, id: data.id, type: data.type }
}

export function designDelete(data: { type: DesignType; id: string }): Result {
    const store = getStore(data.type)
    if (!store) return fail("type must be 'overlay' or 'template'")
    const value = get(store)[data.id]
    if (!value) return fail(`${data.type} not found: ${data.id}`)
    if (value.isDefault) return fail("Default items can't be deleted")

    ;(store as any).update((a: any) => {
        delete a[data.id]
        return a
    })

    return { ok: true, id: data.id, type: data.type }
}

// SHOWS

type DesignSlide = { group?: string; color?: string; notes?: string; items?: any[]; background?: string }

function createSlide(slide: DesignSlide): Slide {
    return {
        group: slide.group ?? null,
        color: slide.color || null,
        settings: {},
        notes: slide.notes || "",
        items: normalizeItems(slide.items)
    }
}

export function designCreateShow(data: { name?: string; category?: string; template?: string | null; slides?: DesignSlide[] }): Result {
    const layoutId = uid()
    const show: Show = new ShowObj(false, data.category || null, layoutId, Date.now(), data.template || false) as any
    show.name = checkName(data.name || "Claude design")
    if (data.template) show.settings.template = data.template

    const slideIds: string[] = []
    ;(data.slides || [{}]).forEach((slide) => {
        const slideId = uid()
        slideIds.push(slideId)
        show.slides[slideId] = createSlide(slide)
        const layoutSlide: any = { id: slideId }
        if (slide.background) {
            const mediaId = uid()
            show.media[mediaId] = { path: slide.background, name: slide.background.split(/[\\/]/).pop() || "" }
            layoutSlide.background = mediaId
        }
        show.layouts[layoutId].slides.push(layoutSlide)
    })

    const id = uid()
    history({ id: "UPDATE", newData: { data: show, remember: { project: get(activeProject) } }, oldData: { id }, location: { page: "show", id: "show" } })

    return { ok: true, id, slideIds }
}

export async function designGetShow(data: { id: string }): Promise<Result> {
    if (!get(shows)[data.id]) return fail(`Show not found: ${data.id}`)
    await loadShows([data.id])
    const show = get(showsCache)[data.id]
    if (!show) return fail(`Show not found: ${data.id}`)

    const ref = getLayoutRef(data.id)
    const slides = ref.map((a, i) => ({ index: i + 1, slideId: a.id, group: show.slides[a.id]?.group ?? null, items: show.slides[a.id]?.items || [] }))
    return { ok: true, id: data.id, name: show.name, template: show.settings?.template || null, slides }
}

// set/replace items of an existing slide (index = 1-based position in the active layout), or append a new slide
export async function designSetSlide(data: { showId: string; index?: number; slideId?: string; items?: any[]; group?: string; notes?: string; append?: boolean }): Promise<Result> {
    if (!get(shows)[data.showId]) return fail(`Show not found: ${data.showId}`)
    await loadShows([data.showId])
    const show = get(showsCache)[data.showId]
    if (!show) return fail(`Show not found: ${data.showId}`)

    let slideId = data.slideId
    if (!slideId && !data.append) {
        const ref = getLayoutRef(data.showId)
        // the API converts the 1-based "index" to 0-based before actions run
        const index = Math.max(0, data.index ?? 0)
        slideId = ref[index]?.id
        if (!slideId) return fail(`Slide ${index + 1} not found (the show has ${ref.length} slides)`)
    }

    showsCache.update((a) => {
        const s = a[data.showId]
        if (!slideId) {
            slideId = uid()
            s.slides[slideId] = createSlide(data)
            const layoutId = s.settings.activeLayout
            s.layouts[layoutId].slides.push({ id: slideId })
        } else {
            const slide = s.slides[slideId]
            if (!slide) return a
            if (data.items !== undefined) slide.items = normalizeItems(data.items)
            if (data.group !== undefined) slide.group = data.group
            if (data.notes !== undefined) slide.notes = data.notes
        }
        s.timestamps.modified = Date.now()
        return a
    })

    return { ok: true, showId: data.showId, slideId }
}

// FEEDS (RSS / XML score feeds, used in text as {rss_name})

export function designSetFeed(data: { name: string; url: string; updateInterval?: string; count?: number; divider?: string; styleFinals?: boolean; segments?: boolean; sponsor?: string; accentColor?: string }): Result {
    if (!data.name || !data.url) return fail("name and url are required")

    special.update((a) => {
        if (!a.dynamicRSS) a.dynamicRSS = []
        const feed: any = { name: data.name, url: data.url, updateInterval: data.updateInterval || "1", count: data.count || 100, divider: data.divider || " | " }
        // score feed styling (only changed when given)
        ;(["styleFinals", "segments", "sponsor", "accentColor"] as const).forEach((key) => {
            if (data[key] !== undefined) feed[key] = data[key]
        })
        const index = a.dynamicRSS.findIndex((rss: any) => rss.name === data.name)
        if (index > -1) a.dynamicRSS[index] = { ...a.dynamicRSS[index], ...feed }
        else a.dynamicRSS.push(feed)
        return a
    })

    return { ok: true, value: `{rss_${getVariableNameId(data.name)}}` }
}

// SAVE

export function designSave(): Result {
    save()
    return { ok: true }
}

// SCOREBOARD

export async function designCreateScoreboard(data: { path: string; template?: ScoreboardTemplate; name?: string }): Promise<Result> {
    if (!data.path) return fail("path to a background image is required")
    const before = Object.keys(get(overlays))
    await createScoreboard(data.path, data.template || "basic", data.name || "")
    const id = Object.keys(get(overlays)).find((key) => !before.includes(key))
    return { ok: !!id, id, error: id ? undefined : "Could not create scoreboard" }
}

// add a live field (with its variable/timer and text box) to an existing scoreboard
export function designScoreboardAddField(data: { id: string; type?: ScoreboardFieldType; name?: string; text?: string; presets?: string[]; x?: number; y?: number; width?: number; height?: number; fontSize?: number; align?: string; buttons?: number[]; timerSeconds?: number }): Result {
    if (!get(overlays)[data.id]?.scoreboard) return fail("Scoreboard not found")
    const box = data.width && data.height ? { x: data.x || 0, y: data.y || 0, width: data.width, height: data.height } : undefined
    const fieldId = addField(data.id, data.type || "text", data.name || "", { box, fontSize: data.fontSize, align: data.align, text: data.text, presets: data.presets, buttons: data.buttons, timerSeconds: data.timerSeconds })
    return { ok: !!fieldId, fieldId }
}

// TICKER

export async function designCreateTicker(data: { url?: string; name?: string; image?: string }): Promise<Result> {
    const id = data.image ? await createTickerFromImage(data.image, data.url || "", data.name || "") : createTicker(data.url || "", data.name || "")
    return { ok: !!id, id }
}

// PREVIEW

const PREVIEW_ID = "__design_preview__"
let previewing = false

// render an overlay, template, show slide, a list of unsaved items, or the current live output to a PNG (base64 data URL)
export async function designPreview(data: { type?: "overlay" | "template" | "slide" | "items" | "output"; id?: string; showId?: string; index?: number; items?: any[]; background?: string; scale?: number }): Promise<Result> {
    if (previewing) return fail("A preview is already being rendered, try again in a few seconds")

    const currentOutput = getFirstActiveOutput()
    if (!currentOutput) return fail("No active output")

    const type = data.type || "output"
    const output = clone(currentOutput)
    let tempItems: Item[] | null = null

    if (type === "output") {
        // keep current output state
    } else if (type === "slide") {
        const showId = data.showId || data.id || ""
        if (!get(shows)[showId]) return fail(`Show not found: ${showId}`)
        await loadShows([showId])
        // the API converts the 1-based "index" to 0-based before actions run
        const index = Math.max(0, data.index ?? 0)
        const slideCount = getLayoutRef(showId).length
        if (index >= slideCount) return fail(`Slide ${index + 1} not found (the show has ${slideCount} slides)`)
        output.out = { slide: { id: showId, layout: get(showsCache)[showId]?.settings?.activeLayout, index } }
    } else {
        if (type === "overlay" || type === "template") {
            const value = get(getStore(type)!)[data.id || ""]
            if (!value) return fail(`${type} not found: ${data.id}`)
            tempItems = value.items
        } else tempItems = normalizeItems(data.items)

        output.out = { overlays: [PREVIEW_ID] }
    }

    if (data.background && output.out) output.out.background = { path: data.background }
    if (type !== "output") output.style = ""

    const fullResolution = getOutputResolution(currentOutput.id)
    const scale = Math.min(1, Math.max(0.1, data.scale || 0.5))
    const resolution = { width: Math.round(fullResolution.width * scale), height: Math.round(fullResolution.height * scale) }

    previewing = true
    // the capture window loads its data on startup, so keep sending the temporary preview overlay while it renders
    const sendPreview = () => send(OUTPUT, ["OVERLAYS"], { ...get(overlays), [PREVIEW_ID]: { name: "Preview", color: null, category: null, items: tempItems } })
    let interval: ReturnType<typeof setInterval> | null = null
    try {
        if (tempItems) {
            sendPreview()
            interval = setInterval(sendPreview, 500)
        }

        const thumbnail = await requestMain(Main.CAPTURE_SLIDE, { output: { [currentOutput.id]: output }, resolution })

        if (!thumbnail?.base64) return fail("Could not render preview")
        return { ok: true, image: thumbnail.base64, width: resolution.width, height: resolution.height }
    } finally {
        previewing = false
        if (interval) clearInterval(interval)
        if (tempItems) send(OUTPUT, ["OVERLAYS"], get(overlays))
    }
}
