import sharp from "sharp";
import fs from "fs";
import path from "path";

const publicDir = path.join(process.cwd(), "public");
const outputDir = path.join(publicDir, "optimized");

if (!fs.existsSync(outputDir)) {
  fs.mkdirSync(outputDir, { recursive: true });
}

const files = fs.readdirSync(publicDir);

const imageFiles = files.filter((file) => {
  const lower = file.toLowerCase();

  return (
    /\.(jpg|jpeg|png)$/i.test(lower) &&
    (
      lower.startsWith("drop one") ||
      lower.startsWith("drop two") ||
      lower.startsWith("drop three")
    )
  );
});

console.log(`Found ${imageFiles.length} Drop One/Two/Three images.`);

for (const file of imageFiles) {
  const inputPath = path.join(publicDir, file);

  const outputName =
    path.basename(file, path.extname(file)) + ".webp";

  const outputPath = path.join(outputDir, outputName);

  try {
    const metadata = await sharp(inputPath).metadata();

    console.log(`\nProcessing: ${file}`);
    console.log(
      `Original: ${metadata.width}x${metadata.height}`
    );

    await sharp(inputPath)
      .resize({
        width: 2000,
        withoutEnlargement: true,
      })
      .webp({
        quality: 82,
        effort: 5,
      })
      .toFile(outputPath);

    const originalSize = fs.statSync(inputPath).size;
    const optimizedSize = fs.statSync(outputPath).size;

    const originalMB = (
      originalSize /
      1024 /
      1024
    ).toFixed(2);

    const optimizedKB = (
      optimizedSize /
      1024
    ).toFixed(0);

    console.log(
      `Original size: ${originalMB} MB`
    );

    console.log(
      `Optimized size: ${optimizedKB} KB`
    );

    console.log(`Saved: ${outputName}`);
  } catch (error) {
    console.error(
      `Failed to process ${file}:`,
      error.message
    );
  }
}

console.log("\n✅ Image optimization finished!");
console.log(`Optimized images are in: ${outputDir}`);