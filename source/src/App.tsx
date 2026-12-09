// كل رسالة خطأ بتوصل للمستخدم لازم تبقى عربية — شوف arabicError في ops.ts
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  mergePdfs, extractPages, deletePages, rotatePages, addPageNumbers, imagesToPdf, formatBytes,
  looksLikePdf, looksLikeImage, badFileMessage, arabicError,
} from './ops.ts'

type Op = 'merge' | 'extract' | 'delete' | 'rotate' | 'numbers' | 'images'

const OPS: { id: Op; label: string; hint: string }[] = [
  { id: 'merge', label: 'دمج', hint: 'اختار ملفين PDF أو أكتر وهيتجمعوا بالترتيب' },
  { id: 'extract', label: 'استخراج', hint: 'مثال: 1-3, 5' },
  { id: 'delete', label: 'حذف', hint: 'مثال: 2, 7-9' },
  { id: 'rotate', label: 'تدوير', hint: 'اختار الصفحات أو سيبها فاضية لكل الملف' },
  { id: 'numbers', label: 'ترقيم', hint: 'بتتضاف أسفل كل صفحة' },
  { id: 'images', label: 'صور', hint: 'JPG أو PNG، كل صورة في صفحة A4' },
]

interface PickedFile { file: File; bytes: Uint8Array }

export default function App() {
  const [op, setOp] = useState<Op>('merge')
  const [files, setFiles] = useState<PickedFile[]>([])
  const [ranges, setRanges] = useState('')
  const [angle, setAngle] = useState<90 | 180 | 270>(90)
  const [position, setPosition] = useState<'bottom-center' | 'bottom-right' | 'bottom-left'>('bottom-center')
  const [startAt, setStartAt] = useState(1)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState<{ url: string; name: string; size: number; inputSize: number } | null>(null)
  const [updateReady, setUpdateReady] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const onUpdate = () => setUpdateReady(true)
    window.addEventListener('app:sw-updated', onUpdate)
    return () => window.removeEventListener('app:sw-updated', onUpdate)
  }, [])

  const accept = op === 'images' ? 'image/jpeg,image/png' : 'application/pdf'
  const totalIn = useMemo(() => files.reduce((s, f) => s + f.bytes.length, 0), [files])

  async function pick(list: FileList | null) {
    if (!list) return
    setError('')
    setResult(null)
    const next: PickedFile[] = []
    for (const file of Array.from(list)) {
      const bytes = new Uint8Array(await file.arrayBuffer())
      next.push({ file, bytes })
    }
    setFiles(op === 'merge' || op === 'images' ? [...files, ...next] : next.slice(-1))
  }

  function reset() {
    setFiles([]); setRanges(''); setResult(null); setError('')
  }

  async function run() {
    setError(''); setResult(null); setBusy(true)
    try {
      if (files.length === 0) throw new Error('اختار ملف الأول')
      const bad = op === 'images'
        ? files.filter(f => !looksLikeImage(f.bytes)).map(f => f.file.name)
        : files.filter(f => !looksLikePdf(f.bytes)).map(f => f.file.name)
      if (bad.length > 0) throw new Error(badFileMessage(bad, op === 'images' ? 'image' : 'pdf'))
      let out: Uint8Array
      let name = 'mostanad.pdf'
      const pdf = files[0].bytes
      if (op === 'merge') {
        if (files.length < 2) throw new Error('الدمج محتاج ملفين على الأقل')
        out = await mergePdfs(files.map(f => f.bytes), files.map(f => f.file.name)); name = 'merged.pdf'
      } else if (op === 'extract') {
        out = await extractPages(pdf, ranges); name = 'pages.pdf'
      } else if (op === 'delete') {
        out = await deletePages(pdf, ranges); name = 'pages-removed.pdf'
      } else if (op === 'rotate') {
        out = await rotatePages(pdf, ranges, angle); name = 'rotated.pdf'
      } else if (op === 'numbers') {
        out = await addPageNumbers(pdf, { position, startAt, template: '{n} / {total}' }); name = 'numbered.pdf'
      } else {
        out = await imagesToPdf(files.map(f => ({ bytes: f.bytes, type: f.file.type })), files.map(f => f.file.name)); name = 'images.pdf'
      }
      const blob = new Blob([out as unknown as BlobPart], { type: 'application/pdf' })
      const url = URL.createObjectURL(blob)
      setResult({ url, name, size: blob.size, inputSize: totalIn })
    } catch (e) {
      setError(arabicError(e, files.map(f => f.file.name), op === 'images' ? 'image' : 'pdf'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="app">
      {updateReady && (
        <div className="update-banner" role="status">
          <span>نسخة جديدة متاحة</span>
          <button onClick={() => window.location.reload()}>تحديث الآن</button>
        </div>
      )}
      <header className="app-header">
        <div className="brand">
          <svg className="logo-mark" width="38" height="38" viewBox="0 0 48 48" role="img" aria-label="شعار مستند">
            <rect width="48" height="48" rx="12" fill="currentColor" />
            <path d="M17 11h10l6 6v20H17z" fill="#fff" />
            <path d="M27 11v6h6" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinejoin="round" />
            <path d="M21 25h8M21 30h6" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
          </svg>
          <div className="brand-text">
            <span className="brand-name">مستند</span>
            <span className="brand-tag">أدوات PDF على جهازك — بدون رفع لأي سيرفر</span>
          </div>
        </div>
      </header>

      <nav className="tabs" aria-label="الأدوات">
        {OPS.map(o => (
          <button key={o.id} className={`tab${op === o.id ? ' active' : ''}`} onClick={() => { setOp(o.id); reset() }}>
            {o.label}
          </button>
        ))}
      </nav>

      <main className="card">
        <p className="hint">{OPS.find(o => o.id === op)!.hint}</p>

        <input
          ref={fileInput}
          type="file"
          accept={accept}
          multiple={op === 'merge' || op === 'images'}
          onChange={e => pick(e.target.files)}
          hidden
        />
        <button
          type="button"
          className="dropzone"
          onClick={() => fileInput.current?.click()}
          onDragOver={e => e.preventDefault()}
          onDrop={e => { e.preventDefault(); pick(e.dataTransfer.files) }}
        >
          <span className="drop-title">اختار {op === 'images' ? 'صور' : 'ملفات PDF'}</span>
          <span className="drop-sub">أو اسحبها هنا · مفيش رفع، كله بيتعالج في المتصفح</span>
        </button>

        {files.length > 0 && (
          <ul className="file-list">
            {files.map((f, i) => (
              <li key={i}>
                <span className="file-name">{f.file.name}</span>
                <span className="file-size">{formatBytes(f.bytes.length)}</span>
                <button className="link-btn" onClick={() => setFiles(files.filter((_, j) => j !== i))}>شيل</button>
              </li>
            ))}
          </ul>
        )}

        {op === 'extract' || op === 'delete' || op === 'rotate' ? (
          <div className="field">
            <label>الصفحات (مثال: 1-3, 5) {op === 'rotate' ? '— سيبها فاضية لكل الصفحات' : ''}</label>
            <input value={ranges} onChange={e => setRanges(e.target.value)} placeholder="1-3, 5" dir="ltr" />
          </div>
        ) : null}

        {op === 'rotate' && (
          <div className="field">
            <label>زاوية التدوير</label>
            <select value={angle} onChange={e => setAngle(Number(e.target.value) as 90 | 180 | 270)}>
              <option value={90}>90°</option>
              <option value={180}>180°</option>
              <option value={270}>270°</option>
            </select>
          </div>
        )}

        {op === 'numbers' && (
          <div className="row">
            <div className="field">
              <label>مكان الرقم</label>
              <select value={position} onChange={e => setPosition(e.target.value as typeof position)}>
                <option value="bottom-center">وسط أسفل الصفحة</option>
                <option value="bottom-right">يمين أسفل</option>
                <option value="bottom-left">شمال أسفل</option>
              </select>
            </div>
            <div className="field narrow">
              <label>يبدأ من</label>
              <input type="number" min={1} value={startAt} onChange={e => setStartAt(Math.max(1, Number(e.target.value)))} />
            </div>
          </div>
        )}

        <button className="btn-primary" onClick={run} disabled={busy || files.length === 0}>
          {busy ? 'جاري التنفيذ…' : 'نفّذ'}
        </button>

        {error && <p className="error" role="alert">{error}</p>}

        {result && (
          <div className="result">
            <p>
              تم ✓ الناتج {formatBytes(result.size)} {result.inputSize > 0 && <>· الأصل {formatBytes(result.inputSize)}</>}
            </p>
            <a className="btn-primary" href={result.url} download={result.name}>تنزيل الملف</a>
          </div>
        )}
      </main>

      <footer className="app-footer">
        <span>مجاني · بدون حساب · الملفات مش بتسيب جهازك</span>
        <span className="credit">مكتبة pdf-lib (MIT) — رخصة المشروع <a href={`${import.meta.env.BASE_URL}LICENSE`} target="_blank" rel="noreferrer">MIT</a> · <a href={`${import.meta.env.BASE_URL}NOTICE.txt`} target="_blank" rel="noreferrer">الإشعارات</a></span>
      </footer>
    </div>
  )
}
