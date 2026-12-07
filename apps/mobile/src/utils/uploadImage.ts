import * as ImageManipulator from 'expo-image-manipulator';
import { createApiClient } from '@upshot/api-client';
import { decode } from 'base64-arraybuffer';

const api = createApiClient();

// Reuse the existing public bucket that already works for event covers, so no
// new bucket (and no service-role bucket-creation) is needed. Callers pass a
// key prefix so different features keep their files visually grouped.
const DEFAULT_BUCKET = 'event-covers';

/**
 * Compress a local image URI, upload to Supabase Storage, and return the
 * public URL (or null on failure — callers surface the error to the user).
 */
export async function uploadImage(
  localUri: string,
  keyPrefix: string,
  bucket: string = DEFAULT_BUCKET,
): Promise<string | null> {
  try {
    // Create the bucket if it's a non-default one; ignore if it already exists
    // or the client lacks permission (the default bucket always exists).
    if (bucket !== DEFAULT_BUCKET) {
      await api.supabase.storage.createBucket(bucket, { public: true }).catch(() => {});
    }

    const manipulated = await ImageManipulator.manipulateAsync(
      localUri,
      [{ resize: { width: 1200 } }],
      { compress: 0.75, format: ImageManipulator.SaveFormat.JPEG, base64: true },
    );

    if (!manipulated.base64) {
      throw new Error('Failed to get base64 from compressed image');
    }

    const filePath = `${keyPrefix}_${Date.now()}.jpg`;

    const { error: uploadError } = await api.supabase.storage
      .from(bucket)
      .upload(filePath, decode(manipulated.base64), {
        contentType: 'image/jpeg',
        upsert: true,
      });

    if (uploadError) throw uploadError;

    const { data: urlData } = api.supabase.storage.from(bucket).getPublicUrl(filePath);
    return urlData.publicUrl;
  } catch (e) {
    console.warn('Image upload failed:', e);
    return null;
  }
}
