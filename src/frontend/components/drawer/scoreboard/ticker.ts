import { get } from "svelte/store"
import { uid } from "uid"
import type { Item, Line, Overlay } from "../../../../types/Show"
import { overlays, special } from "../../../stores"
import { translateText } from "../../../utils/language"
import { getVariableNameId } from "../../helpers/showActions"
import { hideScoreboard } from "./scoreboard"

// A ticker (score crawler) is an overlay with a scrolling text item showing a feed ({rss_name}).
// Any overlay like that is listed as a ticker, so tickers made in the overlay editor or through the API show up too.

export type TickerOverlay = Overlay & { id: string }
export interface TickerFeed {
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
function getCrawlItem(overlay: Overlay) {
    return overlay.items.find((item) => item.scrolling && item.scrolling.type !== "none" && FEED_TOKEN.test(itemText(item)))
}

/** the static text item that labels the ticker (e.g. "SCORES") */
function getLabelItem(overlay: Overlay) {
    const crawl = getCrawlItem(overlay)
    return overlay.items.find((item) => item !== crawl && (item.type || "text") === "text" && !item.scrolling && itemText(item).trim() && !itemText(item).includes("{"))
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

export function getTickerLabel(overlay: Overlay) {
    const label = getLabelItem(overlay)
    return label ? itemText(label) : ""
}
export function setTickerLabel(overlayId: string, label: string) {
    updateTicker(overlayId, (overlay) => {
        const item = getLabelItem(overlay)
        const text = item?.lines?.[0]?.text?.[0]
        if (!item || !text) return
        text.value = label
        // keep only the first text span so the label isn't duplicated
        item.lines = [{ ...item.lines![0], text: [text] }]
    })
}

// CREATE

function textLine(value: string, style: string, align = "left"): Line {
    return { align: `text-align: ${align};`, text: [{ value, style }] }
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
