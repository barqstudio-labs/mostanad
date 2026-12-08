import { PDFDocument, StandardFonts, degrees, rgb } from 'pdf-lib'

/** Parses a page selection like "1-3, 5, 8-10" into 0-based page indexes. */
export function normalizeDigits(input: string): string {
  return input
    .replace(/[\u0660-\u0669]/g, d => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, d => String(d.charCodeAt(0) - 0x06F0))
}

export function parseRanges(rawInput: string, pageCount: number): number[] {
  const input = normalizeDigits(rawInput)
  const out = new Set<number>()
  const parts = input.split(/[,،]/).map(s => s.trim()).filter(Boolean)
  for (const part of parts) {
    const m = part.match(/^(\d+)\s*[-–]\s*(\d+)$/)
    if (m) {
      const a = parseInt(m[1], 10)
      const b = parseInt(m[2], 10)
      const lo = Math.min(a, b)
      const hi = Math.max(a, b)
      for (let p = lo; p <= hi; p++) {
        if (p >= 1 && p <= pageCount) out.add(p - 1)
      }
      continue
    }
    const single = parseInt(part, 10)
    if (!isNaN(single) && single >= 1 && single <= pageCount) out.add(single - 1)
  }
  return [...out].sort((a, b) => a - b)
}

export async function mergePdfs(files: Uint8Array[], names: string[] = []): Promise<Uint8Array> {
  if (files.length === 0) throw new Error('مفيش ملفات')
  const out = await PDFDocument.create()
  for (let i = 0; i < files.length; i++) {
    const bytes = files[i]
    let src
    try {
      src = await PDFDocument.load(bytes, { ignoreEncryption: true })
    } catch (e) {
      throw new Error(arabicError(e, names[i] ? [names[i]] : []))
    }
    const pages = await out.copyPages(src, src.getPageIndices())
    pages.forEach(p => out.addPage(p))
  }
  return out.save()
}

export async function extractPages(bytes: Uint8Array, ranges: string): Promise<Uint8Array> {
  const src = await PDFDocument.load(bytes, { ignoreEncryption: true })
  const indexes = parseRanges(ranges, src.getPageCount())
  if (indexes.length === 0) throw new Error('مفيش صفحات متحددة')
  const out = await PDFDocument.create()
  const pages = await out.copyPages(src, indexes)
  pages.forEach(p => out.addPage(p))
  return out.save()
}

export async function deletePages(bytes: Uint8Array, ranges: string): Promise<Uint8Array> {
  const src = await PDFDocument.load(bytes, { ignoreEncryption: true })
  const remove = new Set(parseRanges(ranges, src.getPageCount()))
  if (remove.size === 0) throw new Error('مفيش صفحات متحددة')
  if (remove.size >= src.getPageCount()) throw new Error('مينفعش تمسح كل الصفحات')
  const keep = src.getPageIndices().filter(i => !remove.has(i))
  const out = await PDFDocument.create()
  const pages = await out.copyPages(src, keep)
  pages.forEach(p => out.addPage(p))
  return out.save()
}

export async function rotatePages(bytes: Uint8Array, ranges: string, angle: 90 | 180 | 270): Promise<Uint8Array> {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true })
  const targets = ranges.trim() ? parseRanges(ranges, doc.getPageCount()) : doc.getPageIndices()
  if (targets.length === 0) throw new Error('مفيش صفحات متحددة')
  for (const i of targets) {
    const page = doc.getPage(i)
    page.setRotation(degrees((page.getRotation().angle + angle) % 360))
  }
  return doc.save()
}

export interface NumberOptions {
  position: 'bottom-center' | 'bottom-right' | 'bottom-left'
  startAt: number
  template?: string // e.g. "{n} / {total}"
}

export async function addPageNumbers(bytes: Uint8Array, opts: NumberOptions): Promise<Uint8Array> {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true })
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const pages = doc.getPages()
  const total = pages.length
  pages.forEach((page, i) => {
    const n = opts.startAt + i
    const text = (opts.template ?? '{n}').replace('{n}', String(n)).replace('{total}', String(total))
    const size = 10
    const width = font.widthOfTextAtSize(text, size)
    const { width: pw } = page.getSize()
    const margin = 24
    const x = opts.position === 'bottom-center'
      ? (pw - width) / 2
      : opts.position === 'bottom-right' ? pw - width - margin : margin
    page.drawText(text, { x, y: margin, size, font, color: rgb(0.15, 0.15, 0.15) })
  })
  return doc.save()
}

export async function imagesToPdf(images: { bytes: Uint8Array; type: string }[], names: string[] = []): Promise<Uint8Array> {
  if (images.length === 0) throw new Error('مفيش صور')
  const doc = await PDFDocument.create()
  for (let i = 0; i < images.length; i++) {
    const img = images[i]
    const isPng = img.bytes[0] === 0x89 && img.bytes[1] === 0x50
    let embedded
    try {
      embedded = isPng ? await doc.embedPng(img.bytes) : await doc.embedJpg(img.bytes)
    } catch (e) {
      throw new Error(arabicError(e, names[i] ? [names[i]] : [], 'image'))
    }
    const page = doc.addPage([595.28, 841.89]) // A4
    const { width: pw, height: ph } = page.getSize()
    const scale = Math.min(pw / embedded.width, ph / embedded.height)
    const w = embedded.width * scale
    const h = embedded.height * scale
    page.drawImage(embedded, { x: (pw - w) / 2, y: (ph - h) / 2, width: w, height: h })
  }
  return doc.save()
}

const arNum = (v: number | string): string => String(v).replace(/[0-9]/g, d => '٠١٢٣٤٥٦٧٨٩'[+d])

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${arNum(bytes)} بايت`
  if (bytes < 1024 * 1024) return `${arNum((bytes / 1024).toFixed(0))} كيلوبايت`
  return `${arNum((bytes / (1024 * 1024)).toFixed(2))} ميجابايت`
}

/** True when the bytes carry a PDF header near the start. */
export function looksLikePdf(bytes: Uint8Array): boolean {
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 1024))
  return head.includes('%PDF-')
}

/** True when the bytes really are a JPEG or PNG, whatever the name or type says. */
export function looksLikeImage(bytes: Uint8Array): boolean {
  if (bytes.length < 12) return false
  const png = bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47
  const jpg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
  return png || jpg
}

/** One clear Arabic sentence naming the files that could not be read. */
export function badFileMessage(names: string[], kind: 'pdf' | 'image'): string {
  const list = names.map(n => `«${n}»`).join('، ')
  if (kind === 'image') {
    return names.length === 1
      ? `الصورة ${list} مش JPG أو PNG صالح — جرّب صورة تانية`
      : `عدد الصور اللي مش JPG أو PNG صالح: ${arNum(names.length)} — ${list} — جرّب صور تانية`
  }
  return names.length === 1
    ? `الملف ${list} مش PDF صالح — جرّب ملف تاني`
    : `عدد الملفات اللي مش PDF صالح: ${arNum(names.length)} — ${list} — جرّب ملفات تانية`
}

/** Turns any error into Arabic. No library text ever reaches the user. */
export function arabicError(e: unknown, names: string[] = [], kind: 'pdf' | 'image' = 'pdf'): string {
  const msg = e instanceof Error ? e.message : ''
  if (/[\u0600-\u06FF]/.test(msg)) return msg
  if (/pdf header|failed to parse|invalid pdf|cannot parse|expected instance|stream/i.test(msg)) {
    return badFileMessage(names, kind)
  }
  const one = names.length === 1 ? ` «${names[0]}»` : ''
  if (/encrypt/i.test(msg)) return `الملف${one} محمي بكلمة سر — مش قادر أفتحه`
  return `مش قدرت أعالج الملف${one} — جرّب ملف تاني`
}
