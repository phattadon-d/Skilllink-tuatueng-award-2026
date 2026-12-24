import QRCode from "qrcode";

const [, , input, output = "qr.png"] = process.argv;
if (!input) throw new Error("Usage: npm run qr -- https://<event-domain> [qr.png]");
const url = new URL(input);
if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash || url.pathname !== "/") {
  throw new Error("Use the production HTTPS homepage URL");
}
await QRCode.toFile(output, url.toString(), { errorCorrectionLevel: "H", width: 1000, margin: 4 });
console.log(`Saved ${output}`);
