export interface PresignResponse {
  uploadUrl: string;
  key: string;
  fileName: string;
  contentType: string;
  size: number;
  expiresInSeconds: number;
}

export interface UploadedFileRecord {
  key: string;
  userId: string;
  fileName: string;
  contentType: string;
  size: number;
  createdAt: string;
}

export async function uploadPrivateFileToS3(
  file: File,
  apiBaseUrl = ""
): Promise<UploadedFileRecord> {
  const presignRes = await fetch(`${apiBaseUrl}/api/uploads/presign`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      fileName: file.name,
      contentType: file.type,
      size: file.size,
    }),
  });

  const presignData = await presignRes.json();
  if (!presignRes.ok) {
    throw new Error(presignData.error || "Failed to request presigned upload URL");
  }

  const { uploadUrl, key } = presignData as PresignResponse;

  const s3Res = await fetch(uploadUrl, {
    method: "PUT",
    headers: {
      "Content-Type": file.type,
    },
    body: file,
  });

  if (!s3Res.ok) {
    throw new Error(`Direct S3 upload failed (HTTP ${s3Res.status})`);
  }

  const attachRes = await fetch(`${apiBaseUrl}/api/files/attach`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      key,
      fileName: file.name,
      contentType: file.type,
      size: file.size,
    }),
  });

  const attachData = await attachRes.json();
  if (!attachRes.ok) {
    throw new Error(attachData.error || "Failed to record uploaded file");
  }

  return attachData.file as UploadedFileRecord;
}

export async function fetchUploadedFiles(
  apiBaseUrl = ""
): Promise<UploadedFileRecord[]> {
  const res = await fetch(`${apiBaseUrl}/api/files`);
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || "Failed to fetch files");
  }
  return data.files as UploadedFileRecord[];
}

export async function getPrivateDownloadUrl(
  key: string,
  apiBaseUrl = ""
): Promise<string> {
  const params = new URLSearchParams({ key });
  const res = await fetch(`${apiBaseUrl}/api/files/download-url?${params.toString()}`);
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || "Failed to generate download URL");
  }
  return data.downloadUrl as string;
}
