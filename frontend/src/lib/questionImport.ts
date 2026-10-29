import ExcelJS from "exceljs";
import type { Question, QuestionInput, QuestionOption, QuestionTypeDef } from "@/services/placereadyService";
import { CODE_LANGUAGE_IDS, normalizeCodingConfig, normalizeSqlConfig, toLanguageId } from "@/lib/codeQuestion";

export const QUESTION_HEADERS = ["Question", "Question Type", "Difficulty", "Marks", "Options", "Correct", "Reference / Extra", "Language", "Skills", "Mandatory"];

/** A skill-master entry, for resolving the Skills column by name. */
export type SkillRef = { id: string; name: string; is_active: boolean };
const DIFFICULTIES = ["easy", "medium", "hard", "open"];

/** One filled example row per family so the user sees exactly how each type is authored. */
const EXAMPLE_ROWS: (string | number)[][] = [
  ["What is the time complexity of binary search?", "single_choice", "medium", 1, "O(n)|O(log n)|O(n log n)|O(1)", "B", "", ""],
  ["Which of these are prime numbers?", "multiple_choice", "easy", 1, "2|3|4|9", "A|B", "", ""],
  ["A prime number is divisible only by 1 and itself.", "true_false", "easy", 1, "", "True", "", ""],
  ["The keyword to declare a constant in JavaScript is ____.", "fill_blank", "easy", 1, "", "const", "", ""],
  ["If a train travels 60 km in 45 minutes, its speed in km/h is:", "numerical", "medium", 2, "", "80", "", ""],
  ["Explain the CAP theorem with an example.", "long_answer", "hard", 5, "", "", "Mentions Consistency, Availability, Partition tolerance; only two can be guaranteed.", ""],
  ["Match each language to its paradigm.", "match", "medium", 2, "Haskell=Functional|Java=Object-Oriented|Prolog=Logic", "", "", ""],
  ["Arrange the SDLC phases in order.", "ordering", "medium", 2, "Requirements|Design|Implementation|Testing|Deployment", "", "", ""],
  ["Read N and then N integers; print their sum.", "coding", "medium", 5, "", "3\\n1 2 3 => 6|[hidden]4\\n10 20 30 40 => 100", "# read from stdin, print to stdout", "python|cpp|java"],
  ["Count the employees in each department (dept, count), ordered by dept.", "sql", "medium", 3, "CREATE TABLE emp(id INT, name TEXT, dept TEXT); INSERT INTO emp VALUES (1,'Asha','HR'),(2,'Ravi','IT'),(3,'Meera','HR');", "", "SELECT dept, COUNT(*) FROM emp GROUP BY dept ORDER BY dept;", ""],
  ["What is the author's main argument?", "passage", "medium", 2, "Climate policy|Economic growth|Social reform|New technology", "A", "The passage argues that climate policy must be weighed against short-term economic growth...", ""],
  ["I enjoy working as part of a team.", "likert", "open", 1, "", "5", "Strongly disagree|Strongly agree", ""],
  ["Introduce yourself in 60 seconds.", "audio_response", "open", 5, "", "", "1 min", ""],
];

/** Guide sheet rows: a per-type table + a couple of general notes. */
const GUIDE_INTRO: string[][] = [
  ["PlaceReady — Question Import Guide"],
  ["Fill the 'Questions' sheet, one question per row. Delete the example rows before importing (or keep them)."],
  [""],
];

/** Hard rules the importer enforces (shown as a Rules block on the Guide sheet). */
export const GUIDE_RULES: string[] = [
  "• Question and Question Type are required on every row. Fully blank rows are skipped.",
  "• Question Type must be one of the accepted values listed below — use the key (e.g. single_choice) or its display name. Any other value is rejected.",
  "• Difficulty must be exactly one of: easy, medium, hard, open (blank = medium). Any other value is rejected.",
  "• Marks must be a whole number (blank = 1).",
  "• Separate multiple values inside one cell with a vertical bar |  — never commas.",
  "• Correct accepts option letters (A, B, C, …) or 1-based numbers (1, 2, 3, …); mark several with A|C.",
  "• Choice types need 2+ Options and at least one Correct. Short/Fill/Numerical/Integer need an answer in Correct. Match needs Left=Right pairs in Options. Ordering needs 2+ items in Options. Reading-comprehension needs 2+ sub-options in Options.",
  "• True/False expects Correct = True or False; Yes/No expects Yes or No.",
  "• Coding types (coding, debugging, code_completion): Correct holds the test cases as input => expected output, separated by |; prefix hidden tests with [hidden]; write a new line inside a cell as \\n (e.g. 3\\n1 2 3 => 6|[hidden]5\\n1 2 3 4 5 => 15). Language = allowed languages separated by | (python, cpp, c, java, javascript, csharp, go). Reference = starter code. Rows without test cases import but need manual grading.",
  "• sql: Options = the schema SQL (CREATE/INSERT statements, SQLite), Reference = the reference query, Correct = expected output rows (optional — computed from the reference query on import when the code runner is running).",
  "• Skills (optional): skill names from Content → Skills, separated by | (e.g. Probability|Percentages). Unknown or inactive skill names are rejected.",
  "• Mandatory (optional): an order number (1, 2, 3, …) makes the question mandatory — mandatory questions always appear first in tests, in this order. Yes = mandatory, placed last. Blank = not mandatory.",
  "• Rows that break a rule are skipped and reported after upload; the valid rows still import.",
];
export const GUIDE_HEADER = ["Question Type(s)", "Options column", "Correct column", "Reference / Extra column", "Language column"];
export const GUIDE_ROWS: string[][] = [
  ["single_choice, multiple_choice, dropdown, data_interpretation, logical", "The choices, e.g. A|B|C|D", "Correct option letter(s) or number(s): B  or  A|C", "—", "—"],
  ["true_false", "leave blank", "True  or  False", "—", "—"],
  ["yes_no", "leave blank", "Yes  or  No", "—", "—"],
  ["short_answer, fill_blank, numerical, integer", "—", "Accepted answer(s): 42|forty-two", "—", "—"],
  ["long_answer, essay, case_study", "—", "—", "Model answer / rubric (optional)", "—"],
  ["match", "Pairs as Left=Right, e.g. Cat=Animal|Rose=Flower", "—", "—", "—"],
  ["ordering", "Items in the correct order: First|Second|Third", "—", "—", "—"],
  ["coding, debugging, code_completion", "—", "Test cases: input => expected output, separated by |; [hidden] prefix for hidden ones; \\n = new line (e.g. 3\\n1 2 3 => 6|[hidden]4\\n1 2 3 4 => 10)", "Starter code (optional)", "Allowed languages separated by |: python|cpp|c|java|javascript|csharp|go"],
  ["pseudocode", "—", "—", "Model answer / rubric (optional)", "—"],
  ["sql", "Schema SQL: CREATE TABLE …; INSERT … (SQLite)", "Expected output rows (optional — computed from the reference query on import)", "Reference query (the correct SELECT)", "auto = SQL"],
  ["passage", "Sub-question options: A|B|C|D  (the Question cell is the sub-question)", "Correct option letter/number", "The passage text", "—"],
  ["likert", "—", "Scale max: 3, 5, 7 or 10", "Low|High axis labels (optional)", "—"],
  ["file_upload, image_upload", "—", "—", "Instructions for the student (optional)", "—"],
  ["video_response, audio_response", "—", "—", "Recording limit, e.g. 2 min", "—"],
];

/** Group the live catalog's type keys by category (for the accepted-values table). */
function groupTypesByCategory(catalog: QuestionTypeDef[]): [string, string[]][] {
  const map = new Map<string, string[]>();
  for (const t of catalog) {
    const list = map.get(t.category) ?? [];
    list.push(t.key);
    map.set(t.category, list);
  }
  return Array.from(map.entries());
}

/** Column rules for one question type key (from GUIDE_ROWS): [Options, Correct, Reference, Language]. */
export function columnRulesFor(typeKey: string): string[] | null {
  const row = GUIDE_ROWS.find((r) => r[0].split(",").map((k) => k.trim()).includes(typeKey));
  return row ? row.slice(1) : null;
}

/** Add the Guide sheet (rules + accepted type values from the live catalog + per-type column meaning). */
function addGuideSheet(wb: ExcelJS.Workbook, catalog: QuestionTypeDef[]) {
  const guide = wb.addWorksheet("Guide");
  GUIDE_INTRO.forEach((r) => guide.addRow(r));

  // Rules block
  guide.addRow(["Rules"]).font = { bold: true, size: 12 };
  GUIDE_RULES.forEach((r) => guide.addRow([r]));
  guide.addRow([""]);

  // Accepted Question Type values (generated from the live catalog so it can never drift)
  guide.addRow(["Accepted Question Type values"]).font = { bold: true, size: 12 };
  const typesHeader = guide.addRow(["Category", "Accepted type keys (use the key or its display name)"]);
  typesHeader.font = { bold: true };
  for (const [cat, keys] of groupTypesByCategory(catalog)) guide.addRow([cat, keys.join(", ")]);
  guide.addRow(["Difficulty values", DIFFICULTIES.join(", ")]);
  guide.addRow([""]);

  // Per-type column meaning
  const headerRow = guide.addRow(GUIDE_HEADER);
  headerRow.font = { bold: true };
  GUIDE_ROWS.forEach((r) => guide.addRow(r));

  guide.getRow(1).font = { bold: true, size: 14 };
  guide.columns.forEach((col, i) => {
    col.width = i === 0 ? 48 : 62;
  });
}

/** A "Questions" sheet with the import header + column widths. */
function addQuestionsSheet(wb: ExcelJS.Workbook, rows: (string | number)[][]) {
  const ws = wb.addWorksheet("Questions");
  ws.addRow(QUESTION_HEADERS);
  rows.forEach((r) => ws.addRow(r));
  ws.getRow(1).font = { bold: true };
  ws.columns.forEach((col, i) => {
    col.width = i === 0 ? 46 : i === 4 || i === 6 ? 40 : 16;
  });
}

async function saveWorkbook(wb: ExcelJS.Workbook, filename: string) {
  const buf = await wb.xlsx.writeBuffer();
  const blob = new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

/** Download a guided .xlsx template: a Questions sheet (header + example per type) + a Guide sheet
 *  (rules + accepted Question Type values from the live catalog + per-column meaning per type). */
export async function downloadQuestionTemplate(catalog: QuestionTypeDef[] = []) {
  const wb = new ExcelJS.Workbook();
  addQuestionsSheet(wb, EXAMPLE_ROWS);
  addGuideSheet(wb, catalog);
  await saveWorkbook(wb, "question-import-template.xlsx");
}

/** 0-based option index → the import's option token (A..Z, then 1-based numbers). */
function indexToken(i: number): string {
  return i < 26 ? String.fromCharCode(65 + i) : String(i + 1);
}

const asText = (v: unknown) => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "");
/** Multi-line cell values travel as literal \\n (and | inside a value as \\|). */
const escapeCell = (v: string) => v.replace(/\\/g, "\\\\").replace(/\|/g, "\\|").replace(/\r?\n/g, "\\n");
const unescapeCell = (v: string) => v.replace(/\\n/g, "\n").replace(/\\\|/g, "|").replace(/\\\\/g, "\\");
/** Split on | but keep escaped \| inside a value. */
const splitEscapedPipe = (cell: string) => cell.split(/(?<!\\)\|/).map((x) => x.trim()).filter(Boolean);
const asList = (v: unknown) => (Array.isArray(v) ? v.map(asText).filter(Boolean) : []);

/**
 * One bank question → an import-template row. The exact inverse of `parseRows`, so a downloaded bank
 * re-imports to the same questions.
 */
export function questionToRow(
  q: Pick<Question, "text" | "question_type_key" | "difficulty" | "marks" | "options" | "correct" | "reference_answer"> &
    Partial<Pick<Question, "skill_ids" | "mandatory_order">>,
  catalog: QuestionTypeDef[],
  skillNames: Map<string, string> = new Map(),
): (string | number)[] {
  const key = q.question_type_key;
  const fam = familyOf(key, catalog);
  const c = (q.correct && typeof q.correct === "object" ? q.correct : {}) as Record<string, unknown>;
  const opts = Array.isArray(q.options) ? q.options : [];
  const ref = q.reference_answer ?? "";
  const skills = (q.skill_ids ?? []).map((id) => skillNames.get(id)).filter(Boolean).join("|");
  const mandatory = q.mandatory_order ?? "";
  // [Question, Type, Difficulty, Marks, Options, Correct, Reference / Extra, Language, Skills, Mandatory]
  const row = (options: string, correct: string, reference: string, lang = "", text = q.text) =>
    [text, key, q.difficulty, q.marks, options, correct, reference, lang, skills, mandatory];

  if (key === "true_false" || key === "yes_no") {
    return row("", opts.find((o) => o.is_correct)?.text ?? "", "");
  }
  if (fam === "single" || fam === "multi") {
    const correct = opts.map((o, i) => (o.is_correct ? indexToken(i) : "")).filter(Boolean).join("|");
    return row(opts.map((o) => o.text).join("|"), correct, "");
  }
  if (fam === "short") return row("", [asText(c.answer), ...asList(c.alternates)].filter(Boolean).join("|"), "");
  if (fam === "long" || fam === "upload") return row("", "", ref);
  if (fam === "match") {
    const pairs = Array.isArray(c.pairs) ? (c.pairs as { left?: unknown; right?: unknown }[]) : [];
    return row(pairs.map((p) => `${asText(p.left)}=${asText(p.right)}`).join("|"), "", "");
  }
  if (fam === "order") return row(asList(c.items).join("|"), "", "");
  if (fam === "sql") {
    const cfg = normalizeSqlConfig(c);
    return row(cfg.schema_sql, escapeCell(cfg.expected_output ?? ""), cfg.reference_query, "");
  }
  if (fam === "code") {
    const cfg = normalizeCodingConfig(c);
    const hasTests = Array.isArray(c.test_cases) && c.test_cases.length > 0;
    const cases = hasTests ? cfg.test_cases.map((t) => `${t.hidden ? "[hidden]" : ""}${escapeCell(t.input)} => ${escapeCell(t.expected_output)}`).join("|") : "";
    const starter = cfg.starter[cfg.languages[0]] ?? Object.values(cfg.starter)[0] ?? "";
    return row("", cases, starter, cfg.languages.join("|"));
  }
  if (fam === "passage") {
    const sub = asText(c.sub) || q.text;
    return row(asList(c.subOptions).join("|"), indexToken(typeof c.subCorrect === "number" ? c.subCorrect : 0), asText(c.passage), "", sub);
  }
  if (fam === "rating") {
    const labels = [asText(c.lowLabel), asText(c.highLabel)].filter(Boolean).join("|");
    return row("", asText(c.max) || "5", labels);
  }
  if (fam === "record") return row("", "", asText(c.recordLimit) || "2 min");
  return row("", "", ref);
}

/** Download a whole bank as an editable .xlsx in the import format (Questions + Guide sheets). */
export async function downloadQuestionBank(bankName: string, questions: Question[], catalog: QuestionTypeDef[], skills: SkillRef[] = []) {
  const wb = new ExcelJS.Workbook();
  const skillNames = new Map(skills.map((s) => [s.id, s.name]));
  addQuestionsSheet(wb, questions.map((q) => questionToRow(q, catalog, skillNames)));
  addGuideSheet(wb, catalog);
  const safe = bankName.replace(/[\\/:*?"<>|]+/g, " ").trim() || "question-bank";
  await saveWorkbook(wb, `${safe}.xlsx`);
}

export interface ParsedImport {
  questions: QuestionInput[];
  errors: string[];
}

function resolveType(cell: string, catalog: QuestionTypeDef[]): string | null {
  const v = cell.trim().toLowerCase();
  if (!v) return "single_choice";
  const byKey = catalog.find((t) => t.key.toLowerCase() === v);
  if (byKey) return byKey.key;
  const byName = catalog.find((t) => t.name.toLowerCase() === v);
  return byName ? byName.key : null;
}

function familyOf(key: string, catalog: QuestionTypeDef[]): string {
  return catalog.find((c) => c.key === key)?.family ?? "single";
}

/** Parse an uploaded .xlsx or .csv into QuestionInput rows, collecting per-row errors. */
export async function parseQuestionFile(file: File, catalog: QuestionTypeDef[], skills?: SkillRef[]): Promise<ParsedImport> {
  const wb = new ExcelJS.Workbook();
  const buf = await file.arrayBuffer();
  if (file.name.toLowerCase().endsWith(".csv")) {
    // exceljs csv reader needs a stream; parse simply instead.
    const text = new TextDecoder().decode(buf);
    return parseRows(text.split(/\r?\n/).map(splitCsvLine), catalog, skills);
  }
  await wb.xlsx.load(buf);
  const ws = wb.worksheets[0];
  const rows: string[][] = [];
  ws.eachRow((row) => {
    const values = (row.values as unknown[]).slice(1).map((v) => (v == null ? "" : String(v)));
    rows.push(values);
  });
  return parseRows(rows, catalog, skills);
}

function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let inQ = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') {
      if (inQ && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else inQ = !inQ;
    } else if (c === "," && !inQ) {
      out.push(cur);
      cur = "";
    } else cur += c;
  }
  out.push(cur);
  return out;
}

/** Split a pipe-delimited cell into trimmed, non-empty values (commas within a value are preserved). */
function splitPipe(cell: string): string[] {
  return (cell || "")
    .split("|")
    .map((s) => s.trim())
    .filter(Boolean);
}

/** A|B / 1,3 token → 0-based index (letters A–Z or 1-based numbers); null when unparseable. */
function tokenToIndex(tok: string): number | null {
  const t = tok.trim();
  if (!t) return null;
  if (/^[0-9]+$/.test(t)) {
    const n = parseInt(t, 10);
    return n >= 1 ? n - 1 : null;
  }
  const up = t.toUpperCase();
  if (/^[A-Z]$/.test(up)) return up.charCodeAt(0) - 65;
  return null;
}

/** Parse a "Correct" cell into de-duped 0-based option indices within [0, count). */
function correctIndices(cell: string, count: number): number[] {
  const toks = (cell || "").split(/[|,\s]+/).map((s) => s.trim()).filter(Boolean);
  const idxs = toks
    .map(tokenToIndex)
    .filter((n): n is number => n != null && n >= 0 && n < count);
  return Array.from(new Set(idxs));
}

function parseMarks(cell: string): number {
  const n = parseInt((cell || "").trim(), 10);
  return Number.isFinite(n) && n > 0 ? n : 1;
}

/**
 * The Skills + Mandatory cells of a row → question fields, or an error message. Skills resolve by name
 * (case-insensitive) against the active skill master.
 */
function parseTagCells(skillsCell: string, mandatoryCell: string, skills: SkillRef[] | undefined): { fields: Partial<QuestionInput> } | { error: string } {
  const fields: Partial<QuestionInput> = {};
  const names = splitPipe(skillsCell);
  if (names.length) {
    if (!skills) return { error: "the skill list isn't loaded — try again" };
    const byName = new Map(skills.filter((s) => s.is_active).map((s) => [s.name.toLowerCase(), s.id]));
    const unknown = names.filter((n) => !byName.has(n.toLowerCase()));
    if (unknown.length) return { error: `unknown or inactive skill${unknown.length > 1 ? "s" : ""} "${unknown.join('", "')}" (add ${unknown.length > 1 ? "them" : "it"} in Content → Skills)` };
    fields.skill_ids = Array.from(new Set(names.map((n) => byName.get(n.toLowerCase())!)));
  }
  const m = mandatoryCell.trim().toLowerCase();
  if (m) {
    if (["yes", "y", "true"].includes(m)) fields.mandatory = true;
    else if (/^\d+$/.test(m) && +m > 0) {
      fields.mandatory = true;
      fields.mandatory_order = +m;
    } else if (!["no", "n", "false"].includes(m)) return { error: `invalid Mandatory "${mandatoryCell}" (use an order number, Yes, or leave blank)` };
  }
  return { fields };
}

function parseRows(rows: string[][], catalog: QuestionTypeDef[], skills?: SkillRef[]): ParsedImport {
  const errors: string[] = [];
  const questions: QuestionInput[] = [];
  if (rows.length < 2) return { questions, errors: ["File has no data rows."] };

  // Row 0 is the header; data starts at row 1.
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    if (!r || r.every((c) => !String(c).trim())) continue; // skip blanks
    const rowNo = i + 1;
    const [text, qtype, difficulty, marksCell, optionsCell, correctCell, refCell, langCell, skillsCell = "", mandatoryCell = ""] = r.map((x) =>
      String(x ?? "").trim(),
    );

    if (!text) {
      errors.push(`Row ${rowNo}: missing Question text.`);
      continue;
    }
    const key = resolveType(qtype, catalog);
    if (!key) {
      errors.push(`Row ${rowNo}: unknown Question Type "${qtype}".`);
      continue;
    }
    const diff = (difficulty || "medium").toLowerCase();
    if (!DIFFICULTIES.includes(diff)) {
      errors.push(`Row ${rowNo}: invalid Difficulty "${difficulty}" (use easy/medium/hard/open).`);
      continue;
    }
    const marks = parseMarks(marksCell);
    const tags = parseTagCells(skillsCell, mandatoryCell, skills);
    if ("error" in tags) {
      errors.push(`Row ${rowNo}: ${tags.error}.`);
      continue;
    }
    const base = { text, question_type_key: key, difficulty: diff, marks, ...tags.fields };
    const fam = familyOf(key, catalog);
    const optionsList = splitPipe(optionsCell);

    // ----- Fixed True/False & Yes/No -----
    if (key === "true_false" || key === "yes_no") {
      const labels = key === "true_false" ? ["True", "False"] : ["Yes", "No"];
      const raw = correctCell.trim().toLowerCase();
      let idx = labels.findIndex((l) => l.toLowerCase() === raw);
      if (idx < 0) {
        const li = tokenToIndex(raw);
        if (li != null && li < labels.length) idx = li;
      }
      if (idx < 0) {
        errors.push(`Row ${rowNo}: Correct must be ${labels.join(" or ")}.`);
        continue;
      }
      const options: QuestionOption[] = labels.map((t, oi) => ({ text: t, is_correct: oi === idx }));
      questions.push({ ...base, options, correct: null, reference_answer: null });
      continue;
    }

    // ----- Choice (editable options) -----
    if (fam === "single" || fam === "multi") {
      if (optionsList.length < 2) {
        errors.push(`Row ${rowNo}: add at least 2 Options (separate with |).`);
        continue;
      }
      const idxs = correctIndices(correctCell, optionsList.length);
      if (idxs.length === 0) {
        errors.push(`Row ${rowNo}: mark the correct option in Correct (e.g. B or A|C).`);
        continue;
      }
      const options: QuestionOption[] = optionsList.map((t, oi) => ({ text: t, is_correct: idxs.includes(oi) }));
      questions.push({ ...base, options, correct: null, reference_answer: null });
      continue;
    }

    // ----- Short answer key -----
    if (fam === "short") {
      const answers = splitPipe(correctCell);
      if (answers.length === 0) {
        errors.push(`Row ${rowNo}: enter the accepted answer in Correct.`);
        continue;
      }
      const [answer, ...alternates] = answers;
      questions.push({
        ...base,
        options: [],
        reference_answer: null,
        correct: { answer, ...(alternates.length ? { alternates } : {}) },
      });
      continue;
    }

    // ----- Long / descriptive -----
    if (fam === "long") {
      questions.push({ ...base, options: [], correct: null, reference_answer: refCell || null });
      continue;
    }

    // ----- Match (Left=Right pairs in Options) -----
    if (fam === "match") {
      const pairs = optionsList
        .map((p) => {
          const eq = p.indexOf("=");
          return eq < 0 ? null : { left: p.slice(0, eq).trim(), right: p.slice(eq + 1).trim() };
        })
        .filter((p): p is { left: string; right: string } => !!p && !!p.left && !!p.right);
      if (pairs.length < 1) {
        errors.push(`Row ${rowNo}: add match pairs in Options as Left=Right (e.g. Cat=Animal|Rose=Flower).`);
        continue;
      }
      questions.push({ ...base, options: [], reference_answer: null, correct: { pairs } });
      continue;
    }

    // ----- Ordering (items in correct order in Options) -----
    if (fam === "order") {
      if (optionsList.length < 2) {
        errors.push(`Row ${rowNo}: add at least 2 items in Options, in the correct order.`);
        continue;
      }
      questions.push({ ...base, options: [], reference_answer: null, correct: { items: optionsList } });
      continue;
    }

    // ----- SQL (Options = schema, Reference = reference query, Correct = expected output) -----
    if (fam === "sql") {
      const schema = optionsCell.trim();
      if (!schema) {
        // Legacy row (no schema): keep the old shape — the question needs manual grading until edited.
        questions.push({ ...base, options: [], reference_answer: null, correct: { lang: "SQL", starter: refCell, tests: 0 } });
        continue;
      }
      const expected = unescapeCell(correctCell.trim());
      if (!refCell.trim() && !expected) {
        errors.push(`Row ${rowNo}: sql needs a reference query in Reference / Extra or the expected output in Correct.`);
        continue;
      }
      questions.push({
        ...base,
        options: [],
        reference_answer: null,
        correct: { schema_sql: unescapeCell(schema), reference_query: refCell.trim() || null, expected_output: expected || null, show_expected: false, order_insensitive: true },
      });
      continue;
    }

    // ----- Coding (Correct = test cases, Language = allowed languages, Reference = starter) -----
    if (fam === "code") {
      const langs = splitPipe(langCell).map(toLanguageId).filter((l): l is string => !!l && CODE_LANGUAGE_IDS.includes(l));
      const languages = Array.from(new Set(langs));
      const cases = splitEscapedPipe(correctCell).map((raw) => {
        const hidden = /^\[hidden\]/i.test(raw);
        const body = raw.replace(/^\[hidden\]\s*/i, "");
        const at = body.indexOf("=>");
        const input = at >= 0 ? body.slice(0, at).trim() : "";
        const expected = at >= 0 ? body.slice(at + 2).trim() : body.trim();
        return { input: unescapeCell(input), expected_output: unescapeCell(expected), hidden, marks_weight: 1 };
      }).filter((t) => t.expected_output !== "");
      const starter = unescapeCell(refCell);
      if (!cases.length || !languages.length) {
        // No runnable config → legacy shape (saves fine; graded by faculty until test cases are added).
        questions.push({ ...base, options: [], reference_answer: null, correct: { lang: langCell || "Python", starter, tests: 0 } });
        continue;
      }
      questions.push({
        ...base,
        options: [],
        reference_answer: null,
        correct: { languages, starter: starter ? { [languages[0]]: starter } : {}, test_cases: cases, time_limit_sec: 2, memory_mb: 256 },
      });
      continue;
    }

    // ----- Reading comprehension (Question = sub-question, Reference = passage) -----
    if (fam === "passage") {
      if (optionsList.length < 2) {
        errors.push(`Row ${rowNo}: add at least 2 sub-question options in Options.`);
        continue;
      }
      const idxs = correctIndices(correctCell, optionsList.length);
      questions.push({
        ...base,
        options: [],
        reference_answer: null,
        correct: { passage: refCell, sub: text, subOptions: optionsList, subCorrect: idxs.length ? idxs[0] : 0 },
      });
      continue;
    }

    // ----- Rating / Likert -----
    if (fam === "rating") {
      const parsedMax = parseInt(correctCell, 10);
      const max = Number.isFinite(parsedMax) && parsedMax > 0 ? parsedMax : 5;
      const [lowLabel, highLabel] = splitPipe(refCell);
      questions.push({
        ...base,
        options: [],
        reference_answer: null,
        correct: { max, ...(lowLabel ? { lowLabel } : {}), ...(highLabel ? { highLabel } : {}) },
      });
      continue;
    }

    // ----- Upload -----
    if (fam === "upload") {
      const uploadKind = key === "image_upload" ? "image" : "file";
      questions.push({ ...base, options: [], correct: { uploadKind }, reference_answer: refCell || null });
      continue;
    }

    // ----- Record (audio / video) -----
    if (fam === "record") {
      questions.push({ ...base, options: [], reference_answer: null, correct: { recordLimit: refCell || "2 min" } });
      continue;
    }

    // Fallback: store any reference text, no answer key.
    questions.push({ ...base, options: [], correct: null, reference_answer: refCell || null });
  }
  return { questions, errors };
}
