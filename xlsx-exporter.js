/**
 * timer - Sample-Free Styled OpenXML (.xlsx) Workbook Generator
 * Includes Daily / Weekly / Monthly + By Exam/Qualification + By Reference Book summaries.
 */
(function (global) {
  'use strict';

  const CRC_TABLE = (function () {
    const table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) {
        c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      }
      table[n] = c >>> 0;
    }
    return table;
  })();

  function crc32(bytes) {
    let crc = 0xFFFFFFFF;
    for (let i = 0; i < bytes.length; i++) {
      crc = CRC_TABLE[(crc ^ bytes[i]) & 0xFF] ^ (crc >>> 8);
    }
    return (crc ^ 0xFFFFFFFF) >>> 0;
  }

  function buildZipBlob(files) {
    const encoder = new TextEncoder();
    const localParts = [];
    const centralParts = [];
    let offset = 0;

    const now = new Date();
    const dosTime = ((now.getHours() & 0x1F) << 11) | ((now.getMinutes() & 0x3F) << 5) | ((now.getSeconds() >> 1) & 0x1F);
    const dosDate = (((Math.max(1980, now.getFullYear()) - 1980) & 0x7F) << 9) | (((now.getMonth() + 1) & 0x0F) << 5) | (now.getDate() & 0x1F);

    for (const file of files) {
      const nameBytes = encoder.encode(file.name);
      const dataBytes = typeof file.content === 'string' ? encoder.encode(file.content) : file.content;
      const crc = crc32(dataBytes);
      const size = dataBytes.length;

      const localHeader = new Uint8Array(30 + nameBytes.length);
      const lv = new DataView(localHeader.buffer);
      lv.setUint32(0, 0x04034b50, true);
      lv.setUint16(4, 20, true);
      lv.setUint16(6, 0x0800, true);
      lv.setUint16(8, 0, true);
      lv.setUint16(10, dosTime, true);
      lv.setUint16(12, dosDate, true);
      lv.setUint32(14, crc, true);
      lv.setUint32(18, size, true);
      lv.setUint32(22, size, true);
      lv.setUint16(26, nameBytes.length, true);
      lv.setUint16(28, 0, true);
      localHeader.set(nameBytes, 30);

      localParts.push(localHeader, dataBytes);

      const centralHeader = new Uint8Array(46 + nameBytes.length);
      const cv = new DataView(centralHeader.buffer);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true);
      cv.setUint16(6, 20, true);
      cv.setUint16(8, 0x0800, true);
      cv.setUint16(10, 0, true);
      cv.setUint16(12, dosTime, true);
      cv.setUint16(14, dosDate, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, size, true);
      cv.setUint32(24, size, true);
      cv.setUint16(28, nameBytes.length, true);
      cv.setUint16(30, 0, true);
      cv.setUint16(32, 0, true);
      cv.setUint16(34, 0, true);
      cv.setUint16(36, 0, true);
      cv.setUint32(38, 0, true);
      cv.setUint32(42, offset, true);
      centralHeader.set(nameBytes, 46);

      centralParts.push(centralHeader);
      offset += localHeader.length + size;
    }

    let centralSize = 0;
    for (const cp of centralParts) centralSize += cp.length;

    const eocd = new Uint8Array(22);
    const ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(4, 0, true);
    ev.setUint16(6, 0, true);
    ev.setUint16(8, files.length, true);
    ev.setUint16(10, files.length, true);
    ev.setUint32(12, centralSize, true);
    ev.setUint32(16, offset, true);
    ev.setUint16(20, 0, true);

    return new Blob([...localParts, ...centralParts, eocd], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    });
  }

  function escXml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');
  }

  function colName(idx1) {
    let s = '';
    let n = idx1;
    while (n > 0) {
      const m = (n - 1) % 26;
      s = String.fromCharCode(65 + m) + s;
      n = Math.floor((n - 1) / 26);
    }
    return s;
  }

  function dateToExcelSerial(yyyyMmDd) {
    if (!yyyyMmDd) return null;
    const parts = yyyyMmDd.split('-').map(Number);
    if (parts.length !== 3 || parts.some(isNaN)) return null;
    const utc = Date.UTC(parts[0], parts[1] - 1, parts[2]);
    const epoch = Date.UTC(1899, 11, 30);
    return Math.round((utc - epoch) / 86400000);
  }

  function buildStylesXml() {
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <numFmts count="5">
    <numFmt numFmtId="164" formatCode="yyyy/mm/dd"/>
    <numFmt numFmtId="165" formatCode="#,##0&quot; 分&quot;"/>
    <numFmt numFmtId="166" formatCode="0.0&quot; 時間&quot;"/>
    <numFmt numFmtId="167" formatCode="0.0%"/>
    <numFmt numFmtId="168" formatCode="&quot;あと &quot;#,##0&quot; 日&quot;;&quot;終了&quot;;&quot;試験当日!&quot;"/>
  </numFmts>
  <fonts count="11">
    <font><sz val="10"/><color rgb="FF1E293B"/><name val="Yu Gothic UI"/></font>
    <font><b/><sz val="18"/><color rgb="FFFFFFFF"/><name val="Bahnschrift"/></font>
    <font><sz val="9.5"/><color rgb="FF94A3B8"/><name val="Yu Gothic UI"/></font>
    <font><b/><sz val="10.5"/><color rgb="FFF5C430"/><name val="Yu Gothic UI"/></font>
    <font><b/><sz val="9.5"/><color rgb="FFCBD5E1"/><name val="Yu Gothic UI"/></font>
    <font><b/><sz val="18"/><color rgb="FFF5C430"/><name val="Bahnschrift"/></font>
    <font><b/><sz val="16"/><color rgb="FF7DD3FC"/><name val="Yu Gothic UI"/></font>
    <font><sz val="9"/><color rgb="FF94A3B8"/><name val="Yu Gothic UI"/></font>
    <font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Yu Gothic UI"/></font>
    <font><b/><sz val="10"/><color rgb="FFD97706"/><name val="Consolas"/></font>
    <font><b/><sz val="10.5"/><color rgb="FF0F172A"/><name val="Yu Gothic UI"/></font>
  </fonts>
  <fills count="9">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF0D1117"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF161B26"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF1E293B"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFF8FAFC"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFFFFFFF"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFFEF9C3"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFF1F5F9"/></patternFill></fill>
  </fills>
  <borders count="4">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border>
      <left style="thin"><color rgb="FF2D3748"/></left>
      <right style="thin"><color rgb="FF2D3748"/></right>
      <top style="thin"><color rgb="FF2D3748"/></top>
      <bottom style="thin"><color rgb="FF2D3748"/></bottom>
      <diagonal/>
    </border>
    <border>
      <left style="thin"><color rgb="FFE2E8F0"/></left>
      <right style="thin"><color rgb="FFE2E8F0"/></right>
      <top style="thin"><color rgb="FFE2E8F0"/></top>
      <bottom style="thin"><color rgb="FFE2E8F0"/></bottom>
      <diagonal/>
    </border>
    <border>
      <left style="thin"><color rgb="FFF5C430"/></left>
      <right style="thin"><color rgb="FFF5C430"/></right>
      <top style="medium"><color rgb="FFF5C430"/></top>
      <bottom style="thin"><color rgb="FFF5C430"/></bottom>
      <diagonal/>
    </border>
  </borders>
  <cellStyleXfs count="1">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>
  </cellStyleXfs>
  <cellXfs count="18">
    <xf numFmtId="0" fontId="0" fillId="5" borderId="0" xfId="0" applyFill="1"/>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center"/></xf>
    <xf numFmtId="0" fontId="2" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center"/></xf>
    <xf numFmtId="0" fontId="3" fillId="4" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center"/></xf>
    <xf numFmtId="0" fontId="4" fillId="3" borderId="3" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>
    <xf numFmtId="166" fontId="5" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="168" fontId="6" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="165" fontId="7" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="0" fontId="8" fillId="4" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="0" fillId="6" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>
    <xf numFmtId="164" fontId="0" fillId="6" borderId="2" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="165" fontId="0" fillId="6" borderId="2" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="166" fontId="10" fillId="6" borderId="2" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="167" fontId="0" fillId="6" borderId="2" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="0" fontId="9" fillId="6" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>
    <xf numFmtId="0" fontId="10" fillId="8" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="164" fontId="10" fillId="7" borderId="2" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="10" fillId="7" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
  </cellXfs>
  <cellStyles count="1">
    <cellStyle name="Normal" xfId="0" builtinId="0"/>
  </cellStyles>
</styleSheet>`;
  }

  class SheetBuilder {
    constructor(options = {}) {
      this.rows = new Map();
      this.rowHeights = new Map();
      this.merges = [];
      this.cols = options.cols || [];
      this.showGridLines = options.showGridLines !== false;
      this.freezeRow = options.freezeRow || 0;
    }

    setRowHeight(r, ht) { this.rowHeights.set(r, ht); }
    setCell(r, c, spec) {
      if (!this.rows.has(r)) this.rows.set(r, new Map());
      this.rows.get(r).set(c, spec);
    }
    setText(r, c, text, style = 9) { this.setCell(r, c, { type: 'str', val: text, style }); }
    setNumber(r, c, num, style = 9) { this.setCell(r, c, { type: 'num', val: num, style }); }
    setFormula(r, c, formula, style = 9) { this.setCell(r, c, { type: 'fml', formula, style }); }
    setBlank(r, c, style = 0) { this.setCell(r, c, { type: 'blank', style }); }

    fillRange(r1, c1, r2, c2, style) {
      for (let r = r1; r <= r2; r++) {
        for (let c = c1; c <= c2; c++) {
          if (!this.rows.has(r) || !this.rows.get(r).has(c)) {
            this.setBlank(r, c, style);
          }
        }
      }
    }

    merge(r1, c1, r2, c2) {
      this.merges.push(`${colName(c1)}${r1}:${colName(c2)}${r2}`);
    }

    toXml() {
      const freezeXml = this.freezeRow > 0
        ? `<pane ySplit="${this.freezeRow}" topLeftCell="A${this.freezeRow + 1}" activePane="bottomLeft" state="frozen"/>`
        : '';
      const colsXml = this.cols.length
        ? `<cols>${this.cols.map((w, idx) => `<col min="${idx + 1}" max="${idx + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>`
        : '';

      const sortedRows = Array.from(this.rows.keys()).sort((a, b) => a - b);
      const rowsXml = sortedRows.map((r) => {
        const ht = this.rowHeights.get(r);
        const htAttr = ht ? ` ht="${ht}" customHeight="1"` : '';
        const cellMap = this.rows.get(r);
        const sortedCols = Array.from(cellMap.keys()).sort((a, b) => a - b);
        const cellsXml = sortedCols.map((c) => {
          const ref = `${colName(c)}${r}`;
          const cell = cellMap.get(c);
          const sAttr = cell.style != null ? ` s="${cell.style}"` : '';
          if (cell.type === 'str') {
            return `<c r="${ref}"${sAttr} t="inlineStr"><is><t xml:space="preserve">${escXml(cell.val)}</t></is></c>`;
          } else if (cell.type === 'num') {
            return `<c r="${ref}"${sAttr}><v>${Number(cell.val)}</v></c>`;
          } else if (cell.type === 'fml') {
            return `<c r="${ref}"${sAttr}><f>${escXml(cell.formula)}</f></c>`;
          }
          return `<c r="${ref}"${sAttr}/>`;
        }).join('');
        return `<row r="${r}"${htAttr}>${cellsXml}</row>`;
      }).join('');

      const mergeXml = this.merges.length
        ? `<mergeCells count="${this.merges.length}">${this.merges.map((m) => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>`
        : '';

      return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetViews>
    <sheetView showGridLines="${this.showGridLines ? '1' : '0'}" workbookViewId="0">${freezeXml}</sheetView>
  </sheetViews>
  ${colsXml}
  <sheetData>${rowsXml}</sheetData>
  ${mergeXml}
  <pageMargins left="0.5" right="0.5" top="0.5" bottom="0.5" header="0.3" footer="0.3"/>
</worksheet>`;
    }
  }

  function generateStudyWorkbookBlob(appState) {
    const activeExams = (appState && appState.exams ? appState.exams : []).filter((e) => !e.deleted);
    const activeBooks = (appState && appState.books ? appState.books : []).filter((b) => !b.deleted);
    const sessions = (appState && appState.sessions ? [...appState.sessions] : [])
      .filter((s) => !s.deleted)
      .sort((a, b) => (a.date + (a.startTime || '')).localeCompare(b.date + (b.startTime || '')));

    const primaryExam = activeExams.find((e) => e.isPrimary) || activeExams[0] || null;

    // ============ SHEET 1: DASHBOARD ============
    const dash = new SheetBuilder({
      showGridLines: false,
      cols: [3, 20, 15, 15, 20, 3.5, 22, 14, 14, 18, 3]
    });

    dash.setRowHeight(1, 34);
    dash.setRowHeight(2, 20);
    dash.setText(1, 2, '  timer  —  STUDY ANALYTICS DASHBOARD', 1);
    dash.fillRange(1, 2, 1, 10, 1);
    dash.merge(1, 2, 1, 10);

    dash.setText(2, 2, '  日・週・月 ＋ 科目別 ＆ 参考書別の勉強時間自動集計（STUDY_LOGシートと連動）', 2);
    dash.fillRange(2, 2, 2, 10, 2);
    dash.merge(2, 2, 2, 10);

    dash.setRowHeight(3, 10);

    // Exam Countdown Control Strip (Rows 4-5) - Zero dummy fallback!
    dash.setRowHeight(4, 24);
    dash.setRowHeight(5, 28);
    dash.setText(4, 2, '🎯 メイン科目名', 15);
    dash.setText(4, 3, '試験日', 15);
    dash.setText(4, 4, '目標総勉強時間(h)', 15);
    dash.setText(4, 5, '試験日までの必要ペース', 15);
    dash.setText(4, 7, '基準日 (TODAY)', 15);
    dash.setText(4, 8, '1日の目標(分)', 15);
    dash.setText(4, 9, '今日の目標達成率', 15);
    dash.setText(4, 10, '完了セット総数', 15);

    if (primaryExam && primaryExam.name) {
      dash.setText(5, 2, primaryExam.name, 17);
    } else {
      dash.setBlank(5, 2, 17);
    }

    const examSerial = primaryExam && primaryExam.date ? dateToExcelSerial(primaryExam.date) : null;
    if (examSerial != null) {
      dash.setNumber(5, 3, examSerial, 16);
    } else {
      dash.setBlank(5, 3, 16);
    }

    if (primaryExam && primaryExam.targetHours > 0) {
      dash.setNumber(5, 4, Number(primaryExam.targetHours), 17);
    } else {
      dash.setBlank(5, 4, 17);
    }

    dash.setFormula(5, 5, 'IF(OR(C5="",D5=""), 0, IF(C5-G5>0, MAX(0, D5-I8)/MAX(1, C5-G5), 0))', 12);
    dash.setFormula(5, 7, 'TODAY()', 10);
    dash.setNumber(5, 8, (appState && appState.settings && appState.settings.dailyGoalMinutes) || 180, 17);
    dash.setFormula(5, 9, 'IF(H5>0, B9/H5, 0)', 13);
    dash.setFormula(5, 10, 'COUNT(STUDY_LOG!F5:F1000)', 9);

    dash.setRowHeight(6, 12);

    // KPI Cards Row (Rows 7-9) -> STUDY_LOG!F is Minutes, STUDY_LOG!B is Date
    dash.setRowHeight(7, 22);
    dash.setRowHeight(8, 34);
    dash.setRowHeight(9, 20);

    dash.setText(7, 2, '  TODAY · 今日の勉強時間', 4);
    dash.fillRange(7, 2, 7, 3, 4); dash.merge(7, 2, 7, 3);
    dash.setFormula(8, 2, 'SUMIFS(STUDY_LOG!F5:F1000, STUDY_LOG!B5:B1000, G5)/60', 5);
    dash.fillRange(8, 2, 8, 3, 5); dash.merge(8, 2, 8, 3);
    dash.setFormula(9, 2, 'SUMIFS(STUDY_LOG!F5:F1000, STUDY_LOG!B5:B1000, G5)', 7);
    dash.fillRange(9, 2, 9, 3, 7); dash.merge(9, 2, 9, 3);

    dash.setText(7, 4, '  THIS WEEK · 今週の勉強時間 (直近7日)', 4);
    dash.fillRange(7, 4, 7, 5, 4); dash.merge(7, 4, 7, 5);
    dash.setFormula(8, 4, 'SUMIFS(STUDY_LOG!F5:F1000, STUDY_LOG!B5:B1000, ">="&(G5-6), STUDY_LOG!B5:B1000, "<="&G5)/60', 5);
    dash.fillRange(8, 4, 8, 5, 5); dash.merge(8, 4, 8, 5);
    dash.setFormula(9, 4, 'SUMIFS(STUDY_LOG!F5:F1000, STUDY_LOG!B5:B1000, ">="&(G5-6), STUDY_LOG!B5:B1000, "<="&G5)', 7);
    dash.fillRange(9, 4, 9, 5, 7); dash.merge(9, 4, 9, 5);

    dash.setText(7, 7, '  THIS MONTH · 今月の勉強時間', 4);
    dash.fillRange(7, 7, 7, 8, 4); dash.merge(7, 7, 7, 8);
    dash.setFormula(8, 7, 'SUMIFS(STUDY_LOG!F5:F1000, STUDY_LOG!B5:B1000, ">="&DATE(YEAR(G5),MONTH(G5),1), STUDY_LOG!B5:B1000, "<="&EOMONTH(G5,0))/60', 5);
    dash.fillRange(8, 7, 8, 8, 5); dash.merge(8, 7, 8, 8);
    dash.setFormula(9, 7, 'SUMIFS(STUDY_LOG!F5:F1000, STUDY_LOG!B5:B1000, ">="&DATE(YEAR(G5),MONTH(G5),1), STUDY_LOG!B5:B1000, "<="&EOMONTH(G5,0))', 7);
    dash.fillRange(9, 7, 9, 8, 7); dash.merge(9, 7, 9, 8);

    dash.setText(7, 9, '  TOTAL & EXAM · 累計 ＆ 試験残り日数', 4);
    dash.fillRange(7, 9, 7, 10, 4); dash.merge(7, 9, 7, 10);
    dash.setFormula(8, 9, 'SUM(STUDY_LOG!F5:F1000)/60', 5);
    dash.setFormula(8, 10, 'IF(C5="","--",C5-G5)', 6);
    dash.setFormula(9, 9, 'SUM(STUDY_LOG!F5:F1000)', 7);
    dash.setText(9, 10, '試験日カウントダウン', 4);

    dash.setRowHeight(10, 14);

    // Left Section (Cols B-E): Daily Trend (Last 14 Days) + Weekly Trend (Last 5 Weeks)
    dash.setRowHeight(11, 25);
    dash.setText(11, 2, '  📅 日別勉強時間（直近14日間）', 3);
    dash.fillRange(11, 2, 11, 5, 3); dash.merge(11, 2, 11, 5);

    dash.setRowHeight(12, 23);
    dash.setText(12, 2, '日付', 8);
    dash.setText(12, 3, '勉強時間(分)', 8);
    dash.setText(12, 4, '勉強時間(h)', 8);
    dash.setText(12, 5, 'ビジュアルバー', 8);

    for (let i = 0; i < 14; i++) {
      const r = 13 + i;
      const offsetDays = 13 - i;
      dash.setRowHeight(r, 21);
      dash.setFormula(r, 2, offsetDays === 0 ? 'G5' : `G5-${offsetDays}`, 10);
      dash.setFormula(r, 3, `SUMIFS(STUDY_LOG!$F$5:$F$1000, STUDY_LOG!$B$5:$B$1000, B${r})`, 11);
      dash.setFormula(r, 4, `C${r}/60`, 12);
      dash.setFormula(r, 5, `REPT("█", MIN(18, ROUND(C${r}/20, 0)))`, 14);
    }

    // Left Below Daily: Weekly Summary (Rows 28-34, Cols B-E)
    dash.setRowHeight(28, 25);
    dash.setText(28, 2, '  📈 週別勉強時間（直近5週間）', 3);
    dash.fillRange(28, 2, 28, 5, 3); dash.merge(28, 2, 28, 5);

    dash.setRowHeight(29, 23);
    dash.setText(29, 2, '週開始日', 8);
    dash.setText(29, 3, '週合計(分)', 8);
    dash.setText(29, 4, '週合計(h)', 8);
    dash.setText(29, 5, '推移バー', 8);

    for (let w = 0; w < 5; w++) {
      const r = 30 + w;
      const daysBack = (4 - w) * 7 + 6;
      dash.setRowHeight(r, 21);
      dash.setFormula(r, 2, `G5-${daysBack}`, 10);
      dash.setFormula(r, 3, `SUMIFS(STUDY_LOG!$F$5:$F$1000, STUDY_LOG!$B$5:$B$1000, ">="&B${r}, STUDY_LOG!$B$5:$B$1000, "<="&(B${r}+6))`, 11);
      dash.setFormula(r, 4, `C${r}/60`, 12);
      dash.setFormula(r, 5, `REPT("█", MIN(16, ROUND(D${r}/2, 0)))`, 14);
    }

    // Right Top Section (Cols G-J, Rows 11-19): By Exam / Qualification
    dash.setText(11, 7, '  🎓 科目ごとの勉強時間', 3);
    dash.fillRange(11, 7, 11, 10, 3); dash.merge(11, 7, 11, 10);

    dash.setText(12, 7, '科目名', 8);
    dash.setText(12, 8, '合計(分)', 8);
    dash.setText(12, 9, '合計(時間)', 8);
    dash.setText(12, 10, '構成比', 8);

    const examNames = Array.from(new Set([
      ...activeExams.map((e) => e.name),
      ...sessions.map((s) => s.examName || s.subjectName).filter(Boolean)
    ])).slice(0, 7);

    for (let i = 0; i < 7; i++) {
      const r = 13 + i;
      if (examNames[i]) {
        dash.setText(r, 7, examNames[i], 9);
      } else {
        dash.setBlank(r, 7, 9);
      }
      dash.setFormula(r, 8, `IF(G${r}="", 0, SUMIFS(STUDY_LOG!$F$5:$F$1000, STUDY_LOG!$C$5:$C$1000, G${r}))`, 11);
      dash.setFormula(r, 9, `H${r}/60`, 12);
      dash.setFormula(r, 10, `IF(SUM($H$13:$H$19)>0, H${r}/SUM($H$13:$H$19), 0)`, 13);
    }

    // Right Middle/Bottom Section (Cols G-J, Rows 21-34): By Reference Book
    dash.setRowHeight(21, 25);
    dash.setText(21, 7, '  📖 参考書・教材ごとの勉強時間', 3);
    dash.fillRange(21, 7, 21, 10, 3); dash.merge(21, 7, 21, 10);

    dash.setRowHeight(22, 23);
    dash.setText(22, 7, '参考書・教材名', 8);
    dash.setText(22, 8, '合計(分)', 8);
    dash.setText(22, 9, '合計(時間)', 8);
    dash.setText(22, 10, '構成比', 8);

    const bookNames = Array.from(new Set([
      ...activeBooks.map((b) => b.name),
      ...sessions.map((s) => s.bookName).filter(Boolean)
    ])).slice(0, 12);

    for (let i = 0; i < 12; i++) {
      const r = 23 + i;
      if (bookNames[i]) {
        dash.setText(r, 7, bookNames[i], 9);
      } else {
        dash.setBlank(r, 7, 9);
      }
      dash.setFormula(r, 8, `IF(G${r}="", 0, SUMIFS(STUDY_LOG!$F$5:$F$1000, STUDY_LOG!$D$5:$D$1000, G${r}))`, 11);
      dash.setFormula(r, 9, `H${r}/60`, 12);
      dash.setFormula(r, 10, `IF(SUM($H$23:$H$34)>0, H${r}/SUM($H$23:$H$34), 0)`, 13);
    }

    // Full-Width Bottom Section (Rows 36-43): Monthly Summary (Last 6 Months)
    dash.setRowHeight(35, 12);
    dash.setRowHeight(36, 25);
    dash.setText(36, 2, '  🗓️ 月別勉強時間サマリー（直近6ヶ月）', 3);
    dash.fillRange(36, 2, 36, 10, 3); dash.merge(36, 2, 36, 10);

    dash.setRowHeight(37, 23);
    dash.setText(37, 2, '月初日', 8);
    dash.setText(37, 3, '月末日', 8);
    dash.setText(37, 4, '月間合計(分)', 8);
    dash.setText(37, 5, '月間合計(時間)', 8);
    dash.setText(37, 7, '勉強セット数', 8);
    dash.setText(37, 8, '1日平均(時間)', 8);
    dash.setText(37, 9, '月間ボリュームバー', 8);
    dash.setBlank(37, 10, 8); dash.merge(37, 9, 37, 10);

    for (let m = 0; m < 6; m++) {
      const r = 38 + m;
      const offsetM = -(5 - m);
      dash.setRowHeight(r, 21);
      dash.setFormula(r, 2, `DATE(YEAR(G5), MONTH(G5)+(${offsetM}), 1)`, 10);
      dash.setFormula(r, 3, `EOMONTH(B${r}, 0)`, 10);
      dash.setFormula(r, 4, `SUMIFS(STUDY_LOG!$F$5:$F$1000, STUDY_LOG!$B$5:$B$1000, ">="&B${r}, STUDY_LOG!$B$5:$B$1000, "<="&C${r})`, 11);
      dash.setFormula(r, 5, `D${r}/60`, 12);
      dash.setFormula(r, 7, `COUNTIFS(STUDY_LOG!$B$5:$B$1000, ">="&B${r}, STUDY_LOG!$B$5:$B$1000, "<="&C${r})`, 9);
      dash.setFormula(r, 8, `E${r}/DAY(C${r})`, 12);
      dash.setFormula(r, 9, `REPT("█", MIN(24, ROUND(E${r}/4, 0)))`, 14);
      dash.setBlank(r, 10, 14); dash.merge(r, 9, r, 10);
    }

    // ============ SHEET 2: STUDY_LOG ============
    const log = new SheetBuilder({
      showGridLines: true,
      freezeRow: 4,
      cols: [7, 14, 22, 24, 34, 15, 15, 20, 12]
    });

    log.setRowHeight(1, 32);
    log.setRowHeight(2, 20);
    log.setText(1, 1, '  timer  —  STUDY SESSION LOG（勉強履歴データ）', 1);
    log.fillRange(1, 1, 1, 9, 1); log.merge(1, 1, 1, 9);

    log.setText(2, 1, '  5行目以降に日付・科目名・参考書名・内容・勉強時間(分)を入力または追記すると DASHBOARD シートが自動更新されます。', 2);
    log.fillRange(2, 1, 2, 9, 2); log.merge(2, 1, 2, 9);

    log.setRowHeight(4, 25);
    const headers = ['No.', '日付', '科目名', '参考書・教材名', '取り組んだ範囲・メモ', '勉強時間(分)', '勉強時間(時間)', '使用サイクル', '開始時刻'];
    headers.forEach((h, idx) => log.setText(4, idx + 1, h, 8));

    sessions.forEach((s, idx) => {
      const r = 5 + idx;
      log.setRowHeight(r, 21);
      log.setNumber(r, 1, idx + 1, 9);
      const serial = dateToExcelSerial(s.date);
      if (serial != null) log.setNumber(r, 2, serial, 10);
      else log.setText(r, 2, s.date || '', 9);

      log.setText(r, 3, s.examName || s.subjectName || '', 9);
      log.setText(r, 4, s.bookName || '参考書なし', 9);
      log.setText(r, 5, s.task || '', 9);
      log.setNumber(r, 6, Math.round((s.durationSec || 0) / 60 * 10) / 10, 11);
      log.setFormula(r, 7, `F${r}/60`, 12);
      log.setText(r, 8, s.presetName || 'timer', 9);
      log.setText(r, 9, s.startTime || '', 9);
    });

    const startBlank = 5 + sessions.length;
    for (let i = 0; i < 25; i++) {
      const r = startBlank + i;
      log.setRowHeight(r, 21);
      log.setFormula(r, 1, `IF(B${r}="","",ROW()-4)`, 9);
      log.setBlank(r, 2, 10);
      log.setBlank(r, 3, 9);
      log.setBlank(r, 4, 9);
      log.setBlank(r, 5, 9);
      log.setBlank(r, 6, 11);
      log.setFormula(r, 7, `IF(F${r}="","",F${r}/60)`, 12);
      log.setBlank(r, 8, 9);
      log.setBlank(r, 9, 9);
    }

    const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>`;

    const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

    const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    <sheet name="DASHBOARD" sheetId="1" r:id="rId1"/>
    <sheet name="STUDY_LOG" sheetId="2" r:id="rId2"/>
  </sheets>
  <calcPr fullCalcOnLoad="1"/>
</workbook>`;

    const workbookRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>
  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

    return buildZipBlob([
      { name: '[Content_Types].xml', content: contentTypesXml },
      { name: '_rels/.rels', content: rootRelsXml },
      { name: 'xl/workbook.xml', content: workbookXml },
      { name: 'xl/_rels/workbook.xml.rels', content: workbookRelsXml },
      { name: 'xl/styles.xml', content: buildStylesXml() },
      { name: 'xl/worksheets/sheet1.xml', content: dash.toXml() },
      { name: 'xl/worksheets/sheet2.xml', content: log.toXml() }
    ]);
  }

  function downloadStudyExcel(appState) {
    const blob = generateStudyWorkbookBlob(appState);
    const d = new Date();
    const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const filename = `timer_勉強記録_${today}.xlsx`;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 500);
  }

  global.TimerExcelExporter = {
    generateStudyWorkbookBlob,
    downloadStudyExcel
  };
})(window);
