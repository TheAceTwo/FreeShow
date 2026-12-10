import { Main } from "../../types/IPC/Main"
import { xml2json } from "../converters/xml"
import { requestMain } from "../IPC/main"

// rss: {
//     channel: {
//         title: string
//         item: []
//     }
// }
interface RSSjson {
    title: string
    description: string
    link: string
    // image/img: any
    item: RSSItem[]
}
interface RSSItem {
    title: string
    description: string
    link: string
    pubDate: string // .toGMTString() "Wed, 18 Jun 2025 14:33:44 GMT"
    game?: GameData // score feeds
}
interface GameData {
    status: string
    startTime: string
    classification: string
    region: string
    home: { name: string; score: string }
    away: { name: string; score: string }
}

const ERROR_RETRY_MS = 30 * 1000

const cachedData: { [key: string]: { time: number; data: RSSjson } } = {}
const loading: { [key: string]: boolean } = {}
const lastError: { [key: string]: number } = {}

// updateTime is in minutes (can be a fraction, e.g. "0.5" = 30 seconds)
export function getRSS(url: string, updateTime: number | string | undefined): RSSjson | null {
    const queryKey = url
    const cached = cachedData[queryKey]

    // use cache until it's older than the set interval
    const UPDATE_MS = Number(updateTime || "60") * 60 * 1000
    if (cached && Date.now() - cached.time < UPDATE_MS) return cached.data

    // fetch in the background, and keep showing the old data until the new data is ready
    const recentlyFailed = Date.now() - (lastError[queryKey] || 0) < ERROR_RETRY_MS
    if (!loading[queryKey] && !recentlyFailed) loadFeed(url)

    return cached?.data || null
}

async function loadFeed(url: string) {
    loading[url] = true

    try {
        // fetched by the main process, so feeds without CORS headers work in the packaged app as well
        const response = await requestMain(Main.FETCH_TEXT, { url })
        if (!response?.text) throw new Error(response?.error || "No response")

        const data = parseFeedText(response.text)
        if (!data) throw new Error("Unknown feed format")

        cachedData[url] = { time: Date.now(), data }
        delete lastError[url]
    } catch (err) {
        console.error("Feed error:", url, err)
        lastError[url] = Date.now()
    } finally {
        loading[url] = false
    }
}

export function parseFeedText(text: string): RSSjson | null {
    // some feeds have all the text content in <![CDATA[ Text ]]> blocks!
    const xmlText = text.replace(/<!\[CDATA\[(.*?)\]\]>/gs, "$1")
    return parseFeed(xml2json(xmlText))
}

function parseFeed(json: any): RSSjson | null {
    if (json?.rss?.channel) return json.rss.channel

    // live game scores: <games><game>...</game></games>
    if (json?.games) return parseScores(json.games)

    return null
}

/// SCORES ///

// <game><statusText>FINAL</statusText><startTime>2026-12-04 19:30</startTime><home><name/><score/></home><away>...</away></game>
function parseScores(games: any): RSSjson {
    const list = toArray(games?.game)
    return {
        title: "Scores",
        description: "",
        link: "",
        item: list.map((game) => ({ title: formatGame(game), description: "", link: "", pubDate: "", game: getGameData(game) })).filter((a) => a.title)
    }
}

function formatGame(game: any): string {
    const away = getTeam(game?.away)
    const home = getTeam(game?.home)
    if (!away.name || !home.name) return ""

    const status = getText(game?.statusText)

    // not started yet: "Away at Home 7:30 PM"
    if (away.score === "" && home.score === "") {
        const time = status || formatStartTime(getText(game?.startTime))
        return `${away.name} at ${home.name}${time ? " " + time : ""}`
    }

    // "Away 54, Home 51 (FINAL)"
    return `${away.name} ${away.score}, ${home.name} ${home.score}${status ? ` (${status})` : ""}`
}

function getGameData(game: any): GameData {
    return {
        status: getText(game?.statusText),
        startTime: getText(game?.startTime),
        classification: getText(game?.home?.classification) || getText(game?.away?.classification),
        region: getText(game?.home?.region),
        home: getTeam(game?.home),
        away: getTeam(game?.away)
    }
}

function getTeam(team: any) {
    return { name: getText(team?.name), score: getText(team?.score) }
}

// "2026-12-04 19:30" -> "7:30 PM"
function formatStartTime(value: string) {
    const match = /(\d{1,2}):(\d{2})/.exec(value)
    if (!match) return value

    const hours = Number(match[1])
    const suffix = hours >= 12 ? "PM" : "AM"
    return `${hours % 12 || 12}:${match[2]} ${suffix}`
}

function getText(value: any): string {
    if (value === undefined || value === null) return ""
    if (typeof value === "object") return getText(value["#text"] ?? value["#cdata"] ?? "")
    return String(value).trim()
}

function toArray(value: any): any[] {
    if (!value) return []
    return Array.isArray(value) ? value : [value]
}

/// STRING ///

export interface FeedStyle {
    styleFinals?: boolean // FINAL badge, winner bright, loser dimmed, live status highlighted
    segments?: boolean // group games by classification with a header card (7A, 6A...)
    sponsor?: string // a sponsor card at the start of the crawl
    accentColor?: string // default for the badge/card colors below
    // editable in the overlay editor (ticker styling)
    finalBackground?: string
    finalColor?: string
    liveColor?: string
    loserOpacity?: number // 0-1
    classBackground?: string
    classColor?: string
    sponsorBackground?: string
    sponsorColor?: string
    cardRadius?: number // px
    cardBold?: boolean
}

export function convertRSSToString(data: RSSjson | null, divider?: string, count = 5, style: FeedStyle = {}) {
    const items = data?.item
    if (!Array.isArray(items)) return ""

    divider = divider || " | "

    if (items.some((a) => a.game) && (style.styleFinals || style.segments || style.sponsor)) return formatStyledScores(items.slice(0, count), divider, style)

    const stringItems = items.slice(0, count).map((a) => (a.description ? `${a.title}: ${a.description}` : a.title))
    return stringItems.join(divider)
}

/// STYLED SCORES (ticker) ///

const DEFAULT_ACCENT = "#f2c230"

function escapeHTML(value: string) {
    return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
}

// style values come from the feed settings, keep them from breaking out of the style attribute
function cssValue(value: string | number | undefined, fallback: string) {
    const text = String(value ?? "").trim()
    return text && !/["<>;]/.test(text) ? text : fallback
}

function card(text: string, background: string, color: string, style: FeedStyle) {
    const radius = style.cardRadius !== undefined && !isNaN(Number(style.cardRadius)) ? `${Number(style.cardRadius)}px` : "0.15em"
    const weight = style.cardBold === false ? "normal" : "900"
    return `<span style="display:inline-block;background:${cssValue(background, DEFAULT_ACCENT)};color:${cssValue(color, "#000000")};padding:0 0.45em;border-radius:${radius};font-weight:${weight};letter-spacing:0.05em;line-height:1.15;">${escapeHTML(text)}</span>`
}

/** "AAAAAAA" → "7A", "A Division I" stays */
export function classLabel(classification: string) {
    const value = classification.trim()
    if (/^A+$/i.test(value)) return `${value.length}A`
    return value
}

function classRank(classification: string) {
    const value = classification.trim()
    return /^A+$/i.test(value) ? -value.length : 0
}

function formatStyledGame(game: GameData, style: FeedStyle) {
    const accent = cssValue(style.accentColor, DEFAULT_ACCENT)
    const loserOpacity = Math.max(0, Math.min(1, Number(style.loserOpacity ?? 0.6)))
    const away = escapeHTML(game.away.name)
    const home = escapeHTML(game.home.name)
    const status = game.status.trim()
    const notStarted = game.away.score === "" && game.home.score === ""

    if (notStarted) {
        const time = status || formatStartTime(game.startTime)
        return `${away} at ${home}${time ? ` <span style="opacity:0.7;">${escapeHTML(time)}</span>` : ""}`
    }

    if (!style.styleFinals) return `${away} ${escapeHTML(game.away.score)}, ${home} ${escapeHTML(game.home.score)}${status ? ` (${escapeHTML(status)})` : ""}`

    const isFinal = /final/i.test(status)
    const awayScore = Number(game.away.score)
    const homeScore = Number(game.home.score)
    const dim = (text: string, lost: boolean) => (lost && loserOpacity < 1 ? `<span style="opacity:${loserOpacity};">${text}</span>` : text)
    const awayText = dim(`${away} ${escapeHTML(game.away.score)}`, isFinal && awayScore < homeScore)
    const homeText = dim(`${home} ${escapeHTML(game.home.score)}`, isFinal && homeScore < awayScore)

    // FINAL (or FINAL/OT) gets a badge, a live game shows its quarter/time in the accent color
    const statusText = !status ? "" : isFinal ? card(status.toUpperCase(), style.finalBackground || accent, style.finalColor || "#000000", style) : `<span style="color:${cssValue(style.liveColor, accent)};">${escapeHTML(status)}</span>`
    return `${awayText}, ${homeText}${statusText ? " " + statusText : ""}`
}

function formatStyledScores(items: RSSItem[], divider: string, style: FeedStyle) {
    const accent = cssValue(style.accentColor, DEFAULT_ACCENT)
    const parts: string[] = []
    if (style.sponsor?.trim()) parts.push(card(style.sponsor.trim(), style.sponsorBackground || "#ffffff", style.sponsorColor || "#000000", style))

    if (!style.segments) {
        parts.push(items.map((item) => (item.game ? formatStyledGame(item.game, style) : escapeHTML(item.title))).join(divider))
        return parts.join(divider)
    }

    // keep the feed order inside each class, biggest class first
    const groups: { label: string; rank: number; games: string[] }[] = []
    items.forEach((item) => {
        const label = item.game ? classLabel(item.game.classification) : ""
        let group = groups.find((a) => a.label === label)
        if (!group) {
            group = { label, rank: classRank(item.game?.classification || ""), games: [] }
            groups.push(group)
        }
        group.games.push(item.game ? formatStyledGame(item.game, style) : escapeHTML(item.title))
    })
    groups.sort((a, b) => a.rank - b.rank)

    groups.forEach((group) => {
        const header = group.label ? card(group.label, style.classBackground || accent, style.classColor || "#000000", style) + "&nbsp;&nbsp;&nbsp;" : ""
        parts.push(header + group.games.join(divider))
    })
    return parts.join(divider)
}
