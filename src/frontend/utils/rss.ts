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
        item: list.map((game) => ({ title: formatGame(game), description: "", link: "", pubDate: "" })).filter((a) => a.title)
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

export function convertRSSToString(data: RSSjson | null, divider?: string, count = 5) {
    const items = data?.item
    if (!Array.isArray(items)) return ""

    divider = divider || " | "

    const stringItems = items.slice(0, count).map((a) => (a.description ? `${a.title}: ${a.description}` : a.title))
    return stringItems.join(divider)
}
