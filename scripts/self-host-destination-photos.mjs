import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const root = process.cwd();
const dataPath = path.join(root, "data", "gozo-places.json");
const outputDir = path.join(root, "assets", "destinations");
const baseUrl = "https://nikolastankovic991-eng.github.io/Pelik-guied/assets/destinations";
const places = JSON.parse(await readFile(dataPath, "utf8"));

function sourceFilename(place) {
  const match = place.imageUrl?.match(/Special:FilePath\/([^?]+)/);
  if (match) return decodeURIComponent(match[1]);
  const credit = place.imageCreditUrl?.split("/File:")[1];
  if (credit) return decodeURIComponent(credit);
  throw new Error(`No Wikimedia source filename for ${place.name}`);
}
function slug(value) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}
async function getThumbnail(filename) {
  const params = new URLSearchParams({
    action: "query", format: "json", prop: "imageinfo",
    titles: `File:${filename}`, iiprop: "url", iiurlwidth: "1200"
  });
  let response;
  for (let attempt = 0; attempt < 6; attempt++) {
    response = await fetch(`https://commons.wikimedia.org/w/api.php?${params}`, {
      headers: { "User-Agent": "PELIKGuide/1.0 (destination photo hosting; contact via repository)" }
    });
    if (response.ok) break;
    if (response.status !== 429 && response.status < 500) throw new Error(`Commons API returned HTTP ${response.status} for ${filename}`);
    const retryAfter = Number(response.headers.get("retry-after")) || Math.min(60, 5 * (attempt + 1));
    console.log(`Commons rate limit for ${filename}; retrying in ${retryAfter}s`);
    await new Promise(resolve => setTimeout(resolve, retryAfter * 1000));
  }
  if (!response?.ok) throw new Error(`Commons API remained unavailable for ${filename}`);
  const json = await response.json();
  const page = Object.values(json.query?.pages || {})[0];
  const info = page?.imageinfo?.[0];
  if (!info?.thumburl) throw new Error(`No thumbnail URL found for ${filename}`);
  return info.thumburl;
}
await mkdir(outputDir, { recursive: true });
for (const place of places) {
  const filename = sourceFilename(place);
  const imageUrl = await getThumbnail(filename);
  const response = await fetch(imageUrl, {
    headers: { "User-Agent": "PELIKGuide/1.0 (destination photo hosting; contact via repository)" }
  });
  if (!response.ok) throw new Error(`Image download failed for ${place.name}: HTTP ${response.status}`);
  const type = response.headers.get("content-type") || "";
  if (!type.startsWith("image/")) throw new Error(`Unexpected content type for ${place.name}: ${type}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length < 5000) throw new Error(`Image file unexpectedly small for ${place.name}`);
  const extension = type.includes("png") ? "png" : type.includes("webp") ? "webp" : "jpg";
  const filenameOut = `${slug(place.name)}.${extension}`;
  await writeFile(path.join(outputDir, filenameOut), bytes);
  place.imageUrl = `${baseUrl}/${filenameOut}`;
  console.log(`Downloaded ${place.name}: ${bytes.length} bytes`);
  await new Promise(resolve => setTimeout(resolve, 1500));
}
await writeFile(dataPath, JSON.stringify(places, null, 2) + "\n");
console.log(`Self-hosted ${places.length} licensed destination photos.`);
