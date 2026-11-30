import sharp from 'sharp';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const frontendDir = path.resolve(__dirname, '..');
const rootDir = path.resolve(frontendDir, '..');

const inputPath = path.join(rootDir, 'logo-solecraft.jpg');
const assetsDir = path.join(frontendDir, 'src', 'assets');
const publicDir = path.join(frontendDir, 'public');

fs.mkdirSync(assetsDir, { recursive: true });
fs.mkdirSync(publicDir, { recursive: true });

const metadata = await sharp(inputPath).metadata();
console.log('Original dimensions:', metadata.width, 'x', metadata.height);

const trimmedBuffer = await sharp(inputPath)
  .trim({ threshold: 22 })
  .toBuffer();

const trimmedMeta = await sharp(trimmedBuffer).metadata();
console.log('Trimmed dimensions:', trimmedMeta.width, 'x', trimmedMeta.height);

const pad = Math.round(Math.max(trimmedMeta.width, trimmedMeta.height) * 0.06);
const brandLogoPath = path.join(assetsDir, 'logo-solecraft.webp');

await sharp(trimmedBuffer)
  .extend({
    top: pad,
    bottom: pad,
    left: pad,
    right: pad,
    background: { r: 18, g: 18, b: 18, alpha: 1 },
  })
  .resize({ width: 480, withoutEnlargement: true })
  .webp({ quality: 82 })
  .toFile(brandLogoPath);

const squareIcon = sharp(trimmedBuffer).resize(180, 180, {
  fit: 'contain',
  background: { r: 18, g: 18, b: 18, alpha: 1 },
});

await squareIcon
  .clone()
  .resize(64, 64)
  .webp({ quality: 85 })
  .toFile(path.join(publicDir, 'favicon.webp'));

await squareIcon
  .clone()
  .png({ compressionLevel: 9 })
  .toFile(path.join(publicDir, 'apple-touch-icon.png'));

for (const outPath of [
  brandLogoPath,
  path.join(publicDir, 'favicon.webp'),
  path.join(publicDir, 'apple-touch-icon.png'),
]) {
  const sizeKb = (fs.statSync(outPath).size / 1024).toFixed(2);
  console.log(`${path.basename(outPath)}: ${sizeKb} KB`);
}
