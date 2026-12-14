import type { WorkBook } from "xlsx";
import type { QuestionItem } from "./supabase";
import { questionError } from "./quiz-validation.ts";

function cell(value: unknown) {
  return typeof value === "string" || typeof value === "number" ? String(value).trim() : "";
}

function questionFromCells(
  prompt: unknown, optionCells: unknown[], answerCell: unknown, explanation: unknown, label: string
): QuestionItem {
  const slots = optionCells.map(cell);
  const answer = cell(answerCell);
  const letter = /^[A-F]$/i.test(answer) ? answer.toUpperCase().charCodeAt(0) - 65 : -1;
  const options = slots.filter(Boolean);
  const correctAnswer = letter >= 0 && slots[letter] ? slots[letter] : answer;
  const question = { question: cell(prompt), options, correctAnswer, explanation: cell(explanation) || undefined };
  const error = questionError(question);
  if (error) throw new Error(`${label}. ${error}`);
  return question;
}

function parseJson(text: string) {
  const parsed = JSON.parse(text.replace(/^\uFEFF/, ""));
  const list: unknown = Array.isArray(parsed) ? parsed : parsed?.questions;
  if (!Array.isArray(list)) throw new Error("Use a JSON array of questions or an object with a questions array.");
  return list.map((item, index) => {
    const label = `Question ${index + 1}`;
    if (!item || typeof item !== "object") throw new Error(`${label}. Expected a question object.`);
    const options = Array.isArray(item.options)
      ? item.options
      : Array.from("ABCDEF", (letter) => item[`option${letter}`]);
    return questionFromCells(item.question, options, item.correctAnswer ?? item.answer,
      item.explanation ?? item.note ?? item.notes, label);
  });
}

function parseSheet(workbook: WorkBook, xlsx: typeof import("xlsx")) {
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  if (!sheet) throw new Error("The workbook has no sheets.");
  const rows = xlsx.utils.sheet_to_json<unknown[]>(sheet, { header: 1, raw: false });
  const headerIndex = rows.findIndex((row) => row.some((value) => cell(value)));
  if (headerIndex < 0) return [];
  const header = rows[headerIndex].map((value) => cell(value).toLowerCase().replace(/[\s_-]/g, ""));
  if (!["question", "prompt", "questiontext"].includes(header[0])) {
    throw new Error("The first spreadsheet column must be labeled Question.");
  }
  const answerIndex = header.findIndex((value) => ["correctanswer", "answer", "answerkey", "correct"].includes(value));
  const separateOptions = answerIndex > 2;
  if (answerIndex < 2) throw new Error("Include a Correct Answer column after the options.");
  return rows.slice(headerIndex + 1).flatMap((row, index) => {
    if (!row.some((value) => cell(value))) return [];
    const options = separateOptions ? row.slice(1, answerIndex) : cell(row[1]).split("|");
    return [questionFromCells(row[0], options, row[answerIndex], row[answerIndex + 1], `Row ${headerIndex + index + 2}`)];
  });
}

export async function importQuestions(file: File): Promise<QuestionItem[]> {
  if (file.size > 2 * 1024 * 1024) throw new Error("Choose a question file under 2 MB.");
  const extension = file.name.toLowerCase().split(".").pop();
  let questions: QuestionItem[];
  if (extension === "json") {
    questions = parseJson(await file.text());
  } else if (extension === "csv" || extension === "xls" || extension === "xlsx") {
    const xlsx = await import("xlsx");
    const workbook = extension === "csv"
      ? xlsx.read(await file.text(), { type: "string", raw: true, sheets: 0 })
      : xlsx.read(await file.arrayBuffer(), { type: "array", sheets: 0 });
    questions = parseSheet(workbook, xlsx);
  } else {
    throw new Error("Choose a JSON, CSV, XLS, or XLSX file.");
  }
  if (!questions.length) throw new Error("The file contains no questions.");
  return questions;
}
