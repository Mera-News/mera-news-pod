// Ported from the Mera News app (lib/saved-articles-export.ts): the pure part, unchanged.
import type { SavedItem } from './saved-groups';

/** One article as it appears in an export, in either format. */
export interface SavedExportRow {
  /** `title_en ?? title_original ?? ''` */
  title: string;
  publication: string | null;
  url: string | null;
  /** ISO 8601, or null when the row carries no usable publish date. */
  publishedAt: string | null;
  /** ISO 8601, or null when the row's saved timestamp is unreadable.
   *
   *  Nullable even though `saved_at` is non-optional in the schema and is the
   *  column the Saved list sorts on, because the value reaches here as a
   *  number and `new Date(NaN).toISOString()` THROWS. An unreadable timestamp
   *  on one row must cost that row its date, not the whole export. */
  savedAt: string | null;
  /** Null on a standalone article save, and null whenever the reader turned
   *  the reason off in step 2. */
  reason: string | null;
  /** The article's original language code, or null when unknown. Always
   *  exported, not a step-2 choice. */
  language: string | null;
  /** Null when the row has no image, or when the reader left it off. */
  imageUrl: string | null;
}

/** The three Markdown labels, resolved by the caller's `t()`. Injected rather
 *  than imported so this module stays i18n-free and testable. */
export interface SavedExportLabels {
  /** `savedExport.docTitle` */
  docTitle: string;
  /** `savedExport.docExported`, with {{date}} already interpolated. */
  docExported: string;
  /** `savedExport.docReasonLabel` */
  reasonLabel: string;
  /** Names a language code in the reader's app language, or null when the
   *  code is unknown (the code is then printed as is). */
  languageName: (code: string) => string | null;
}

export interface ToExportRowsOptions {
  includeReason: boolean;
  includeImage: boolean;
}

/** `languageName(code)`, falling back to the code itself. Shared with
 *  `story-export.ts`. */
export function displayLanguage(
  code: string | null,
  languageName: (code: string) => string | null,
): string | null {
  return code ? languageName(code) || code : null;
}

/** `Date` -> `YYYY-MM-DD`, in UTC.
 *
 *  Locale-free on purpose. This string lands in a file that leaves the device
 *  and may be opened anywhere, where `03/04` is genuinely ambiguous and a
 *  locale-formatted date would be formatted for whoever exported it rather
 *  than whoever reads it. UTC rather than local for the same reason: two
 *  exports of the same library should not disagree because of where they were
 *  taken. */
export function isoDay(iso: string): string {
  return iso.slice(0, 10);
}

/** The `YYYY-MM-DD` the caller interpolates into `savedExport.docExported`.
 *  Exported so the document's own date and its rows' dates come from one
 *  formatter and cannot drift into two conventions inside one file. */
export function exportDay(now: Date = new Date()): string {
  return isoDay(now.toISOString());
}

/** An ISO string, or null when the value is missing or unparseable. A saved
 *  row's `firstPubDate` is non-null in the schema but reaches here through the
 *  server's article shape, where it is a string that has been wrong before.
 *  Shared with `story-export.ts`, so both exports follow one date rule. */
export function toIso(value: string | number | null | undefined): string | null {
  if (value === null || value === undefined || value === '') return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** Trim to a single line. A reason is one sentence and a headline is one line,
 *  but both arrive from a server and an embedded newline would break a
 *  Markdown list item into a paragraph mid-entry. */
export function oneLine(value: string | null | undefined): string {
  if (!value) return '';
  return value.replace(/\s+/g, ' ').trim();
}

/**
 * Flattens the Saved tab's own rows into export rows, newest save first.
 *
 * The input must be what `loadSavedItems()` returned: it already drops the
 * `fact_check` and `tracked_story` retention origins, so the export set is
 * exactly the list the reader can open and count. Never hand-roll that query.
 */
export function toExportRows(
  items: SavedItem[],
  opts: ToExportRowsOptions,
): SavedExportRow[] {
  return items.map((item) => {
    if (item.origin === 'article') {
      const a = item.article;
      return {
        title: oneLine(a.title_en ?? a.title),
        publication: oneLine(a.publicationSource?.publication_name) || null,
        url: a.article_url || a.source_uri || null,
        publishedAt: toIso(a.pubDate),
        savedAt: toIso(item.savedAt),
        // A standalone save was never scored, so there is no reason to include
        // even when the reader asked for reasons.
        reason: null,
        language: a.original_language_code || null,
        imageUrl: (opts.includeImage && a.image_url) || null,
      };
    }
    const s = item.suggestion;
    const reason = oneLine(s.reason);
    return {
      title: oneLine(s.title_en ?? s.title_original),
      publication: oneLine(s.publication_name) || null,
      url: s.article_url || null,
      publishedAt: toIso(s.firstPubDate ?? s.createdAt),
      savedAt: toIso(item.savedAt),
      reason: opts.includeReason && reason ? reason : null,
      language: s.language_code || null,
      imageUrl: (opts.includeImage && s.image_url) || null,
    };
  });
}

/**
 * The Markdown document: a level-1 title, the export date, then one level-2
 * section per article carrying its meta line (ending in its language), its
 * link, its image when included, and its reason as a block quote when included.
 */
export function buildSavedMarkdown(
  rows: SavedExportRow[],
  labels: SavedExportLabels,
): string {
  const out: string[] = [
    `# ${labels.docTitle}`,
    '',
    labels.docExported,
  ];

  for (const row of rows) {
    out.push('');
    // The title goes in a heading rather than a bullet so a headline
    // containing "*", "_", "#" or a leading digit cannot be read as markup
    // that reshapes the list around it. A heading ends at its newline.
    out.push(`## ${row.title}`);

    const meta = [
      row.publication,
      row.publishedAt ? isoDay(row.publishedAt) : null,
      row.savedAt ? isoDay(row.savedAt) : null,
      displayLanguage(row.language, labels.languageName),
    ].filter((part): part is string => !!part);
    if (meta.length > 0) out.push(meta.join(' · '));

    if (row.url) out.push(row.url);
    // Image syntax, so it reads as the picture and not a second article link.
    if (row.imageUrl) out.push(`![](${row.imageUrl})`);

    if (row.reason) {
      out.push('');
      out.push(`> ${labels.reasonLabel}: ${row.reason}`);
    }
  }

  out.push('');
  return out.join('\n');
}

/**
 * The JSON document. Keys are English in every locale: this is a machine
 * format, and a reader who picked JSON picked it to feed something else.
 *
 * `includesReason` and `includesImage` are the reader's ANSWERS in step 2, passed in, not something
 * derived from the rows. Deriving it (`rows.some(r => r.reason !== null)`)
 * looks equivalent and is not: an export taken with reasons ON, of a selection
 * that happens to be all standalone saves, would report `false` and claim the
 * reader declined something they asked for.
 */
export function buildSavedJson(
  rows: SavedExportRow[],
  opts: ToExportRowsOptions,
  now: Date = new Date(),
): string {
  return JSON.stringify(
    {
      exportedAt: now.toISOString(),
      count: rows.length,
      includesReason: opts.includeReason,
      includesImage: opts.includeImage,
      articles: rows,
    },
    null,
    2,
  );
}
