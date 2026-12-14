import { mkdirSync, copyFileSync } from "node:fs";
mkdirSync("public/ocr", { recursive: true });
function copy(file, name) {
  copyFileSync("node_modules/" + file, "public/ocr/" + name);
}
copy("tesseract.js/dist/worker.min.js", "worker.min.js");
copy("tesseract.js-core/tesseract-core-lstm.wasm.js", "core.js");
for (const l of ["eng", "chi_tra"])
  copy(
    "@tesseract.js-data/" + l + "/4.0.0_best_int/" + l + ".traineddata.gz",
    l + ".traineddata.gz",
  );
