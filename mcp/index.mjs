#!/usr/bin/env node
// FreeShow MCP connector
// Lets Claude design overlays, templates, show slides & scoreboards in a running FreeShow app,
// using FreeShow's REST API (Settings > Connection > API, default port 5506).

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js"
import { z } from "zod"

const HOST = process.env.FREESHOW_HOST || "127.0.0.1"
const PORT = Number(process.env.FREESHOW_PORT || 5506)
const PASSWORD = process.env.FREESHOW_PASSWORD || ""
const URL = `http://${HOST}:${PORT}/`

// FREESHOW API

async function callFreeShow(action, data = {}) {
    let response
    try {
        response = await fetch(URL, {
            method: "POST",
            headers: { "Content-Type": "application/json", ...(PASSWORD ? { Authorization: `Bearer ${PASSWORD}` } : {}) },
            body: JSON.stringify({ action, ...data }),
            signal: AbortSignal.timeout(30000)
        })
    } catch (err) {
        throw new Error(`Could not reach FreeShow at ${URL} (${err.message}). Make sure FreeShow is open and the API is enabled in Settings > Connection > API.`)
    }

    if (response.status === 401) throw new Error("FreeShow rejected the API password. Set FREESHOW_PASSWORD to the password from Settings > Connection > API.")
    if (response.status === 204) return null
    if (!response.ok) throw new Error(`FreeShow returned HTTP ${response.status}`)

    const result = await response.json()
    // design actions are wrapped as { action, returnId, data }
    return result && typeof result === "object" && "data" in result ? result.data : result
}

async function callDesign(action, data) {
    const result = await callFreeShow(action, data)
    if (!result) throw new Error(`FreeShow did not answer "${action}". This action needs the FreeShow build with the design API (the TheAceTwo fork).`)
    if (result.ok === false) throw new Error(result.error || "FreeShow could not complete the action")
    return result
}

const text = (value) => ({ content: [{ type: "text", text: typeof value === "string" ? value : JSON.stringify(value, null, 2) }] })

function errorResult(err) {
    return { isError: true, content: [{ type: "text", text: err?.message || String(err) }] }
}

function tool(name, config, handler) {
    server.registerTool(name, config, async (args) => {
        try {
            return await handler(args || {})
        } catch (err) {
            return errorResult(err)
        }
    })
}

function imageResult(result, caption) {
    const match = /^data:(image\/\w+);base64,(.*)$/s.exec(result.image || "")
    if (!match) throw new Error("Preview returned no image")
    return {
        content: [
            { type: "image", data: match[2], mimeType: match[1] },
            { type: "text", text: `${caption} (${result.width}x${result.height})` }
        ]
    }
}

// SCHEMAS

const textSpan = z.object({
    value: z.string().describe("The text. Can include dynamic values like {time_}, {$variable_name} or {timer_name}"),
    style: z.string().optional().describe("CSS for the text, e.g. 'font-size: 80px; color: #ffffff; font-weight: bold; font-family: Arial;'")
})

const line = z.object({
    align: z.string().optional().describe("CSS for the line, e.g. 'text-align: center;'"),
    text: z.array(textSpan)
})

const item = z
    .object({
        type: z.enum(["text", "media", "list", "timer", "clock", "icon", "camera", "slide_tracker", "events", "variable", "web", "mirror", "visualizer", "captions"]).optional().describe("Defaults to 'text' (or 'media' if src is set)"),
        style: z.string().describe("CSS for the box, always with px positions on the canvas, e.g. 'top: 800px; left: 100px; width: 1720px; height: 200px; background-color: rgba(0,0,0,0.6); border-radius: 12px;'"),
        align: z.string().optional().describe("Flex alignment of the text inside the box, e.g. 'align-items: center; justify-content: center;'"),
        lines: z.array(line).optional().describe("Text content (text items)"),
        src: z.string().optional().describe("Absolute file path for a media item (image or video)"),
        fit: z.enum(["contain", "cover", "fill", "blur"]).optional().describe("How media fits its box"),
        textFit: z.enum(["shrinkToFit", "growToFit", "none"]).optional()
    })
    .passthrough()

const items = z.array(item).describe("Items layered back to front (first item is at the bottom)")
const designType = z.enum(["overlay", "template"])

const slide = z.object({
    group: z.string().optional().describe("Slide group name, e.g. 'Verse 1', 'Chorus', 'Title'"),
    color: z.string().optional(),
    notes: z.string().optional(),
    background: z.string().optional().describe("Absolute path to a background image/video for this slide"),
    items: items.optional()
})

// SERVER

const INSTRUCTIONS = `
Tools for designing in FreeShow, live presentation software used for church services, events and broadcast graphics.

Kinds of design:
- Overlay: graphics layered on top of the output (lower thirds, bugs, logos, scorebugs, banners). Shown/hidden live with show_overlay / hide_overlay.
- Template: reusable styling applied to show slides (text box positions, fonts, colors, background).
- Show: a presentation made of slides, each with its own items.
- Scoreboard: an overlay built from a background PNG with live score/clock fields (football, basketball or basic).

Workflow: call list_designs first to learn the output resolution and what exists, then create or update, then call preview to look at the result and refine it. Always preview after changing a design. Call save when the design is done, or the changes can be lost if FreeShow closes without saving.

Item format (same for overlays, templates and slides):
- style: CSS for the box with px values for top, left, width, height on the canvas (usually 1920x1080; use the resolution from list_designs). Put background color/gradient, border, border-radius, padding, box-shadow, opacity here.
- align: flex alignment of text inside the box, e.g. "align-items: center; justify-content: center;".
- lines: [{ align: "text-align: center;", text: [{ value: "Hello", style: "font-size: 100px; color: #fff; font-weight: bold;" }] }]. One entry per line; several text spans in a line can be styled differently.
- media items: { type: "media", src: "C:/path/image.png", fit: "contain", style: "..." }.
- Items are drawn in order: first item at the back. A full-canvas box with a background is "top: 0px; left: 0px; width: 1920px; height: 1080px;".
- Dynamic text: {time_} clock, {$name} variable, {timer_name} timer, {slide_text} etc.
- Overlays should normally leave most of the canvas transparent so the slide/video underneath shows through. For key & fill to a switcher, transparent areas become the key.
- Lower third: around top 780-860px, left 100px, width ~1720px, height 160-220px. Keep text inside the title safe area (5% margin).
When updating, send the complete items array (it replaces the old one); get_design returns the current items to edit.
`.trim()

const server = new McpServer({ name: "freeshow", version: "1.0.0" }, { instructions: INSTRUCTIONS })

tool(
    "list_designs",
    {
        title: "List FreeShow designs",
        description: "List the output resolution, overlays, templates, shows and categories in FreeShow. Call this first.",
        inputSchema: {},
        annotations: { readOnlyHint: true }
    },
    async () => text(await callDesign("design_list"))
)

tool(
    "get_design",
    {
        title: "Get overlay or template",
        description: "Get the full data (including all items) of an overlay or template.",
        inputSchema: { type: designType, id: z.string() },
        annotations: { readOnlyHint: true }
    },
    async ({ type, id }) => text(await callDesign("design_get", { type, id }))
)

tool(
    "create_design",
    {
        title: "Create overlay or template",
        description: "Create a new overlay or template from items. Returns its id.",
        inputSchema: {
            type: designType,
            name: z.string(),
            items,
            category: z.string().optional().describe("Category id from list_designs"),
            color: z.string().optional().describe("Label color in FreeShow's list, e.g. '#e63946'"),
            settings: z.record(z.any()).optional().describe("Template only: e.g. { backgroundColor: '#000000', backgroundPath: 'C:/bg.jpg', resolution: { width: 1920, height: 1080 } }"),
            placeUnderSlide: z.boolean().optional().describe("Overlay only: draw it under the slide text instead of on top")
        }
    },
    async (args) => {
        const result = await callDesign("design_create", args)
        return text(`Created ${args.type} "${args.name}" with id ${result.id}. Call preview to check it.`)
    }
)

tool(
    "update_design",
    {
        title: "Update overlay or template",
        description: "Change an overlay or template. 'items' replaces all items, so send the complete list.",
        inputSchema: {
            type: designType,
            id: z.string(),
            name: z.string().optional(),
            items: items.optional(),
            category: z.string().nullable().optional(),
            color: z.string().nullable().optional(),
            settings: z.record(z.any()).optional(),
            placeUnderSlide: z.boolean().optional()
        }
    },
    async (args) => {
        await callDesign("design_update", args)
        return text(`Updated ${args.type} ${args.id}.`)
    }
)

tool(
    "delete_design",
    {
        title: "Delete overlay or template",
        description: "Delete an overlay or template. Only do this when the user asked for it.",
        inputSchema: { type: designType, id: z.string() },
        annotations: { destructiveHint: true }
    },
    async (args) => {
        await callDesign("design_delete", args)
        return text(`Deleted ${args.type} ${args.id}.`)
    }
)

tool(
    "preview",
    {
        title: "Preview a design",
        description:
            "Render a design to an image so you can see it. type 'overlay'/'template' need id; 'slide' needs showId and index (1-based); 'items' renders unsaved items for quick experiments; 'output' shows what is live right now. Optionally put a background image behind it. Takes about 6 seconds.",
        inputSchema: {
            type: z.enum(["overlay", "template", "slide", "items", "output"]),
            id: z.string().optional(),
            showId: z.string().optional(),
            index: z.number().int().min(1).optional(),
            items: items.optional(),
            background: z.string().optional().describe("Absolute path to an image to show behind the design"),
            scale: z.number().min(0.1).max(1).optional().describe("Image scale of the output resolution (default 0.5)")
        },
        annotations: { readOnlyHint: true }
    },
    async (args) => imageResult(await callDesign("design_preview", args), `Preview of ${args.type}${args.id ? " " + args.id : ""}`)
)

tool(
    "create_show",
    {
        title: "Create show",
        description: "Create a new show (presentation) with designed slides. Returns the show id and slide ids.",
        inputSchema: {
            name: z.string(),
            slides: z.array(slide).min(1),
            category: z.string().optional().describe("Show category id from list_designs"),
            template: z.string().optional().describe("Template id to style the show with (it restyles text items)")
        }
    },
    async (args) => text(await callDesign("design_create_show", args))
)

tool(
    "create_show_from_text",
    {
        title: "Create show from plain text",
        description: "Create a show from plain text, e.g. song lyrics. Separate slides with a blank line; a line like '[Chorus]' names the group.",
        inputSchema: { name: z.string(), text: z.string(), category: z.string().optional() }
    },
    async (args) => {
        await callFreeShow("create_show", args)
        return text(`Asked FreeShow to create the show "${args.name}". Use list_designs to find its id.`)
    }
)

tool(
    "get_show",
    {
        title: "Get show slides",
        description: "Get a show's slides (in layout order, 1-based index) with their items.",
        inputSchema: { id: z.string() },
        annotations: { readOnlyHint: true }
    },
    async ({ id }) => text(await callDesign("design_get_show", { id }))
)

tool(
    "set_slide",
    {
        title: "Edit or add a slide",
        description: "Replace the items of a slide in a show (by 1-based index or slideId), or add a new slide at the end with append: true.",
        inputSchema: {
            showId: z.string(),
            index: z.number().int().min(1).optional(),
            slideId: z.string().optional(),
            append: z.boolean().optional(),
            items: items.optional(),
            group: z.string().optional(),
            notes: z.string().optional()
        }
    },
    async (args) => text(await callDesign("design_set_slide", args))
)

tool(
    "create_scoreboard",
    {
        title: "Create scoreboard",
        description: "Create a scoreboard overlay from a background PNG, with live fields (scores, clock, etc.) controlled from FreeShow's Scoreboards tab and the ScoreShow web page.",
        inputSchema: {
            path: z.string().describe("Absolute path to the background PNG"),
            template: z.enum(["basic", "football", "basketball"]).optional(),
            name: z.string().optional()
        }
    },
    async (args) => {
        const result = await callDesign("design_create_scoreboard", args)
        return text(`Created scoreboard overlay ${result.id}. Fields can be moved with update_design (type overlay).`)
    }
)

tool(
    "set_feed",
    {
        title: "Add or update a feed",
        description:
            "Add (or update, by name) an RSS feed or live score XML feed (<games><game>...) as a dynamic value. Use the returned {rss_name} in a text item, e.g. with scrolling: { type: 'right_left', speed: 60 } for a crawler. Score feeds read 'Away 54, Home 51 (FINAL)'.",
        inputSchema: {
            name: z.string().describe("Feed name, e.g. 'scores'"),
            url: z.string().url(),
            updateInterval: z.enum(["0.5", "1", "2", "5", "10", "15", "30", "60", "120", "240"]).optional().describe("Minutes between updates (default 1)"),
            count: z.number().int().min(1).max(1000).optional().describe("Max items shown (default 100)"),
            divider: z.string().optional().describe("Text between items (default ' | ')")
        }
    },
    async (args) => {
        const result = await callDesign("design_set_feed", args)
        return text(`Feed "${args.name}" is set up. Use ${result.value} in a text item.`)
    }
)

tool(
    "save",
    {
        title: "Save FreeShow",
        description: "Save everything in FreeShow to disk. Changes made with these tools are not saved until FreeShow saves, so call this when a design is done.",
        inputSchema: {}
    },
    async () => {
        await callDesign("design_save")
        return text("FreeShow saved.")
    }
)

tool(
    "show_overlay",
    {
        title: "Show overlay live",
        description: "Put an overlay on the live output. This is visible to the audience, so only do it when the user asks.",
        inputSchema: { id: z.string() }
    },
    async ({ id }) => {
        await callFreeShow("id_select_overlay", { id })
        return text(`Overlay ${id} toggled on the output.`)
    }
)

tool(
    "hide_overlay",
    {
        title: "Hide overlay",
        description: "Remove an overlay from the live output.",
        inputSchema: { id: z.string() }
    },
    async ({ id }) => {
        await callFreeShow("clear_overlay", { id })
        return text(`Overlay ${id} cleared from the output.`)
    }
)

tool(
    "freeshow_action",
    {
        title: "Run a FreeShow API action",
        description:
            "Run any other FreeShow API action by id, e.g. next_slide, clear_all, change_variable, get_variables, get_output, id_select_show, start_scripture. Actions starting with get_ return data. Anything that changes the live output is seen by the audience: only do that when asked.",
        inputSchema: { action: z.string(), data: z.record(z.any()).optional() }
    },
    async ({ action, data }) => {
        const result = await callFreeShow(action, data || {})
        return text(result === null ? `Sent ${action}.` : result)
    }
)

await server.connect(new StdioServerTransport())
