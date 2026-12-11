// Make dist/widget.js pure ASCII so it renders correctly on merchant pages
// that don't declare a UTF-8 charset. Non-ASCII only appears inside strings.
import fs from "node:fs";
const f = new URL("../dist/widget.js", import.meta.url);
const src = fs.readFileSync(f, "utf8");
const out = src.replace(/[^\x00-\x7f]/g, (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"));
fs.writeFileSync(f, out);
