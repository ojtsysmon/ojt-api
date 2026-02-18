import { NextFunction, Request, Response } from "express";
import { route } from "express-extract-routes";
import { requireAuthentication } from "../helpers/auth";
import { cloudinary } from "../config/cloudinary";

@route("/file-proxy")
export class FileProxyController {
    @route.get("/cloudinary")
    async proxyCloudinaryFile(req: Request, res: Response, next: NextFunction): Promise<void> {
        try {
            const { url } = req.query;

            if (!url || typeof url !== 'string') {
                res.status(400).json({ error: 'URL parameter is required' });
                return;
            }

            // Validate that it's a Cloudinary URL
            if (!url.includes('cloudinary.com')) {
                res.status(400).json({ error: 'Invalid URL - must be a Cloudinary URL' });
                return;
            }

            // Extract public_id from the URL
            const urlParts = url.split('/');
            const uploadIndex = urlParts.indexOf('upload');

            if (uploadIndex === -1) {
                res.status(400).json({ error: 'Invalid Cloudinary URL format' });
                return;
            }

            // Get everything after 'upload/'
            let publicIdParts = urlParts.slice(uploadIndex + 1);

            // Skip version if present (v1234567890)
            if (publicIdParts[0] && /^v\d+$/.test(publicIdParts[0])) {
                publicIdParts = publicIdParts.slice(1);
            }

            // Join to get public_id and remove query params
            let publicId = publicIdParts.join('/').split('?')[0];
            publicId = decodeURIComponent(publicId);

            console.log('Generating authenticated URL for public_id:', publicId);

            // Generate an authenticated URL using Cloudinary SDK
            // This creates a signed URL that bypasses ACL restrictions
            const authenticatedUrl = cloudinary.url(publicId, {
                resource_type: 'raw',
                type: 'upload',
                sign_url: true,
                secure: true
            });

            console.log('Generated authenticated URL:', authenticatedUrl);

            // Redirect to the authenticated URL
            res.redirect(authenticatedUrl);
        } catch (error: any) {
            console.error("Error generating authenticated URL:", error.message);
            console.error("Error details:", error);

            res.status(500).json({
                error: 'Error generating download URL',
                details: error.message
            });
        }
    }
}
