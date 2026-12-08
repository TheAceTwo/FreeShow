import { describe, expect, it } from "vitest"
import { parseClock, readDigits, type GrayImage } from "./sevenSegment"

const SEGMENTS: { [digit: string]: string } = {
    "0": "1111110",
    "1": "0110000",
    "2": "1101101",
    "3": "1111001",
    "4": "0110011",
    "5": "1011011",
    "6": "1011111",
    "7": "1110000",
    "8": "1111111",
    "9": "1111011"
}

interface DrawOptions {
    digitWidth?: number
    digitHeight?: number
    thickness?: number
    gap?: number
    bulbs?: boolean // draw segments as separate round-ish dots like a bulb board
    noise?: number
    dark?: boolean // dark digits on light background
}

/** draw a scoreboard-like image, e.g. "12:34", " 7" (space = blank digit) */
export function drawDigits(text: string, options: DrawOptions = {}): GrayImage {
    const w = options.digitWidth ?? 30
    const h = options.digitHeight ?? 50
    const t = options.thickness ?? 7
    const gap = options.gap ?? 12
    const pad = 10

    const cells = text.split("").map((char) => (char === ":" || char === "." ? Math.round(t * 1.6) : w))
    const width = pad * 2 + cells.reduce((sum, cell) => sum + cell + gap, 0)
    const height = h + pad * 2
    const data = new Uint8ClampedArray(width * height).fill(options.dark ? 220 : 20)
    const on = options.dark ? 30 : 230

    const fill = (x0: number, y0: number, x1: number, y1: number) => {
        for (let y = Math.round(y0); y < Math.round(y1); y++) {
            for (let x = Math.round(x0); x < Math.round(x1); x++) {
                if (options.bulbs && (x % 4 === 3 || y % 4 === 3)) continue // gaps between bulbs
                data[y * width + x] = on
            }
        }
    }

    let x = pad
    text.split("").forEach((char, i) => {
        const y = pad
        if (char === ":") {
            fill(x, y + h * 0.28, x + t, y + h * 0.28 + t)
            fill(x, y + h * 0.66, x + t, y + h * 0.66 + t)
        } else if (char === ".") {
            fill(x, y + h - t, x + t, y + h)
        } else if (SEGMENTS[char]) {
            const s = SEGMENTS[char]
            const half = h / 2
            if (s[0] === "1") fill(x, y, x + w, y + t) // a
            if (s[1] === "1") fill(x + w - t, y, x + w, y + half) // b
            if (s[2] === "1") fill(x + w - t, y + half, x + w, y + h) // c
            if (s[3] === "1") fill(x, y + h - t, x + w, y + h) // d
            if (s[4] === "1") fill(x, y + half, x + t, y + h) // e
            if (s[5] === "1") fill(x, y, x + t, y + half) // f
            if (s[6] === "1") fill(x, y + half - t / 2, x + w, y + half + t / 2) // g
        }
        x += cells[i] + gap
    })

    if (options.noise) {
        let seed = 1
        for (let i = 0; i < data.length; i++) {
            seed = (seed * 16807) % 2147483647
            data[i] = Math.max(0, Math.min(255, data[i] + ((seed / 2147483647) * 2 - 1) * options.noise))
        }
    }

    return { width, height, data }
}

describe("seven segment reader", () => {
    it("reads every digit", () => {
        expect(readDigits(drawDigits("0123456789")).text).toBe("0123456789")
    })

    it("reads scores with a blank leading digit", () => {
        const result = readDigits(drawDigits(" 7"))
        expect(result.digits).toBe("7")
        expect(result.confidence).toBeGreaterThan(0.5)
    })

    it("reads bulb boards", () => {
        expect(readDigits(drawDigits("48", { bulbs: true })).text).toBe("48")
    })

    it("reads with camera noise", () => {
        expect(readDigits(drawDigits("2061", { noise: 40 })).text).toBe("2061")
    })

    it("reads dark digits on a light background", () => {
        expect(readDigits(drawDigits("35", { dark: true }), { invert: true }).text).toBe("35")
    })

    it("reads small and large digits", () => {
        expect(readDigits(drawDigits("90", { digitWidth: 14, digitHeight: 24, thickness: 4, gap: 6 })).text).toBe("90")
        expect(readDigits(drawDigits("56", { digitWidth: 90, digitHeight: 150, thickness: 20, gap: 30 })).text).toBe("56")
    })

    it("reads clocks", () => {
        const clock = readDigits(drawDigits("12:34"))
        expect(clock.text).toBe("12:34")
        expect(parseClock(clock)).toBe(754)

        const tenths = readDigits(drawDigits("9.8"))
        expect(tenths.text).toBe("9.8")
        expect(parseClock(tenths)).toBeCloseTo(9.8)
    })

    it("parses clocks without a visible colon", () => {
        expect(parseClock({ text: "1234", digits: "1234" })).toBe(754)
        expect(parseClock({ text: "45", digits: "45" })).toBe(45)
        expect(parseClock({ text: "1275", digits: "1275" })).toBe(null)
    })

    it("returns nothing for a dark board", () => {
        expect(readDigits(drawDigits("  ")).digits).toBe("")
    })
})
