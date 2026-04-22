import React, { useState, useMemo, useRef } from "react";
import {
  FileText,
  Download,
  Eye,
  Code,
  BookOpen,
  Copy,
  Check,
  Plus,
  Trash2,
  ChevronUp,
  ChevronDown,
  Image as ImageIcon,
  Book,
  List,
  FileCode,
  Sparkles,
  X,
} from "lucide-react";

// ============================================================================
// CORE FORMATTING ENGINE (pure, no React)
// ============================================================================

const SCENE_BREAK_PATTERNS = [
  /^\s*\*\s*\*\s*\*\s*$/,
  /^\s*#\s*#\s*#\s*$/,
  /^\s*~\s*~\s*~\s*$/,
  /^\s*-\s*-\s*-\s*$/,
  /^\s*•\s*•\s*•\s*$/,
  /^\s*\*\*\*+\s*$/,
];

const isSceneBreak = (line) =>
  SCENE_BREAK_PATTERNS.some((p) => p.test(line.trim()));

const esc = (s) =>
  String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");

const escText = (s) =>
  String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const smartTypography = (text) => {
  let t = text;
  t = t.replace(/---/g, "—").replace(/--/g, "—");
  t = t.replace(/\.{3,}/g, "…");
  t = t.replace(/(\w)'(\w)/g, "$1\u2019$2");
  t = t.replace(/(^|[\s(\[—–-])"/g, "$1\u201C");
  t = t.replace(/"/g, "\u201D");
  t = t.replace(/(^|[\s(\[—–-])'/g, "$1\u2018");
  t = t.replace(/'/g, "\u2019");
  return t;
};

const parseInline = (text) => {
  let t = escText(text);
  t = t.replace(/\*\*([^*\n]+?)\*\*/g, "<strong>$1</strong>");
  t = t.replace(
    /(^|[\s(\[—])_([^_\n]+?)_(?=[\s.,;:!?)\]—]|$)/g,
    "$1<em>$2</em>"
  );
  t = t.replace(
    /(^|[\s(\[—])\*([^*\n]+?)\*(?=[\s.,;:!?)\]—]|$)/g,
    "$1<em>$2</em>"
  );
  return t;
};

const isDialogue = (para) => /^\s*["\u201C]/.test(para);

const isThought = (para) => {
  const trimmed = para.trim();
  if (/^["\u201C]/.test(trimmed)) return false;
  return /^_[^_]+_$/.test(trimmed) || /^\*[^*]+\*$/.test(trimmed);
};

const analyzeChapter = (rawText, { detectEpigraph = true, detectTitle = true } = {}) => {
  const blocks = [];
  const lines = rawText.replace(/\r\n/g, "\n").split("\n");
  const paragraphs = [];
  let current = [];
  for (const line of lines) {
    if (line.trim() === "") {
      if (current.length) {
        paragraphs.push(current.join("\n"));
        current = [];
      }
    } else {
      current.push(line);
    }
  }
  if (current.length) paragraphs.push(current.join("\n"));

  let idx = 0;

  if (detectTitle && paragraphs.length > 0) {
    const first = paragraphs[0].trim();
    const firstLines = first.split("\n");
    const firstLine = firstLines[0].trim();
    const looksLikeTitle =
      firstLine.length > 0 &&
      firstLine.length <= 80 &&
      !/^["\u201C]/.test(firstLine) &&
      !/[.!?]$/.test(firstLine) &&
      firstLines.length === 1;
    if (looksLikeTitle) {
      blocks.push({ type: "title", text: firstLine });
      idx = 1;
    }
  }

  if (detectEpigraph && idx < paragraphs.length) {
    const candidate = paragraphs[idx].trim();
    const isQuoted = candidate.startsWith(">");
    const isShortItalic =
      candidate.length < 400 &&
      (/^_[\s\S]+_$/.test(candidate) || /^\*[\s\S]+\*$/.test(candidate));
    if (isQuoted || isShortItalic) {
      let text = candidate;
      if (isQuoted) {
        text = text
          .split("\n")
          .map((l) => l.replace(/^>\s?/, ""))
          .join("\n");
      } else {
        text = text.replace(/^[_*]/, "").replace(/[_*]$/, "");
      }
      const epLines = text.split("\n");
      let attribution = null;
      const last = epLines[epLines.length - 1].trim();
      if (/^[—–-]{1,3}\s*/.test(last)) {
        attribution = last.replace(/^[—–-]{1,3}\s*/, "");
        epLines.pop();
      }
      blocks.push({
        type: "epigraph",
        text: epLines.join("\n").trim(),
        attribution,
      });
      idx++;
    }
  }

  let firstProseSeen = false;
  for (; idx < paragraphs.length; idx++) {
    const para = paragraphs[idx];
    const trimmed = para.trim();

    if (isSceneBreak(trimmed)) {
      blocks.push({ type: "scene-break" });
      firstProseSeen = false;
      continue;
    }
    if (isThought(para)) {
      const cleaned = trimmed.replace(/^[_*]/, "").replace(/[_*]$/, "");
      blocks.push({ type: "thought", text: cleaned });
      continue;
    }
    const dialogue = isDialogue(para);
    blocks.push({
      type: "paragraph",
      text: para,
      dialogue,
      firstOfChapter: !firstProseSeen,
    });
    firstProseSeen = true;
  }
  return blocks;
};

const renderBlocks = (blocks, { dropCaps = true, overrideTitle = null } = {}) => {
  const parts = [];
  let titleEmitted = false;
  for (const b of blocks) {
    if (b.type === "title") {
      const text = overrideTitle || b.text;
      parts.push(`  <h1 class="chapter-title">${parseInline(smartTypography(text))}</h1>`);
      titleEmitted = true;
    } else if (b.type === "epigraph") {
      const body = parseInline(smartTypography(b.text))
        .split("\n")
        .map((l) => l.trim())
        .filter(Boolean)
        .map((l) => `    <p>${l}</p>`)
        .join("\n");
      const attr = b.attribution
        ? `\n    <p class="attribution">— ${parseInline(smartTypography(b.attribution))}</p>`
        : "";
      parts.push(`  <blockquote class="epigraph">\n${body}${attr}\n  </blockquote>`);
    } else if (b.type === "scene-break") {
      parts.push(`  <p class="scene-break" role="separator">❖</p>`);
    } else if (b.type === "thought") {
      parts.push(`  <p class="thought">${parseInline(smartTypography(b.text))}</p>`);
    } else if (b.type === "paragraph") {
      const classes = [];
      if (b.dialogue) classes.push("dialogue");
      if (dropCaps && b.firstOfChapter && !b.dialogue) classes.push("first-paragraph");
      const cls = classes.length ? ` class="${classes.join(" ")}"` : "";
      const collapsed = b.text.replace(/\s*\n\s*/g, " ").trim();
      parts.push(`  <p${cls}>${parseInline(smartTypography(collapsed))}</p>`);
    }
  }
  if (!titleEmitted && overrideTitle) {
    parts.unshift(`  <h1 class="chapter-title">${parseInline(smartTypography(overrideTitle))}</h1>`);
  }
  return parts.join("\n");
};

// ============================================================================
// BULK-PASTE SPLITTER
// ============================================================================

const CHAPTER_MARKER = /^\s{0,3}#{1,3}\s+(chapter|capitolo|ch\.?|part|parte|prologue|prologo|epilogue|epilogo)\b[^\n]*/i;

// Strip italic/bold markers and leading "Chapter N —" prefix from marker titles
// so "## Chapter 1 — *Prima dell'Emorragia*" → "Prima dell'Emorragia"
const cleanMarkerTitle = (raw) => {
  if (!raw) return null;
  let t = raw.trim();
  // Remove leading "Chapter N", "Capitolo N", "Part N", etc. + optional dash/em-dash separator
  t = t.replace(/^(chapter|capitolo|ch\.?|part|parte|prologue|prologo|epilogue|epilogo)\s*\d*\s*[—–\-]?\s*/i, "");
  // Strip surrounding italic/bold markers: *text*, _text_, **text**, __text__
  t = t.replace(/^\*\*(.+)\*\*$/, "$1");
  t = t.replace(/^__(.+)__$/, "$1");
  t = t.replace(/^\*(.+)\*$/, "$1");
  t = t.replace(/^_(.+)_$/, "$1");
  return t.trim() || null;
};

const splitChapters = (text) => {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const chapters = [];
  let currentTitle = null;
  let buffer = [];
  const flush = () => {
    const body = buffer.join("\n").trim();
    if (body.length > 0 || currentTitle) {
      chapters.push({ markerTitle: currentTitle, body });
    }
    buffer = [];
  };
  for (const line of lines) {
    if (CHAPTER_MARKER.test(line)) {
      if (buffer.length > 0 || currentTitle !== null) flush();
      const raw = line.replace(/^\s{0,3}#{1,3}\s+/, "").trim();
      currentTitle = cleanMarkerTitle(raw);
    } else {
      buffer.push(line);
    }
  }
  flush();
  if (chapters.length === 0 && text.trim().length > 0) {
    chapters.push({ markerTitle: null, body: text.trim() });
  }
  return chapters;
};

// ============================================================================
// EPUB FILE GENERATORS
// ============================================================================

const buildChapterXHTML = (bodyContent, { chapterTitle, lang }) => `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="${esc(lang)}" lang="${esc(lang)}">
<head>
  <meta http-equiv="Content-Type" content="text/html; charset=utf-8"/>
  <title>${esc(chapterTitle || "Chapter")}</title>
  <link rel="stylesheet" type="text/css" href="../Styles/stylesheet.css"/>
</head>
<body>
  <section epub:type="chapter">
${bodyContent}
  </section>
</body>
</html>`;

const buildTitlePageXHTML = ({ title, author, subtitle, lang }) => `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="${esc(lang)}" lang="${esc(lang)}">
<head>
  <meta http-equiv="Content-Type" content="text/html; charset=utf-8"/>
  <title>${esc(title)}</title>
  <link rel="stylesheet" type="text/css" href="../Styles/stylesheet.css"/>
</head>
<body>
  <section epub:type="titlepage" class="titlepage">
    <h1 class="book-title">${escText(title)}</h1>
    ${subtitle ? `<p class="book-subtitle">${escText(subtitle)}</p>` : ""}
    <div class="titlepage-ornament">❖</div>
    <p class="book-author">${escText(author)}</p>
  </section>
</body>
</html>`;

const buildColophonXHTML = ({ title, author, publisher, year, rights, lang }) => `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="${esc(lang)}" lang="${esc(lang)}">
<head>
  <meta http-equiv="Content-Type" content="text/html; charset=utf-8"/>
  <title>Copyright</title>
  <link rel="stylesheet" type="text/css" href="../Styles/stylesheet.css"/>
</head>
<body>
  <section epub:type="copyright-page" class="colophon">
    <p class="colophon-title">${escText(title)}</p>
    <p>Copyright © ${esc(year)} ${escText(author)}</p>
    ${publisher ? `<p>Published by ${escText(publisher)}</p>` : ""}
    <p class="colophon-rights">${escText(rights || "All rights reserved. No part of this publication may be reproduced, stored, or transmitted in any form or by any means without the prior written permission of the author.")}</p>
    <p class="colophon-fiction">This is a work of fiction. Names, characters, places, and incidents are the product of the author's imagination or are used fictitiously.</p>
  </section>
</body>
</html>`;

const buildCoverXHTML = ({ coverFilename, lang }) => `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="${esc(lang)}" lang="${esc(lang)}">
<head>
  <meta http-equiv="Content-Type" content="text/html; charset=utf-8"/>
  <title>Cover</title>
  <link rel="stylesheet" type="text/css" href="../Styles/stylesheet.css"/>
</head>
<body>
  <section epub:type="cover" class="cover-page">
    <img src="../Images/${esc(coverFilename)}" alt="Cover" class="cover-image"/>
  </section>
</body>
</html>`;

const buildNavXHTML = ({ title, lang, entries }) => {
  const items = entries
    .map((e) => `      <li><a href="${esc(e.href)}">${escText(e.label)}</a></li>`)
    .join("\n");
  return `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="${esc(lang)}" lang="${esc(lang)}">
<head>
  <meta http-equiv="Content-Type" content="text/html; charset=utf-8"/>
  <title>Table of Contents</title>
  <link rel="stylesheet" type="text/css" href="../Styles/stylesheet.css"/>
</head>
<body>
  <nav epub:type="toc" id="toc">
    <h1 class="toc-title">${escText(title)}</h1>
    <ol class="toc-list">
${items}
    </ol>
  </nav>
</body>
</html>`;
};

const buildNCX = ({ uid, title, entries }) => {
  const navPoints = entries
    .map(
      (e, i) => `    <navPoint id="navPoint-${i + 1}" playOrder="${i + 1}">
      <navLabel><text>${escText(e.label)}</text></navLabel>
      <content src="${esc(e.href)}"/>
    </navPoint>`
    )
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE ncx PUBLIC "-//NISO//DTD ncx 2005-1//EN" "http://www.daisy.org/z3986/2005/ncx-2005-1.dtd">
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">
  <head>
    <meta name="dtb:uid" content="${esc(uid)}"/>
    <meta name="dtb:depth" content="1"/>
    <meta name="dtb:totalPageCount" content="0"/>
    <meta name="dtb:maxPageNumber" content="0"/>
  </head>
  <docTitle><text>${escText(title)}</text></docTitle>
  <navMap>
${navPoints}
  </navMap>
</ncx>`;
};

const buildOPF = ({
  uid, title, author, language, publisher, description, rights, subjects,
  pubDate, modified, coverFilename, manifestItems, spineItems,
}) => {
  const manifest = manifestItems
    .map(
      (m) =>
        `    <item id="${esc(m.id)}" href="${esc(m.href)}" media-type="${esc(m.mediaType)}"${m.properties ? ` properties="${esc(m.properties)}"` : ""}/>`
    )
    .join("\n");
  const spine = spineItems
    .map((s) => `    <itemref idref="${esc(s.idref)}"${s.linear === false ? ` linear="no"` : ""}/>`)
    .join("\n");
  const subjectEls = (subjects || [])
    .filter(Boolean)
    .map((s) => `    <dc:subject>${escText(s)}</dc:subject>`)
    .join("\n");

  return `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid" xml:lang="${esc(language)}">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:opf="http://www.idpf.org/2007/opf">
    <dc:identifier id="bookid">urn:uuid:${esc(uid)}</dc:identifier>
    <dc:title>${escText(title)}</dc:title>
    <dc:creator id="creator">${escText(author)}</dc:creator>
    <meta refines="#creator" property="role" scheme="marc:relators">aut</meta>
    <meta refines="#creator" property="file-as">${escText(author)}</meta>
    <dc:language>${esc(language)}</dc:language>
    <dc:date>${esc(pubDate)}</dc:date>
    <meta property="dcterms:modified">${esc(modified)}</meta>
${publisher ? `    <dc:publisher>${escText(publisher)}</dc:publisher>\n` : ""}${description ? `    <dc:description>${escText(description)}</dc:description>\n` : ""}${rights ? `    <dc:rights>${escText(rights)}</dc:rights>\n` : ""}${subjectEls ? subjectEls + "\n" : ""}${coverFilename ? `    <meta name="cover" content="cover-image"/>\n` : ""}  </metadata>
  <manifest>
${manifest}
  </manifest>
  <spine toc="ncx">
${spine}
  </spine>
</package>`;
};

const CONTAINER_XML = `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>`;

const STYLESHEET_CSS = `/* =========================================================================
   Commercial-grade EPUB stylesheet
   ========================================================================= */

@namespace epub "http://www.idpf.org/2007/ops";
html, body { margin: 0; padding: 0; }
body {
  font-family: "Georgia", "Cambria", "Times New Roman", serif;
  font-size: 1em;
  line-height: 1.5;
  text-align: justify;
  hyphens: auto;
  -webkit-hyphens: auto;
  -epub-hyphens: auto;
  widows: 2;
  orphans: 2;
  margin: 0 1em;
}

/* Cover */
.cover-page { margin: 0; padding: 0; text-align: center; page-break-after: always; }
.cover-image { max-width: 100%; max-height: 100vh; height: auto; }

/* Title page */
.titlepage { text-align: center; page-break-after: always; padding-top: 20%; }
.titlepage .book-title {
  font-family: "Georgia", "Cambria", serif;
  font-weight: normal; font-variant: small-caps;
  letter-spacing: 0.15em; font-size: 2.2em; line-height: 1.15;
  margin: 0 0 0.5em 0;
}
.titlepage .book-subtitle { font-style: italic; font-size: 1.1em; margin: 0 0 2em 0; text-indent: 0; text-align: center; }
.titlepage .titlepage-ornament { font-size: 1.5em; opacity: 0.5; margin: 2em 0; }
.titlepage .book-author {
  font-variant: small-caps; letter-spacing: 0.12em;
  font-size: 1.1em; text-indent: 0; text-align: center; margin: 0;
}

/* Colophon */
.colophon { padding-top: 30%; text-align: center; font-size: 0.9em; page-break-after: always; }
.colophon p { text-indent: 0; margin: 0.6em 1em; }
.colophon .colophon-title { font-variant: small-caps; letter-spacing: 0.1em; font-size: 1.1em; margin-bottom: 1.5em; }
.colophon .colophon-rights, .colophon .colophon-fiction { font-size: 0.85em; margin-top: 1.5em; font-style: italic; }

/* TOC */
nav#toc .toc-title {
  font-variant: small-caps; letter-spacing: 0.12em;
  font-weight: normal; font-size: 1.5em; text-align: center; margin: 3em 0 2em 0;
}
nav#toc .toc-list { list-style: none; padding: 0 1em; margin: 0; }
nav#toc .toc-list li { margin: 0.6em 0; text-align: left; }
nav#toc .toc-list a { text-decoration: none; color: inherit; }

/* Chapter title */
h1.chapter-title {
  font-family: "Georgia", "Cambria", serif;
  font-weight: normal; font-variant: small-caps;
  letter-spacing: 0.12em; font-size: 1.5em;
  text-align: center; margin: 3em 0 2em 0;
  page-break-before: always; page-break-after: avoid;
  line-height: 1.2;
}
h1.chapter-title::after {
  content: ""; display: block; width: 3em; height: 1px;
  background: currentColor; opacity: 0.4; margin: 0.8em auto 0 auto;
}

/* Epigraph */
blockquote.epigraph {
  margin: 2em 2em 3em 2em; padding: 0;
  font-style: italic; font-size: 0.95em;
  text-align: center; line-height: 1.5; page-break-after: avoid;
}
blockquote.epigraph p { text-indent: 0; margin: 0 0 0.3em 0; }
blockquote.epigraph p.attribution {
  font-style: normal; font-variant: small-caps;
  letter-spacing: 0.08em; font-size: 0.85em;
  margin-top: 0.8em; text-align: right; padding-right: 1em;
}

/* Paragraphs */
p { margin: 0; text-indent: 1.5em; orphans: 2; widows: 2; }
p.first-paragraph { text-indent: 0; }
p.first-paragraph::first-letter {
  font-family: "Georgia", "Cambria", serif;
  font-size: 3.4em; font-weight: bold;
  float: left; line-height: 0.9;
  padding: 0.08em 0.08em 0 0; margin: 0.05em 0.05em 0 0;
}
p.scene-break + p { text-indent: 0; }
p.thought { font-style: italic; text-indent: 1.5em; }

/* Scene break */
p.scene-break {
  text-align: center; text-indent: 0;
  margin: 1.4em 0; font-size: 1.1em;
  letter-spacing: 0.5em; page-break-inside: avoid; opacity: 0.7;
}
em, i { font-style: italic; }
strong, b { font-weight: bold; }

@media (max-width: 480px) {
  body { margin: 0 0.6em; }
  blockquote.epigraph { margin: 1.5em 1em 2em 1em; }
  p.first-paragraph::first-letter { font-size: 3em; }
}
`;

// ============================================================================
// UUID
// ============================================================================
const uuidv4 = () => {
  if (typeof crypto !== "undefined" && crypto.randomUUID) return crypto.randomUUID();
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const h = [...bytes].map((b) => b.toString(16).padStart(2, "0"));
  return `${h.slice(0, 4).join("")}-${h.slice(4, 6).join("")}-${h.slice(6, 8).join("")}-${h.slice(8, 10).join("")}-${h.slice(10, 16).join("")}`;
};

// ============================================================================
// JSZip loader
// ============================================================================
let jszipPromise = null;
const loadJSZip = () => {
  if (jszipPromise) return jszipPromise;
  jszipPromise = new Promise((resolve, reject) => {
    if (typeof window !== "undefined" && window.JSZip) return resolve(window.JSZip);
    const s = document.createElement("script");
    s.src = "https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js";
    s.onload = () => resolve(window.JSZip);
    s.onerror = () => reject(new Error("Failed to load JSZip from CDN"));
    document.head.appendChild(s);
  });
  return jszipPromise;
};

// ============================================================================
// EPUB BUILDER
// ============================================================================

const buildEPUB = async ({ book, chapters, cover }) => {
  const JSZip = await loadJSZip();
  const zip = new JSZip();

  const uid = book.uid || uuidv4();
  const lang = book.language || "en";
  const now = new Date().toISOString().split(".")[0] + "Z";
  const pubDate = book.pubDate || new Date().toISOString().split("T")[0];

  // mimetype MUST be first and stored uncompressed
  zip.file("mimetype", "application/epub+zip", { compression: "STORE" });
  zip.file("META-INF/container.xml", CONTAINER_XML);
  zip.file("OEBPS/Styles/stylesheet.css", STYLESHEET_CSS);

  // Cover
  let coverFilename = null;
  let coverMime = null;
  if (cover && cover.dataUrl) {
    const match = cover.dataUrl.match(/^data:([^;]+);base64,(.+)$/);
    if (match) {
      coverMime = match[1];
      const ext = coverMime === "image/png" ? "png" : "jpg";
      coverFilename = `cover.${ext}`;
      zip.file(`OEBPS/Images/${coverFilename}`, match[2], { base64: true });
      zip.file("OEBPS/Text/cover.xhtml", buildCoverXHTML({ coverFilename, lang }));
    }
  }

  // Front matter
  zip.file("OEBPS/Text/titlepage.xhtml", buildTitlePageXHTML({
    title: book.title, author: book.author, subtitle: book.subtitle, lang,
  }));
  zip.file("OEBPS/Text/copyright.xhtml", buildColophonXHTML({
    title: book.title, author: book.author, publisher: book.publisher,
    year: new Date(pubDate).getFullYear(), rights: book.rights, lang,
  }));

  // Chapters
  const chapterFiles = chapters.map((ch, i) => {
    const idx = i + 1;
    const padded = String(idx).padStart(3, "0");
    const filename = `chapter-${padded}.xhtml`;
    const blocks = analyzeChapter(ch.text);
    const detectedTitleBlock = blocks.find((b) => b.type === "title");
    const displayTitle =
      (ch.titleOverride && ch.titleOverride.trim()) ||
      (detectedTitleBlock && detectedTitleBlock.text) ||
      ch.markerTitle ||
      `Chapter ${idx}`;
    const body = renderBlocks(blocks, {
      dropCaps: true,
      overrideTitle: ch.titleOverride && ch.titleOverride.trim() ? ch.titleOverride.trim() : null,
    });
    const xhtml = buildChapterXHTML(body, { chapterTitle: displayTitle, lang });
    zip.file(`OEBPS/Text/${filename}`, xhtml);
    return { id: `chapter${padded}`, href: `Text/${filename}`, filename, label: displayTitle };
  });

  const navEntries = chapterFiles.map((c) => ({ href: `../Text/${c.filename}`, label: c.label }));
  const ncxEntries = chapterFiles.map((c) => ({ href: c.href, label: c.label }));

  zip.file("OEBPS/Text/nav.xhtml", buildNavXHTML({ title: "Table of Contents", lang, entries: navEntries }));
  zip.file("OEBPS/toc.ncx", buildNCX({ uid, title: book.title, entries: ncxEntries }));

  const manifestItems = [
    { id: "css", href: "Styles/stylesheet.css", mediaType: "text/css" },
    { id: "ncx", href: "toc.ncx", mediaType: "application/x-dtbncx+xml" },
    { id: "nav", href: "Text/nav.xhtml", mediaType: "application/xhtml+xml", properties: "nav" },
    { id: "titlepage", href: "Text/titlepage.xhtml", mediaType: "application/xhtml+xml" },
    { id: "copyright", href: "Text/copyright.xhtml", mediaType: "application/xhtml+xml" },
    ...chapterFiles.map((c) => ({ id: c.id, href: c.href, mediaType: "application/xhtml+xml" })),
  ];

  if (coverFilename) {
    manifestItems.unshift({
      id: "cover-image", href: `Images/${coverFilename}`,
      mediaType: coverMime, properties: "cover-image",
    });
    manifestItems.push({
      id: "cover", href: "Text/cover.xhtml", mediaType: "application/xhtml+xml",
    });
  }

  const spineItems = [
    ...(coverFilename ? [{ idref: "cover", linear: false }] : []),
    { idref: "titlepage" },
    { idref: "copyright" },
    { idref: "nav" },
    ...chapterFiles.map((c) => ({ idref: c.id })),
  ];

  const opf = buildOPF({
    uid, title: book.title, author: book.author, language: lang,
    publisher: book.publisher, description: book.description, rights: book.rights,
    subjects: (book.subjects || "").split(",").map((s) => s.trim()).filter(Boolean),
    pubDate, modified: now, coverFilename, manifestItems, spineItems,
  });
  zip.file("OEBPS/content.opf", opf);

  const blob = await zip.generateAsync({
    type: "blob",
    mimeType: "application/epub+zip",
    compression: "DEFLATE",
    compressionOptions: { level: 6 },
  });

  return { blob, chapterFiles };
};

// ============================================================================
// SAMPLE
// ============================================================================

const SAMPLE_BOOK = `## Chapter 1 — The Weight of Silence

> The kingdom was built on whispers, and whispers, like knives, do their work in the dark.
> — from the Annals of Vareth

The morning broke grey over the tower, and Aelira stood at the window with the taste of last night's promises still bitter on her tongue. She had sworn three things before sleep, and by dawn she knew she would keep only one of them.

"You're awake earlier than I expected," said a voice behind her.

She did not turn. She knew the voice -- she had been waiting for it. "I couldn't sleep."

"A liar's sleep is always shallow."

Now she turned. He stood in the doorway, half-shadowed, the lamplight catching only the silver at his temples and the cold line of his jaw. *He looks older than yesterday,* she thought. *Or perhaps I am only now seeing him clearly.*

"What do you want, Corvain?"

"The truth. For once."

***

The garden had gone to ruin in the years of her absence. Ivy had climbed the walls and swallowed the statues; the fountain at the center ran dry, its basin cracked and full of dead leaves.

## Chapter 2 — Ashes

By the time the bells rang for evening prayer, she had made her decision. It sat in her chest like a stone, cold and heavy and final.

"Corvain," she said softly. "Would you share a cup of wine with me? For old times."

He smiled. It was a beautiful, terrible smile.

"I thought you would never ask."

~ ~ ~

They drank in silence, and when it was done, he set the cup down with the care of a man who has just completed a ritual. She watched his face and waited for the question she knew was coming.

It never came.

## Chapter 3 — The Long Road North

Snow had begun to fall by the time she reached the pass. She pulled her cloak tighter and did not look back.

*This is what becoming is,* she thought. *A succession of doors closing behind you, each one a little heavier than the last.*

The road wound up into the mountains, and she followed it.
`;

// ============================================================================
// REACT UI
// ============================================================================

export default function Scriptorium() {
  const [tab, setTab] = useState("book");
  const [bulkText, setBulkText] = useState(SAMPLE_BOOK);
  const [chapters, setChapters] = useState([]);
  const [selectedChapterId, setSelectedChapterId] = useState(null);
  const [previewView, setPreviewView] = useState("book");
  const [building, setBuilding] = useState(false);
  const [buildError, setBuildError] = useState(null);
  const coverInputRef = useRef(null);

  const [book, setBook] = useState({
    title: "The Annals of Vareth",
    subtitle: "",
    author: "A. Nightwood",
    language: "en",
    publisher: "",
    description: "",
    rights: "",
    subjects: "fiction, fantasy",
    pubDate: new Date().toISOString().split("T")[0],
    uid: uuidv4(),
  });

  const [cover, setCover] = useState(null);

  const parseBulk = () => {
    const parts = splitChapters(bulkText);
    const newChapters = parts.map((p, i) => ({
      id: `ch-${Date.now()}-${i}`,
      text: p.body,
      markerTitle: p.markerTitle,
      titleOverride: "",
    }));
    setChapters(newChapters);
    setSelectedChapterId(newChapters[0]?.id || null);
    setTab("chapters");
  };

  const selectedChapter = chapters.find((c) => c.id === selectedChapterId);

  const updateSelectedChapter = (patch) => {
    setChapters((cs) => cs.map((c) => (c.id === selectedChapterId ? { ...c, ...patch } : c)));
  };

  const moveChapter = (id, dir) => {
    setChapters((cs) => {
      const i = cs.findIndex((c) => c.id === id);
      if (i < 0) return cs;
      const j = i + dir;
      if (j < 0 || j >= cs.length) return cs;
      const next = [...cs];
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });
  };

  const deleteChapter = (id) => {
    setChapters((cs) => cs.filter((c) => c.id !== id));
    if (selectedChapterId === id) setSelectedChapterId(null);
  };

  const addBlankChapter = () => {
    const id = `ch-${Date.now()}-new`;
    setChapters((cs) => [
      ...cs,
      { id, text: "Untitled\n\nBegin your chapter here.", markerTitle: null, titleOverride: "" },
    ]);
    setSelectedChapterId(id);
  };

  const previewOutput = useMemo(() => {
    if (!selectedChapter) return { body: "", xhtml: "", displayTitle: "" };
    const blocks = analyzeChapter(selectedChapter.text);
    const detected = blocks.find((b) => b.type === "title");
    const displayTitle =
      (selectedChapter.titleOverride && selectedChapter.titleOverride.trim()) ||
      (detected && detected.text) ||
      selectedChapter.markerTitle ||
      "Chapter";
    const body = renderBlocks(blocks, {
      dropCaps: true,
      overrideTitle: selectedChapter.titleOverride && selectedChapter.titleOverride.trim()
        ? selectedChapter.titleOverride.trim()
        : null,
    });
    const xhtml = buildChapterXHTML(body, { chapterTitle: displayTitle, lang: book.language });
    return { body, xhtml, displayTitle };
  }, [selectedChapter, book.language]);

  const onCoverSelected = (file) => {
    if (!file) return;
    if (!/^image\/(jpeg|jpg|png)$/i.test(file.type)) {
      alert("Cover must be a JPEG or PNG image.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => setCover({ dataUrl: reader.result, name: file.name, size: file.size });
    reader.readAsDataURL(file);
  };

  const downloadEpub = async () => {
    setBuildError(null);
    if (chapters.length === 0) {
      setBuildError("Parse at least one chapter before building the EPUB.");
      setTab("chapters");
      return;
    }
    if (!book.title.trim() || !book.author.trim()) {
      setBuildError("Title and author are required.");
      setTab("book");
      return;
    }
    setBuilding(true);
    try {
      const { blob } = await buildEPUB({ book, chapters, cover });
      const slug =
        book.title.toLowerCase().replace(/[^\w\s-]/g, "").trim().replace(/\s+/g, "_").slice(0, 40) || "book";
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${slug}.epub`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      console.error(e);
      setBuildError(e.message || "Failed to build EPUB.");
    } finally {
      setBuilding(false);
    }
  };

  const totalWords = useMemo(
    () => chapters.reduce((sum, c) => sum + c.text.trim().split(/\s+/).filter(Boolean).length, 0),
    [chapters]
  );

  return (
    <div className="min-h-screen bg-stone-50 text-stone-900" style={{ fontFamily: "'EB Garamond', Georgia, serif" }}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=EB+Garamond:ital,wght@0,400;0,500;0,600;1,400&family=Cormorant+Garamond:ital,wght@0,400;0,500;0,700;1,400&family=JetBrains+Mono:wght@400;500&display=swap');

        /* Font classes — explicit weight/style so fallback fonts also look correct */
        .display-font { font-family: 'Cormorant Garamond', 'Palatino Linotype', Palatino, Georgia, serif; font-weight: 500; }
        .mono-font { font-family: 'JetBrains Mono', 'Courier New', monospace; }

        /* Header logo text — force dark color regardless of Tailwind load order */
        h1.scriptorium-logo { color: #1c1917 !important; font-size: 1.5rem; font-weight: 500; line-height: 1; letter-spacing: -0.01em; }

        /* Book preview pane — solid readable colors, no faint gradients */
        .book-preview { font-family: Georgia, Cambria, 'Times New Roman', serif; line-height: 1.65; text-align: justify; hyphens: auto; color: #1a1208; background: #fdfaf4; }
        .book-preview h1.chapter-title { font-weight: normal; font-variant: small-caps; letter-spacing: 0.12em; font-size: 1.8em; text-align: center; margin: 2em 0 1.5em 0; line-height: 1.2; color: #1a1208; }
        .book-preview h1.chapter-title::after { content: ""; display: block; width: 3em; height: 1px; background: #1a1208; opacity: 0.35; margin: 0.8em auto 0 auto; }
        .book-preview blockquote.epigraph { margin: 2em 2.5em 3em 2.5em; font-style: italic; font-size: 0.95em; text-align: center; line-height: 1.55; color: #2d2010; }
        .book-preview blockquote.epigraph p { margin: 0 0 0.3em 0; text-indent: 0; }
        .book-preview blockquote.epigraph p.attribution { font-style: normal; font-variant: small-caps; letter-spacing: 0.08em; font-size: 0.85em; margin-top: 0.8em; text-align: right; padding-right: 1em; }
        .book-preview p { margin: 0 0 0 0; text-indent: 1.5em; color: #1a1208; }
        .book-preview p.first-paragraph { text-indent: 0; }
        .book-preview p.first-paragraph::first-letter { font-family: 'Cormorant Garamond', Georgia, serif; font-size: 3.6em; font-weight: 700; float: left; line-height: 0.88; padding: 0.04em 0.08em 0 0; margin: 0.04em 0.06em 0 0; color: #5c1a00; }
        .book-preview p.scene-break + p { text-indent: 0; }
        .book-preview p.thought { font-style: italic; color: #2d2010; }
        .book-preview p.scene-break { text-align: center; text-indent: 0; margin: 1.8em 0; font-size: 1.1em; letter-spacing: 0.5em; color: #6b5a3e; }
        .book-preview strong { font-weight: bold; }
        .book-preview em { font-style: italic; }

        /* Clean paper background — no gradient that washes out text */
        .paper-texture { background-color: #fdfaf4; border: 1px solid #e8e0d0; }

        textarea:focus, input:focus, select:focus { outline: none; }
        .input-field { background: white; border: 1px solid #d6d3d1; border-radius: 2px; padding: 0.5rem 0.65rem; font-size: 0.875rem; width: 100%; font-family: inherit; color: #1c1917; }
        .input-field:focus { border-color: #1c1917; }
        .label-style { font-size: 0.7rem; text-transform: uppercase; letter-spacing: 0.14em; color: #57534e; font-weight: 500; margin-bottom: 0.3rem; display: block; }
      `}</style>

      {/* Header */}
      <header className="border-b border-stone-300 bg-stone-50/90 backdrop-blur sticky top-0 z-20">
        <div className="max-w-7xl mx-auto px-6 py-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-sm bg-stone-900 text-stone-50 flex items-center justify-center">
              <BookOpen size={20} strokeWidth={1.5} />
            </div>
            <div>
              <h1 className="display-font scriptorium-logo">Scriptorium</h1>
              <p className="text-[11px] uppercase tracking-[0.2em] text-stone-500 mt-1">Manuscript → EPUB</p>
            </div>
          </div>
          <div className="flex items-center gap-4">
            <div className="text-xs text-stone-500 mono-font hidden md:flex items-center gap-2">
              <span>{chapters.length} chapter{chapters.length === 1 ? "" : "s"}</span>
              <span className="text-stone-300">·</span>
              <span>{totalWords.toLocaleString()} words</span>
            </div>
            <button
              onClick={downloadEpub}
              disabled={building}
              className="px-4 py-2 bg-stone-900 text-stone-50 text-sm rounded-sm flex items-center gap-2 hover:bg-stone-700 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {building ? (<><Sparkles size={14} className="animate-pulse" />Building…</>) : (<><Download size={14} />Download .epub</>)}
            </button>
          </div>
        </div>
        <div className="max-w-7xl mx-auto px-6 flex gap-0 border-t border-stone-200">
          {[
            { id: "book", label: "Book", icon: Book },
            { id: "chapters", label: "Chapters", icon: List },
            { id: "preview", label: "Preview", icon: Eye },
            { id: "output", label: "Output", icon: FileCode },
          ].map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                className={`px-4 py-3 text-xs uppercase tracking-[0.14em] flex items-center gap-2 transition-colors border-b-2 ${active ? "border-stone-900 text-stone-900" : "border-transparent text-stone-500 hover:text-stone-900"}`}
              >
                <Icon size={13} />
                {t.label}
                {t.id === "chapters" && chapters.length > 0 && (
                  <span className="mono-font text-[10px] text-stone-400">({chapters.length})</span>
                )}
              </button>
            );
          })}
        </div>
      </header>

      {buildError && (
        <div className="max-w-7xl mx-auto px-6 mt-4">
          <div className="bg-red-50 border border-red-200 text-red-800 px-4 py-3 rounded-sm text-sm flex items-center justify-between">
            <span>{buildError}</span>
            <button onClick={() => setBuildError(null)} className="text-red-600 hover:text-red-900"><X size={16} /></button>
          </div>
        </div>
      )}

      <main className="max-w-7xl mx-auto px-6 py-8">
        {/* BOOK TAB */}
        {tab === "book" && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
            <div className="lg:col-span-2 space-y-5">
              <div>
                <h2 className="display-font text-xl mb-1">Metadata</h2>
                <p className="text-xs text-stone-500 mb-5">These fields populate the EPUB's content.opf, NCX, and generated front matter.</p>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="md:col-span-2">
                  <label className="label-style">Title *</label>
                  <input className="input-field" value={book.title} onChange={(e) => setBook({ ...book, title: e.target.value })} />
                </div>
                <div className="md:col-span-2">
                  <label className="label-style">Subtitle</label>
                  <input className="input-field" value={book.subtitle} onChange={(e) => setBook({ ...book, subtitle: e.target.value })} placeholder="(optional, appears on title page)" />
                </div>
                <div>
                  <label className="label-style">Author *</label>
                  <input className="input-field" value={book.author} onChange={(e) => setBook({ ...book, author: e.target.value })} />
                </div>
                <div>
                  <label className="label-style">Language</label>
                  <select className="input-field" value={book.language} onChange={(e) => setBook({ ...book, language: e.target.value })}>
                    <option value="en">English (en)</option>
                    <option value="it">Italian (it)</option>
                    <option value="es">Spanish (es)</option>
                    <option value="fr">French (fr)</option>
                    <option value="de">German (de)</option>
                    <option value="pt">Portuguese (pt)</option>
                    <option value="nl">Dutch (nl)</option>
                    <option value="ja">Japanese (ja)</option>
                  </select>
                </div>
                <div>
                  <label className="label-style">Publisher</label>
                  <input className="input-field" value={book.publisher} onChange={(e) => setBook({ ...book, publisher: e.target.value })} placeholder="(optional)" />
                </div>
                <div>
                  <label className="label-style">Publication Date</label>
                  <input type="date" className="input-field" value={book.pubDate} onChange={(e) => setBook({ ...book, pubDate: e.target.value })} />
                </div>
                <div className="md:col-span-2">
                  <label className="label-style">Subjects / Tags (comma-separated)</label>
                  <input className="input-field" value={book.subjects} onChange={(e) => setBook({ ...book, subjects: e.target.value })} placeholder="fiction, fantasy, romance" />
                </div>
                <div className="md:col-span-2">
                  <label className="label-style">Description</label>
                  <textarea className="input-field resize-y" rows={4} value={book.description} onChange={(e) => setBook({ ...book, description: e.target.value })} placeholder="Back-cover copy, used for dc:description in the EPUB." />
                </div>
                <div className="md:col-span-2">
                  <label className="label-style">Rights / Copyright Notice</label>
                  <textarea className="input-field resize-y" rows={2} value={book.rights} onChange={(e) => setBook({ ...book, rights: e.target.value })} placeholder="Leave blank for default: 'All rights reserved.'" />
                </div>
                <div className="md:col-span-2">
                  <label className="label-style">Identifier (UUID)</label>
                  <div className="flex gap-2">
                    <input className="input-field mono-font text-xs" value={book.uid} readOnly />
                    <button onClick={() => setBook({ ...book, uid: uuidv4() })} className="px-3 py-1 border border-stone-300 text-xs hover:bg-stone-100 rounded-sm whitespace-nowrap">
                      Regenerate
                    </button>
                  </div>
                </div>
              </div>
            </div>

            <div className="space-y-5">
              <div>
                <h2 className="display-font text-xl mb-1">Cover Image</h2>
                <p className="text-xs text-stone-500 mb-5">JPEG or PNG. Appears as the first page and as the cover thumbnail in readers.</p>
              </div>
              <div
                className="aspect-[2/3] border-2 border-dashed border-stone-300 rounded-sm bg-white flex items-center justify-center relative overflow-hidden cursor-pointer hover:border-stone-500 transition-colors"
                onClick={() => coverInputRef.current?.click()}
              >
                {cover ? (
                  <>
                    <img src={cover.dataUrl} alt="Cover preview" className="w-full h-full object-cover" />
                    <button
                      onClick={(e) => { e.stopPropagation(); setCover(null); }}
                      className="absolute top-2 right-2 bg-stone-900/80 text-stone-50 p-1.5 rounded-sm hover:bg-stone-900"
                      aria-label="Remove cover"
                    ><X size={14} /></button>
                  </>
                ) : (
                  <div className="text-center p-6">
                    <ImageIcon size={32} className="mx-auto text-stone-400 mb-3" strokeWidth={1.2} />
                    <div className="text-sm text-stone-600 mb-1">Click to upload</div>
                    <div className="text-[11px] text-stone-400">JPEG or PNG · 1600×2400 recommended</div>
                  </div>
                )}
                <input ref={coverInputRef} type="file" accept="image/jpeg,image/png" className="hidden" onChange={(e) => onCoverSelected(e.target.files?.[0])} />
              </div>
              {cover && (
                <div className="text-[11px] text-stone-500 mono-font break-all">
                  {cover.name} · {(cover.size / 1024).toFixed(0)} KB
                </div>
              )}
            </div>
          </div>
        )}

        {/* CHAPTERS TAB */}
        {tab === "chapters" && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-4 flex flex-col gap-4">
              <div>
                <div className="flex items-center justify-between mb-2">
                  <h2 className="display-font text-xl">Bulk paste</h2>
                  <button onClick={() => setBulkText(SAMPLE_BOOK)} className="text-[11px] text-stone-500 hover:text-stone-900 underline underline-offset-4 decoration-stone-300">Load sample</button>
                </div>
                <p className="text-[11px] text-stone-500 mb-2">
                  Paste the whole book. Split on lines like <code className="mono-font bg-stone-100 px-1">## Chapter 1</code> or <code className="mono-font bg-stone-100 px-1"># Prologue</code>.
                </p>
                <textarea
                  className="w-full h-64 p-4 border border-stone-300 rounded-sm bg-white resize-y text-sm leading-relaxed"
                  style={{ fontFamily: "'EB Garamond', Georgia, serif", fontSize: "14px" }}
                  value={bulkText}
                  onChange={(e) => setBulkText(e.target.value)}
                  spellCheck={false}
                />
                <button onClick={parseBulk} className="mt-2 w-full px-4 py-2 bg-stone-900 text-stone-50 text-sm rounded-sm hover:bg-stone-700 transition-colors flex items-center justify-center gap-2">
                  <Sparkles size={14} />Parse into chapters
                </button>
              </div>

              <div className="flex-1 flex flex-col min-h-0">
                <div className="flex items-center justify-between mb-2">
                  <h2 className="display-font text-xl">Chapters</h2>
                  <button onClick={addBlankChapter} className="text-xs px-2 py-1 border border-stone-300 rounded-sm hover:bg-stone-100 flex items-center gap-1">
                    <Plus size={12} />Add
                  </button>
                </div>
                <div className="border border-stone-300 rounded-sm bg-white overflow-y-auto max-h-[60vh]">
                  {chapters.length === 0 ? (
                    <div className="p-6 text-xs text-stone-500 text-center">No chapters yet. Paste your manuscript above and click "Parse".</div>
                  ) : (
                    chapters.map((ch, i) => {
                      const detected = analyzeChapter(ch.text).find((b) => b.type === "title");
                      const label = (ch.titleOverride && ch.titleOverride.trim()) || (detected && detected.text) || ch.markerTitle || `Chapter ${i + 1}`;
                      const wc = ch.text.trim().split(/\s+/).filter(Boolean).length;
                      const active = ch.id === selectedChapterId;
                      return (
                        <div
                          key={ch.id}
                          className={`flex items-center gap-2 px-3 py-2 border-b border-stone-200 cursor-pointer hover:bg-stone-50 ${active ? "bg-stone-100" : ""}`}
                          onClick={() => setSelectedChapterId(ch.id)}
                        >
                          <span className="mono-font text-[10px] text-stone-400 w-6 text-right">{String(i + 1).padStart(2, "0")}</span>
                          <div className="flex-1 min-w-0">
                            <div className="text-sm truncate">{label}</div>
                            <div className="mono-font text-[10px] text-stone-400">{wc.toLocaleString()} words</div>
                          </div>
                          <div className="flex items-center gap-0.5">
                            <button onClick={(e) => { e.stopPropagation(); moveChapter(ch.id, -1); }} className="p-1 text-stone-400 hover:text-stone-900 disabled:opacity-20" disabled={i === 0} aria-label="Move up"><ChevronUp size={12} /></button>
                            <button onClick={(e) => { e.stopPropagation(); moveChapter(ch.id, 1); }} className="p-1 text-stone-400 hover:text-stone-900 disabled:opacity-20" disabled={i === chapters.length - 1} aria-label="Move down"><ChevronDown size={12} /></button>
                            <button onClick={(e) => { e.stopPropagation(); if (confirm(`Delete "${label}"?`)) deleteChapter(ch.id); }} className="p-1 text-stone-400 hover:text-red-700" aria-label="Delete"><Trash2 size={12} /></button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            </div>

            <div className="lg:col-span-8">
              {selectedChapter ? (
                <div className="flex flex-col h-full">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
                    <div>
                      <label className="label-style">Title override</label>
                      <input className="input-field" value={selectedChapter.titleOverride} onChange={(e) => updateSelectedChapter({ titleOverride: e.target.value })} placeholder={previewOutput.displayTitle || "(auto-detected)"} />
                    </div>
                    <div>
                      <label className="label-style">Displayed as</label>
                      <div className="input-field bg-stone-100 text-stone-600 display-font italic truncate">{previewOutput.displayTitle || "—"}</div>
                    </div>
                  </div>
                  <textarea
                    className="flex-1 min-h-[55vh] p-6 border border-stone-300 rounded-sm bg-white resize-none leading-relaxed"
                    style={{ fontFamily: "'EB Garamond', Georgia, serif", fontSize: "16px" }}
                    value={selectedChapter.text}
                    onChange={(e) => updateSelectedChapter({ text: e.target.value })}
                    spellCheck={false}
                  />
                </div>
              ) : (
                <div className="h-full min-h-[60vh] border border-dashed border-stone-300 rounded-sm flex items-center justify-center text-stone-500 text-sm">Select a chapter from the list to edit it.</div>
              )}
            </div>
          </div>
        )}

        {/* PREVIEW TAB */}
        {tab === "preview" && (
          <div>
            {!selectedChapter ? (
              <div className="h-[60vh] border border-dashed border-stone-300 rounded-sm flex items-center justify-center text-stone-500 text-sm">Select a chapter in the Chapters tab to preview it here.</div>
            ) : (
              <>
                <div className="flex items-center justify-between mb-4">
                  <div>
                    <div className="text-[11px] uppercase tracking-[0.18em] text-stone-500">Previewing</div>
                    <div className="display-font text-2xl">{previewOutput.displayTitle}</div>
                  </div>
                  <div className="flex items-center gap-1 border border-stone-300 rounded-sm overflow-hidden">
                    <button onClick={() => setPreviewView("book")} className={`px-3 py-1.5 text-xs flex items-center gap-1.5 ${previewView === "book" ? "bg-stone-900 text-stone-50" : "bg-white text-stone-600 hover:bg-stone-100"}`}><Eye size={12} />Book</button>
                    <button onClick={() => setPreviewView("xhtml")} className={`px-3 py-1.5 text-xs flex items-center gap-1.5 ${previewView === "xhtml" ? "bg-stone-900 text-stone-50" : "bg-white text-stone-600 hover:bg-stone-100"}`}><Code size={12} />XHTML</button>
                  </div>
                </div>
                <div className="border border-stone-300 rounded-sm bg-white overflow-hidden">
                  {previewView === "book" ? (
                    <div className="paper-texture min-h-[70vh]">
                      <div className="book-preview max-w-[620px] mx-auto px-10 py-12" dangerouslySetInnerHTML={{ __html: previewOutput.body }} />
                    </div>
                  ) : (
                    <pre className="m-0 p-6 mono-font text-xs leading-relaxed bg-stone-900 text-stone-100 whitespace-pre overflow-auto min-h-[70vh]">{previewOutput.xhtml}</pre>
                  )}
                </div>
              </>
            )}
          </div>
        )}

        {/* OUTPUT TAB */}
        {tab === "output" && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div>
              <h2 className="display-font text-xl mb-2">EPUB package</h2>
              <p className="text-xs text-stone-500 mb-4 leading-relaxed">
                The builder produces a valid EPUB 3 with NCX fallback for EPUB 2 readers. The cover image is embedded, front matter (title page + colophon) is generated automatically, and both <code className="mono-font bg-stone-100 px-1">nav.xhtml</code> and <code className="mono-font bg-stone-100 px-1">toc.ncx</code> are included so every reader app builds a navigable table of contents.
              </p>
              <button onClick={downloadEpub} disabled={building} className="w-full px-4 py-3 bg-stone-900 text-stone-50 rounded-sm hover:bg-stone-700 transition-colors disabled:opacity-40 flex items-center justify-center gap-2">
                {building ? (<><Sparkles size={16} className="animate-pulse" />Assembling EPUB…</>) : (<><Download size={16} />Download {((book.title || "book").replace(/[^\w\s-]/g, "").trim().replace(/\s+/g, "_").toLowerCase().slice(0, 30) || "book")}.epub</>)}
              </button>
              <div className="mt-6 text-[11px] text-stone-500 leading-relaxed space-y-2">
                <p><span className="font-medium text-stone-700">Validate:</span> Run the downloaded file through <code className="mono-font bg-stone-100 px-1">epubcheck</code> or open it in Sigil → File → Validate to confirm structural correctness.</p>
                <p><span className="font-medium text-stone-700">Test:</span> Calibre, Apple Books, Kobo and Kindle Previewer all render the produced format correctly.</p>
              </div>
            </div>
            <div>
              <h2 className="display-font text-xl mb-2">Archive contents</h2>
              <p className="text-xs text-stone-500 mb-4">A preview of the files that will be written to the .epub.</p>
              <div className="border border-stone-300 rounded-sm bg-stone-900 text-stone-100 mono-font text-xs p-4 leading-relaxed overflow-auto max-h-[60vh]">
                <div>mimetype</div>
                <div>META-INF/container.xml</div>
                <div>OEBPS/content.opf</div>
                <div>OEBPS/toc.ncx</div>
                <div>OEBPS/Styles/stylesheet.css</div>
                {cover && (
                  <>
                    <div>OEBPS/Images/cover.{cover.dataUrl?.startsWith("data:image/png") ? "png" : "jpg"}</div>
                    <div>OEBPS/Text/cover.xhtml</div>
                  </>
                )}
                <div>OEBPS/Text/titlepage.xhtml</div>
                <div>OEBPS/Text/copyright.xhtml</div>
                <div>OEBPS/Text/nav.xhtml</div>
                {chapters.map((_, i) => (
                  <div key={i}>OEBPS/Text/chapter-{String(i + 1).padStart(3, "0")}.xhtml</div>
                ))}
                {chapters.length === 0 && (
                  <div className="text-stone-500 italic mt-2">(No chapters yet — parse your manuscript first.)</div>
                )}
              </div>
            </div>
          </div>
        )}
      </main>

      <footer className="max-w-7xl mx-auto px-6 py-6 text-[11px] text-stone-400 mono-font border-t border-stone-200 mt-4">
        EPUB 3 · NCX fallback · auto front matter · drop caps · widow/orphan control · smart typography
      </footer>
    </div>
  );
}
