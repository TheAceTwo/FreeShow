import { get } from "svelte/store"
import { uid } from "uid"
import type { Item, Line, Overlay } from "../../../../types/Show"
import { overlays, special } from "../../../stores"
import { translateText } from "../../../utils/language"
import { getVariableNameId } from "../../helpers/showActions"
import { encodeFilePath } from "../../helpers/media"
import type { FeedStyle } from "../../../utils/rss"
import { getCanvasSize, getImageSize, hideScoreboard } from "./scoreboard"

// A ticker (score crawler) is an overlay with a scrolling text item showing a feed ({rss_name}).
// Any overlay like that is listed as a ticker, so tickers made in the overlay editor or through the API show up too.

export type TickerOverlay = Overlay & { id: string }
export interface TickerFeed extends FeedStyle {
    name: string
    url: string
    updateInterval?: string // minutes
    count?: number
    divider?: string
}

const FEED_TOKEN = /\{rss_([^}]+)\}/

function itemText(item: Item) {
    return (item.lines || [])
        .flatMap((line) => line.text || [])
        .map((text) => text.value || "")
        .join("")
}

/** the scrolling item that shows the feed */
export function getCrawlItem(overlay: Overlay) {
    return overlay.items.find((item) => item.scrolling && item.scrolling.type !== "none" && FEED_TOKEN.test(itemText(item)))
}

/** the static text item that labels the ticker (e.g. "SCORES") */
function getLabelItem(overlay: Overlay) {
    const crawl = getCrawlItem(overlay)
    return overlay.items.find((item) => item !== crawl && (item.type || "text") === "text" && !item.scrolling && itemText(item).trim() && !itemText(item).includes("{"))
}

export function isCrawlItem(item: Item | null | undefined) {
    return !!item && !!item.scrolling && item.scrolling.type !== "none" && FEED_TOKEN.test(itemText(item))
}

export function isTicker(overlay: Overlay | undefined) {
    return !!overlay && !overlay.scoreboard && !!getCrawlItem(overlay)
}

export function getTickers(updater = get(overlays)): TickerOverlay[] {
    return Object.entries(updater)
        .filter(([_id, overlay]) => isTicker(overlay))
        .map(([id, overlay]) => ({ ...overlay, id }))
        .sort((a, b) => a.name.localeCompare(b.name))
}

function updateTicker(overlayId: string, updater: (overlay: Overlay) => void) {
    overlays.update((a) => {
        if (!isTicker(a[overlayId])) return a
        updater(a[overlayId])
        a[overlayId].modified = Date.now()
        return a
    })
}

// FEED

/** the feed this ticker shows */
export function getTickerFeed(overlay: Overlay, specialUpdater = get(special)): TickerFeed | null {
    const crawl = getCrawlItem(overlay)
    const nameId = crawl ? itemText(crawl).match(FEED_TOKEN)?.[1] : ""
    if (!nameId) return null
    return (specialUpdater.dynamicRSS || []).find((a: TickerFeed) => getVariableNameId(a.name) === nameId) || { name: nameId, url: "" }
}

function setFeed(feed: TickerFeed) {
    special.update((a) => {
        if (!a.dynamicRSS) a.dynamicRSS = []
        const index = a.dynamicRSS.findIndex((rss: TickerFeed) => getVariableNameId(rss.name) === getVariableNameId(feed.name))
        const value = { updateInterval: "1", count: 100, divider: " | ", ...(index > -1 ? a.dynamicRSS[index] : {}), ...feed }
        if (index > -1) a.dynamicRSS[index] = value
        else a.dynamicRSS.push(value)
        return a
    })
}

export function setTickerFeed(overlayId: string, changes: Partial<TickerFeed>) {
    const overlay = get(overlays)[overlayId]
    const feed = overlay && getTickerFeed(overlay)
    if (!feed) return
    setFeed({ ...feed, ...changes, name: feed.name })
}

// STYLE

/** scroll speed in pixels per second */
export function getTickerSpeed(overlay: Overlay) {
    return Number(getCrawlItem(overlay)?.scrolling?.pixelsPerSecond) || 0
}
export function setTickerSpeed(overlayId: string, pixelsPerSecond: number) {
    updateTicker(overlayId, (overlay) => {
        const crawl = getCrawlItem(overlay)
        if (crawl?.scrolling) crawl.scrolling.pixelsPerSecond = Math.max(10, Math.min(1000, Number(pixelsPerSecond) || 120))
    })
}

// FONT

function getStyleValue(style: string, key: string) {
    return style.match(new RegExp(`(?:^|;)\\s*${key}\\s*:\\s*([^;]*)`))?.[1]?.trim() || ""
}
function setStyleValue(style: string, key: string, value: string) {
    const cleaned = style.replace(new RegExp(`(^|;)\\s*${key}\\s*:[^;]*;?`, "g"), "$1")
    return value ? `${key}:${value};${cleaned}` : cleaned
}

/** the font of the scrolling text (family without quotes, size in px) */
export function getTickerFont(overlay: Overlay) {
    const style = getCrawlItem(overlay)?.lines?.[0]?.text?.[0]?.style || ""
    return { family: getStyleValue(style, "font-family").replace(/^['"]|['"]$/g, ""), size: parseFloat(getStyleValue(style, "font-size")) || 0 }
}
export function setTickerFont(overlayId: string, changes: { family?: string; size?: number }) {
    updateTicker(overlayId, (overlay) => {
        const crawl = getCrawlItem(overlay)
        crawl?.lines?.forEach((line) =>
            line.text?.forEach((text) => {
                let style = text.style || ""
                if (changes.family !== undefined) style = setStyleValue(style, "font-family", changes.family ? `'${changes.family.replace(/['";]/g, "")}'` : "")
                if (changes.size !== undefined) style = setFontSize(style, Math.min(300, Number(changes.size) || 32))
                text.style = style
            })
        )
    })
}

// LABEL BOX

function parseBox(style = ""): Box {
    const value = (key: string) => parseFloat(getStyleValue(style, key)) || 0
    return { x: value("left"), y: value("top"), width: value("width"), height: value("height") }
}

/** the color of a ticker image at a point on the output (used to paint over its label area) */
async function sampleImageColor(media: Item, x: number, y: number): Promise<string> {
    const box = parseBox(media.style)
    return new Promise((resolve) => {
        const img = new Image()
        img.onload = () => {
            try {
                const canvas = document.createElement("canvas")
                canvas.width = canvas.height = 1
                const ctx = canvas.getContext("2d")!
                const sx = ((x - box.x) / (box.width || 1)) * img.naturalWidth
                const sy = ((y - box.y) / (box.height || 1)) * img.naturalHeight
                ctx.drawImage(img, sx, sy, 1, 1, 0, 0, 1, 1)
                const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data
                resolve(`rgb(${r},${g},${b})`)
            } catch {
                resolve("#000000")
            }
        }
        img.onerror = () => resolve("#000000")
        img.src = encodeFilePath(media.src || "")
    })
}

export function isTickerLabelVisible(overlay: Overlay) {
    return !overlay.tickerLabelHidden
}

/** turn the label box (e.g. "SCORES") on or off; when off, the scrolling text uses its space */
export async function setTickerLabelVisible(overlayId: string, visible: boolean) {
    const overlay = get(overlays)[overlayId]
    if (!isTicker(overlay) || visible === isTickerLabelVisible(overlay)) return

    if (visible) {
        updateTicker(overlayId, (a) => {
            const hidden = a.tickerLabelHidden!
            a.items = a.items.filter((item) => !item.tickerCover)
            a.items.push(hidden.label)
            const crawl = getCrawlItem(a)
            if (crawl) crawl.style = hidden.crawlStyle
            delete a.tickerLabelHidden
        })
        return
    }

    const label = getLabelItem(overlay)
    const crawl = getCrawlItem(overlay)
    if (!label || !crawl) return

    const labelBox = parseBox(label.style)
    const crawlBox = parseBox(crawl.style)
    const media = getMediaItem(overlay)
    // a label drawn on a ticker image sits on a box in the image, so paint over it with the bar color
    const color = media ? await sampleImageColor(media, crawlBox.x + crawlBox.width / 2, crawlBox.y + crawlBox.height / 2) : ""

    updateTicker(overlayId, (a) => {
        const item = getLabelItem(a)
        const scroll = getCrawlItem(a)
        if (!item || !scroll) return
        a.tickerLabelHidden = { label: item, crawlStyle: scroll.style }
        a.items = a.items.filter((i) => i !== item)

        if (color) {
            // a little wider than the label, toward the scrolling text, to also hide a divider line drawn between them
            const labelOnRight = labelBox.x >= crawlBox.x + crawlBox.width / 2
            const coverBox = { ...labelBox, x: labelOnRight ? labelBox.x - 8 : labelBox.x, width: labelBox.width + 8 }
            const cover: Item = { type: "text", tickerCover: true, style: `${boxStyle(coverBox)}background:${color};`, align: "", lines: [textLine("", "")] }
            a.items.splice(a.items.indexOf(scroll), 0, cover) // behind the scrolling text
        }

        // stretch the scrolling text over the label's space
        const gap = 10
        let { x, width } = crawlBox
        if (labelBox.x >= crawlBox.x + crawlBox.width / 2) width = labelBox.x + labelBox.width - gap - x
        else {
            const right = x + width
            x = labelBox.x + gap
            width = right - x
        }
        scroll.style = scroll.style.replace(/left:[^;]*;?/, "").replace(/width:[^;]*;?/, "") + `left:${Math.round(x)}px;width:${Math.round(width)}px;`
    })
}

export function getTickerLabel(overlay: Overlay) {
    if (overlay.tickerLabelHidden) return itemText(overlay.tickerLabelHidden.label)
    const label = getLabelItem(overlay)
    return label ? itemText(label) : ""
}
export function setTickerLabel(overlayId: string, label: string) {
    updateTicker(overlayId, (overlay) => {
        const item = overlay.tickerLabelHidden?.label || getLabelItem(overlay)
        const text = item?.lines?.[0]?.text?.[0]
        if (!item || !text) return
        text.value = label
        // keep only the first text span so the label isn't duplicated
        item.lines = [{ ...item.lines![0], text: [text] }]
    })
}

// BACKGROUND IMAGE

interface Box {
    x: number
    y: number
    width: number
    height: number
}

function boxStyle(box: Box) {
    return `left:${Math.round(box.x)}px;top:${Math.round(box.y)}px;width:${Math.round(box.width)}px;height:${Math.round(box.height)}px;`
}

/** where a ticker image goes on the output, and where the scrolling text goes inside it */
async function getImageLayout(path: string): Promise<{ image: Box; text: Box }> {
    const canvas = getCanvasSize()
    const size = await getImageSize(path)

    let image: Box
    let text: Box
    const imageRatio = size?.width && size?.height ? size.width / size.height : 0
    const outputRatio = canvas.width / canvas.height

    if (!imageRatio || Math.abs(imageRatio - outputRatio) < 0.02) {
        // full frame graphic: we can't know where the bar is drawn, assume the bottom band
        image = { x: 0, y: 0, width: canvas.width, height: canvas.height }
        text = { x: canvas.width * 0.125, y: canvas.height * 0.944, width: canvas.width * 0.875, height: canvas.height * 0.047 }
    } else {
        // a bar graphic: full output width (or its own size if narrower), along the very bottom
        const scale = Math.min(canvas.width / size!.width, (canvas.height * 0.3) / size!.height)
        const width = Math.round(size!.width * scale)
        const height = Math.round(size!.height * scale)
        image = { x: Math.round((canvas.width - width) / 2), y: canvas.height - height, width, height }
        // keep the text off the left/right edges, where bar graphics usually have a logo or label
        text = { x: image.x + width * 0.13, y: image.y + height * 0.1, width: width * 0.85, height: height * 0.8 }
    }

    return { image, text }
}

function getMediaItem(overlay: Overlay) {
    return overlay.items.find((item) => item.type === "media")
}
export function getTickerBackground(overlay: Overlay) {
    return getMediaItem(overlay)?.src || ""
}

/** the plain colored bar of a ticker made without an image */
function isPlainBar(item: Item) {
    return (item.type || "text") === "text" && !item.scrolling && !itemText(item).trim() && /background/.test(item.style || "")
}

/** set (or with an empty path, remove) the ticker's background image */
export async function setTickerBackground(overlayId: string, path: string) {
    const overlay = get(overlays)[overlayId]
    if (!isTicker(overlay)) return

    if (!path) {
        updateTicker(overlayId, (a) => (a.items = a.items.filter((item) => item.type !== "media")))
        return
    }

    // keep the current position when replacing an image
    if (getMediaItem(overlay)) {
        updateTicker(overlayId, (a) => (getMediaItem(a)!.src = path))
        return
    }

    const layout = await getImageLayout(path)
    updateTicker(overlayId, (a) => {
        // the image replaces the plain bar and goes behind everything
        a.items = a.items.filter((item) => !isPlainBar(item))
        a.items.unshift({ type: "media", src: path, fit: "fill", style: boxStyle(layout.image) } as Item)

        // fit the scrolling text inside the image
        const crawl = getCrawlItem(a)
        if (crawl) {
            crawl.style = boxStyle(layout.text)
            const text = crawl.lines?.[0]?.text?.[0]
            if (text) text.style = setFontSize(text.style || "", layout.text.height * 0.62)
        }
    })
}

function setFontSize(style: string, size: number) {
    const fontSize = `font-size:${Math.max(12, Math.round(size))}px;`
    return /font-size:[^;]*;?/.test(style) ? style.replace(/font-size:[^;]*;?/, fontSize) : fontSize + style
}

// CREATE

function textLine(value: string, style: string, align = "left"): Line {
    return { align: `text-align: ${align};`, text: [{ value, style }] }
}

/** create a ticker on top of a background image (a bar graphic, or a full frame graphic) */
export async function createTickerFromImage(path: string, url = "", name = "") {
    const overlayId = createTicker(url, name)
    // an image ticker has the label drawn in the image, so drop the generated label
    updateTicker(overlayId, (a) => {
        const label = getLabelItem(a)
        a.items = a.items.filter((item) => item !== label)
    })
    await setTickerBackground(overlayId, path)
    return overlayId
}

/** create a new ticker overlay along the bottom of the output, with its own feed */
export function createTicker(url = "", name = "") {
    const overlayId = uid()
    const existingNames = Object.values(get(overlays)).map((a) => a.name)
    let tickerName = name || translateText("scoreboard.ticker")
    for (let i = 2; existingNames.includes(tickerName); i++) tickerName = `${name || translateText("scoreboard.ticker")} ${i}`

    // a feed name that is not used yet
    const feeds: TickerFeed[] = get(special).dynamicRSS || []
    let feedName = "ticker"
    for (let i = 2; feeds.find((a) => getVariableNameId(a.name) === feedName); i++) feedName = `ticker_${i}`
    setFeed({ name: feedName, url, divider: "   •   " })

    const items: Item[] = [
        { type: "text", style: "left:0px;top:1016px;width:1920px;height:54px;background:linear-gradient(180deg,#14161c,#000000);border-top:3px solid #f2c230;", align: "", lines: [textLine("", "")] },
        {
            type: "text",
            style: "left:240px;top:1019px;width:1680px;height:51px;",
            align: "align-items: center;",
            scrolling: { type: "right_left", pixelsPerSecond: 120 },
            lines: [textLine(`{rss_${feedName}}`, "font-size:32px;font-weight:bold;color:#FFFFFF;white-space:nowrap;")]
        },
        { type: "text", style: "left:0px;top:1016px;width:240px;height:54px;background:#f2c230;", align: "align-items: center; justify-content: center;", lines: [textLine("SCORES", "font-size:32px;font-weight:900;color:#000000;letter-spacing:2px;", "center")] }
    ]

    overlays.update((a) => {
        a[overlayId] = { name: tickerName, color: null, category: null, locked: true, items } as Overlay
        return a
    })
    return overlayId
}

export function deleteTicker(overlayId: string) {
    hideScoreboard(overlayId, true) // works for any overlay
    overlays.update((a) => {
        delete a[overlayId]
        return a
    })
}
