import { nowISO, type MediaItem } from '@stt/core';
import { useEffect, useState } from 'react';
import { db } from '../data/db';
import { mediaRepo } from '../data/repos';
import { getPrefs } from '../data/settings';
import { resizeImage } from '../lib/image';
import { enqueue } from '../sync/tasks';

export const PHOTO_TAGS = ['wiring', 'TV ports', 'laptop specs', 'model / serial', 'router', 'Wi-Fi details', 'printer', 'setup', 'before', 'after', 'receipt', 'damage'];

export async function addPhotos(
  files: FileList | File[],
  ctx: { clientId: string; jobId?: string | null; deviceId?: string | null; caption?: string; tags?: string[] },
): Promise<MediaItem[]> {
  const out: MediaItem[] = [];
  for (const file of Array.from(files)) {
    if (!file.type.startsWith('image/')) continue;
    // 2560px keeps tiny model/serial numbers legible
    const full = await resizeImage(file, 2560, 0.86);
    const thumb = await resizeImage(full.blob, 360, 0.75);
    const item = await mediaRepo.save({
      clientId: ctx.clientId,
      jobId: ctx.jobId ?? null,
      deviceId: ctx.deviceId ?? null,
      caption: ctx.caption ?? '',
      tags: ctx.tags ?? [],
      mime: 'image/jpeg',
      width: full.width,
      height: full.height,
      bytes: full.blob.size,
      takenAt: file.lastModified ? new Date(file.lastModified).toISOString() : nowISO(),
      remotePath: null,
    } as MediaItem);
    await db.blobs.put({ id: item.id, full: full.blob, thumb: thumb.blob });
    if (getPrefs().syncEnabled) await enqueue('media.upload', { mediaId: item.id }, item.id);
    out.push(item);
  }
  return out;
}

export async function deleteMedia(id: string): Promise<void> {
  await mediaRepo.remove(id);
  await db.blobs.delete(id);
}

const urlCache = new Map<string, string>();

export async function mediaUrl(id: string, size: 'thumb' | 'full'): Promise<string | null> {
  const key = `${id}:${size}`;
  const hit = urlCache.get(key);
  if (hit) return hit;
  const b = await db.blobs.get(id);
  if (!b) {
    await enqueue('media.download', { mediaId: id }, id);
    return null;
  }
  const url = URL.createObjectURL(size === 'thumb' ? b.thumb : b.full);
  urlCache.set(key, url);
  return url;
}

export function useMediaUrl(id: string | undefined | null, size: 'thumb' | 'full'): string | null {
  const [url, setUrl] = useState<string | null>(() => (id ? urlCache.get(`${id}:${size}`) ?? null : null));
  useEffect(() => {
    let cancelled = false;
    if (!id) return;
    void mediaUrl(id, size).then((u) => !cancelled && setUrl(u));
    return () => {
      cancelled = true;
    };
  }, [id, size]);
  return url;
}

export async function getMediaBlob(id: string): Promise<Blob | null> {
  return (await db.blobs.get(id))?.full ?? null;
}
