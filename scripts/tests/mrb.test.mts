import { PDFDocument, StandardFonts, degrees } from "pdf-lib";
import { unzipSync, zipSync } from "fflate";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { buildMrb, type MrbRecord } from "../../src/lib/mrbBuilder";
import { check, ok, section } from "./harness";

async function fakePdf(title: string, pages: number, rotate = 0) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= pages; i += 1) {
    const page = doc.addPage([595, 842]);
    page.drawText(`${title} - page ${i} of ${pages}`, { x: 60, y: 760, size: 18, font });
    if (rotate) page.setRotation(degrees(rotate));
  }
  return new Uint8Array(await doc.save());
}
const PNG = Uint8Array.from(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mP8z8BQz0AEYBxVSF+FABJADveWkH6oAAAAAElFTkSuQmCC", "base64"));

const inner = zipSync({ "GEN-3/cert-3.pdf": await fakePdf("GEN-3 certificate", 2), "GEN-3/notes.txt": new TextEncoder().encode("hello") });
const zipBytes = zipSync({ "GEN-2/cert-2a.pdf": await fakePdf("GEN-2 certificate A", 3), "GEN-2/calibration log.xlsx": new TextEncoder().encode("fake xlsx"), "inner.zip": inner, "__MACOSX/junk": new Uint8Array([1]) });
const files: Record<string, Uint8Array> = {
  "a/pressure.pdf": await fakePdf("Pressure test certificate", 3), "z/certs.zip": zipBytes, "b/load.pdf": await fakePdf("Load test report", 5),
  "b/rotated.pdf": await fakePdf("Rotated scan", 2, 90), "b/shared.pdf": await fakePdf("Shared mill certificates", 4), "c/photo.png": PNG, "d/broken.pdf": new Uint8Array([1, 2, 3]),
};
const pt = (id: string, sec: string, act: string, type: string, noi: string) => ({ id, section_number: sec, activity_description: act, intervention_type: type, noi_number: noi });
let counter = 0;
const file = (name: string, path: string, tag?: string) => { counter += 1; return { id: `f${counter}`, file_name: name, file_path: path, file_size: 1000, uploaded_at: `2026-12-0${counter}T10:00:00Z`, noi_numbers: tag || null }; };
const records: MrbRecord[] = [
  { id: "r1", noi_number: "046", noi_description: null, notes: "Witnessed on site.", uploaded_by_name: "J Beaton", created_at: "2026-12-01T09:00:00Z", point_snapshots: [pt("p1", "3.26", "Pressure test", "H", "046")],
    inspection_record_files: [file("Pressure test certificate.pdf", "a/pressure.pdf"), file("De Ruyter Certificates.zip", "z/certs.zip"), file("Lost file.pdf", "nowhere.pdf")] },
  { id: "r2", noi_number: "047, 048", noi_description: null, notes: null, uploaded_by_name: "J Beaton", created_at: "2026-12-02T09:00:00Z",
    point_snapshots: [pt("p2", "3.25", "Load test", "H", "047"), pt("p3", "3.27", "Visual check", "W", "048")],
    inspection_record_files: [file("Load test report.pdf", "b/load.pdf", "047"), file("Rotated scan.pdf", "b/rotated.pdf", "047"), file("Shared mill certificates.pdf", "b/shared.pdf"), file("Method statement.docx", "missing.docx", "048")] },
  { id: "r3", noi_number: "055", noi_description: null, notes: null, uploaded_by_name: "L Harvey", created_at: "2026-12-03T09:00:00Z", point_snapshots: [1, 2, 3, 4, 5].map((k) => pt(`q${k}`, `1.${5 + k}`, `Surface inspection ${k}`, "W", "055")),
    inspection_record_files: [file("Surface photo.png", "c/photo.png"), file("Broken file.pdf", "d/broken.pdf")] },
  { id: "r4", noi_number: "060", noi_description: null, notes: null, uploaded_by_name: "L Harvey", created_at: "2026-12-03T09:00:00Z", point_snapshots: [pt("z1", "4.1", "Final check", "H", "060")], inspection_record_files: [] },
];
const context = new Map([["p1", { itp: "ITP-1 Steel", supplier: "Stalkon" }], ["p2", { itp: "ITP-1 Steel", supplier: "Stalkon" }], ["q1", { itp: "ITP-2 Pods", supplier: "SMD" }]]);
const loadFile = async (path: string) => { const f = files[path]; if (!f) throw new Error("missing"); return f; };
const base = { projectLabel: "Wadden Sea Project", records, context, issuedBy: "Jordan Beaton", loadFile };

async function readPages(bytes: Uint8Array) {
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(bytes), useSystemFonts: true, verbosity: 0 }).promise;
  const pages: string[] = [];
  for (let i = 1; i <= pdf.numPages; i += 1) pages.push((await (await pdf.getPage(i)).getTextContent()).items.map((x) => ("str" in x ? x.str : "")).join(" "));
  return { pdf, pages };
}

section("MRB: everything included");
const all = await buildMrb(base);
const { pdf, pages } = await readPages(all.bytes);
check("page count in the result matches the PDF", pages.length, all.pages);
check("every page carries its true MRB page number", pages.map((t, i) => t.includes(`MRB page ${i + 1} of ${pages.length}`)).every(Boolean), true);
check("NOIs: 046, 047, 048, 055 (060 has no files)", [all.nois, all.empty], [4, ["NOI-060"]]);
check("PDFs and images became pages (3 + 3 + 1)", all.documents, 7);
check("ZIP contents were filed (the ZIP itself is not a document)", all.fromZips, 4);
check("Word, Excel, text and a corrupt PDF were attached, not dropped", all.attached, 3);
check("only files that could not be fetched are reported missing", all.missing, ["NOI-046: Lost file.pdf", "NOI-048: Method statement.docx"]);
const attachments = Object.keys((await pdf.getAttachments()) || {}).sort();
check("the files are embedded in the PDF as attachments", attachments, ["046.1 De Ruyter Certificates.zip - GEN-2-calibration log.xlsx", "046.2 De Ruyter Certificates.zip - GEN-3-notes.txt", "055.1 Broken file.pdf"]);
const zipped = all.attachmentsZip ? Object.keys(unzipSync(all.attachmentsZip)).sort() : [];
check("the same files are in the companion ZIP, in NOI folders", zipped, attachments.map((a) => `NOI-${a.slice(0, 3)}/${a}`).sort());
ok("every attached file has a slip page naming it", attachments.every((a) => pages.some((t) => t.includes(a))));
check("a front sheet never states a result", pages.some((t) => /\b(accepted|rejected|passed|failed)\b/i.test(t)), false);
const index = pages[1];
ok("the index lists each NOI in order", ["NOI-046", "NOI-047", "NOI-048", "NOI-055"].every((x) => index.includes(x)) && index.indexOf("NOI-046") < index.indexOf("NOI-047") && index.indexOf("NOI-047") < index.indexOf("NOI-055"));
ok("the index has a line for every inspection point", [1, 2, 3, 4, 5].every((k) => index.includes(`Surface inspection ${k}`)));
ok("a file shared by two NOIs is filed once and cross-referenced", /filed under NOI-047/.test(index));
const outline = (await pdf.getOutline()) || [];
check("the PDF has bookmarks for the cover, index, each NOI and the last page", outline.map((o: { title: string }) => o.title.split(" |")[0]), ["Cover", "Index", "NOI-046", "NOI-047", "NOI-048", "NOI-055", "Not in this MRB"]);
ok("the index has clickable links", ((await (await pdf.getPage(2)).getAnnotations()) as unknown[]).length > 10);
ok("a rotated supplier page is still stamped", pages.some((t) => t.includes("Rotated scan - page 1") && /MRB page \d+ of \d+ \| NOI-047/.test(t)));

section("MRB: pick any mix of NOIs");
const pick = await buildMrb({ ...base, only: ["046", "055"] });
const picked = await readPages(pick.bytes);
check("only the ticked NOIs are in the book", [pick.nois, picked.pages[1].includes("NOI-047"), picked.pages[1].includes("NOI-048")], [2, false, false]);
check("page numbers are still right for a partial book", picked.pages.map((t, i) => t.includes(`MRB page ${i + 1} of ${picked.pages.length}`)).every(Boolean), true);
const single = await buildMrb({ ...base, only: ["055"] }).catch((e: Error) => e.message);
ok("a single NOI works", typeof single !== "string");
const nothing = await buildMrb({ ...base, only: ["999"] }).catch((e: Error) => e.message);
ok("an empty selection explains itself instead of making an empty book", typeof nothing === "string" && /nothing to put/i.test(nothing));
const withEmpty = await buildMrb({ ...base, only: ["060"], includeEmpty: true });
ok("an NOI with no files can still get a front sheet when asked", withEmpty.nois === 1);
