import { cloudinary } from "../config/cloudinary";
import { AppError } from "../middleware/errorHandler";

export class CloudinaryService {
  async uploadFile(file: Express.Multer.File, folderName: string): Promise<string> {
    try {
      const b64 = Buffer.from(file.buffer).toString("base64");
      const dataURI = `data:${file.mimetype};base64,${b64}`;

      // Create a sanitized public ID
      const timestamp = Date.now();
      // Simple extension removal
      const parts = file.originalname.split('.');
      const ext = parts.length > 1 ? parts.pop() : '';
      const nameWithoutExt = parts.join('.');
      const sanitizedName = nameWithoutExt.replace(/[^a-zA-Z0-9]/g, "_");

      // Use 'auto' for PDFs and Word docs to let Cloudinary handle them properly
      // Use 'image' for actual images
      const isImage = file.mimetype.startsWith('image/');
      const resourceType = isImage ? 'image' : 'auto';

      let publicId = `${timestamp}_${sanitizedName}`;

      // Always append extension so the URL has it
      if (ext) {
        publicId += `.${ext}`;
      }

      // Explicitly set access_mode to public and type to upload for public access
      const uploadOptions: any = {
        resource_type: resourceType,
        folder: `ojt-assets/${folderName}`,
        public_id: publicId,
        use_filename: false,
        unique_filename: false,
        overwrite: true,
        access_mode: "public",
        type: "upload",
        invalidate: true
      };

      const result = await cloudinary.uploader.upload(dataURI, uploadOptions);

      return result.secure_url;
    } catch (error) {
      console.error("Cloudinary upload error:", error);
      const errorMessage = (error as any).message || "Unknown Cloudinary error";
      throw new AppError(`Error uploading file to Cloudinary: ${errorMessage}`, 500);
    }
  }

  // Keep the old method for backward compatibility
  async uploadImage(file: Express.Multer.File, folderName: string): Promise<string> {
    return this.uploadFile(file, folderName);
  }

  async deleteImage(publicId: string): Promise<void> {
    try {
      await cloudinary.uploader.destroy(publicId);
    } catch (error) {
      throw new AppError("Error deleting image from Cloudinary", 500);
    }
  }

  async deleteFileFromUrl(url: string): Promise<void> {
    try {
      if (!url.includes('cloudinary.com')) return;

      const parts = url.split('/');
      const uploadIndex = parts.indexOf('upload');
      if (uploadIndex === -1) return;

      let publicIdParts = parts.slice(uploadIndex + 1);

      // If the first part is a version (starts with v and numbers), skip it
      if (publicIdParts[0] && /^v\d+$/.test(publicIdParts[0])) {
        publicIdParts = publicIdParts.slice(1);
      }

      let publicId = publicIdParts.join('/');

      // Remove extension if present in publicId (since Cloudinary adds it dynamically)
      const lastDotIndex = publicId.lastIndexOf('.');
      if (lastDotIndex !== -1) {
        publicId = publicId.substring(0, lastDotIndex);
      }

      // Special decoding if needed (URLs are encoded)
      publicId = decodeURIComponent(publicId);

      // Try deleting as image first, then raw, then video
      const resourceTypes = ['image', 'raw', 'video'];

      for (const type of resourceTypes) {
        try {
          const result = await cloudinary.uploader.destroy(publicId, { resource_type: type });
          if (result.result === 'ok') {
            console.log(`Successfully deleted ${publicId} as ${type}`);
            return;
          }
        } catch (e) {
          // Continue to next type
        }
      }
      console.warn(`Could not delete ${publicId} from Cloudinary`);

    } catch (error) {
      console.error("Error deleting file from Cloudinary:", error);
      // Don't disable the flow if delete fails, just log it.
    }
  }

  /**
   * Generate a download URL for files
   * Since we're uploading as 'image' type, files are publicly accessible
   */
  getPublicDownloadUrl(cloudinaryUrl: string): string {
    // Just return the URL as-is - no proxy needed for image resources
    return cloudinaryUrl;
  }
}
