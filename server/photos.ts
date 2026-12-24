import { randomUUID } from "node:crypto";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { get, put, del } from "@vercel/blob";
import sharp from "sharp";

const maxBytes = 14_000;
const directory = join(process.cwd(), ".local", "photos");
const cache = new Map<string, Promise<string | null>>();

function blobEnabled() {
  if (process.env.BLOB_READ_WRITE_TOKEN) return true;
  if (process.env.VERCEL === "1") throw new Error("A private Blob store is required");
  return false;
}

export async function thumbnail(input: Buffer) {
  const image = sharp(input, { limitInputPixels: 40_000_000 });
  const { format } = await image.metadata();
  if (!format || !["jpeg", "png", "webp", "heif"].includes(format)) return null;
  for (const [size, quality] of [[192, 76], [160, 60], [128, 48], [64, 38]]) {
    const output = await image.clone().rotate().resize(size, size, { fit: "cover" }).webp({ quality }).toBuffer();
    if (output.length <= maxBytes) return output;
  }
  return null;
}

export async function savePhoto(data: Buffer) {
  const name = `${randomUUID()}.webp`;
  if (blobEnabled()) {
    const blob = await put(`employees/${name}`, data, { access: "private", contentType: "image/webp" });
    return blob.pathname;
  }
  await mkdir(directory, { recursive: true });
  await writeFile(join(directory, name), data, { flag: "wx" });
  return `employees/${name}`;
}

export function removePhoto(path: string) {
  cache.delete(path);
  return blobEnabled() ? del(path) : unlink(join(directory, path.split("/").at(-1)!));
}

async function loadPhoto(path: string) {
  let data: Buffer;
  if (blobEnabled()) {
    const blob = await get(path, { access: "private" });
    if (!blob || blob.statusCode !== 200 || blob.blob.size > maxBytes) return null;
    data = Buffer.from(await new Response(blob.stream).arrayBuffer());
  } else {
    data = await readFile(join(directory, path.split("/").at(-1)!));
  }
  return data.length <= maxBytes ? `data:image/webp;base64,${data.toString("base64")}` : null;
}

export function photoData(path: string | null) {
  if (!path) return null;
  const cached = cache.get(path);
  if (cached) return cached;
  if (cache.size >= 100) cache.delete(cache.keys().next().value!);
  const pending = loadPhoto(path).then((data) => {
    if (!data) cache.delete(path);
    return data;
  }, () => {
    cache.delete(path);
    return null;
  });
  cache.set(path, pending);
  return pending;
}
