import express from "express";
import { createServer as createViteServer } from "vite";
import path from "path";
import multer from "multer";
import archiver from "archiver";
import { 
  S3Client, 
  ListObjectsV2Command, 
  PutObjectCommand, 
  DeleteObjectCommand,
  GetObjectCommand,
  DeleteObjectsCommand,
  CopyObjectCommand
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import cors from "cors";

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(cors());
  app.use(express.json());

  // Configure S3 Client for Backblaze B2 using user-provided variable names
  const rawEndpoint = process.env.YEETFILE_S3_ENDPOINT || process.env.B2_ENDPOINT || 's3.us-east-005.backblazeb2.com';
  const cleanEndpoint = rawEndpoint.replace(/^https?:\/\//, '');
  
  console.log(`Initializing S3 client with endpoint: https://${cleanEndpoint}`);
  const bucketName = process.env.YEETFILE_S3_BUCKET_NAME || process.env.B2_BUCKET_NAME || 'yeetfile-storage';
  console.log(`Using Bucket: ${bucketName}`);

  const s3Client = new S3Client({
    endpoint: `https://${cleanEndpoint}`,
    region: process.env.YEETFILE_S3_REGION || process.env.B2_REGION || 'us-east-005',
    credentials: {
      accessKeyId: process.env.YEETFILE_S3_ACCESS_KEY_ID || process.env.B2_APPLICATION_KEY_ID || '',
      secretAccessKey: process.env.YEETFILE_S3_SECRET_KEY || process.env.B2_APPLICATION_KEY || '',
    },
    forcePathStyle: true,
  });

  // Multer for file uploads
  const upload = multer({ storage: multer.memoryStorage() });

  // API Routes
  app.get("/api/config", (req, res) => {
    const accessKeyId = process.env.YEETFILE_S3_ACCESS_KEY_ID || process.env.B2_APPLICATION_KEY_ID;
    const secretAccessKey = process.env.YEETFILE_S3_SECRET_KEY || process.env.B2_APPLICATION_KEY;
    
    res.json({
      bucketName,
      quotaGb: parseFloat(process.env.YEETFILE_STORAGE_QUOTA_GB || '10'),
      endpoint: cleanEndpoint,
      isConfigured: !!(accessKeyId && secretAccessKey)
    });
  });

  app.get("/api/files", async (req, res) => {
    try {
      const accessKeyId = process.env.YEETFILE_S3_ACCESS_KEY_ID || process.env.B2_APPLICATION_KEY_ID;
      const secretAccessKey = process.env.YEETFILE_S3_SECRET_KEY || process.env.B2_APPLICATION_KEY;

      if (!accessKeyId || !secretAccessKey) {
        throw new Error("Missing B2 credentials. Please set YEETFILE_S3_ACCESS_KEY_ID and YEETFILE_S3_SECRET_KEY in Secrets.");
      }

      const prefix = req.query.prefix as string || "";
      const command = new ListObjectsV2Command({
        Bucket: bucketName,
        Prefix: prefix,
        Delimiter: "/",
      });
      const response = await s3Client.send(command);
      
      // Combine common prefixes (folders) and objects (files)
      const folders = (response.CommonPrefixes || []).map(p => ({
        Key: p.Prefix,
        IsFolder: true,
        Size: 0,
        LastModified: new Date().toISOString(),
      }));

      const files = (response.Contents || [])
        .filter(c => c.Key !== prefix) // Filter out the prefix itself if it's a folder placeholder
        .map(c => ({
          Key: c.Key,
          IsFolder: false,
          Size: c.Size,
          LastModified: c.LastModified,
        }));

      res.json([...folders, ...files]);
    } catch (error: any) {
      console.error("Detailed error listing files:", error);
      res.status(500).json({ 
        error: error.message,
        code: error.name,
        details: error.$metadata ? "AWS SDK Error" : "General Error"
      });
    }
  });

  app.post("/api/upload", upload.single("file"), async (req: any, res: any) => {
    if (!req.file) {
      return res.status(400).json({ error: "No file uploaded" });
    }

    const prefix = req.body.prefix || "";
    // Fix encoding for Arabic/special characters if needed
    let originalName = req.file.originalname;
    try {
      // Multer/Busboy often misinterprets UTF-8 as Latin1
      // We check if the string contains characters that are likely a result of this misinterpretation
      // A common pattern is seeing characters like Ù, Ø, Ø§ which are the start of Arabic UTF-8 sequences
      if (/[^\x00-\x7F]/.test(originalName)) {
        const latin1Buffer = Buffer.from(originalName, 'latin1');
        const utf8String = latin1Buffer.toString('utf8');
        
        // If the re-decoded string is different and contains Arabic or other non-ASCII characters, use it
        if (utf8String !== originalName && /[^\x00-\x7F]/.test(utf8String)) {
          originalName = utf8String;
        }
      }
    } catch (e) {
      // Keep original if any error
    }
    
    const key = prefix + originalName;

    try {
      const command = new PutObjectCommand({
        Bucket: bucketName,
        Key: key,
        Body: req.file.buffer,
        ContentType: req.file.mimetype,
      });
      await s3Client.send(command);
      res.json({ message: "File uploaded successfully" });
    } catch (error: any) {
      console.error("Error uploading file:", error);
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/folder", async (req, res) => {
    const { name, prefix } = req.body;
    if (!name) return res.status(400).json({ error: "Folder name is required" });

    const folderKey = (prefix || "") + name + (name.endsWith("/") ? "" : "/");

    try {
      const command = new PutObjectCommand({
        Bucket: bucketName,
        Key: folderKey,
        Body: "",
      });
      await s3Client.send(command);
      res.json({ message: "Folder created successfully" });
    } catch (error: any) {
      console.error("Error creating folder:", error);
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/rename", async (req, res) => {
    const { sourceKey, newName } = req.body;
    if (!sourceKey || !newName) {
      return res.status(400).json({ error: "Source key and new name are required" });
    }

    try {
      const { CopyObjectCommand, ListObjectsV2Command, DeleteObjectsCommand } = await import("@aws-sdk/client-s3");
      
      const isFolder = sourceKey.endsWith("/");
      const parts = sourceKey.split("/").filter(Boolean);
      const oldName = parts.pop();
      const parentPath = parts.length > 0 ? parts.join("/") + "/" : "";
      const destinationKey = parentPath + newName + (isFolder ? "/" : "");

      if (isFolder) {
        // Rename folder: list all objects with prefix, copy to new prefix, delete old
        const listCommand = new ListObjectsV2Command({
          Bucket: bucketName,
          Prefix: sourceKey,
        });
        const listResponse = await s3Client.send(listCommand);
        const objects = listResponse.Contents || [];

        for (const obj of objects) {
          const relativePath = obj.Key!.substring(sourceKey.length);
          const newObjKey = destinationKey + relativePath;

          const copyCommand = new CopyObjectCommand({
            Bucket: bucketName,
            CopySource: `${bucketName}/${encodeURIComponent(obj.Key!)}`,
            Key: newObjKey,
          });
          await s3Client.send(copyCommand);
        }

        // Delete old objects
        if (objects.length > 0) {
          const deleteCommand = new DeleteObjectsCommand({
            Bucket: bucketName,
            Delete: {
              Objects: objects.map(obj => ({ Key: obj.Key })),
            },
          });
          await s3Client.send(deleteCommand);
        }
      } else {
        // Rename single file
        const copyCommand = new CopyObjectCommand({
          Bucket: bucketName,
          CopySource: `${bucketName}/${encodeURIComponent(sourceKey)}`,
          Key: destinationKey,
        });
        await s3Client.send(copyCommand);

        const deleteCommand = new DeleteObjectCommand({
          Bucket: bucketName,
          Key: sourceKey,
        });
        await s3Client.send(deleteCommand);
      }

      res.json({ message: "Renamed successfully" });
    } catch (error: any) {
      console.error("Error renaming:", error);
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/move", async (req, res) => {
    const { sourceKey, destinationKey } = req.body;
    if (!sourceKey || !destinationKey) {
      return res.status(400).json({ error: "Source and destination keys are required" });
    }

    try {
      // S3 doesn't have a move command, so we copy and then delete
      const { CopyObjectCommand } = await import("@aws-sdk/client-s3");
      
      const copyCommand = new CopyObjectCommand({
        Bucket: bucketName,
        CopySource: `${bucketName}/${encodeURIComponent(sourceKey)}`,
        Key: destinationKey,
      });
      await s3Client.send(copyCommand);

      const deleteCommand = new DeleteObjectCommand({
        Bucket: bucketName,
        Key: sourceKey,
      });
      await s3Client.send(deleteCommand);

      res.json({ message: "File moved successfully" });
    } catch (error: any) {
      console.error("Error moving file:", error);
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/files/bulk-delete", async (req, res) => {
    const { keys } = req.body;
    if (!Array.isArray(keys) || keys.length === 0) {
      return res.status(400).json({ error: "Keys must be a non-empty array" });
    }

    try {
      const allKeysToDelete: { Key: string }[] = [];

      for (const key of keys) {
        if (key.endsWith("/")) {
          // It's a folder, list all objects with this prefix
          const listCommand = new ListObjectsV2Command({
            Bucket: bucketName,
            Prefix: key,
          });
          const listResponse = await s3Client.send(listCommand);
          const objects = listResponse.Contents || [];
          objects.forEach(obj => {
            if (obj.Key) allKeysToDelete.push({ Key: obj.Key });
          });
        } else {
          allKeysToDelete.push({ Key: key });
        }
      }

      if (allKeysToDelete.length > 0) {
        // S3 DeleteObjectsCommand can handle up to 1000 keys at once
        // For simplicity, we'll assume the list is not that large, 
        // but in production, you'd chunk this.
        const deleteCommand = new DeleteObjectsCommand({
          Bucket: bucketName,
          Delete: {
            Objects: allKeysToDelete,
          },
        });
        await s3Client.send(deleteCommand);
      }

      res.json({ message: "Files deleted successfully" });
    } catch (error: any) {
      console.error("Error in bulk delete:", error);
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/files/bulk-move", async (req, res) => {
    const { keys, destinationPrefix } = req.body;
    if (!Array.isArray(keys) || keys.length === 0) {
      return res.status(400).json({ error: "Keys must be a non-empty array" });
    }

    try {
      const destPrefix = destinationPrefix || "";
      
      for (const key of keys) {
        if (key.endsWith("/")) {
          // Folder move: list all, copy to new prefix, delete old
          const listCommand = new ListObjectsV2Command({
            Bucket: bucketName,
            Prefix: key,
          });
          const listResponse = await s3Client.send(listCommand);
          const objects = listResponse.Contents || [];

          const folderName = key.split('/').filter(Boolean).pop() + "/";
          const newFolderPrefix = destPrefix + folderName;

          for (const obj of objects) {
            const relativePath = obj.Key!.substring(key.length);
            const newKey = newFolderPrefix + relativePath;

            const copyCommand = new CopyObjectCommand({
              Bucket: bucketName,
              CopySource: `${bucketName}/${encodeURIComponent(obj.Key!)}`,
              Key: newKey,
            });
            await s3Client.send(copyCommand);
          }

          // Delete old folder objects
          if (objects.length > 0) {
            const deleteCommand = new DeleteObjectsCommand({
              Bucket: bucketName,
              Delete: {
                Objects: objects.map(obj => ({ Key: obj.Key })),
              },
            });
            await s3Client.send(deleteCommand);
          }
        } else {
          // Single file move
          const fileName = key.split('/').pop();
          const newKey = destPrefix + fileName;

          const copyCommand = new CopyObjectCommand({
            Bucket: bucketName,
            CopySource: `${bucketName}/${encodeURIComponent(key)}`,
            Key: newKey,
          });
          await s3Client.send(copyCommand);

          const deleteCommand = new DeleteObjectCommand({
            Bucket: bucketName,
            Key: key,
          });
          await s3Client.send(deleteCommand);
        }
      }

      res.json({ message: "Files moved successfully" });
    } catch (error: any) {
      console.error("Error in bulk move:", error);
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/files/zip", async (req, res) => {
    const { keys } = req.body;
    if (!Array.isArray(keys) || keys.length === 0) {
      return res.status(400).json({ error: "Keys must be a non-empty array" });
    }

    try {
      const archive = archiver('zip', {
        zlib: { level: 9 }
      });

      res.attachment('files.zip');
      archive.pipe(res);

      for (const key of keys) {
        if (key.endsWith("/")) {
          // Folder: list all files inside
          const listCommand = new ListObjectsV2Command({
            Bucket: bucketName,
            Prefix: key,
          });
          const listResponse = await s3Client.send(listCommand);
          const objects = listResponse.Contents || [];

          for (const obj of objects) {
            if (obj.Key && !obj.Key.endsWith("/")) {
              const getCommand = new GetObjectCommand({
                Bucket: bucketName,
                Key: obj.Key,
              });
              const response = await s3Client.send(getCommand);
              // Use relative path within the zip
              const zipPath = obj.Key.substring(key.substring(0, key.lastIndexOf('/', key.length - 2) + 1).length);
              archive.append(response.Body as any, { name: zipPath });
            }
          }
        } else {
          // Single file
          const getCommand = new GetObjectCommand({
            Bucket: bucketName,
            Key: key,
          });
          const response = await s3Client.send(getCommand);
          archive.append(response.Body as any, { name: key.split('/').pop()! });
        }
      }

      await archive.finalize();
    } catch (error: any) {
      console.error("Error in zip generation:", error);
      if (!res.headersSent) {
        res.status(500).json({ error: error.message });
      }
    }
  });

  app.delete("/api/files/*", async (req: any, res) => {
    try {
      const key = decodeURIComponent(req.params[0]);
      const command = new DeleteObjectCommand({
        Bucket: bucketName,
        Key: key,
      });
      await s3Client.send(command);
      res.json({ message: "File deleted successfully" });
    } catch (error: any) {
      console.error("Error deleting file:", error);
      res.status(500).json({ error: error.message });
    }
  });

  app.get("/api/download/*", async (req: any, res) => {
    try {
      const key = decodeURIComponent(req.params[0]);
      const command = new GetObjectCommand({
        Bucket: bucketName,
        Key: key,
      });
      // Generate a signed URL for 1 hour
      const url = await getSignedUrl(s3Client, command, { expiresIn: 3600 });
      res.json({ url });
    } catch (error: any) {
      console.error("Error generating download URL:", error);
      res.status(500).json({ error: error.message });
    }
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
