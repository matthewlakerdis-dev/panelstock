/**
 * PanelStock factory QA colours for a Panel Tracker workbook.
 * Power Automate supplies the project-scoped JSON as a string. This script
 * uses conditional formatting so the workbook's VBA status fills stay intact.
 * Updated 2026-12-03: use classic range-area formatting and explicit API loops.
 */
interface QaRow {
  panelId: string;
  qaApproved: boolean;
  status: string;
  occurrenceCount: number;
}
interface QaFeed {
  schemaVersion: number;
  project: string;
  generatedAt: string;
  revision: string;
  rows: QaRow[];
}
interface Grid {
  row: number;
  column: number;
  texts: string[][];
}
interface Label {
  sheetName: string;
  address: string;
  panelId: string;
  panelRow: number;
}
interface RulePlan {
  sheetName: string;
  address: string;
  anchor: string;
}
interface RuleState {
  sheetName: string;
  address: string;
  formula: string;
  fill: string;
  font: string;
}
interface SyncResult {
  project: string;
  changed: boolean;
  panelCount: number;
  matchedPanelCount: number;
  approvedPanelCount: number;
  unknownFeedPanelCount: number;
  generatedAt: string;
}

const QA_MARKER = 'PanelStock QA colours v1';
const QA_SHEET = '_PS QA Sync';
const QA_NAME_PREFIX = '_PS_QA_';
const QA_APPROVED = QA_NAME_PREFIX + 'Approved';
const QA_PANEL_IDS = QA_NAME_PREFIX + 'PanelIDs';
const QA_BLOCKED = QA_NAME_PREFIX + 'Blocked';
const QA_FILL = '#FFC000'; // Matches B4 in the elevation sheets' orange legend.
const QA_FONT = '#000000';

function normalized(value: string): string {
  return String(value).replace(/\u00a0/g, ' ').trim().replace(/\s+/g, ' ').toUpperCase();
}
function requireValue(condition: boolean, message: string): asserts condition {
  if (!condition) throw new Error(message);
}
function readGrid(sheet: ExcelScript.Worksheet): Grid {
  const range = sheet.getUsedRange(true);
  requireValue(!!range, 'A required tracker sheet is empty: ' + sheet.getName());
  return { row: range.getRowIndex(), column: range.getColumnIndex(), texts: range.getTexts() };
}
function at(grid: Grid, row: number, column: number): string {
  return grid.texts[row - grid.row]?.[column - grid.column] || '';
}
function cellPosition(address: string): { row: number; column: number } {
  const match = /^([A-Z]{1,3})([1-9][0-9]{0,6})$/.exec(address);
  requireValue(!!match, 'PANEL MAP contains an invalid label cell.');
  let column = 0;
  for (let index = 0; index < match[1].length; index++) column = column * 26 + match[1].charCodeAt(index) - 64;
  const row = Number(match[2]);
  requireValue(column <= 16384 && row <= 1048576, 'PANEL MAP label cell is outside the worksheet.');
  return { row: row - 1, column: column - 1 };
}
function textValue(value: string): string {
  // setValues must never turn an identifier into an Excel formula.
  return /^[=+\-@'\t\r]/.test(value) ? "'" + value : value;
}
function quotedSheet(name: string): string {
  return "'" + name.replace(/'/g, "''") + "'";
}
function signature(value: string): string {
  let result = 2166136261;
  for (let index = 0; index < value.length; index++) result = Math.imul(result ^ value.charCodeAt(index), 16777619);
  return (result >>> 0).toString(16);
}
function isOwnedFormat(format: ExcelScript.ConditionalFormat): boolean {
  return format.getType() === ExcelScript.ConditionalFormatType.custom &&
    format.getCustom().getRule().getFormula().includes('N("' + QA_MARKER + '")');
}
function formula(anchor: string): string {
  const id = 'UPPER(TRIM(SUBSTITUTE(' + anchor + '&"",CHAR(160)," ")))';
  return '=AND(N("' + QA_MARKER + '")=0,LEN(' + id + ')>0,COUNTIF(' + QA_APPROVED + ',' + id + ')>0,' +
    'COUNTIFS(' + QA_PANEL_IDS + ',' + id + ',' + QA_BLOCKED + ',1)=0)';
}
function canonicalAddresses(addresses: string): string {
  const local = addresses.replace(/(?:'(?:[^']|'')*'|[^!,]+)!/g, '').replace(/\$/g, '').toUpperCase();
  const cells: string[] = [];
  for (const area of local.split(',')) {
    const bounds = area.split(':');
    const first = cellPosition(bounds[0]), last = cellPosition(bounds[1] || bounds[0]);
    if ((last.row - first.row + 1) * (last.column - first.column + 1) + cells.length > 100000) return 'oversized';
    for (let row = first.row; row <= last.row; row++) for (let column = first.column; column <= last.column; column++) cells.push(row + ':' + column);
  }
  return cells.sort().join(',');
}
function setName(workbook: ExcelScript.Workbook, name: string, range: ExcelScript.Range): void {
  for (const existing of workbook.getNames()) {
    if (existing.getName() === name) { existing.delete();break; }
  }
  workbook.addNamedItem(name, range, QA_MARKER);
}

function main(workbook: ExcelScript.Workbook, qaJson: string, expectedProject: string): SyncResult {
  requireValue(typeof expectedProject === 'string' && normalized(expectedProject).length > 0, 'Choose the PanelStock project before running the sync.');
  let feed: QaFeed;
  try { feed = JSON.parse(qaJson) as QaFeed; }
  catch { throw new Error('The QA feed is not valid JSON. The workbook has not been changed.'); }
  requireValue(!!feed && feed.schemaVersion === 1 && typeof feed.project === 'string' &&
    normalized(feed.project) === normalized(expectedProject) && typeof feed.revision === 'string' &&
    /^[a-f0-9]{64}$/.test(feed.revision) && Array.isArray(feed.rows), 'The QA feed does not match this project.');
  const generated = Date.parse(feed.generatedAt);
  requireValue(Number.isFinite(generated) && generated >= Date.now() - 15 * 60 * 1000 && generated <= Date.now() + 5 * 60 * 1000,
    'The QA feed is out of date. Fetch a fresh feed before updating the workbook.');
  const feedById = new Map<string, QaRow>();
  for (const item of feed.rows) {
    requireValue(!!item && typeof item.panelId === 'string' && !!normalized(item.panelId) &&
      typeof item.qaApproved === 'boolean' && typeof item.status === 'string' &&
      Number.isInteger(item.occurrenceCount) && item.occurrenceCount > 0, 'The QA feed contains an invalid panel row.');
    const id = normalized(item.panelId);
    requireValue(!feedById.has(id), 'The QA feed contains duplicate panel IDs.');
    feedById.set(id, item);
  }

  const panelsSheet = workbook.getWorksheet('PANELS');
  const mapSheet = workbook.getWorksheet('PANEL MAP');
  requireValue(!!panelsSheet && !!mapSheet, 'This workbook needs the PANELS and PANEL MAP tracker sheets.');
  const panelsSheetName = panelsSheet.getName();
  const panelsReference = quotedSheet(panelsSheetName);
  // Office API reads can synchronize with Excel. Cache names once, and keep
  // the per-panel mapping and formula loops entirely in plain local data.
  const worksheetNames = new Map<string, string>();
  for (const sheet of workbook.getWorksheets()) {
    const name = sheet.getName();
    worksheetNames.set(name.toUpperCase(), name);
  }
  const panels = readGrid(panelsSheet), mapping = readGrid(mapSheet);
  requireValue(normalized(at(panels, 2, 0)) === 'ID' && normalized(at(panels, 2, 11)) === 'ON TRUCK' &&
    normalized(at(panels, 2, 12)) === 'INSTALLED' && normalized(at(panels, 2, 13)) === 'FAILED QA',
    'The PANELS layout has changed. Review the tracker mapping before syncing.');
  const expectedHeaders = ['SHEET', 'PANEL ID', 'LABEL CELL', 'PANELS ROW'];
  requireValue(expectedHeaders.every((value, index) => normalized(at(mapping, 0, index)) === value), 'PANEL MAP headers do not match the tracker layout.');

  const panelRows: { id: string; row: number }[] = [];
  const panelIds = new Set<string>();
  for (let row = 3; row < panels.row + panels.texts.length; row++) {
    const id = normalized(at(panels, row, 0));
    if (id) { panelRows.push({ id, row: row + 1 }); panelIds.add(id); }
  }
  requireValue(panelRows.length > 0, 'The workbook has no panel IDs to synchronise.');
  const grids = new Map<string, Grid>(), labels: Label[] = [], usedLabels = new Map<string, string>();
  for (let row = 1; row < mapping.row + mapping.texts.length; row++) {
    const sheetName = at(mapping, row, 0), id = normalized(at(mapping, row, 1));
    const address = at(mapping, row, 2).replace(/\$/g, '').toUpperCase().trim(), panelRow = Number(at(mapping, row, 3));
    if (!sheetName && !id && !address && !panelRow) continue;
    requireValue(!!sheetName && !!id && Number.isInteger(panelRow) && panelRow >= 4 && normalized(at(panels, panelRow - 1, 0)) === id,
      'PANEL MAP has a panel ID or row that does not match PANELS.');
    const actualSheetName = worksheetNames.get(sheetName.toUpperCase());
    requireValue(!!actualSheetName, 'PANEL MAP names an unavailable elevation sheet.');
    requireValue(!['PANELS', 'PANEL MAP', QA_SHEET].includes(actualSheetName), 'PANEL MAP names an unavailable elevation sheet.');
    const position = cellPosition(address);
    if (!grids.has(actualSheetName)) {
      const sheet = workbook.getWorksheet(actualSheetName);
      grids.set(actualSheetName, readGrid(sheet));
    }
    requireValue(normalized(at(grids.get(actualSheetName), position.row, position.column)) === id,
      'PANEL MAP label ' + sheetName + '!' + address + ' does not match its panel ID.');
    const key = actualSheetName + '!' + address, previous = usedLabels.get(key);
    requireValue(!previous || previous === id, 'PANEL MAP assigns two panel IDs to one label.');
    if (!previous) { usedLabels.set(key, id); labels.push({ sheetName: actualSheetName, address, panelId: id, panelRow }); }
  }
  requireValue(labels.length > 0, 'PANEL MAP has no mapped elevation labels.');
  // Office Scripts may compile to ES5 without downlevel iterator support.
  // Materialize Set/Map iterators explicitly instead of spreading them.
  const matchedIds = Array.from(panelIds).filter(id => feedById.has(id));
  requireValue(feed.rows.length === 0 || matchedIds.length > 0, 'No QA panel IDs match this workbook. Check the selected project and file.');
  const approvedIds = matchedIds.filter(id => feedById.get(id).qaApproved).sort();
  const mapSignature = signature(JSON.stringify({ panelRows, labels: labels.map(label => [label.sheetName, label.address, label.panelId, label.panelRow]) }));

  let qaSheet = workbook.getWorksheet(QA_SHEET);
  const previousMetadata: string[] = [];
  if (qaSheet) {
    const metadataRows = qaSheet.getRange('A1:A5').getTexts();
    for (const row of metadataRows) previousMetadata.push(row[0]);
  }
  if (qaSheet) {
    const populated = qaSheet.getUsedRange(true);
    requireValue(previousMetadata[0] === QA_MARKER || !populated, 'The reserved QA sync sheet contains other workbook data.');
    requireValue(!previousMetadata[1] || normalized(previousMetadata[1]) === normalized(expectedProject), 'This workbook is already linked to a different PanelStock project.');
    const previousDate = Date.parse(previousMetadata[3]);
    requireValue(!Number.isFinite(previousDate) || generated >= previousDate, 'An older QA snapshot cannot replace the workbook’s current QA colours.');
  }
  // Do not put Office API calls in array callbacks: some Microsoft runtimes
  // rewrite these to filterAsync/findAsync/someAsync helpers that are absent.
  let approvedNamePresent = false, panelIdsNamePresent = false, blockedNamePresent = false;
  for (const item of workbook.getNames()) {
    const name = item.getName();
    if (!name.startsWith(QA_NAME_PREFIX)) continue;
    requireValue([QA_APPROVED, QA_PANEL_IDS, QA_BLOCKED].includes(name) && item.getComment() === QA_MARKER,
      'A reserved QA named range is already used by this workbook.');
    if (name === QA_APPROVED) approvedNamePresent = true;
    if (name === QA_PANEL_IDS) panelIdsNamePresent = true;
    if (name === QA_BLOCKED) blockedNamePresent = true;
  }
  const namesPresent = approvedNamePresent && panelIdsNamePresent && blockedNamePresent;

  const plans: RulePlan[] = [];
  const lastPanelRow = panelRows.reduce((last, item) => Math.max(last, item.row), 4);
  plans.push({ sheetName: panelsSheetName, address: 'A4:A' + lastPanelRow, anchor: 'A4' });
  // Keep planning data plain. Office Scripts cannot alias Excel API objects
  // through custom object properties; resolve each worksheet at the API call.
  for (const name of Array.from(grids.keys())) {
    const addresses = labels.filter(label => label.sheetName === name).map(label => label.address);
    addresses.sort((left, right) => { const a = cellPosition(left), b = cellPosition(right); return a.row - b.row || a.column - b.column; });
    let chunk: string[] = [], size = 0;
    for (const address of addresses) {
      if (size + address.length + 1 > 7000 && chunk.length) {
        plans.push({ sheetName: name, address: chunk.join(','), anchor: chunk[0] });chunk = [];size = 0;
      }
      chunk.push(address);size += address.length + 1;
    }
    if (chunk.length) plans.push({ sheetName: name, address: chunk.join(','), anchor: chunk[0] });
  }
  const formats: RuleState[] = [];
  for (const sheet of workbook.getWorksheets()) {
    const range = sheet.getUsedRange();
    if (!range) continue;
    for (const format of range.getConditionalFormats()) {
      if (!isOwnedFormat(format)) continue;
      formats.push({ sheetName: sheet.getName(), address: format.getRanges().getAddress(),
        formula: format.getCustom().getRule().getFormula(), fill: format.getCustom().getFormat().getFill().getColor(),
        font: format.getCustom().getFormat().getFont().getColor() });
    }
  }
  const rulesPresent = formats.length === plans.length && plans.every(plan => formats.some(entry => entry.sheetName === plan.sheetName &&
    entry.formula === formula(plan.anchor) && canonicalAddresses(entry.address) === canonicalAddresses(plan.address) &&
    [QA_FILL, QA_FILL.slice(1)].includes(String(entry.fill).trim().toUpperCase()) &&
    [QA_FONT, QA_FONT.slice(1), 'BLACK'].includes(String(entry.font).trim().toUpperCase())));
  const result: SyncResult = { project: expectedProject, changed: false, panelCount: panelIds.size,
    matchedPanelCount: matchedIds.length, approvedPanelCount: approvedIds.length,
    unknownFeedPanelCount: feedById.size - matchedIds.length, generatedAt: feed.generatedAt };
  if (previousMetadata[2] === feed.revision && previousMetadata[4] === mapSignature && namesPresent && rulesPresent) return result;

  // Everything above is a read-only validation pass. Clear only the owned QA
  // data first, so a stopped run cannot retain approvals from an older feed.
  if (!qaSheet) qaSheet = workbook.addWorksheet(QA_SHEET);
  const oldRows = qaSheet.getUsedRange()?.getRowCount() || 0;
  if (oldRows >= 7) qaSheet.getRange('A7:I' + oldRows).clear(ExcelScript.ClearApplyTo.contents);
  qaSheet.getRange('A1:A5').setValues([[QA_MARKER], [textValue(expectedProject)], [''], [''], ['']]);
  qaSheet.getRange('A6:F6').setValues([['Panel ID', 'QA status', 'Occurrences', 'QA approved', 'In this workbook', 'Approved panel IDs']]);
  const stateRows: (string | number | boolean)[][] = feed.rows.map(item => [textValue(normalized(item.panelId)), textValue(item.status), item.occurrenceCount, item.qaApproved, panelIds.has(normalized(item.panelId))]);
  if (stateRows.length) {
    const range = qaSheet.getRange('A7:E' + (stateRows.length + 6));range.setNumberFormat('@');range.setValues(stateRows);
  }
  qaSheet.getRange('H6:I6').setValues([['Normalised workbook panel ID', 'Site status takes priority']]);
  const helperRows = panelRows.map(item => [
    '=UPPER(TRIM(SUBSTITUTE(' + panelsReference + '!A' + item.row + '&"",CHAR(160)," ")))',
    '=--OR(' + panelsReference + '!L' + item.row + '<>"",' + panelsReference + '!M' + item.row + '<>"",' + panelsReference + '!N' + item.row + '<>"")'
  ]);
  qaSheet.getRange('H7:I' + (helperRows.length + 6)).setFormulas(helperRows);
  setName(workbook, QA_APPROVED, qaSheet.getRange('F7:F' + Math.max(7, approvedIds.length + 6)));
  setName(workbook, QA_PANEL_IDS, qaSheet.getRange('H7:H' + (helperRows.length + 6)));
  setName(workbook, QA_BLOCKED, qaSheet.getRange('I7:I' + (helperRows.length + 6)));
  for (const sheet of workbook.getWorksheets()) {
    const range = sheet.getUsedRange();
    if (!range) continue;
    for (const format of range.getConditionalFormats()) {
      if (isOwnedFormat(format)) format.delete();
    }
  }
  for (const plan of plans) {
    const targetSheet = workbook.getWorksheet(plan.sheetName);
    // Create the rule on its exact areas directly. Older Excel runtimes do
    // not expose the newer ConditionalFormat.setRanges method.
    const format = targetSheet.getRanges(plan.address).addConditionalFormat(ExcelScript.ConditionalFormatType.custom);
    format.getCustom().getRule().setFormula(formula(plan.anchor));
    format.getCustom().getFormat().getFill().setColor(QA_FILL);
    format.getCustom().getFormat().getFont().setColor(QA_FONT);
    format.setStopIfTrue(true);
  }
  if (approvedIds.length) {
    const range = qaSheet.getRange('F7:F' + (approvedIds.length + 6));range.setNumberFormat('@');range.setValues(approvedIds.map(id => [textValue(id)]));
  }
  qaSheet.getRange('A3:A5').setValues([[feed.revision], [feed.generatedAt], [mapSignature]]);
  qaSheet.setVisibility(ExcelScript.SheetVisibility.veryHidden);
  qaSheet.getRange('H7:I' + (helperRows.length + 6)).calculate();
  result.changed = true;
  return result;
}
