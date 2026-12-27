import { MAX_CHARS, MAX_IMAGES, MAX_PAGES, type Doc } from '../../shared/document'

export const READABLE = '.pdf,.txt,.md,.csv,.log,.json,.srt,.html,image/*,application/pdf,text/plain'
const MAX_FILE = 60 * 1024 * 1024
/** Large enough to read small print, small enough to send. */
const SIDE = 1600

const jpeg = async (canvas: HTMLCanvasElement): Promise<string> => {
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.82))
  if (!blob) throw new Error('The picture could not be prepared.')
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let text = ''
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(text)
}
const page = (width: number, height: number): { canvas: HTMLCanvasElement; scale: number } => {
  const scale = Math.min(1, SIDE / Math.max(width, height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width * scale))
  canvas.height = Math.max(1, Math.round(height * scale))
  return { canvas, scale }
}

async function readPicture(file: File): Promise<Doc> {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => { throw new Error('That picture cannot be read. A JPEG or PNG works.') })
  const { canvas } = page(bitmap.width, bitmap.height)
  const context = canvas.getContext('2d')!
  // Transparent pictures would otherwise turn black.
  context.fillStyle = '#fff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  return { name: file.name, pages: [''], images: [{ page: 0, data: await jpeg(canvas) }] }
}

async function readPdf(file: File, progress: (part: number) => void): Promise<Doc> {
  const [pdfjs, { default: worker }] = await Promise.all([import('pdfjs-dist/legacy/build/pdf.mjs'), import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url')])
  pdfjs.GlobalWorkerOptions.workerSrc = worker
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), verbosity: 0 })
  try {
    const pdf = await task.promise.catch((error: Error) => { throw new Error(error.name === 'PasswordException' ? 'That PDF is locked with a password. Save a copy without it first.' : 'That PDF is damaged or cannot be read.') })
    if (pdf.numPages > MAX_PAGES) throw new Error(`That PDF has ${pdf.numPages} pages. Up to ${MAX_PAGES} work.`)
    const pages: string[] = []
    const images: Doc['images'] = []
    let size = 0
    for (let n = 1; n <= pdf.numPages; n++) {
      const one = await pdf.getPage(n)
      const { items } = await one.getTextContent()
      const text = items.map((i) => ('str' in i ? i.str + (i.hasEOL ? '\n' : '') : '')).join('').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim()
      size += text.length
      if (size > MAX_CHARS) throw new Error('That document is too long for me.')
      pages.push(text)
      // A page with hardly any text is probably a scan.
      if (text.length < 30 && images.length < MAX_IMAGES) {
        const natural = one.getViewport({ scale: 1 })
        const { canvas } = page(natural.width * 2.2, natural.height * 2.2)
        await one.render({ canvas, viewport: one.getViewport({ scale: canvas.width / natural.width }), background: '#fff' }).promise
        images.push({ page: n - 1, data: await jpeg(canvas) })
      }
      one.cleanup()
      progress(n / pdf.numPages)
    }
    // An empty page inside an ordinary document is not worth a picture.
    return { name: file.name, pages, images: pages.some((t) => t.length >= 30) && images.length < 2 && pages.length > 3 ? [] : images }
  } finally { void task.destroy() }
}

/** Reads a file on this device. Nothing is sent anywhere until something is asked about it. */
export async function readFile(file: File, progress: (part: number) => void = () => {}): Promise<Doc> {
  if (file.size > MAX_FILE) throw new Error('That file is too large. Up to 60 MB works.')
  if (!file.size) throw new Error('That file is empty.')
  if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) return readPdf(file, progress)
  if (file.type.startsWith('image/') || /\.(?:jpe?g|png|webp|heic|gif|bmp)$/i.test(file.name)) return readPicture(file)
  if (/\.(?:docx?|xlsx?|pptx?|odt|pages|key|numbers|rtf)$/i.test(file.name)) throw new Error('I can\'t read Office files. Save it as a PDF, then I can.')
  let text = await file.text()
  // Programs and other binary files are full of zeros.
  if (/\0/.test(text.slice(0, 4000))) throw new Error('That is not a document I can read. PDFs, pictures and text files work.')
  if (/\.html?$/i.test(file.name)) text = new DOMParser().parseFromString(text, 'text/html').body.textContent ?? ''
  text = text.trim()
  if (!text) throw new Error('There is no text in that file.')
  if (text.length > MAX_CHARS) throw new Error('That document is too long for me.')
  const parts: string[] = []
  const step = Math.max(6000, Math.ceil(text.length / MAX_PAGES))
  for (let at = 0; at < text.length; at += step) parts.push(text.slice(at, at + step))
  return { name: file.name, pages: parts, images: [] }
}
