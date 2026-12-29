import type { FileKind, FileQuery } from './types'

export const KIND_ENDINGS: Record<Exclude<FileKind, 'folder'>, RegExp> = {
  pdf: /\.pdf$/i, document: /\.(?:pdf|docx?|odt|rtf|txt|md|pptx?|xlsx?|csv|ods|odp|epub|pages|key)$/i, picture: /\.(?:jpe?g|png|gif|webp|bmp|heic|svg|tiff?|psd|avif)$/i,
  video: /\.(?:mp4|mkv|mov|avi|webm|m4v|wmv)$/i, music: /\.(?:mp3|wav|flac|m4a|ogg|aac|wma)$/i, archive: /\.(?:zip|rar|7z|tar|gz|iso)$/i, program: /\.(?:exe|msi|ipa|apk|msix)$/i
}
const KINDS: [RegExp, FileKind][] = [[/^pdfs?$/i, 'pdf'], [/^(?:documents?|docs?|word files?|presentations?|spreadsheets?)$/i, 'document'], [/^(?:pictures?|photos?|images?|screenshots?)$/i, 'picture'], [/^(?:videos?|movies?|clips?|recordings?)$/i, 'video'], [/^(?:songs?|music|audio(?: files?)?)$/i, 'music'], [/^(?:zips?|archives?|zip files?)$/i, 'archive'], [/^(?:installers?|programs?|setups?)$/i, 'program'], [/^folders?$/i, 'folder']]
const kindOf = (w: string) => KINDS.find(([r]) => r.test(w))?.[1]
const DAYS: [RegExp, number][] = [[/today|this morning/i, 1], [/yesterday/i, 2], [/this week|recently|the other day/i, 7], [/last week/i, 14], [/this month/i, 31], [/last month/i, 62]]

/** "Find the PDF I downloaded yesterday" or "where is my file called budget". Null when it is about something else. */
export function readFind(text: string): FileQuery | null {
  let m = /^(?:find|where(?:'s| is| are)|look for|search(?: for)?|show(?: me)?|locate) (?:me )?(?:the |my |a |an |all |all my )?(.*)$/i.exec(text)
  if (!m) return null
  let rest = m[1]!, days: number | undefined
  const when = /\b(?:from )?(today|this morning|yesterday|this week|last week|this month|last month|recently|the other day)$/i.exec(rest)
  if (when) { days = DAYS.find(([r]) => r.test(when[1]!))![1]; rest = rest.slice(0, when.index).trim() }
  const got = /\b(?:that |which )?i(?: have|'ve)? (?:downloaded|saved|made|created|got|edited|opened)$/i.exec(rest)
  if (got) rest = rest.slice(0, got.index).trim()
  rest = rest.replace(/ (?:on|in) (?:my |the |this )?(?:computer|pc|laptop|downloads?(?: folder)?|desktop|documents)$/i, '')
  m = /^(?:(?:files?|folders?|pdfs?|documents?|pictures?|photos?|videos?|songs?) )?(?:called|named|with the name|about|with) (.{2,60})$/i.exec(rest)
  if (m) { const kind = kindOf(rest.split(' ')[0]!); return { words: m[1]!, ...(kind ? { kind } : {}), ...(days ? { days } : {}) } }
  const only = kindOf(rest)
  if (only) return got || days || /\b(?:computer|pc|laptop)$/i.test(text) ? { words: /^screenshots?$/i.test(rest) ? 'screenshot' : '', kind: only, ...(days ? { days } : {}) } : null
  if (/^(?:last |latest |newest )?(?:downloaded )?files?$/i.test(rest)) return got || days ? { words: '', days: days ?? 7 } : null
  m = /^(.{2,60}?) (files?|pdfs?|documents?|folders?|pictures?|photos?|videos?|songs?|zips?|spreadsheets?|presentations?)$/i.exec(rest)
  if (m && !/^(?:my|the|your|some|any)$/i.test(m[1]!)) { const kind = kindOf(m[2]!); return { words: m[1]!, ...(kind ? { kind } : {}), ...(days ? { days } : {}) } }
  return null
}
