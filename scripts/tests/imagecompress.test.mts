import { formatBytes, scaledSize, compressImageForUpload, MAX_UPLOAD_BYTES } from "../../src/lib/imageCompress";
import { check, ok, section } from "./harness";

section("Photo upload: sizing");
check("a large phone photo is scaled to 1600 on the long edge", scaledSize(4032, 3024, 1600), { width: 1600, height: 1200 });
check("portrait photos scale the same way", scaledSize(3024, 4032, 1600), { width: 1200, height: 1600 });
check("a small image is never enlarged", scaledSize(800, 600, 1600), { width: 800, height: 600 });
check("sizes read plainly", [formatBytes(2.2 * 1024 * 1024), formatBytes(300 * 1024), formatBytes(10)], ["2.2 MB", "300 KB", "1 KB"]);
ok("the limit is kept clear of the host's 4.5 MB", MAX_UPLOAD_BYTES < 4.5 * 1024 * 1024);

section("Photo upload: things that are not shrunk");
const pdf = new File([new Uint8Array(2_000_000)], "report.pdf", { type: "application/pdf" });
ok("a PDF comes back untouched", (await compressImageForUpload(pdf)) === pdf);
const small = new File([new Uint8Array(100_000)], "small.jpg", { type: "image/jpeg" });
ok("a small photo comes back untouched", (await compressImageForUpload(small)) === small);
const big = new File([new Uint8Array(3_000_000)], "big.jpg", { type: "image/jpeg" });
ok("with no browser to draw in, a big photo is returned as it was, not lost", (await compressImageForUpload(big)) === big);
