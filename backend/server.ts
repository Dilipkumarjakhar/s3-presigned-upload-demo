import express, { Request, Response } from "express";
import cors from "cors";
import dotenv from "dotenv";
import crypto from "node:crypto";
import path from "node:path";
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

dotenv.config();

const app = express();
const port = Number(process.env.PORT || 4000);
const bucketName = process.env.S3_BUCKET_NAME;
const region = process.env.AWS_REGION;

if (!bucketName || !region) {
  console.error("Missing S3_BUCKET_NAME or AWS_REGION in environment variables.");
  process.exit(1);
}

const s3Client = new S3Client({
  region,
  ...(process.env.AWS_ACCESS_KEY_ID && process.env.AWS_SECRET_ACCESS_KEY
    ? {
        credentials: {
          accessKeyId: process.env.AWS_ACCESS_KEY_ID,
          secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
        },
      }
    : {}),
});

const ALLOWED_MIME_TYPES: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "application/pdf": "pdf",
  "text/plain": "txt",
};

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const DEMO_USER_ID = "user-123";

const uploadedFiles: Array<{
  key: string;
  userId: string;
  fileName: string;
  contentType: string;
  size: number;
  createdAt: string;
}> = [];

app.use(cors());
app.use(express.json());

const frontendDir = path.resolve(process.cwd(), "frontend");
app.use(express.static(frontendDir));

app.get("/uploadToS3.js", async (_req: Request, res: Response) => {
  try {
    const ts = await import("typescript");
    const fs = await import("node:fs/promises");
    const tsSource = await fs.readFile(path.join(frontendDir, "uploadToS3.ts"), "utf8");
    const transpiled = ts.transpileModule(tsSource, {
      compilerOptions: {
        module: ts.ModuleKind.ESNext,
        target: ts.ScriptTarget.ES2022,
      },
    });
    res.type("application/javascript").send(transpiled.outputText);
  } catch (err) {
    console.error("Failed to transpile uploadToS3.ts:", err);
    res.status(500).send("console.error('Failed to load uploadToS3.js');");
  }
});

app.post("/api/uploads/presign", async (req: Request, res: Response) => {
  try {
    const { contentType, size, fileName } = req.body as {
      contentType?: string;
      size?: number;
      fileName?: string;
    };

    const extension = contentType ? ALLOWED_MIME_TYPES[contentType] : undefined;
    if (!extension || !contentType) {
      return res.status(400).json({
        error: "Unsupported file type. Allowed: JPEG, PNG, WebP, PDF, TXT.",
      });
    }

    if (typeof size !== "number" || size <= 0 || size > MAX_FILE_BYTES) {
      return res.status(400).json({
        error: "File size must be greater than 0 and at most 10 MB.",
      });
    }

    const objectKey = `uploads/${DEMO_USER_ID}/${crypto.randomUUID()}.${extension}`;

    const command = new PutObjectCommand({
      Bucket: bucketName,
      Key: objectKey,
      ContentType: contentType,
      ContentLength: size,
    });

    const uploadUrl = await getSignedUrl(s3Client, command, { expiresIn: 60 });

    return res.json({
      uploadUrl,
      key: objectKey,
      fileName: fileName || `file.${extension}`,
      contentType,
      size,
      expiresInSeconds: 60,
    });
  } catch (err) {
    console.error("Error generating presigned PUT URL:", err);
    return res.status(500).json({ error: "Failed to generate presigned upload URL" });
  }
});

app.post("/api/files/attach", (req: Request, res: Response) => {
  const { key, fileName, contentType, size } = req.body as {
    key?: string;
    fileName?: string;
    contentType?: string;
    size?: number;
  };

  if (!key || !key.startsWith(`uploads/${DEMO_USER_ID}/`)) {
    return res.status(400).json({ error: "Invalid object key" });
  }

  const record = {
    key,
    userId: DEMO_USER_ID,
    fileName: fileName || path.basename(key),
    contentType: contentType || "application/octet-stream",
    size: typeof size === "number" ? size : 0,
    createdAt: new Date().toISOString(),
  };

  uploadedFiles.unshift(record);
  return res.status(201).json({ file: record });
});

app.get("/api/files", (_req: Request, res: Response) => {
  return res.json({ files: uploadedFiles });
});

app.get("/api/files/download-url", async (req: Request, res: Response) => {
  try {
    const key = req.query.key;
    if (typeof key !== "string" || !key.startsWith(`uploads/${DEMO_USER_ID}/`)) {
      return res.status(400).json({ error: "Invalid object key" });
    }

    const command = new GetObjectCommand({
      Bucket: bucketName,
      Key: key,
    });

    const downloadUrl = await getSignedUrl(s3Client, command, { expiresIn: 300 });
    return res.json({ downloadUrl, expiresInSeconds: 300 });
  } catch (err) {
    console.error("Error generating presigned GET URL:", err);
    return res.status(500).json({ error: "Failed to generate download URL" });
  }
});

app.listen(port, () => {
  console.log(`Server running at http://localhost:${port}`);
});
