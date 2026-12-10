import { describe, expect, it, vi } from "vitest"

vi.mock("../IPC/main", () => ({ requestMain: vi.fn() }))
vi.mock("../converters/xml", () => ({ xml2json: vi.fn() }))

const { classLabel, convertRSSToString } = await import("./rss")

function game(away: [string, string], home: [string, string], status: string, classification: string) {
    return {
        title: `${away[0]} ${away[1]}, ${home[0]} ${home[1]}`,
        description: "",
        link: "",
        pubDate: "",
        game: { status, startTime: "2026-12-04 19:30", classification, region: "", away: { name: away[0], score: away[1] }, home: { name: home[0], score: home[1] } }
    }
}

const feed = {
    title: "Scores",
    description: "",
    link: "",
    item: [game(["Tucker", "14"], ["Buford", "35"], "FINAL", "AAAAA"), game(["Carrollton", "54"], ["Newton", "51"], "FINAL", "AAAAAAA"), game(["Milton", "7"], ["Lee County", "3"], "Q3 4:12", "AAAAAA"), game(["Rome", ""], ["Dalton <B>", ""], "", "AAAAAAA")]
}

describe("score ticker formatting", () => {
    it("keeps the plain text format when no styling is on", () => {
        expect(convertRSSToString(feed as any, " | ", 100)).toBe("Tucker 14, Buford 35 | Carrollton 54, Newton 51 | Milton 7, Lee County 3 | Rome , Dalton <B> ")
    })

    it("labels classes", () => {
        expect(classLabel("AAAAAAA")).toBe("7A")
        expect(classLabel("A Division I")).toBe("A Division I")
    })

    it("badges FINAL, dims the loser and highlights live status", () => {
        const text = convertRSSToString(feed as any, " | ", 100, { styleFinals: true })
        expect(text).toContain('<span style="opacity:0.6;">Tucker 14</span>, Buford 35 <span')
        expect(text).toContain(">FINAL</span>")
        expect(text).toContain('Milton 7, Lee County 3 <span style="color:#f2c230;">Q3 4:12</span>')
        // not started, names escaped
        expect(text).toContain("Rome at Dalton &lt;B&gt;")
    })

    it("groups by class biggest first with header cards and a sponsor card", () => {
        const text = convertRSSToString(feed as any, " | ", 100, { segments: true, sponsor: "Breda" })
        const order = ["Breda", ">7A<", "Carrollton", "Rome", ">6A<", "Milton", ">5A<", "Tucker"].map((part) => text.indexOf(part))
        expect(order.every((index) => index > -1)).toBe(true)
        expect([...order].sort((a, b) => a - b)).toEqual(order)
    })

    it("uses the colors set in the editor and ignores unsafe values", () => {
        const text = convertRSSToString(feed as any, " | ", 100, { styleFinals: true, segments: true, finalBackground: "#ff0000", finalColor: "#ffffff", classBackground: "linear-gradient(90deg, #111, #333)", loserOpacity: 0.3, cardRadius: 10, liveColor: 'red;"><script>' })
        expect(text).toContain("background:#ff0000;color:#ffffff;")
        expect(text).toContain("background:linear-gradient(90deg, #111, #333);")
        expect(text).toContain("opacity:0.3;")
        expect(text).toContain("border-radius:10px;")
        expect(text).not.toContain("<script>")
        expect(text).toContain('<span style="color:#f2c230;">Q3 4:12</span>')
    })
})
