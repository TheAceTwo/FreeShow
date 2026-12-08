// Reads seven-segment style digits (LED, bulb and LCD scoreboards) from a cropped camera image.
// No OCR library needed: digits are found by column projection, then each digit's 7 segments are sampled.
//
//    aaa
//   f   b
//    ggg
//   e   c
//    ddd

export interface GrayImage {
    width: number
    height: number
    data: Uint8ClampedArray | Uint8Array // one byte per pixel (0-255)
}

export interface ReadOptions {
    invert?: boolean // dark digits on a light background (LCD)
    threshold?: number // 1-254 = fixed brightness cutoff, otherwise automatic (Otsu)
}

export interface ReadResult {
    text: string // digits plus any ":" or "." found, e.g. "12:34", "9.8", "21"
    digits: string // digits only
    confidence: number // 0-1, lowest digit match quality
    unknown: number // digit shapes that did not match any digit
}

// segment order: a b c d e f g
const DIGIT_SEGMENTS: { [digit: string]: string } = {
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
// common alternate shapes: 6 & 9 without the tail, 7 with the left top segment
const ALTERNATES: { [pattern: string]: string } = {
    "0011111": "6",
    "1110011": "9",
    "1110010": "7"
}

/** convert RGBA pixels to grayscale (max channel, so colored LEDs read as bright) */
export function toGray(rgba: Uint8ClampedArray, width: number, height: number): GrayImage {
    const data = new Uint8ClampedArray(width * height)
    for (let i = 0, p = 0; i < data.length; i++, p += 4) {
        data[i] = Math.max(rgba[p], rgba[p + 1], rgba[p + 2])
    }
    return { width, height, data }
}

/** box blur, merges separate bulbs/LED dots into solid segments */
export function blur(image: GrayImage, radius: number): GrayImage {
    if (radius < 1) return image
    const { width, height } = image
    const temp = new Float32Array(width * height)
    const out = new Uint8ClampedArray(width * height)

    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            let sum = 0
            let count = 0
            for (let k = Math.max(0, x - radius); k <= Math.min(width - 1, x + radius); k++) {
                sum += image.data[y * width + k]
                count++
            }
            temp[y * width + x] = sum / count
        }
    }
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            let sum = 0
            let count = 0
            for (let k = Math.max(0, y - radius); k <= Math.min(height - 1, y + radius); k++) {
                sum += temp[k * width + x]
                count++
            }
            out[y * width + x] = sum / count
        }
    }
    return { width, height, data: out }
}

/** automatic threshold that best splits the image into two brightness groups */
export function otsuThreshold(image: GrayImage): number {
    const histogram = new Array(256).fill(0)
    for (let i = 0; i < image.data.length; i++) histogram[image.data[i]]++

    const total = image.data.length
    let sumAll = 0
    for (let i = 0; i < 256; i++) sumAll += i * histogram[i]

    let sumBackground = 0
    let weightBackground = 0
    let best = 0
    let threshold = 128
    for (let i = 0; i < 256; i++) {
        weightBackground += histogram[i]
        if (!weightBackground) continue
        const weightForeground = total - weightBackground
        if (!weightForeground) break

        sumBackground += i * histogram[i]
        const meanBackground = sumBackground / weightBackground
        const meanForeground = (sumAll - sumBackground) / weightForeground
        const between = weightBackground * weightForeground * (meanBackground - meanForeground) ** 2
        if (between > best) {
            best = between
            threshold = i
        }
    }
    return threshold
}

/** lit pixel mask (1 = digit) */
export function binarize(image: GrayImage, options: ReadOptions = {}): Uint8Array {
    const fixed = Number(options.threshold)
    const threshold = fixed > 0 && fixed < 255 ? fixed : otsuThreshold(image)
    const mask = new Uint8Array(image.data.length)
    for (let i = 0; i < mask.length; i++) {
        const lit = image.data[i] > threshold
        mask[i] = (options.invert ? !lit : lit) ? 1 : 0
    }
    return mask
}

/** fraction of lit pixels (used for indicator lights) */
export function litFraction(image: GrayImage, options: ReadOptions = {}): number {
    const fixed = Number(options.threshold)
    const threshold = fixed > 0 && fixed < 255 ? fixed : 128
    let lit = 0
    for (let i = 0; i < image.data.length; i++) {
        const on = image.data[i] > threshold
        if (options.invert ? !on : on) lit++
    }
    return image.data.length ? lit / image.data.length : 0
}

interface Box {
    x0: number
    x1: number // exclusive
    y0: number
    y1: number // exclusive
}

function countLit(mask: Uint8Array, width: number, box: Box) {
    let lit = 0
    for (let y = box.y0; y < box.y1; y++) {
        for (let x = box.x0; x < box.x1; x++) lit += mask[y * width + x]
    }
    return lit
}

function tightBox(mask: Uint8Array, width: number, box: Box): Box | null {
    let x0 = Infinity
    let x1 = -1
    let y0 = Infinity
    let y1 = -1
    for (let y = box.y0; y < box.y1; y++) {
        for (let x = box.x0; x < box.x1; x++) {
            if (!mask[y * width + x]) continue
            if (x < x0) x0 = x
            if (x > x1) x1 = x
            if (y < y0) y0 = y
            if (y > y1) y1 = y
        }
    }
    if (x1 < 0) return null
    return { x0, x1: x1 + 1, y0, y1: y1 + 1 }
}

/** split the mask into separate shapes, left to right, by finding empty columns */
function findColumns(mask: Uint8Array, width: number, height: number, minGap: number): Box[] {
    const minLit = Math.max(1, Math.round(height * 0.04)) // ignore single noisy pixels
    const columnLit: boolean[] = []
    for (let x = 0; x < width; x++) {
        let lit = 0
        for (let y = 0; y < height; y++) lit += mask[y * width + x]
        columnLit.push(lit >= minLit)
    }

    const runs: Box[] = []
    let start = -1
    let gap = 0
    for (let x = 0; x <= width; x++) {
        const lit = x < width && columnLit[x]
        if (lit) {
            if (start < 0) start = x
            gap = 0
        } else if (start >= 0) {
            gap++
            // a small gap inside one digit (e.g. between bulbs) does not split it
            if (gap > minGap || x === width) {
                runs.push({ x0: start, x1: x - gap + 1, y0: 0, y1: height })
                start = -1
                gap = 0
            }
        }
    }
    return runs
}

/** read the 7 segments of one digit inside its tight bounding box */
function readSegments(mask: Uint8Array, width: number, box: Box): { pattern: string; clarity: number } {
    const w = box.x1 - box.x0
    const h = box.y1 - box.y0
    const t = Math.max(1, Math.round(Math.min(w, h) * 0.2)) // segment thickness estimate

    const zone = (fx0: number, fy0: number, fx1: number, fy1: number): Box => ({
        x0: box.x0 + Math.floor(fx0 * w),
        x1: Math.max(box.x0 + Math.floor(fx0 * w) + 1, box.x0 + Math.ceil(fx1 * w)),
        y0: box.y0 + Math.floor(fy0 * h),
        y1: Math.max(box.y0 + Math.floor(fy0 * h) + 1, box.y0 + Math.ceil(fy1 * h))
    })
    const ty = t / h
    const tx = t / w

    // sample the middle of each segment, away from the corners shared with other segments
    const zones: Box[] = [
        zone(0.3, 0, 0.7, ty), // a
        zone(1 - tx, 0.15, 1, 0.4), // b
        zone(1 - tx, 0.6, 1, 0.85), // c
        zone(0.3, 1 - ty, 0.7, 1), // d
        zone(0, 0.6, tx, 0.85), // e
        zone(0, 0.15, tx, 0.4), // f
        zone(0.3, 0.5 - ty / 2, 0.7, 0.5 + ty / 2) // g
    ]

    let pattern = ""
    let clarity = 1
    zones.forEach((z) => {
        const area = (z.x1 - z.x0) * (z.y1 - z.y0)
        const fill = area ? countLit(mask, width, z) / area : 0
        pattern += fill > 0.4 ? "1" : "0"
        // how far from the on/off cutoff this segment was (1 = obvious, 0 = borderline)
        clarity = Math.min(clarity, Math.min(1, Math.abs(fill - 0.4) / 0.4))
    })
    return { pattern, clarity }
}

function matchDigit(pattern: string): { digit: string; distance: number } {
    if (ALTERNATES[pattern]) return { digit: ALTERNATES[pattern], distance: 0 }

    let best = { digit: "?", distance: Infinity }
    Object.entries(DIGIT_SEGMENTS).forEach(([digit, segments]) => {
        let distance = 0
        for (let i = 0; i < 7; i++) if (segments[i] !== pattern[i]) distance++
        if (distance < best.distance) best = { digit, distance }
    })
    return best
}

/** read all digits in a grayscale image that contains only the digits area */
export function readDigits(image: GrayImage, options: ReadOptions = {}): ReadResult {
    const empty: ReadResult = { text: "", digits: "", confidence: 0, unknown: 0 }
    const { width, height } = image
    if (!width || !height) return empty

    // merge bulb/LED dots into solid segments
    const smooth = blur(image, Math.max(1, Math.round(height / 40)))
    const mask = binarize(smooth, options)

    const overall = tightBox(mask, width, { x0: 0, x1: width, y0: 0, y1: height })
    if (!overall) return empty
    const digitHeight = overall.y1 - overall.y0
    if (digitHeight < 8) return empty

    const shapes = findColumns(mask, width, height, Math.max(1, Math.round(digitHeight * 0.06)))
        .map((column) => tightBox(mask, width, column))
        .filter((a): a is Box => !!a)

    let text = ""
    let digits = ""
    let confidence = 1
    let unknown = 0
    shapes.forEach((shape) => {
        const h = shape.y1 - shape.y0
        const w = shape.x1 - shape.x0

        // small shapes are separators (colon or decimal point)
        if (h < digitHeight * 0.55) {
            if (w > digitHeight * 0.5) return // a dash or noise, not a separator
            const centerY = (shape.y0 + shape.y1) / 2
            const isPoint = centerY > overall.y0 + digitHeight * 0.7
            if (digits.length) text += isPoint ? "." : ":"
            return
        }

        // a "1" only has the right segments, so it is a narrow shape
        if (w < h * 0.3) {
            text += "1"
            digits += "1"
            return
        }

        const { pattern, clarity } = readSegments(mask, width, shape)
        const match = matchDigit(pattern)
        if (match.distance > 1) {
            unknown++
            text += "?"
            confidence = 0
            return
        }

        text += match.digit
        digits += match.digit
        confidence = Math.min(confidence, clarity * (match.distance ? 0.5 : 1))
    })

    // drop separators at the end
    text = text.replace(/[:.]+$/, "")
    return { text, digits, confidence: digits.length ? confidence : 0, unknown }
}

/** "12:34" / "1234" → 754, "9.8" → 9.8, "45" → 45 (seconds) */
export function parseClock(result: Pick<ReadResult, "text" | "digits">): number | null {
    const text = result.text
    if (!result.digits.length || text.includes("?")) return null

    if (text.includes(":")) {
        const parts = text.split(":").filter(Boolean)
        const seconds = Number(parts.pop())
        const minutes = Number(parts.pop() || 0)
        const hours = Number(parts.pop() || 0)
        if ([seconds, minutes, hours].some(isNaN) || seconds >= 60) return null
        return hours * 3600 + minutes * 60 + seconds
    }

    if (text.includes(".")) {
        const value = Number(text)
        return isNaN(value) ? null : value
    }

    const digits = result.digits
    if (digits.length <= 2) return Number(digits)

    // no separator found (colon not lit/visible): last two digits are seconds
    const seconds = Number(digits.slice(-2))
    const minutes = Number(digits.slice(0, -2))
    if (seconds >= 60) return null
    return minutes * 60 + seconds
}
