// Regenera os blocos EMBEDDED_FILES e EMBEDDED_BINARY do server.js a partir da pasta public/.
// Rode sempre que editar qualquer arquivo em public/:  node tools/build-embedded.js
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const pub = path.join(root, "public");
const serverPath = path.join(root, "server.js");

const TEXT_FILES = [
  "index.html", "caixa.html", "cozinha.html",
  "style.css", "common.js", "caixa.js", "cozinha.js",
  "manifest.json", "manifest-caixa.json", "manifest-cozinha.json", "sw.js"
];
const BINARY_FILES = ["icon-192.png", "icon-512.png"];

let src = fs.readFileSync(serverPath, "utf8");

const filesBlock = "const EMBEDDED_FILES = {\n" +
  TEXT_FILES.map(f =>
    "  " + JSON.stringify(f) + ": " + JSON.stringify(fs.readFileSync(path.join(pub, f), "utf8"))
  ).join(",\n") + "\n};";

if (!/const EMBEDDED_FILES = \{[\s\S]*?\n\};/.test(src)) {
  console.error("Bloco EMBEDDED_FILES não encontrado no server.js");
  process.exit(1);
}
src = src.replace(/const EMBEDDED_FILES = \{[\s\S]*?\n\};/, () => filesBlock);

const binBlock = "const EMBEDDED_BINARY = {\n" +
  BINARY_FILES.map(f =>
    "  " + JSON.stringify(f) + ": " + JSON.stringify(fs.readFileSync(path.join(pub, f)).toString("base64"))
  ).join(",\n") + "\n};";

if (!/const EMBEDDED_BINARY = \{[\s\S]*?\};/.test(src)) {
  console.error("Bloco EMBEDDED_BINARY não encontrado no server.js");
  process.exit(1);
}
src = src.replace(/const EMBEDDED_BINARY = \{[\s\S]*?\};/, () => binBlock);

fs.writeFileSync(serverPath, src);
console.log("✅ server.js atualizado: " + TEXT_FILES.length + " arquivos de texto + " +
  BINARY_FILES.length + " ícones embutidos a partir de public/");
