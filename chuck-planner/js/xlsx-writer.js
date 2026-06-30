/* Minimal, dependency-free styled .xlsx writer.
 * Produces a valid Office Open XML workbook (zip, STORE method) with support
 * for cell fills, fonts (bold/colour/size), alignment, wrapping and borders.
 * Enough to mirror the Chuck planning: coloured phase bands, red holidays,
 * grey weekends. No external libraries, fully offline.
 *
 * Usage:
 *   XlsxWriter.download('file.xlsx', [
 *     { name: 'Sheet', cols: [12,4,...], rows: [ [cell, cell, ...], ... ] }
 *   ]);
 * where cell = string | number | { v, t?, s? }, and s is a style descriptor:
 *   { fill:'RRGGBB', font:{bold,color:'RRGGBB',size}, align:'left|center|right',
 *     valign:'center', wrap:true, border:true, numFmt:'...' }
 */
const XlsxWriter = (() => {
  // ---- CRC32 ----
  const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c >>> 0;
    }
    return t;
  })();
  function crc32(bytes) {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }

  const enc = (s) => new TextEncoder().encode(s);

  // ---- ZIP (STORE only) ----
  function zip(files) {
    // files: [{ name, data:Uint8Array }]
    const chunks = [];
    const central = [];
    let offset = 0;
    const u16 = (n) => [n & 0xff, (n >>> 8) & 0xff];
    const u32 = (n) => [n & 0xff, (n >>> 8) & 0xff, (n >>> 16) & 0xff, (n >>> 24) & 0xff];

    for (const f of files) {
      const nameBytes = enc(f.name);
      const crc = crc32(f.data);
      const size = f.data.length;
      const local = [].concat(
        u32(0x04034b50), u16(20), u16(0), u16(0), u16(0), u16(0),
        u32(crc), u32(size), u32(size), u16(nameBytes.length), u16(0)
      );
      const localHeader = new Uint8Array(local);
      chunks.push(localHeader, nameBytes, f.data);

      const cen = [].concat(
        u32(0x02014b50), u16(20), u16(20), u16(0), u16(0), u16(0), u16(0),
        u32(crc), u32(size), u32(size),
        u16(nameBytes.length), u16(0), u16(0), u16(0), u16(0), u32(0), u32(offset)
      );
      central.push(new Uint8Array(cen), nameBytes);
      offset += localHeader.length + nameBytes.length + f.data.length;
    }

    const centralStart = offset;
    let centralSize = 0;
    for (const c of central) centralSize += c.length;
    const end = new Uint8Array([].concat(
      u32(0x06054b50), u16(0), u16(0), u16(files.length), u16(files.length),
      u32(centralSize), u32(centralStart), u16(0)
    ));

    const total = offset + centralSize + end.length;
    const out = new Uint8Array(total);
    let p = 0;
    for (const c of chunks) { out.set(c, p); p += c.length; }
    for (const c of central) { out.set(c, p); p += c.length; }
    out.set(end, p);
    return out;
  }

  // ---- XML helpers ----
  const esc = (s) => String(s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
  const colLetter = (n) => { // 0-based -> A, B, ...
    let s = '';
    n += 1;
    while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); }
    return s;
  };

  // ---- Style registry ----
  function buildStyles(allStyles) {
    // Deduplicate fonts, fills, borders, and cellXfs.
    const fonts = ['<font><sz val="11"/><name val="Calibri"/></font>'];
    const fontKey = new Map([['default', 0]]);
    // fills index 0 and 1 are reserved by the spec
    const fills = ['<fill><patternFill patternType="none"/></fill>',
                   '<fill><patternFill patternType="gray125"/></fill>'];
    const fillKey = new Map([['none', 0]]);
    const borders = ['<border><left/><right/><top/><bottom/><diagonal/></border>'];
    const borderKey = new Map([['none', 0]]);
    const xfs = ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'];
    const xfKey = new Map([['default', 0]]);

    function fontId(font) {
      if (!font) return 0;
      const key = JSON.stringify(font);
      if (fontKey.has(key)) return fontKey.get(key);
      let x = '<font>';
      x += `<sz val="${font.size || 11}"/>`;
      if (font.bold) x += '<b/>';
      if (font.color) x += `<color rgb="FF${font.color}"/>`;
      x += '<name val="Calibri"/></font>';
      fonts.push(x);
      const id = fonts.length - 1;
      fontKey.set(key, id);
      return id;
    }
    function fillId(rgb) {
      if (!rgb) return 0;
      const key = rgb;
      if (fillKey.has(key)) return fillKey.get(key);
      fills.push(`<fill><patternFill patternType="solid"><fgColor rgb="FF${rgb}"/><bgColor indexed="64"/></patternFill></fill>`);
      const id = fills.length - 1;
      fillKey.set(key, id);
      return id;
    }
    function borderId(on) {
      if (!on) return 0;
      const key = 'box';
      if (borderKey.has(key)) return borderKey.get(key);
      const side = '<left style="thin"><color rgb="FFD0D0D0"/></left><right style="thin"><color rgb="FFD0D0D0"/></right><top style="thin"><color rgb="FFD0D0D0"/></top><bottom style="thin"><color rgb="FFD0D0D0"/></bottom><diagonal/>';
      borders.push(`<border>${side}</border>`);
      const id = borders.length - 1;
      borderKey.set(key, id);
      return id;
    }

    function xfId(s) {
      if (!s) return 0;
      const key = JSON.stringify(s);
      if (xfKey.has(key)) return xfKey.get(key);
      const fId = fontId(s.font);
      const flId = fillId(s.fill);
      const bId = borderId(s.border);
      const applyAlign = s.align || s.valign || s.wrap;
      let align = '';
      if (applyAlign) {
        const h = s.align ? ` horizontal="${s.align}"` : '';
        const v = s.valign ? ` vertical="${s.valign}"` : ' vertical="center"';
        const w = s.wrap ? ' wrapText="1"' : '';
        align = `<alignment${h}${v}${w}/>`;
      }
      const xf = `<xf numFmtId="0" fontId="${fId}" fillId="${flId}" borderId="${bId}" xfId="0" applyFont="1" applyFill="1" applyBorder="1"${applyAlign ? ' applyAlignment="1"' : ''}>${align}</xf>`;
      xfs.push(xf);
      const id = xfs.length - 1;
      xfKey.set(key, id);
      return id;
    }

    // Pre-register every style used, returning a lookup
    for (const s of allStyles) xfId(s);

    const xml =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
      `<fonts count="${fonts.length}">${fonts.join('')}</fonts>` +
      `<fills count="${fills.length}">${fills.join('')}</fills>` +
      `<borders count="${borders.length}">${borders.join('')}</borders>` +
      '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
      `<cellXfs count="${xfs.length}">${xfs.join('')}</cellXfs>` +
      '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
      '</styleSheet>';
    return { xml, xfId };
  }

  function sheetXml(sheet, xfId) {
    const rowsXml = sheet.rows.map((row, r) => {
      const cells = row.map((cell, c) => {
        if (cell === null || cell === undefined || cell === '') {
          // still emit styled empty cells so fills show
          const obj = typeof cell === 'object' && cell ? cell : null;
          const s = obj && obj.s ? ` s="${xfId(obj.s)}"` : '';
          if (!s) return '';
          return `<c r="${colLetter(c)}${r + 1}"${s}/>`;
        }
        const obj = typeof cell === 'object' ? cell : { v: cell };
        const ref = `${colLetter(c)}${r + 1}`;
        const s = obj.s ? ` s="${xfId(obj.s)}"` : '';
        const isNum = typeof obj.v === 'number' && obj.t !== 'str';
        if (isNum) return `<c r="${ref}"${s}><v>${obj.v}</v></c>`;
        return `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${esc(obj.v)}</t></is></c>`;
      }).join('');
      const ht = sheet.rowHeights && sheet.rowHeights[r] ? ` ht="${sheet.rowHeights[r]}" customHeight="1"` : '';
      return `<row r="${r + 1}"${ht}>${cells}</row>`;
    }).join('');

    let colsXml = '';
    if (sheet.cols && sheet.cols.length) {
      colsXml = '<cols>' + sheet.cols.map((w, i) =>
        `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('') + '</cols>';
    }
    const merges = sheet.merges && sheet.merges.length
      ? `<mergeCells count="${sheet.merges.length}">${sheet.merges.map(m => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>`
      : '';

    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
      '<sheetViews><sheetView workbookViewId="0"><pane ySplit="0" topLeftCell="A1"/></sheetView></sheetViews>' +
      colsXml +
      `<sheetData>${rowsXml}</sheetData>` +
      merges +
      '</worksheet>';
  }

  function build(sheets) {
    // collect all styles for registry
    const allStyles = [];
    for (const sh of sheets)
      for (const row of sh.rows)
        for (const cell of row)
          if (cell && typeof cell === 'object' && cell.s) allStyles.push(cell.s);

    const { xml: stylesXml, xfId } = buildStyles(allStyles);

    const sheetEntries = sheets.map((sh, i) => ({
      name: `xl/worksheets/sheet${i + 1}.xml`,
      data: enc(sheetXml(sh, xfId)),
    }));

    const sheetTabs = sheets.map((sh, i) =>
      `<sheet name="${esc(sh.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('');
    const workbookXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
      `<sheets>${sheetTabs}</sheets></workbook>`;

    const wbRels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      sheets.map((sh, i) =>
        `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('') +
      `<Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
      '</Relationships>';

    const contentTypes = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
      sheets.map((sh, i) =>
        `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('') +
      '</Types>';

    const rootRels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
      '</Relationships>';

    const files = [
      { name: '[Content_Types].xml', data: enc(contentTypes) },
      { name: '_rels/.rels', data: enc(rootRels) },
      { name: 'xl/workbook.xml', data: enc(workbookXml) },
      { name: 'xl/_rels/workbook.xml.rels', data: enc(wbRels) },
      { name: 'xl/styles.xml', data: enc(stylesXml) },
      ...sheetEntries,
    ];
    return zip(files);
  }

  function download(filename, sheets) {
    const bytes = build(sheets);
    const blob = new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 1000);
  }

  return { build, download };
})();
